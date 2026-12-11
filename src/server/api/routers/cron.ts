import { captureException, captureMessage } from "@sentry/nextjs";
import { isBefore, subDays } from "date-fns";
import { z } from "zod";
import { createTRPCRouter, cronProcedure } from "~/server/api/trpc";
import { releaseExpiredSeatHolds } from "~/server/utils/busCapacity";
import {
  announceSyncedTrips,
  snapshotTrips
} from "~/server/utils/push/tripAnnouncements";
import {
  announceMembershipsOnSale,
  announceNewMemberships,
  snapshotMemberships
} from "~/server/utils/push/membershipAnnouncements";
import { notifyWordpressPost } from "~/server/utils/push/wordpressPost";
import { sendTripNotifications } from "~/server/utils/push/tripReminders";
import { awayGamePaths, revalidatePages } from "~/server/utils/revalidate";
import { syncSiriusMatches } from "~/server/utils/rewind/syncMatches";
import { syncTicketSales } from "~/server/utils/ticketSales";
import {
  awayGameMapper,
  awayGameToEvent,
  deactivateMissingTrips,
  fetchAllAwayGames,
  updateHonoraryMemberships,
  upsertBus,
  upsertEvent,
  upsertMembership,
  wpMembershipToMembership
} from "~/server/utils/cron";
import { GetMembershipsDocument } from "~/types/wordpresstypes/graphql";

export const cronRouter = createTRPCRouter({
  releaseExpiredSeatHolds: cronProcedure.mutation(async ({ ctx }) => {
    const released = await releaseExpiredSeatHolds(ctx.prisma, ctx.stripe);
    if (released > 0) {
      // The released seats are back on sale
      const events = await ctx.prisma.vastraEvent.findMany({
        where: { date: { gt: new Date() }, active: true },
        select: { id: true }
      });
      await revalidatePages(awayGamePaths(events.map((e) => e.id)));
    }
    return { released };
  }),
  syncEvents: cronProcedure.mutation(async ({ ctx }) => {
    console.info("Syncing events");
    // Throws if any page fails, before anything is written
    const posts = await fetchAllAwayGames(ctx.apolloClient);
    console.info("Fetched events from WP", JSON.stringify(posts, null, 2));
    const awayGames = posts
      // filter out games that are older than a week
      .filter(({ awayGameFields }) =>
        isBefore(subDays(new Date(), 7), new Date(awayGameFields.date))
      )
      .sort(
        (a, b) =>
          new Date(a.awayGameFields.date).getTime() -
          new Date(b.awayGameFields.date).getTime()
      )
      .map(awayGameMapper)
      .map(awayGameToEvent);
    const syncedIds = awayGames.map(({ event }) => event.id);
    const before = await snapshotTrips(ctx.prisma, syncedIds);
    // Upsert events in database
    const changed = await Promise.all(
      awayGames.map(async ({ event: awayGame, buses }) => {
        const eventChanged = await upsertEvent(awayGame, ctx);
        const busesChanged = await Promise.all(buses.map((bus) => upsertBus(bus, ctx)));
        return eventChanged || busesChanged.some(Boolean);
      })
    );
    const changedEventIds = awayGames
      .filter((_, i) => changed[i])
      .map(({ event }) => event.id);
    let deactivatedIds: string[] = [];
    if (posts.length === 0) {
      // An empty answer is more likely a WordPress problem than every trip being deleted
      captureMessage("WordPress returned no away games");
    } else {
      deactivatedIds = await deactivateMissingTrips(
        ctx.prisma,
        posts.map(({ id }) => id.toString())
      );
    }
    const revalidateIds = [...changedEventIds, ...deactivatedIds];
    if (revalidateIds.length > 0) {
      await revalidatePages(awayGamePaths(revalidateIds));
    }
    try {
      await announceSyncedTrips(ctx.prisma, before, syncedIds);
    } catch (error) {
      captureException(error);
    }

    console.info(`Synced ${awayGames.length} events`);
    return "ok";
  }),
  /**
   * Every 10 minutes: few seats left, the cancellation reminder, and memberships whose sale has
   * just opened (none at night).
   */
  sendTripNotifications: cronProcedure.mutation(async ({ ctx }) => {
    const result = await sendTripNotifications(ctx.prisma);
    console.info("Sent trip notifications:", result);
    try {
      const memberships = await announceMembershipsOnSale(ctx.prisma);
      if (memberships > 0) console.info("Announced memberships on sale:", memberships);
    } catch (error) {
      captureException(error);
    }
    return result;
  }),
  /** Called by WordPress when a news post or chronicle is published. */
  notifyWordpressPost: cronProcedure
    .input(
      z.object({
        postId: z.number().int().positive(),
        type: z.enum(["news", "chronicle"])
      })
    )
    .mutation(({ ctx, input }) =>
      notifyWordpressPost(ctx.prisma, ctx.apolloClient, input)
    ),
  /** Called by WordPress when a membership is published; announces new ones already on sale. */
  syncMemberships: cronProcedure.mutation(async ({ ctx }) => {
    console.info("Syncing memberships");
    const { data } = await ctx.apolloClient.query({
      query: GetMembershipsDocument
    });
    const memberships = data.memberships.nodes.flatMap(
      wpMembershipToMembership
    );
    const before = await snapshotMemberships(ctx.prisma);
    const changed = await Promise.all(
      memberships.map((membership) => upsertMembership(membership, ctx))
    );
    if (changed.some(Boolean)) {
      await revalidatePages(["/bli-medlem"]);
    }
    const honorary = await updateHonoraryMemberships(ctx.prisma);
    if (honorary > 0) console.info(`Gave ${honorary} honorary memberships the newest card`);
    try {
      await announceNewMemberships(
        ctx.prisma,
        before,
        memberships.map((m) => m.wordpressId)
      );
    } catch (error) {
      captureException(error);
    }
    console.info(`Synced ${memberships.length} memberships`);
    return "ok";
  }),
  /** Daily: Sirius' football and bandy matches for the rewind, and which trip went to which. */
  syncSiriusMatches: cronProcedure.mutation(async ({ ctx }) => {
    const result = await syncSiriusMatches(ctx.prisma);
    console.info("Synced Sirius matches", JSON.stringify(result));
    return result;
  }),
  /** Every 15 minutes: tickets sold for the next home game, as siriusfotboll.se shows it. */
  syncTicketSales: cronProcedure.mutation(async ({ ctx }) => {
    const result = await syncTicketSales(ctx.prisma);
    console.info("Synced ticket sales:", result);
    return result;
  })
});

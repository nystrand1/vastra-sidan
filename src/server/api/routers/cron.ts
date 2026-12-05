import { captureMessage } from "@sentry/nextjs";
import { isBefore, subDays, subMilliseconds } from "date-fns";
import { getTimezoneOffset } from "date-fns-tz";
import { createTRPCRouter, cronProcedure } from "~/server/api/trpc";
import { releaseExpiredSeatHolds } from "~/server/utils/busCapacity";
import { awayGamePaths, revalidatePages } from "~/server/utils/revalidate";
import { syncSiriusMatches } from "~/server/utils/rewind/syncMatches";
import {
  awayGameMapper,
  awayGameToEvent,
  makeRequest,
  upsertBus,
  upsertEvent,
  upsertMembership,
  wpMembershipToMembership
} from "~/server/utils/cron";
import {
  GetAwayGamesDocument,
  GetMembershipsDocument
} from "~/types/wordpresstypes/graphql";

interface SiriusGame {
  place: string;
  start: number;
  home: {
    name: string;
    logo: string;
    score: string;
  };
  away: {
    name: string;
    logo: string;
    score: string;
  };
  tickets: {
    availible: number; // API has a typo in the response
    link: string;
  };
}

interface MatchInfoResponse {
  next: SiriusGame;
  nextHome: SiriusGame;
}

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
    const { data: gqlRes } = await ctx.apolloClient.query({
      query: GetAwayGamesDocument
    });
    console.info("Fetched events from WP", JSON.stringify(gqlRes, null, 2));
    const awayGames = gqlRes.awayGames.nodes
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
    if (changedEventIds.length > 0) {
      await revalidatePages(awayGamePaths(changedEventIds));
    }

    console.info(`Synced ${awayGames.length} events`);
    return "ok";
  }),
  syncMemberships: cronProcedure.mutation(async ({ ctx }) => {
    console.info("Syncing memberships");
    const { data } = await ctx.apolloClient.query({
      query: GetMembershipsDocument
    });
    const memberships = data.memberships.nodes.flatMap(
      wpMembershipToMembership
    );
    const changed = await Promise.all(
      memberships.map((membership) => upsertMembership(membership, ctx))
    );
    if (changed.some(Boolean)) {
      await revalidatePages(["/bli-medlem"]);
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
  syncTicketSales: cronProcedure.mutation(async ({ ctx }) => {
    console.info("Syncing ticket sales");
    const site = await fetch("https://www.siriusfotboll.se");
    const siteHtml = await site.text();
    const securityToken = siteHtml.match(/data-nonce="(.*)"/)?.[1];

    if (!securityToken) {
      console.error("Could not find security token");
      captureMessage("Could not find security token");
      return;
    }

    const res = await makeRequest<MatchInfoResponse>(
      `https://www.siriusfotboll.se/ajax/matchinfo/?security=${securityToken}`,
      "GET"
    );

    const { next, nextHome } = res;

    if (!next || !nextHome) {
      return;
    }

    // Sirius API gives us a timezoned date instead of UTC, so we need to subtract
    // the difference before storing the date in DB
    const dateInMilliseconds = new Date(nextHome.start * 1000);
    const diffInMilliseconds = getTimezoneOffset(
      "Europe/Stockholm",
      dateInMilliseconds
    );

    const utcDate = subMilliseconds(dateInMilliseconds, diffInMilliseconds);

    const existingGame = await ctx.prisma.fotballGame.findFirst({
      where: {
        date: utcDate
      }
    });

    if (!existingGame) {
      // Create game if it doesn't exist
      const game = await ctx.prisma.fotballGame.create({
        data: {
          date: utcDate,
          homeTeam: nextHome.home.name,
          awayTeam: nextHome.away.name,
          ticketLink: nextHome.tickets.link,
          location: nextHome.place
        }
      });

      // Create ticket sale
      await ctx.prisma.ticketSalesRecord.create({
        data: {
          ticketsSold: nextHome.tickets.availible,
          fotballGameId: game.id
        }
      });
      return "ok";
    }

    // const latestTicketSale = await ctx.prisma.ticketSalesRecord.findFirst({
    //   where: {
    //     fotballGameId: existingGame.id,
    //   },
    //   orderBy: {
    //     createdAt: 'desc',
    //   }
    // });
    // // Don't update if the sales number is the same or lower
    // if (latestTicketSale && latestTicketSale?.ticketsSold >= nextHome.tickets.availible) {
    //   return "ok";
    // }
    await ctx.prisma.ticketSalesRecord.create({
      data: {
        ticketsSold: nextHome.tickets.availible,
        fotballGameId: existingGame.id
      }
    });

    return "ok";
  })
});

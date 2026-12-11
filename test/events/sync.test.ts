import { addDays, subDays } from "date-fns";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { apolloClient } from "~/server/utils/apolloClient";
import { cronCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent } from "../helpers/factories";
import { server } from "../mocks/server";

const awayGame = (id: number, refundable: boolean | null) => ({
  __typename: "Awaygame",
  id,
  status: "publish",
  awayGameFields: {
    __typename: "AwayGameFields",
    date: addDays(new Date(), 7).toISOString(),
    busInfo: "Avgång från UKK",
    enemyTeam: `Motståndare ${id}`,
    memberPrice: 300,
    memberPriceYouth: 100,
    nonMemberPrice: 400,
    nonMemberPriceYouth: 200,
    refundable,
    buses: [
      {
        __typename: "AwayGameFieldsBuses",
        id: `bus-${id}`,
        busName: "Buss 1",
        maxSeats: 50,
        requiredSeats: 0,
        occupiedSeats: 0
      }
    ]
  }
});

const pageInfo = (hasNextPage: boolean, endCursor: string | null) => ({
  __typename: "RootQueryToAwaygameConnectionPageInfo",
  hasNextPage,
  endCursor
});

const wordpressReturns = (games: ReturnType<typeof awayGame>[]) =>
  server.use(
    http.post("http://wordpress.test/graphql", () =>
      HttpResponse.json({
        data: {
          awayGames: {
            __typename: "RootQueryToAwaygameConnection",
            pageInfo: pageInfo(false, null),
            nodes: games
          }
        }
      })
    )
  );

/** Answers each page with the next cursor, or with a server error for an "error" page. */
const wordpressReturnsPages = (pages: (ReturnType<typeof awayGame>[] | "error")[]) =>
  server.use(
    http.post("http://wordpress.test/graphql", async ({ request }) => {
      const { variables } = (await request.json()) as { variables?: { after?: string } };
      const index = variables?.after ? Number(variables.after.slice(1)) : 0;
      const page = pages[index];
      if (page === "error") {
        return new HttpResponse(null, { status: 500 });
      }
      return HttpResponse.json({
        data: {
          awayGames: {
            __typename: "RootQueryToAwaygameConnection",
            pageInfo: pageInfo(index < pages.length - 1, `c${index + 1}`),
            nodes: page
          }
        }
      });
    })
  );

const refundableById = async () =>
  Object.fromEntries(
    (await prisma.vastraEvent.findMany({ select: { id: true, refundable: true } })).map((e) => [
      e.id,
      e.refundable
    ])
  );

const activeById = async () =>
  Object.fromEntries(
    (await prisma.vastraEvent.findMany({ select: { id: true, active: true } })).map((e) => [
      e.id,
      e.active
    ])
  );

describe("syncing away games from WordPress", () => {
  it("syncs whether a trip is refundable, treating a missing value as refundable", async () => {
    wordpressReturns([awayGame(1, true), awayGame(2, false), awayGame(3, null)]);

    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await refundableById()).toEqual({ "1": true, "2": false, "3": true });
  });

  it("updates an existing trip when the field is changed in WordPress", async () => {
    wordpressReturns([awayGame(1, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    wordpressReturns([awayGame(1, false)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await refundableById()).toEqual({ "1": false });
  });

  it("keeps a trip's match link and sport when it syncs the trip again", async () => {
    wordpressReturns([awayGame(1, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();
    await prisma.vastraEvent.update({
      where: { id: "1" },
      data: { siriusMatchId: "match-1", sport: "BANDY", matchLinkedManually: true }
    });

    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await prisma.vastraEvent.findUniqueOrThrow({ where: { id: "1" } })).toMatchObject({
      siriusMatchId: "match-1",
      sport: "BANDY",
      matchLinkedManually: true
    });
  });

  it("keeps a cancelled trip and bus cancelled when it syncs them again", async () => {
    wordpressReturns([awayGame(1, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();
    const cancelledAt = new Date("2026-12-01T10:00:00Z");
    await prisma.vastraEvent.update({
      where: { id: "1" },
      data: { cancelledAt, cancelReason: "För få anmälda" }
    });
    await prisma.bus.update({
      where: { id: "bus-1" },
      data: { cancelledAt, cancelReason: "För få anmälda" }
    });

    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await prisma.vastraEvent.findUniqueOrThrow({ where: { id: "1" } })).toMatchObject({
      cancelledAt,
      cancelReason: "För få anmälda"
    });
    expect(await prisma.bus.findUniqueOrThrow({ where: { id: "bus-1" } })).toMatchObject({
      cancelledAt,
      cancelReason: "För få anmälda"
    });
  });

  it("marks a trip inactive when WordPress no longer returns it", async () => {
    wordpressReturns([awayGame(1, true), awayGame(2, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    wordpressReturns([awayGame(1, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await activeById()).toEqual({ "1": true, "2": false });
  });

  it("brings a deleted trip back when WordPress returns it again", async () => {
    wordpressReturns([awayGame(1, true), awayGame(2, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();
    wordpressReturns([awayGame(1, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    wordpressReturns([awayGame(1, true), awayGame(2, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await activeById()).toEqual({ "1": true, "2": true });
  });

  it("leaves trips that departed more than a week ago alone", async () => {
    await createEvent({ id: "old", departure: subDays(new Date(), 10) });
    wordpressReturns([awayGame(1, true)]);

    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect((await activeById()).old).toBe(true);
  });

  it("deactivates nothing when WordPress returns no trips", async () => {
    wordpressReturns([awayGame(1, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    wordpressReturns([]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await activeById()).toEqual({ "1": true });
  });

  it("reads every page before deciding what is missing", async () => {
    wordpressReturns([awayGame(1, true), awayGame(2, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    wordpressReturnsPages([[awayGame(1, true)], [awayGame(2, true)]]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    expect(await activeById()).toEqual({ "1": true, "2": true });
  });

  it("deactivates nothing when a later page fails", async () => {
    wordpressReturns([awayGame(1, true), awayGame(2, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    wordpressReturnsPages([[awayGame(1, true)], "error"]);
    await expect(cronCaller({ wordpress: apolloClient }).cron.syncEvents()).rejects.toThrow();

    expect(await activeById()).toEqual({ "1": true, "2": true });
  });

  it("gives up and deactivates nothing when WordPress keeps returning the same cursor", async () => {
    wordpressReturns([awayGame(1, true), awayGame(2, true)]);
    await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

    server.use(
      http.post("http://wordpress.test/graphql", () =>
        HttpResponse.json({
          data: {
            awayGames: {
              __typename: "RootQueryToAwaygameConnection",
              pageInfo: pageInfo(true, "same"),
              nodes: [awayGame(1, true)]
            }
          }
        })
      )
    );
    await expect(cronCaller({ wordpress: apolloClient }).cron.syncEvents()).rejects.toThrow();

    expect(await activeById()).toEqual({ "1": true, "2": true });
  });
});

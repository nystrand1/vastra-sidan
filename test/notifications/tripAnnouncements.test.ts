import { captureException } from "@sentry/nextjs";
import { addDays, subDays, subHours } from "date-fns";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { apolloClient } from "~/server/utils/apolloClient";
import { cronCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, createPushDevice } from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";
import { server } from "../mocks/server";

const awayGame = (
  id: number,
  {
    status = "publish",
    buses = [{ id: `bus-${id}`, busName: "Buss 1" }],
    busInfo = "Avgång från UKK",
    date = addDays(new Date(), 7)
  }: {
    status?: string;
    buses?: { id: string; busName: string }[];
    busInfo?: string;
    date?: Date;
  } = {}
) => ({
  __typename: "Awaygame",
  id,
  status,
  awayGameFields: {
    __typename: "AwayGameFields",
    date: date.toISOString(),
    busInfo,
    enemyTeam: `Motståndare ${id}`,
    memberPrice: 300,
    memberPriceYouth: 100,
    nonMemberPrice: 400,
    nonMemberPriceYouth: 200,
    refundable: true,
    buses: buses.map((bus) => ({
      __typename: "AwayGameFieldsBuses",
      ...bus,
      maxSeats: 50,
      requiredSeats: 0,
      occupiedSeats: 0
    }))
  }
});

const wordpressReturns = (games: ReturnType<typeof awayGame>[]) =>
  server.use(
    http.post("http://wordpress.test/graphql", () =>
      HttpResponse.json({
        data: {
          awayGames: {
            __typename: "RootQueryToAwaygameConnection",
            pageInfo: {
              __typename: "RootQueryToAwaygameConnectionPageInfo",
              hasNextPage: false,
              endCursor: null
            },
            nodes: games
          }
        }
      })
    )
  );

const sync = async (games: ReturnType<typeof awayGame>[]) => {
  wordpressReturns(games);
  await cronCaller({ wordpress: apolloClient }).cron.syncEvents();
  await settlePushes();
};

const messages = () => prisma.pushMessage.findMany({ orderBy: { createdAt: "asc" } });

describe("announcing trips from the sync", () => {
  it("announces a newly published trip once", async () => {
    await createPushDevice();
    await sync([awayGame(1)]);
    await sync([awayGame(1)]);

    const event = await prisma.vastraEvent.findUniqueOrThrow({ where: { id: "1" } });
    expect(await messages()).toMatchObject([
      { kind: "NEW_TRIP", onceKey: "new-trip:1", title: `Ny bortaresa: ${event.name}` }
    ]);
    expect(getPushRequests()).toHaveLength(1);
  });

  it("says nothing about trips that were already published", async () => {
    await createPushDevice();
    await createEvent({ id: "1", buses: [{ id: "bus-1", name: "Buss 1", seats: 50 }] });

    await sync([awayGame(1)]);

    expect(await messages()).toEqual([]);
  });

  it("announces a trip when its draft is published", async () => {
    await createPushDevice();
    await sync([awayGame(1, { status: "draft" })]);
    expect(await messages()).toEqual([]);

    await sync([awayGame(1)]);

    expect(await messages()).toMatchObject([{ kind: "NEW_TRIP", onceKey: "new-trip:1" }]);
  });

  it("announces an extra bus on a trip announced over an hour ago", async () => {
    await createPushDevice();
    await sync([awayGame(1)]);
    await prisma.pushMessage.updateMany({
      where: { onceKey: "new-trip:1" },
      data: { createdAt: subHours(new Date(), 2) }
    });

    await sync([
      awayGame(1, {
        buses: [
          { id: "bus-1", busName: "Buss 1" },
          { id: "bus-1b", busName: "Buss 2" }
        ]
      })
    ]);

    const event = await prisma.vastraEvent.findUniqueOrThrow({ where: { id: "1" } });
    const extra = (await messages()).filter((m) => m.kind === "EXTRA_BUS");
    expect(extra).toMatchObject([
      { onceKey: "extra-bus:bus-1b", title: `Extrabuss till ${event.name}!`, busId: "bus-1b" }
    ]);
  });

  it("announces a published trip once it gets its first bus", async () => {
    await createPushDevice();
    await sync([awayGame(1, { buses: [] })]);
    expect(await messages()).toEqual([]);

    await sync([awayGame(1)]);
    expect((await messages()).map((m) => m.kind)).toEqual(["NEW_TRIP"]);

    await prisma.pushMessage.updateMany({
      where: { onceKey: "new-trip:1" },
      data: { createdAt: subHours(new Date(), 2) }
    });
    await sync([
      awayGame(1, {
        buses: [
          { id: "bus-1", busName: "Buss 1" },
          { id: "bus-1b", busName: "Buss 2" }
        ]
      })
    ]);
    expect((await messages()).map((m) => m.kind).sort()).toEqual(["EXTRA_BUS", "NEW_TRIP"]);
  });

  it("keeps quiet about a bus added within the hour", async () => {
    await createPushDevice();
    await sync([awayGame(1)]);

    await sync([
      awayGame(1, {
        buses: [
          { id: "bus-1", busName: "Buss 1" },
          { id: "bus-1b", busName: "Buss 2" }
        ]
      })
    ]);

    expect((await messages()).map((m) => m.kind)).toEqual(["NEW_TRIP"]);
  });

  it("counts a trip published before launch as announced", async () => {
    await createPushDevice();
    await createEvent({ id: "1", buses: [{ id: "bus-1", name: "Buss 1", seats: 50 }] });

    await sync([
      awayGame(1, {
        buses: [
          { id: "bus-1", busName: "Buss 1" },
          { id: "bus-1b", busName: "Buss 2" }
        ]
      })
    ]);

    expect((await messages()).map((m) => m.kind)).toEqual(["EXTRA_BUS"]);
  });

  it("announces a new trip with two buses only once", async () => {
    await createPushDevice();
    const twoBuses = [
      { id: "bus-1", busName: "Buss 1" },
      { id: "bus-1b", busName: "Buss 2" }
    ];
    await sync([awayGame(1, { buses: twoBuses })]);
    await sync([awayGame(1, { buses: twoBuses })]);

    expect((await messages()).map((m) => m.kind)).toEqual(["NEW_TRIP"]);
  });

  it("says tåg, not buss, for a train trip", async () => {
    await createPushDevice();
    await createEvent({ id: "1", buses: [{ id: "bus-1", name: "Buss 1", seats: 50 }] });

    await sync([
      awayGame(1, {
        busInfo: "Vi åker tåg från Uppsala C",
        buses: [
          { id: "bus-1", busName: "Buss 1" },
          { id: "bus-1b", busName: "Buss 2" }
        ]
      })
    ]);

    const event = await prisma.vastraEvent.findUniqueOrThrow({ where: { id: "1" } });
    expect((await messages())[0]).toMatchObject({
      kind: "EXTRA_BUS",
      title: `Fler tågplatser till ${event.name}!`
    });
  });

  it("doesn't announce a trip that has already left", async () => {
    await createPushDevice();

    await sync([awayGame(1, { date: subDays(new Date(), 1) })]);

    expect(await messages()).toEqual([]);
  });

  it("syncs the trips even if sending fails", async () => {
    await createPushDevice();
    const findMany = vi
      .spyOn(prisma.pushDevice, "findMany")
      .mockRejectedValueOnce(new Error("database down"));

    await sync([awayGame(1)]);
    findMany.mockRestore();

    expect(await prisma.vastraEvent.findUnique({ where: { id: "1" } })).not.toBeNull();
    expect(captureException).toHaveBeenCalled();
  });
});

describe("cancelled trips", () => {
  it("doesn't announce a bus added to a cancelled trip", async () => {
    await createPushDevice();
    await sync([awayGame(1)]);
    await prisma.pushMessage.updateMany({
      where: { onceKey: "new-trip:1" },
      data: { createdAt: subHours(new Date(), 2) }
    });
    await prisma.vastraEvent.update({ where: { id: "1" }, data: { cancelledAt: new Date() } });

    await sync([
      awayGame(1, {
        buses: [
          { id: "bus-1", busName: "Buss 1" },
          { id: "bus-1b", busName: "Buss 2" }
        ]
      })
    ]);

    expect((await messages()).filter((m) => m.kind === "EXTRA_BUS")).toEqual([]);
  });
});

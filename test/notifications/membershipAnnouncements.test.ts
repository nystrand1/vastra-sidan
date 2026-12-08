import { captureException } from "@sentry/nextjs";
import { addDays, addHours, addMinutes, addMonths, subMonths } from "date-fns";
import { HttpResponse } from "msw";
import { graphql } from "msw/graphql";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apolloClient } from "~/server/utils/apolloClient";
import { featureFlags } from "~/utils/featureFlags";
import { cronCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createPushDevice, createSeason } from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";
import { server } from "../mocks/server";

const wordpress = graphql.link("http://wordpress.test/graphql");

const media = (url: string) => ({
  __typename: "AcfMediaItemConnectionEdge",
  node: { __typename: "MediaItem", id: url, sourceUrl: url, mediaItemUrl: url, altText: "" }
});

const wpMembership = (
  id: string,
  {
    title = "Medlemskap 2027",
    startDate = new Date(),
    endDate = addMonths(new Date(), 12),
    regularPrice = 250
  }: { title?: string; startDate?: Date; endDate?: Date; regularPrice?: number } = {}
) => ({
  __typename: "Membership",
  id,
  title,
  membershipFields: {
    __typename: "MembershipFields",
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
    familyPrice: 400,
    regularPrice,
    youthPrice: 100,
    image: media("https://wordpress.test/card.webp"),
    model: media("https://wordpress.test/card.glb")
  }
});

const sync = async (memberships: ReturnType<typeof wpMembership>[]) => {
  server.use(
    wordpress.query("GetMemberships", () =>
      HttpResponse.json({
        data: {
          memberships: { __typename: "RootQueryToMembershipConnection", nodes: memberships }
        }
      })
    )
  );
  await cronCaller({ wordpress: apolloClient }).cron.syncMemberships();
  await settlePushes();
};

const messages = () => prisma.pushMessage.findMany({ orderBy: { createdAt: "asc" } });

const membershipsWereOn = featureFlags.ENABLE_MEMBERSHIPS;
afterEach(() => {
  featureFlags.ENABLE_MEMBERSHIPS = membershipsWereOn;
});

describe("announcing memberships from the sync", () => {
  it("announces a new membership once, to those following the association", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    const following = await createPushDevice();
    await createPushDevice({ topics: { announcements: false } });

    await sync([wpMembership("wp-2026"), wpMembership("wp-2027")]);
    await sync([wpMembership("wp-2026"), wpMembership("wp-2027")]);

    expect(await messages()).toMatchObject([
      {
        kind: "NEW_MEMBERSHIP",
        onceKey: "new-membership:wp-2027",
        title: "Medlemskap 2027 är här!",
        body: "Bli medlem eller förnya ditt medlemskap nu!",
        audience: "Från föreningen",
        url: "/bli-medlem?utm_source=push&utm_campaign=new_membership",
        recipientCount: 1
      }
    ]);
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([following.endpoint]);
    // One push for the membership, though it is three rows (family, regular, youth)
    expect(await prisma.membership.count({ where: { wordpressId: "wp-2027" } })).toBe(3);
  });

  it("says nothing on the first sync into an empty table", async () => {
    await createPushDevice();

    await sync([wpMembership("wp-2026"), wpMembership("wp-2027")]);

    expect(await prisma.membership.count()).toBe(6);
    expect(await messages()).toEqual([]);
  });

  it("says nothing about a membership that has already ended", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    await createPushDevice();

    await sync([
      wpMembership("wp-2026"),
      wpMembership("wp-2024", {
        title: "Medlemskap 2024",
        startDate: subMonths(new Date(), 24),
        endDate: subMonths(new Date(), 12)
      })
    ]);

    expect(await prisma.membership.count({ where: { wordpressId: "wp-2024" } })).toBe(3);
    expect(await messages()).toEqual([]);
  });

  it("says nothing when memberships are off", async () => {
    featureFlags.ENABLE_MEMBERSHIPS = false;
    await createSeason({ wordpressId: "wp-2026" });
    await createPushDevice();

    await sync([wpMembership("wp-2026"), wpMembership("wp-2027")]);

    expect(await prisma.membership.count({ where: { wordpressId: "wp-2027" } })).toBe(3);
    expect(await messages()).toEqual([]);
  });

  it("says nothing when an existing membership's price changes", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    await createPushDevice();

    await sync([wpMembership("wp-2026", { title: "Medlemskap 2026", regularPrice: 300 })]);

    const regular = await prisma.membership.findFirstOrThrow({
      where: { wordpressId: "wp-2026", type: "REGULAR" }
    });
    expect(regular.price).toBe(30000);
    expect(await messages()).toEqual([]);
  });

  it("syncs the memberships even if sending fails", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    await createPushDevice();
    const findMany = vi
      .spyOn(prisma.pushDevice, "findMany")
      .mockRejectedValueOnce(new Error("database down"));

    await sync([wpMembership("wp-2026"), wpMembership("wp-2027")]);
    findMany.mockRestore();

    expect(await prisma.membership.count({ where: { wordpressId: "wp-2027" } })).toBe(3);
    expect(captureException).toHaveBeenCalled();
  });
});

describe("announcing memberships when their sale opens", () => {
  // 10:00 in Stockholm on 1 January next year, so always ahead of the sync's real clock
  const OPENS = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 1, 9));
  const MIDNIGHT = addHours(OPENS, -10); // 00:00 in Stockholm the same day

  const at = (now: Date) => vi.useFakeTimers({ toFake: ["Date"], now });
  const tick = async () => {
    await cronCaller().cron.sendTripNotifications();
    await settlePushes();
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits until a membership published ahead of its season goes on sale", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    const following = await createPushDevice();

    await sync([
      wpMembership("wp-2026", { startDate: subMonths(new Date(), 1) }),
      wpMembership("wp-2027", { startDate: OPENS, endDate: addMonths(OPENS, 12) })
    ]);
    expect(await messages()).toEqual([]);

    at(addHours(OPENS, -1));
    await tick();
    expect(await messages()).toEqual([]);

    at(addMinutes(OPENS, 10));
    await tick();
    at(addMinutes(OPENS, 20));
    await tick();

    expect(await messages()).toMatchObject([
      {
        kind: "NEW_MEMBERSHIP",
        onceKey: "new-membership:wp-2027",
        title: "Medlemskap 2027 är här!",
        audience: "Från föreningen"
      }
    ]);
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([following.endpoint]);
  });

  it("announces a sale that opens at midnight in the morning", async () => {
    await createSeason({
      wordpressId: "wp-2027",
      name: "Medlemskap 2027",
      startDate: MIDNIGHT,
      endDate: addMonths(MIDNIGHT, 12)
    });
    await createPushDevice();

    at(addHours(MIDNIGHT, 2));
    await tick();
    expect(await messages()).toEqual([]);

    at(addMinutes(addHours(MIDNIGHT, 8), 5));
    await tick();
    expect(await messages()).toMatchObject([{ onceKey: "new-membership:wp-2027" }]);
  });

  it("says nothing about a season whose sale opened days ago", async () => {
    await createSeason({ startDate: addDays(OPENS, -2), endDate: addMonths(OPENS, 10) });
    await createPushDevice();

    at(OPENS);
    await tick();

    expect(await messages()).toEqual([]);
  });

  it("says nothing when memberships are off", async () => {
    featureFlags.ENABLE_MEMBERSHIPS = false;
    await createSeason({ startDate: OPENS, endDate: addMonths(OPENS, 12) });
    await createPushDevice();

    at(addMinutes(OPENS, 10));
    await tick();

    expect(await messages()).toEqual([]);
  });
});

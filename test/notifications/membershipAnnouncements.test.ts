import { captureException } from "@sentry/nextjs";
import { addMonths, subMonths } from "date-fns";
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

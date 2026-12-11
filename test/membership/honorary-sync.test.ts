import { addMonths, subMonths } from "date-fns";
import { HttpResponse } from "msw";
import { graphql } from "msw/graphql";
import { describe, expect, it } from "vitest";
import { apolloClient } from "~/server/utils/apolloClient";
import { cronCaller, publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  createHonoraryMembership,
  createMemberWith,
  createPushDevice,
  createSeason
} from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";
import { server } from "../mocks/server";
import { getSentEmails } from "../mocks/ses";

const wordpress = graphql.link("http://wordpress.test/graphql");

const media = (url: string) => ({
  __typename: "AcfMediaItemConnectionEdge",
  node: { __typename: "MediaItem", id: url, sourceUrl: url, mediaItemUrl: url, altText: "" }
});

const wpMembership = (
  id: string,
  { title, startDate, endDate }: { title: string; startDate: Date; endDate: Date }
) => ({
  __typename: "Membership",
  id,
  title,
  membershipFields: {
    __typename: "MembershipFields",
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
    familyPrice: 400,
    regularPrice: 250,
    youthPrice: 100,
    image: media(`https://wordpress.test/${id}.webp`),
    model: media(`https://wordpress.test/${id}.glb`)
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

const SEASON_2026 = wpMembership("wp-2026", {
  title: "Medlemskap 2026",
  startDate: subMonths(new Date(), 11),
  endDate: addMonths(new Date(), 1)
});
const SEASON_2027 = wpMembership("wp-2027", {
  title: "Medlemskap 2027",
  startDate: subMonths(new Date(), 1),
  endDate: addMonths(new Date(), 13)
});

describe("honorary memberships after a membership sync", () => {
  it("give honorary members the newest season's card, quietly", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    const honorary = await createHonoraryMembership();
    const member = await createMemberWith({ memberships: [{ membership: honorary }] });
    await createPushDevice();

    await sync([SEASON_2026, SEASON_2027]);

    const after = await prisma.membership.findUniqueOrThrow({ where: { id: honorary.id } });
    expect(after).toMatchObject({
      type: "HONORARY",
      name: "Hedersmedlemskap",
      price: 0,
      imageUrl: "https://wordpress.test/wp-2027.webp",
      textureUrl: "https://wordpress.test/wp-2027.glb",
      startDate: honorary.startDate,
      endDate: honorary.endDate
    });

    // Still the one honorary membership, held by the same member
    expect(await prisma.membership.count({ where: { type: "HONORARY" } })).toBe(1);
    const card = await publicCaller().member.getMember({ memberToken: member.memberToken });
    expect(card?.activeMemberships).toMatchObject([
      { id: honorary.id, type: "Hedersmedlemskap", textureUrl: "https://wordpress.test/wp-2027.glb" }
    ]);

    // Only the new season is announced; nothing is said to the honorary members
    expect(await prisma.pushMessage.findMany()).toMatchObject([
      { onceKey: "new-membership:wp-2027" }
    ]);
    expect(getPushRequests()).toHaveLength(1);
    expect(getSentEmails()).toEqual([]);
  });

  it("follow the season that starts last, whatever order WordPress lists them in", async () => {
    await createSeason({ wordpressId: "wp-2026" });
    const honorary = await createHonoraryMembership();

    await sync([SEASON_2027, SEASON_2026]);

    const after = await prisma.membership.findUniqueOrThrow({ where: { id: honorary.id } });
    expect(after.textureUrl).toBe("https://wordpress.test/wp-2027.glb");
  });
});

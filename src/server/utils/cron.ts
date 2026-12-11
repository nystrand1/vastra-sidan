import {
  MembershipType,
  type Bus,
  type Prisma,
  type PrismaClient,
  type VastraEvent
} from "~/generated/prisma/client";
import { captureException } from "@sentry/nextjs";
import { type inferAsyncReturnType } from "@trpc/server";
import { parseISO, subDays } from "date-fns";
import { fromZonedTime } from "date-fns-tz";
import { env } from "~/env.mjs";
import {
  GetAwayGamesDocument,
  type GetAwayGamesQuery,
  type GetMembershipsQuery
} from "~/types/wordpresstypes/graphql";
import { type createTRPCContext } from "../api/trpc";
import { type apolloClient } from "./apolloClient";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { sv } from "date-fns/locale/sv";

const apiKey = env.WORDPRESS_API_KEY;

/**
 * A trip as WordPress describes it. The rewind's match link and sport, and a cancellation made
 * on the site, are never part of it, so the sync can't overwrite them.
 */
type WordpressEvent = Omit<
  VastraEvent,
  "siriusMatchId" | "sport" | "matchLinkedManually" | "cancelledAt" | "cancelReason"
>;

/** A bus as WordPress describes it. A cancellation made on the site is never part of it. */
type WordpressBus = Omit<Bus, "cancelledAt" | "cancelReason">;

export const baseUrl = env.NEXT_PUBLIC_WORDPRESS_URL;

type MembershipPayload = Prisma.MembershipUpsertArgs["create"];

export const RESOURCES = {
  memberPage: "options/acf-page-options",
  awayGames: "awaygames",
  membership: "membership"
};

export const PATHS = {
  acfURL: baseUrl + "/wp-json/acf/v3/",
  wpURL: baseUrl + "/wp-json/wp/v2/"
};

export const makeRequest = async <T>(
  url: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: BodyInit
): Promise<T> => {
  const headers = new Headers();
  headers.set("Authorization", "Bearer " + apiKey);
  try {
    const res = await fetch(url, {
      method: method,
      headers: headers,
      body: body
    });
    if (!res.ok) {
      throw new Error(res.statusText);
    }
    return res.json() as T;
  } catch (error) {
    console.error(error);
    captureException(error);
    throw error;
  }
};

const MAX_AWAY_GAME_PAGES = 50;

type AwayGame = GetAwayGamesQuery["awayGames"]["nodes"][0];

/** Every away game in WordPress, all pages. Throws if any page fails, so callers never act on a partial list. */
export const fetchAllAwayGames = async (
  client: typeof apolloClient
): Promise<AwayGame[]> => {
  const first = await client.query({ query: GetAwayGamesDocument });
  let awayGames = first.data.awayGames.nodes;
  let { hasNextPage, endCursor } = first.data.awayGames.pageInfo;
  let lastCursor: string | null | undefined;
  let pages = 1;
  while (hasNextPage) {
    if (!endCursor || endCursor === lastCursor || pages >= MAX_AWAY_GAME_PAGES) {
      throw new Error("WordPress away game paging did not finish");
    }
    lastCursor = endCursor;
    pages += 1;
    const next = await client.query({
      query: GetAwayGamesDocument,
      variables: { after: endCursor }
    });
    awayGames = [...awayGames, ...next.data.awayGames.nodes];
    ({ hasNextPage, endCursor } = next.data.awayGames.pageInfo);
  }
  return awayGames;
};

/**
 * Makes active trips inactive when WordPress no longer returns them (trashed or deleted there).
 * Trips that departed more than a week ago are left alone, since the sync doesn't fetch them.
 * @returns the ids of the trips that were deactivated.
 */
export const deactivateMissingTrips = async (
  prisma: PrismaClient,
  fetchedIds: string[],
  now = new Date()
): Promise<string[]> => {
  const missing = await prisma.vastraEvent.findMany({
    where: {
      active: true,
      date: { gt: subDays(now, 7) },
      id: { notIn: fetchedIds }
    },
    select: { id: true }
  });
  const ids = missing.map(({ id }) => id);
  if (ids.length > 0) {
    await prisma.vastraEvent.updateMany({
      where: { id: { in: ids } },
      data: { active: false }
    });
  }
  return ids;
};

export const awayGameMapper = ({ awayGameFields, id, status }: AwayGame) => ({
  ...awayGameFields,
  status,
  id,
  maxSeats: awayGameFields.buses.reduce(
    (acc, bus) => acc + Number(bus.maxSeats),
    0
  ),
  bookedSeats: awayGameFields.buses.reduce(
    (acc, bus) => acc + Number(bus.occupiedSeats),
    0
  )
});

export const awayGameToEvent = (
  awayGame: ReturnType<typeof awayGameMapper>
): { event: WordpressEvent; buses: WordpressBus[] } => {
  return {
    event: {
      id: awayGame.id.toString(),
      name: `${awayGame.enemyTeam} - ${formatSwedishTime(
        awayGame.date,
        "dd MMMM",
        {
          locale: sv
        }
      )}`,
      description: awayGame.busInfo || "",
      date: fromZonedTime(awayGame.date, "Europe/Stockholm"),
      createdAt: new Date(),
      updatedAt: new Date(),
      defaultPrice: Number(awayGame.nonMemberPrice),
      memberPrice: Number(awayGame.memberPrice),
      youthPrice: Number(awayGame.nonMemberPriceYouth),
      youthMemberPrice: Number(awayGame.memberPriceYouth),
      active: awayGame.status === "publish",
      // Trips that haven't set the field keep the normal cancellation rules
      refundable: awayGame.refundable ?? true
    },
    buses: awayGameToBuses(awayGame)
  };
};

const awayGameToBuses = (
  awayGame: ReturnType<typeof awayGameMapper>
): WordpressBus[] => {
  // If VSK game, use the legacy ID
  return awayGame.buses.map((bus) => ({
    id:
      awayGame.id.toString() === "3473"
        ? `${awayGame.id}-${bus.busName}`
        : bus.id,
    name: bus.busName,
    seats: Number(bus.maxSeats),
    createdAt: new Date(),
    updatedAt: new Date(),
    eventId: awayGame.id.toString()
  }));
};

/** Whether `next` differs from `existing` in any field other than the timestamps. */
const hasChanged = (existing: object, next: object) =>
  Object.entries(next).some(([key, after]) => {
    if (key === "createdAt" || key === "updatedAt") {
      return false;
    }
    const before = (existing as Record<string, unknown>)[key];
    return before instanceof Date && after instanceof Date
      ? before.getTime() !== after.getTime()
      : before !== after;
  });

/** @returns whether the event is new or changed. */
export const upsertEvent = async (
  awayGame: WordpressEvent,
  ctx: inferAsyncReturnType<typeof createTRPCContext>
) => {
  const existingEvent = await ctx.prisma.vastraEvent.findUnique({
    where: {
      id: awayGame.id
    }
  });
  if (existingEvent) {
    await ctx.prisma.vastraEvent.update({
      where: {
        id: awayGame.id
      },
      data: awayGame
    });
    return hasChanged(existingEvent, awayGame);
  }
  await ctx.prisma.vastraEvent.create({
    data: awayGame
  });
  return true;
};

/** @returns whether the bus is new or changed. */
export const upsertBus = async (
  bus: WordpressBus,
  ctx: inferAsyncReturnType<typeof createTRPCContext>
) => {
  const existingBus = await ctx.prisma.bus.findUnique({
    where: {
      id: bus.id
    }
  });
  if (existingBus) {
    await ctx.prisma.bus.update({
      where: {
        id: bus.id
      },
      data: bus
    });
    return hasChanged(existingBus, bus);
  }
  await ctx.prisma.bus.create({
    data: bus
  });
  return true;
};

export const wpMembershipToMembership = (
  wpMembership: GetMembershipsQuery["memberships"]["nodes"][number]
): MembershipPayload[] => {
  const prices = {
    [MembershipType.FAMILY]:
      Number(wpMembership.membershipFields.familyPrice) * 100,
    [MembershipType.REGULAR]:
      Number(wpMembership.membershipFields.regularPrice) * 100,
    [MembershipType.YOUTH]:
      Number(wpMembership.membershipFields.youthPrice) * 100
  };
  const memberships: MembershipPayload[] = [
    MembershipType.FAMILY,
    MembershipType.REGULAR,
    MembershipType.YOUTH
  ].map((membershipType) => ({
    wordpressId: wpMembership.id.toString(),
    name: wpMembership.title,
    imageUrl: wpMembership.membershipFields.image.node.sourceUrl,
    textureUrl: wpMembership.membershipFields.model.node.mediaItemUrl,
    type: membershipType,
    price: prices[membershipType],
    startDate: parseISO(wpMembership.membershipFields.startDate),
    endDate: parseISO(wpMembership.membershipFields.endDate),
    updatedAt: new Date()
  }));

  return memberships;
};

/** @returns whether the membership is new or changed. */
export const upsertMembership = async (
  membership: MembershipPayload,
  ctx: inferAsyncReturnType<typeof createTRPCContext>
) => {
  const existingMembership = await ctx.prisma.membership.findFirst({
    where: {
      wordpressId: membership.wordpressId,
      type: membership.type
    }
  });
  if (existingMembership) {
    await ctx.prisma.membership.update({
      where: {
        id: existingMembership.id
      },
      data: membership
    });
    return hasChanged(existingMembership, membership);
  }
  await ctx.prisma.membership.create({
    data: membership
  });
  return true;
};

/**
 * Honorary membership is one hand-made row that never ends. After a sync it takes the newest
 * season's card (image and 3D model), so honorary members always carry the latest card. Nothing
 * is sent to anyone.
 * @returns how many honorary memberships changed.
 */
export const updateHonoraryMemberships = async (prisma: PrismaClient) => {
  const newest = await prisma.membership.findFirst({
    where: { type: { not: MembershipType.HONORARY } },
    orderBy: [{ startDate: "desc" }, { endDate: "desc" }],
    select: { imageUrl: true, textureUrl: true }
  });
  if (!newest) return 0;
  const honorary = await prisma.membership.findMany({
    where: { type: MembershipType.HONORARY }
  });
  const changed = honorary.filter(
    (m) => m.imageUrl !== newest.imageUrl || m.textureUrl !== newest.textureUrl
  );
  if (changed.length > 0) {
    await prisma.membership.updateMany({
      where: { id: { in: changed.map((m) => m.id) } },
      data: newest
    });
  }
  return changed.length;
};

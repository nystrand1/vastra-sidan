import { subHours } from "date-fns";
import type { Prisma, PrismaClient } from "~/generated/prisma/client";
import { featureFlags } from "~/utils/featureFlags";
import { TOPIC_LABELS } from "~/utils/push";
import { newMembershipCopy } from "./copy";
import { sendPush } from "./send";
import { isQuietHours } from "./tripReminders";

const AUDIENCE = { type: "topic", topic: "announcements" } as const;
const AUDIENCE_LABEL = TOPIC_LABELS.announcements.label;

/** A membership whose sale opened longer ago than this is old news to the 10-minute cron. */
const ON_SALE_WINDOW_HOURS = 24;

type Announced = { wordpressId: string; name: string };

/** One push per WordPress membership; its FAMILY, REGULAR and YOUTH rows share a `wordpressId`. */
const findMemberships = (prisma: PrismaClient, where: Prisma.MembershipWhereInput) =>
  prisma.membership.findMany({
    where,
    select: { wordpressId: true, name: true },
    distinct: ["wordpressId"]
  });

const announce = (prisma: PrismaClient, membership: Announced) =>
  sendPush(prisma, {
    kind: "NEW_MEMBERSHIP",
    // The once-only guard for both halves below: whichever sends first, the other doesn't
    onceKey: `new-membership:${membership.wordpressId}`,
    audience: AUDIENCE,
    audienceLabel: AUDIENCE_LABEL,
    path: "/bli-medlem",
    ...newMembershipCopy(membership)
  });

/** The WordPress memberships already in the database, to compare with after a sync. */
export const snapshotMemberships = async (prisma: PrismaClient): Promise<Set<string>> => {
  const memberships = await prisma.membership.findMany({
    select: { wordpressId: true },
    distinct: ["wordpressId"]
  });
  return new Set(memberships.map((m) => m.wordpressId));
};

/**
 * After a sync: announces the memberships the sync added that are on sale now (`/bli-medlem`
 * shows a membership from its start date to its end date). One published ahead of its season is
 * announced by `announceMembershipsOnSale` when its sale opens. Nothing when memberships are off,
 * or when the table was empty before the sync (a fresh database would announce every season).
 */
export const announceNewMemberships = async (
  prisma: PrismaClient,
  before: Set<string>,
  wordpressIds: string[],
  now = new Date()
): Promise<void> => {
  if (!featureFlags.ENABLE_MEMBERSHIPS || before.size === 0) return;
  const added = [...new Set(wordpressIds)].filter((id) => !before.has(id));
  if (added.length === 0) return;

  const memberships = await findMemberships(prisma, {
    wordpressId: { in: added },
    startDate: { lte: now },
    endDate: { gt: now }
  });
  for (const membership of memberships) {
    await announce(prisma, membership);
  }
};

/**
 * Every 10 minutes: announces the memberships whose sale opened in the last day, so one published
 * ahead of its season is announced when it can be bought. None at night in Stockholm; a sale that
 * opens at midnight is announced in the morning. Returns how many pushes were sent.
 */
export const announceMembershipsOnSale = async (
  prisma: PrismaClient,
  now = new Date()
): Promise<number> => {
  if (!featureFlags.ENABLE_MEMBERSHIPS || isQuietHours(now)) return 0;
  const memberships = await findMemberships(prisma, {
    startDate: { gt: subHours(now, ON_SALE_WINDOW_HOURS), lte: now },
    endDate: { gt: now }
  });
  let sent = 0;
  for (const membership of memberships) {
    if (await announce(prisma, membership)) sent++;
  }
  return sent;
};

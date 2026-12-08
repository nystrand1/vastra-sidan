import type { PrismaClient } from "~/generated/prisma/client";
import { featureFlags } from "~/utils/featureFlags";
import { TOPIC_LABELS } from "~/utils/push";
import { newMembershipCopy } from "./copy";
import { sendPush } from "./send";

const AUDIENCE = { type: "topic", topic: "announcements" } as const;
const AUDIENCE_LABEL = TOPIC_LABELS.announcements.label;

/** The WordPress memberships already in the database, to compare with after a sync. */
export const snapshotMemberships = async (prisma: PrismaClient): Promise<Set<string>> => {
  const memberships = await prisma.membership.findMany({
    select: { wordpressId: true },
    distinct: ["wordpressId"]
  });
  return new Set(memberships.map((m) => m.wordpressId));
};

/**
 * One push per WordPress membership that the sync added (its FAMILY, REGULAR and YOUTH rows share
 * a `wordpressId`). Nothing when memberships are off, when the table was empty before the sync (a
 * fresh database would announce every season), or for a membership that has already ended.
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

  const memberships = await prisma.membership.findMany({
    where: { wordpressId: { in: added }, endDate: { gt: now } },
    select: { wordpressId: true, name: true },
    distinct: ["wordpressId"]
  });
  for (const membership of memberships) {
    await sendPush(prisma, {
      kind: "NEW_MEMBERSHIP",
      onceKey: `new-membership:${membership.wordpressId}`,
      audience: AUDIENCE,
      audienceLabel: AUDIENCE_LABEL,
      path: "/bli-medlem",
      ...newMembershipCopy(membership)
    });
  }
};

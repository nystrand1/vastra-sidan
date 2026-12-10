import {
  type MembershipType,
  type Prisma,
  type PrismaClient,
  StripePaymentStatus,
  StripeRefundStatus
} from "~/generated/prisma/client";
import { matchPayments } from "~/utils/adminMembers";
import { type MemberListView } from "~/utils/zodSchemas";

export type MemberSeason = { wordpressId: string; name: string; endDate: Date; ended: boolean };

export type MemberListRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  type: MembershipType;
  membershipName: string;
  isFamilyOwner: boolean;
  familyName: string | null;
  becameMemberAt: Date | null;
};

/** Non-honorary memberships grouped by `wordpressId`, newest end date first. */
export const getMemberSeasons = async (prisma: PrismaClient, now = new Date()): Promise<MemberSeason[]> => {
  const memberships = await prisma.membership.findMany({
    where: { type: { not: "HONORARY" } },
    select: { wordpressId: true, name: true, endDate: true }
  });
  const seasons = new Map<string, MemberSeason>();
  for (const m of memberships) {
    const season = seasons.get(m.wordpressId);
    if (!season) {
      seasons.set(m.wordpressId, { wordpressId: m.wordpressId, name: m.name, endDate: m.endDate, ended: false });
    } else if (m.endDate > season.endDate) {
      season.endDate = m.endDate;
    }
  }
  return [...seasons.values()]
    .map((s) => ({ ...s, ended: s.endDate < now }))
    .sort((a, b) => b.endDate.getTime() - a.endDate.getTime());
};

const whereFor = (view: MemberListView, now: Date): Prisma.MemberWhereInput => {
  if (view.kind === "active") {
    return { memberships: { some: { startDate: { lte: now }, endDate: { gte: now } } } };
  }
  const inSeason = { memberships: { some: { wordpressId: view.wordpressId, type: { not: "HONORARY" as const } } } };
  if (view.kind === "season") return inSeason;
  return { ...inSeason, NOT: { memberships: { some: { endDate: { gte: now } } } } };
};

export const getMemberList = async (
  prisma: PrismaClient,
  view: MemberListView,
  now = new Date()
): Promise<MemberListRow[]> => {
  const members = await prisma.member.findMany({
    where: whereFor(view, now),
    include: {
      memberships: { orderBy: { endDate: "desc" } },
      familyMemberShipOwner: { select: { lastName: true } },
      stripePayments: {
        where: { status: StripePaymentStatus.SUCCEEDED },
        include: { stripeRefunds: { where: { status: StripeRefundStatus.REFUNDED }, select: { id: true } } }
      }
    }
  });

  const rows: MemberListRow[] = [];
  for (const member of members) {
    // Memberships are sorted newest end date first, so `find` gives the latest one.
    const membership = member.memberships.find((m) =>
      view.kind === "active"
        ? m.startDate <= now && m.endDate >= now
        : m.wordpressId === view.wordpressId && m.type !== "HONORARY"
    );
    if (!membership) continue;

    const payments = member.stripePayments.map((p) => ({ ...p, refunded: p.stripeRefunds.length > 0 }));
    const payment = matchPayments(member.memberships, payments).get(membership.id) ?? null;
    const isFamilyOwner = membership.type === "FAMILY" && member.familyMemberShipOwnerId === null;

    rows.push({
      id: member.id,
      name: `${member.firstName} ${member.lastName}`,
      email: member.email,
      phone: member.phone,
      type: membership.type,
      membershipName: membership.name,
      isFamilyOwner,
      familyName:
        membership.type !== "FAMILY"
          ? null
          : isFamilyOwner
            ? member.lastName
            : (member.familyMemberShipOwner?.lastName ?? null),
      becameMemberAt: payment?.createdAt ?? null
    });
  }
  return rows;
};

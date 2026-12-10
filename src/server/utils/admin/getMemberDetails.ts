import {
  type MembershipType,
  type PrismaClient,
  StripePaymentStatus,
  StripeRefundStatus
} from "~/generated/prisma/client";
import { matchPayments, paymentText } from "~/utils/adminMembers";

export type MembershipHistoryRow = {
  /** Unique per row, a refunded membership can appear once per payment */
  rowKey: string;
  membershipId: string;
  name: string;
  type: MembershipType;
  payment: string;
  date: Date;
};

export type MemberDetails = {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string;
  token: string;
  ownerId: string;
  isFamilyOwner: boolean;
  familyName: string | null;
  activeMembership: { name: string; type: MembershipType; becameMemberAt: Date | null } | null;
  familyMembers: { id: string; name: string; email: string; phone: string; isOwner: boolean }[] | null;
  history: MembershipHistoryRow[];
};

export const getMemberDetails = async (
  prisma: PrismaClient,
  id: string,
  now = new Date()
): Promise<MemberDetails | null> => {
  const member = await prisma.member.findUnique({
    where: { id },
    include: {
      memberships: { orderBy: { endDate: "desc" } },
      familyMemberShipOwner: { select: { lastName: true } },
      stripePayments: {
        where: { status: StripePaymentStatus.SUCCEEDED },
        include: { stripeRefunds: { where: { status: StripeRefundStatus.REFUNDED }, select: { id: true } } }
      }
    }
  });
  if (!member) return null;

  const payments = member.stripePayments.map((p) => ({ ...p, refunded: p.stripeRefunds.length > 0 }));
  const matched = matchPayments(member.memberships, payments);

  const history: (MembershipHistoryRow & { endDate: Date })[] = member.memberships.map((m) => {
    const payment = matched.get(m.id) ?? null;
    return {
      rowKey: `membership-${m.id}`,
      membershipId: m.id,
      name: m.name,
      type: m.type,
      payment: paymentText(payment, m.type),
      date: payment?.createdAt ?? m.startDate,
      endDate: m.endDate
    };
  });

  // Refunded payments point at memberships the member no longer holds.
  const heldIds = new Set(member.memberships.map((m) => m.id));
  const refunded = payments.filter((p) => p.refunded && p.membershipId !== null && !heldIds.has(p.membershipId));
  if (refunded.length) {
    const lost = await prisma.membership.findMany({
      where: { id: { in: refunded.map((p) => p.membershipId!) } }
    });
    for (const payment of refunded) {
      const membership = lost.find((m) => m.id === payment.membershipId);
      if (!membership) continue;
      history.push({
        rowKey: `payment-${payment.id}`,
        membershipId: membership.id,
        name: membership.name,
        type: membership.type,
        payment: paymentText(payment, membership.type),
        date: payment.createdAt,
        endDate: membership.endDate
      });
    }
  }
  history.sort((a, b) => b.endDate.getTime() - a.endDate.getTime());

  // Memberships are sorted newest end date first, so `find` gives the latest current one.
  const current = member.memberships.find((m) => m.startDate <= now && m.endDate >= now) ?? null;
  const ownerId = member.familyMemberShipOwnerId ?? member.id;
  const isFamily = current?.type === "FAMILY";
  const isFamilyOwner = isFamily && member.familyMemberShipOwnerId === null;

  let familyMembers: MemberDetails["familyMembers"] = null;
  if (current && isFamily) {
    const others = await prisma.member.findMany({
      where: {
        id: { not: member.id },
        OR: [{ id: ownerId }, { familyMemberShipOwnerId: ownerId }],
        memberships: { some: { id: current.id } }
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }]
    });
    familyMembers = others.map((o) => ({
      id: o.id,
      name: `${o.firstName} ${o.lastName}`,
      email: o.email,
      phone: o.phone,
      isOwner: o.id === ownerId
    }));
  }

  return {
    id: member.id,
    firstName: member.firstName,
    lastName: member.lastName,
    name: `${member.firstName} ${member.lastName}`,
    email: member.email,
    phone: member.phone,
    token: member.memberToken,
    ownerId,
    isFamilyOwner,
    familyName: !isFamily ? null : isFamilyOwner ? member.lastName : (member.familyMemberShipOwner?.lastName ?? null),
    activeMembership: current
      ? {
          name: current.name,
          type: current.type,
          becameMemberAt: matched.get(current.id)?.createdAt ?? null
        }
      : null,
    familyMembers,
    history: history.map(({ endDate: _endDate, ...row }) => row)
  };
};

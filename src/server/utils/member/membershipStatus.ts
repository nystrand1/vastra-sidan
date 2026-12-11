import { MembershipType, type Prisma, type PrismaClient } from "~/generated/prisma/client";
import { normaliseEmail } from "~/utils/email";

export type MembershipStatus = { member: boolean; youth: boolean };

/** A membership that hasn't ended. One bought ahead for next season counts too. */
export const currentMembershipWhere = (now = new Date()): Prisma.MembershipWhereInput => ({
  endDate: { gte: now }
});

/** Whether the email belongs to a member with a current membership, and whether one of those is a youth membership. */
export const getMembershipStatus = async (
  db: PrismaClient | Prisma.TransactionClient,
  email: string,
  now = new Date()
): Promise<MembershipStatus> => {
  const member = await db.member.findUnique({
    where: { email: normaliseEmail(email) },
    select: { memberships: { where: currentMembershipWhere(now), select: { type: true } } }
  });
  const current = member?.memberships ?? [];
  return {
    member: current.length > 0,
    youth: current.some((m) => m.type === MembershipType.YOUTH)
  };
};

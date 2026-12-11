import { type PrismaClient } from "~/generated/prisma/client";
import { getMembershipStatus } from "~/server/utils/member/membershipStatus";

/** Whether the member with this email has a membership that hasn't ended yet. */
export const isMemberEmail = async (db: PrismaClient, email: string): Promise<boolean> =>
  (await getMembershipStatus(db, email)).member;

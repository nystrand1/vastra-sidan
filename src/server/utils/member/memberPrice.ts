import { type Prisma, type PrismaClient } from "~/generated/prisma/client";
import { seatHoldingPassengerWhere } from "~/server/utils/busCapacity";
import {
  currentMembershipWhere,
  getMembershipStatus,
  type MembershipStatus
} from "~/server/utils/member/membershipStatus";
import { normaliseEmail } from "~/utils/email";
import { firstPassengerWithEmail } from "~/utils/event/firstPassengerWithEmail";

export type TripMembershipStatus = MembershipStatus & {
  /** The membership already holds a member seat on the trip (paid or waiting for payment) */
  usedOnTrip: boolean;
};

/** Which of these (normalised) emails already hold a member seat on the trip. */
const emailsHoldingMemberSeat = async (
  db: Prisma.TransactionClient,
  eventId: string,
  emails: string[]
): Promise<Set<string>> => {
  const heldSeats = await db.participant.findMany({
    where: { eventId, email: { in: emails }, member: true, ...seatHoldingPassengerWhere() },
    select: { email: true }
  });
  return new Set(heldSeats.map((p) => normaliseEmail(p.email)));
};

/** An email's membership, and whether it is already used on the trip, for the booking form. */
export const getTripMembershipStatus = async (
  db: PrismaClient | Prisma.TransactionClient,
  eventId: string,
  email: string,
  now = new Date()
): Promise<TripMembershipStatus> => {
  const status = await getMembershipStatus(db, email, now);
  if (!status.member) return { ...status, usedOnTrip: false };
  const held = await emailsHoldingMemberSeat(db, eventId, [normaliseEmail(email)]);
  return { ...status, usedOnTrip: held.size > 0 };
};

/**
 * Which passengers of a booking get member price. A current membership gives member price to one
 * seat per trip: the first passenger with that email, unless the email already holds a member
 * seat on the trip (paid or waiting for payment).
 */
export const memberPriceFlags = async (
  db: Prisma.TransactionClient,
  eventId: string,
  emails: string[],
  now = new Date()
): Promise<boolean[]> => {
  const normalised = emails.map(normaliseEmail);
  const unique = [...new Set(normalised)];

  // One after the other: an interactive transaction runs on a single connection
  const members = await db.member.findMany({
    where: { email: { in: unique }, memberships: { some: currentMembershipWhere(now) } },
    select: { email: true }
  });
  const heldEmails = await emailsHoldingMemberSeat(db, eventId, unique);

  const memberEmails = new Set(members.map((m) => m.email));
  const firsts = firstPassengerWithEmail(normalised);

  return normalised.map(
    (email, index) => firsts[index] === index && memberEmails.has(email) && !heldEmails.has(email)
  );
};

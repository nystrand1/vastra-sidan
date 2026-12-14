import { type Prisma } from "~/generated/prisma/client";
import { seatHoldingPassengerWhere } from "~/server/utils/busCapacity";
import { currentMembershipWhere } from "~/server/utils/member/membershipStatus";
import { normaliseEmail } from "~/utils/email";
import { firstPassengerWithEmail } from "~/utils/event/firstPassengerWithEmail";

/** The emails (normalised) that already hold a member seat on the trip, paid or waiting for payment. */
export const emailsHoldingMemberSeat = async (
  db: Prisma.TransactionClient,
  eventId: string,
  emails: string[]
): Promise<Set<string>> => {
  const held = await db.participant.findMany({
    where: { eventId, email: { in: emails.map(normaliseEmail) }, member: true, ...seatHoldingPassengerWhere() },
    select: { email: true }
  });
  return new Set(held.map((p) => normaliseEmail(p.email)));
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

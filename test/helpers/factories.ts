import {
  CompetitionType,
  MatchSource,
  MembershipType,
  Role,
  Sport,
  StripePaymentStatus,
  StripeRefundStatus,
  type Membership
} from "~/generated/prisma/client";
import { createECDH, randomBytes } from "node:crypto";
import { type PushTopics } from "~/utils/push";
import { hashEndpoint } from "~/server/utils/push/endpoint";
import { addDays, addMonths, subDays, subMonths } from "date-fns";
import { DAY_MS } from "~/utils/ticketSales";
import { type SiriusMatchInput } from "~/server/utils/rewind/sources/types";
import { type z } from "zod";
import {
  type adminAddMemberSchema,
  type memberSignupSchema,
  type participantSchema
} from "~/utils/zodSchemas";
import { prisma } from "./db";

let seq = 0;
const next = () => ++seq;

/**
 * Creates the FAMILY, REGULAR and YOUTH memberships for one season, the same
 * way the WordPress cron sync does (they share a `wordpressId`).
 */
export const createSeason = async ({
  wordpressId = `wp-season-${next()}`,
  name = "Medlemskap 2026",
  startDate = subMonths(new Date(), 1),
  endDate = addMonths(new Date(), 6),
  prices = { FAMILY: 40000, REGULAR: 25000, YOUTH: 10000 }
}: {
  wordpressId?: string;
  name?: string;
  startDate?: Date;
  endDate?: Date;
  prices?: Record<"FAMILY" | "REGULAR" | "YOUTH", number>;
} = {}) => {
  const create = (type: "FAMILY" | "REGULAR" | "YOUTH") =>
    prisma.membership.create({
      data: {
        wordpressId,
        name,
        type: MembershipType[type],
        price: prices[type],
        imageUrl: "https://wordpress.test/card.webp",
        startDate,
        endDate
      }
    });
  const [family, regular, youth] = await Promise.all([
    create("FAMILY"),
    create("REGULAR"),
    create("YOUTH")
  ]);
  return { family, regular, youth };
};

export const createHonoraryMembership = ({
  startDate = subMonths(new Date(), 1),
  endDate = addMonths(new Date(), 120),
  name = "Hedersmedlemskap",
  wordpressId = `wp-honorary-${next()}`
}: { startDate?: Date; endDate?: Date; name?: string; wordpressId?: string } = {}) =>
  prisma.membership.create({
    data: {
      wordpressId,
      name,
      type: MembershipType.HONORARY,
      price: 0,
      imageUrl: "https://wordpress.test/card.webp",
      startDate,
      endDate
    }
  });

/**
 * A member holding the given memberships. Each `paidAt` creates a SUCCEEDED
 * payment, linked to its membership unless `linked` is false. A refunded
 * payment gets a REFUNDED refund and its membership is not connected, as the
 * dashboard-refund webhook leaves it.
 */
export const createMemberWith = async ({
  email = `member${next()}@test.se`,
  firstName = "Anna",
  lastName = "Svensson",
  phone = "0701234567",
  familyOwnerId,
  memberships
}: {
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  familyOwnerId?: string;
  memberships: {
    membership: Membership;
    paidAt?: Date;
    linked?: boolean;
    adminComp?: boolean;
    amount?: number;
    refunded?: boolean;
  }[];
}) => {
  const member = await prisma.member.create({
    data: {
      email,
      firstName,
      lastName,
      phone,
      familyMemberShipOwnerId: familyOwnerId,
      memberships: {
        connect: memberships.filter((m) => !m.refunded).map((m) => ({ id: m.membership.id }))
      }
    }
  });
  for (const m of memberships) {
    if (!m.paidAt) continue;
    const payment = await prisma.stripePayment.create({
      data: {
        stripePaymentId: `${m.adminComp ? "admin-comp" : "pi"}-${next()}`,
        amount: m.amount ?? (m.adminComp ? 0 : m.membership.price),
        status: StripePaymentStatus.SUCCEEDED,
        membershipId: m.linked === false ? null : m.membership.id,
        createdAt: m.paidAt,
        members: { connect: { id: member.id } }
      }
    });
    if (m.refunded) {
      await prisma.stripeRefund.create({
        data: {
          stripeRefundId: `re_${next()}`,
          amount: payment.amount,
          status: StripeRefundStatus.REFUNDED,
          originalPaymentId: payment.id,
          members: { connect: { id: member.id } }
        }
      });
    }
  }
  return member;
};

/** A member with a current REGULAR membership (YOUTH with `youth`), for booking at member price. */
export const createCurrentMember = async ({ email, youth = false }: { email?: string; youth?: boolean } = {}) => {
  const season = await createSeason();
  return createMemberWith({ email, memberships: [{ membership: youth ? season.youth : season.regular }] });
};

export const createExpiredSeason = () =>
  createSeason({
    name: "Medlemskap 2025",
    startDate: subMonths(new Date(), 14),
    endDate: subMonths(new Date(), 2)
  });

/**
 * Moves a season into the past. Memberships are only sold while they're
 * current, so sign up for "last season" first and end it afterwards.
 */
export const endSeason = async ({ family }: { family: Membership }) => {
  await prisma.membership.updateMany({
    where: { wordpressId: family.wordpressId },
    data: {
      startDate: subMonths(new Date(), 14),
      endDate: subMonths(new Date(), 2)
    }
  });
};

type MemberSignupInput = z.infer<typeof memberSignupSchema>;
type AdminAddMemberInput = z.infer<typeof adminAddMemberSchema>;
type AdditionalMember = NonNullable<
  MemberSignupInput["additionalMembers"]
>[number];

export const familyMember = (
  overrides: Partial<AdditionalMember> = {}
): AdditionalMember => {
  const n = next();
  return {
    firstName: `Barn${n}`,
    lastName: "Svensson",
    email: `barn${n}@test.se`,
    ...overrides
  };
};

export const memberSignupInput = (
  membership: Membership,
  overrides: Partial<MemberSignupInput> = {}
): MemberSignupInput => ({
  firstName: "Anna",
  lastName: "Svensson",
  email: `anna${next()}@test.se`,
  phone: "0701234567",
  acceptedTerms: true,
  membershipId: membership.id,
  membershipType: membership.type,
  additionalMembers:
    membership.type === MembershipType.FAMILY ? [familyMember()] : undefined,
  ...overrides
});

export const adminAddMemberInput = (
  membership: Membership,
  overrides: Partial<AdminAddMemberInput> = {}
): AdminAddMemberInput => ({
  firstName: "Anna",
  lastName: "Svensson",
  email: `anna${next()}@test.se`,
  phone: "0701234567",
  membershipId: membership.id,
  ...overrides
});

export const createEvent = async ({
  id,
  name,
  description = "Avgång från Studenternas",
  departure = addDays(new Date(), 7),
  buses = [{ name: "Buss 1", seats: 50 }],
  prices = {
    defaultPrice: 400,
    memberPrice: 300,
    youthPrice: 200,
    youthMemberPrice: 100
  },
  active = true,
  refundable = true
}: {
  id?: string;
  name?: string;
  description?: string;
  departure?: Date;
  buses?: { id?: string; name: string; seats: number }[];
  prices?: {
    defaultPrice: number;
    memberPrice: number;
    youthPrice: number;
    youthMemberPrice: number;
  };
  active?: boolean;
  refundable?: boolean;
} = {}) => {
  const n = next();
  return prisma.vastraEvent.create({
    data: {
      id: id ?? `event-${n}`,
      name: name ?? `Bortamatch ${n}`,
      description,
      date: departure,
      active,
      refundable,
      ...prices,
      buses: {
        create: buses.map((bus, i) => ({
          id: `event-${n}-bus-${i + 1}`,
          ...bus
        }))
      }
    },
    include: { buses: { orderBy: { name: "asc" } } }
  });
};

type ParticipantInput = z.infer<typeof participantSchema>;

export const participantInput = (
  busId: string,
  overrides: Partial<ParticipantInput> = {}
): ParticipantInput => {
  const n = next();
  return {
    firstName: `Resenär${n}`,
    lastName: "Andersson",
    email: `resenar${n}@test.se`,
    phone: "0709876543",
    consent: true,
    busId,
    youth: false,
    ...overrides
  };
};

/**
 * Inserts a participant directly in the DB, bypassing Stripe. Use it to fill
 * up buses. `payment` controls the mirrored StripePayment status.
 */
export const createParticipant = async ({
  eventId,
  busId,
  payment = "paid"
}: {
  eventId: string;
  busId: string;
  payment?: "paid" | "pending" | "none";
}) => {
  const n = next();
  const participant = await prisma.participant.create({
    data: {
      name: `Passagerare ${n}`,
      email: `passagerare${n}@test.se`,
      phone: "0700000000",
      eventId,
      busId,
      payAmount: 400
    }
  });
  if (payment !== "none") {
    await prisma.stripePayment.create({
      data: {
        stripePaymentId: `pi_seed_${n}`,
        amount: 40000,
        status:
          payment === "paid"
            ? StripePaymentStatus.SUCCEEDED
            : StripePaymentStatus.CREATED,
        participants: { connect: { id: participant.id } }
      }
    });
  }
  return participant;
};

/** Fills `count` seats on a bus with paid passengers. */
export const fillSeats = async (
  eventId: string,
  busId: string,
  count: number
) => {
  for (let i = 0; i < count; i++) {
    await createParticipant({ eventId, busId });
  }
};

/** A site account with a verified email, as signing in with a code creates it. */
export const createUser = async ({
  role = Role.USER,
  email
}: { role?: Role; email?: string } = {}) => {
  const n = next();
  const firstName = "Anna";
  const lastName = `Användare ${n}`;
  const user = await prisma.user.create({
    data: {
      email: email ?? `user${n}@test.se`,
      emailVerified: true,
      name: `${firstName} ${lastName}`,
      firstName,
      lastName,
      phone: "0700000000",
      role
    }
  });
  return { user };
};

/** A stored Sirius match. Defaults to a finished Allsvenskan away match a week ago. */
export const createSiriusMatch = (
  overrides: Partial<SiriusMatchInput> = {}
) => {
  const n = next();
  return prisma.siriusMatch.create({
    data: {
      source: MatchSource.THESPORTSDB,
      externalId: `match-${n}`,
      sport: Sport.FOOTBALL,
      competition: "Allsvenskan",
      competitionType: CompetitionType.LEAGUE,
      season: "2026",
      kickoff: subDays(new Date(), 7),
      homeTeam: "Kalmar",
      awayTeam: "Sirius",
      venue: null,
      siriusHome: false,
      siriusGoals: 2,
      opponentGoals: 1,
      ...overrides
    }
  });
};

/** A game with a reading every 6 hours from `fromDays` before kickoff up to `untilDays` before. */
export const createTicketGame = async (
  opponent: string,
  kickoffIso: string,
  {
    fromDays = 14,
    untilDays = 0.25,
    sold = (daysLeft: number) => Math.round(1000 + (14 - daysLeft) * 100),
    competition = CompetitionType.LEAGUE
  }: {
    fromDays?: number;
    untilDays?: number;
    sold?: (daysLeft: number) => number;
    competition?: CompetitionType | null;
  } = {}
) => {
  const kickoff = new Date(kickoffIso);
  const game = await prisma.fotballGame.create({
    data: {
      date: kickoff,
      homeTeam: "IK Sirius",
      awayTeam: opponent,
      ticketLink: "",
      location: "Studenternas"
    }
  });
  const readings = [];
  for (let d = fromDays; d >= untilDays - 1e-9; d -= 0.25) {
    readings.push({
      fotballGameId: game.id,
      ticketsSold: sold(d),
      createdAt: new Date(kickoff.getTime() - d * DAY_MS)
    });
  }
  await prisma.ticketSalesRecord.createMany({ data: readings });
  if (competition) {
    await createSiriusMatch({
      homeTeam: "IK Sirius",
      awayTeam: opponent,
      siriusHome: true,
      kickoff,
      competition:
        competition === CompetitionType.LEAGUE
          ? "Allsvenskan"
          : "Svenska Cupen",
      competitionType: competition
    });
  }
  return game;
};

/** A browser that has turned notifications on, with real keys so payloads can be encrypted. */
export const createPushDevice = async ({
  userId = null,
  topics = {},
  host = "fcm"
}: {
  userId?: string | null;
  topics?: Partial<PushTopics>;
  host?: "fcm" | "apple";
} = {}) => {
  const n = next();
  const endpoint =
    host === "apple"
      ? `https://web.push.apple.com/device-${n}`
      : `https://fcm.googleapis.com/fcm/send/device-${n}`;
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return prisma.pushDevice.create({
    data: {
      endpoint,
      endpointHash: hashEndpoint(endpoint),
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
      userId,
      ...topics
    }
  });
};

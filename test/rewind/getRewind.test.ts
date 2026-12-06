import { addDays, subHours } from "date-fns";
import { describe, expect, it } from "vitest";
import {
  CompetitionType,
  SiriusTeam,
  type Sport,
  StripePaymentStatus,
  StripeRefundStatus
} from "~/generated/prisma/client";
import { type RewindId } from "~/server/utils/rewind/config";
import { getRewind } from "~/server/utils/user/getRewind";
import { prisma } from "../helpers/db";
import { createEvent, createSiriusMatch, participantInput } from "../helpers/factories";
import { bookAndPay } from "../helpers/flows";
import { publicCaller } from "../helpers/caller";

const FOOTBALL_2026: RewindId = { sport: "FOOTBALL", period: "2026" };
const rewind = (email: string, id: RewindId = FOOTBALL_2026) => getRewind(prisma, email, id);

let n = 0;

/** A past away trip to `opponent`, linked to its match. */
const trip = async ({
  sport = "FOOTBALL",
  opponent = "Degerfors",
  kickoff = new Date("2026-05-10T13:00:00Z"),
  siriusGoals = 2,
  opponentGoals = 1,
  competitionType = CompetitionType.LEAGUE,
  competition = competitionType === CompetitionType.CUP ? "Svenska Cupen" : "Allsvenskan",
  team = SiriusTeam.MEN,
  description = "Avgång från UKK",
  linked = true
}: {
  sport?: Sport;
  opponent?: string;
  kickoff?: Date;
  siriusGoals?: number | null;
  opponentGoals?: number | null;
  competitionType?: CompetitionType;
  competition?: string;
  team?: SiriusTeam;
  description?: string;
  linked?: boolean;
} = {}) => {
  const event = await createEvent({ name: `${opponent} - ${++n} maj`, description, departure: subHours(kickoff, 5) });
  const match = await createSiriusMatch({
    sport,
    competitionType,
    competition,
    team,
    kickoff,
    homeTeam: opponent,
    awayTeam: "Sirius",
    siriusHome: false,
    siriusGoals,
    opponentGoals
  });
  if (linked) {
    await prisma.vastraEvent.update({ where: { id: event.id }, data: { siriusMatchId: match.id, sport } });
  }
  return { event, busId: event.buses[0]!.id, match };
};

/** A paid seat held by `email`, straight in the database. */
const seat = async (
  { event, busId }: { event: { id: string }; busId: string },
  email: string,
  {
    payment = StripePaymentStatus.SUCCEEDED,
    cancelled = false,
    refunded = false,
    createdAt
  }: { payment?: StripePaymentStatus; cancelled?: boolean; refunded?: boolean; createdAt?: Date } = {}
) => {
  const participant = await prisma.participant.create({
    data: {
      name: "Resenär",
      email,
      phone: "0700000000",
      eventId: event.id,
      busId,
      payAmount: 300,
      cancellationDate: cancelled ? new Date() : null,
      ...(createdAt && { createdAt })
    }
  });
  const stripePayment = await prisma.stripePayment.create({
    data: {
      stripePaymentId: `pi_rewind_${++n}`,
      amount: 30000,
      status: payment,
      payerEmail: email,
      participants: { connect: { id: participant.id } }
    }
  });
  if (refunded) {
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: `re_rewind_${n}`,
        amount: 30000,
        status: StripeRefundStatus.REFUNDED,
        participantId: participant.id,
        originalPaymentId: stripePayment.id
      }
    });
  }
  return participant;
};

/** Hands a seat over to `to` at `at`, the way transferBooking does: the seat takes their email. */
const transfer = async (participant: { id: string; name: string; email: string; phone: string }, to: string, at = new Date()) => {
  await prisma.participant.update({ where: { id: participant.id }, data: { name: "Ny resenär", email: to, userEmail: to } });
  await prisma.participantTransfer.create({
    data: {
      participantId: participant.id,
      previousToken: `token_${participant.id}`,
      fromName: participant.name,
      fromEmail: participant.email,
      fromPhone: participant.phone,
      toName: "Ny resenär",
      toEmail: to,
      toPhone: "0701111111",
      createdAt: at
    }
  });
};

describe("which trips count", () => {
  it("counts each trip once, even with several seats on it", async () => {
    const t = await trip();
    await seat(t, "a@x.se");
    await seat(t, "a@x.se");

    expect((await rewind("a@x.se")).trips).toBe(1);
  });

  it("counts a seat stored with another email case", async () => {
    await seat(await trip(), "B@X.se");

    expect((await rewind("b@x.se")).trips).toBe(1);
  });

  it("counts a seat transferred to me and not one I transferred away", async () => {
    const event = await createEvent({ name: "Kalmar - 1 juni", departure: addDays(new Date(), 10) });
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [participantInput(busId, { email: "from@x.se" })]);
    await publicCaller().eventPayment.transferBooking({
      token: participants[0]!.cancellationToken!,
      firstName: "Till",
      lastName: "Någon",
      email: "to@x.se",
      phone: "0701111111",
      consent: true
    });
    const kickoff = new Date("2026-06-01T15:00:00Z");
    const match = await createSiriusMatch({ homeTeam: "Kalmar", kickoff });
    await prisma.vastraEvent.update({
      where: { id: event.id },
      data: { date: subHours(kickoff, 6), siriusMatchId: match.id, sport: "FOOTBALL" }
    });

    expect((await rewind("to@x.se")).trips).toBe(1);
    expect((await rewind("from@x.se")).trips).toBe(0);
  });

  it("leaves out cancelled, refunded, unpaid and payer-only seats", async () => {
    await seat(await trip(), "me@x.se", { cancelled: true });
    await seat(await trip(), "me@x.se", { refunded: true });
    await seat(await trip(), "me@x.se", { payment: StripePaymentStatus.CREATED });
    // A friend's seat I paid for
    const friends = await trip();
    const friend = await seat(friends, "friend@x.se");
    await prisma.stripePayment.updateMany({
      where: { participants: { some: { id: friend.id } } },
      data: { payerEmail: "me@x.se" }
    });

    expect((await rewind("me@x.se")).trips).toBe(0);
  });

  it("leaves out a trip with no match and no sport", async () => {
    await seat(await trip({ linked: false }), "me@x.se");

    expect((await rewind("me@x.se")).trips).toBe(0);
  });

  it("leaves out a trip that hasn't left yet", async () => {
    await seat(await trip({ kickoff: addDays(new Date(), 3) }), "me@x.se");

    expect((await rewind("me@x.se", { sport: "FOOTBALL", period: String(addDays(new Date(), 3).getFullYear()) })).trips).toBe(0);
  });

  it("counts a trip with an admin-set sport and no match, without results", async () => {
    const t = await trip({ linked: false, opponent: "Degerfors" });
    await prisma.vastraEvent.update({ where: { id: t.event.id }, data: { sport: "FOOTBALL", matchLinkedManually: true } });
    await seat(t, "me@x.se");

    const r = await rewind("me@x.se");

    expect(r).toMatchObject({ trips: 1, km: 474, points: 0, record: { won: 0, drawn: 0, lost: 0 } });
  });

  it("puts a bandy trip in the season it was played, not the calendar year", async () => {
    await seat(await trip({ sport: "BANDY", opponent: "Edsbyn", kickoff: new Date("2025-11-20T18:00:00Z") }), "me@x.se");
    await seat(await trip({ sport: "BANDY", opponent: "Vetlanda", kickoff: new Date("2026-02-03T18:00:00Z") }), "me@x.se");
    await seat(await trip({ sport: "BANDY", opponent: "Edsbyn", kickoff: new Date("2026-10-16T17:00:00Z") }), "me@x.se");

    expect((await rewind("me@x.se", { sport: "BANDY", period: "2025-26" })).trips).toBe(2);
    expect((await rewind("me@x.se", { sport: "BANDY", period: "2026-27" })).trips).toBe(1);
    expect((await rewind("me@x.se")).trips).toBe(0);
  });
});

describe("stats", () => {
  it("gives football 3/1/0 points on league games only", async () => {
    await seat(await trip({ siriusGoals: 2, opponentGoals: 0 }), "me@x.se");
    await seat(await trip({ siriusGoals: 1, opponentGoals: 1 }), "me@x.se");
    await seat(await trip({ siriusGoals: 0, opponentGoals: 3 }), "me@x.se");
    await seat(await trip({ siriusGoals: 2, opponentGoals: 1, competitionType: CompetitionType.CUP }), "me@x.se");

    const r = await rewind("me@x.se");

    expect(r.points).toBe(4);
    expect(r.record).toEqual({ won: 2, drawn: 1, lost: 1 });
    expect(r.goals).toEqual({ scored: 5, conceded: 5 });
  });

  it("gives bandy 2/1/0 points on league games only", async () => {
    const kickoff = new Date("2026-01-10T15:00:00Z");
    await seat(await trip({ sport: "BANDY", kickoff, siriusGoals: 5, opponentGoals: 2 }), "me@x.se");
    await seat(await trip({ sport: "BANDY", kickoff, siriusGoals: 3, opponentGoals: 3 }), "me@x.se");
    await seat(await trip({ sport: "BANDY", kickoff, siriusGoals: 6, opponentGoals: 5, competitionType: CompetitionType.PLAYOFF }), "me@x.se");

    const r = await rewind("me@x.se", { sport: "BANDY", period: "2025-26" });

    expect(r.points).toBe(3);
    expect(r.record).toEqual({ won: 2, drawn: 1, lost: 0 });
  });

  it("adds round-trip kilometres and hours at 75 km/h", async () => {
    await seat(await trip({ opponent: "Degerfors" }), "me@x.se");
    await seat(await trip({ opponent: "Degerfors" }), "me@x.se");

    const r = await rewind("me@x.se");

    expect(r.km).toBe(948);
    expect(r.hours).toBe(13);
    expect(r.longestTrip).toEqual({ opponent: "Degerfors", city: "Degerfors", arena: "Stora Valla", km: 474 });
    expect(r.topOpponent).toMatchObject({ opponent: "Degerfors", trips: 2, thisPeriod: 2, since: new Date("2026-05-10T13:00:00Z") });
  });

  it("finds my most frequent destination over earlier seasons too", async () => {
    // One away game a season against each team: Hammarby this year, last year, and an old trip
    // from before trips were linked to matches (its sport is guessed from the month: July is football)
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2026-05-10T13:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2025-08-17T13:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2024-07-07T13:00:00Z"), linked: false }), "me@x.se");
    await seat(await trip({ opponent: "Degerfors", kickoff: new Date("2026-06-14T13:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Degerfors", kickoff: new Date("2025-06-01T13:00:00Z") }), "me@x.se");
    // Not counted: Hammarby in the other sport, and a team I didn't visit this year
    await seat(await trip({ sport: "BANDY", opponent: "Hammarby", kickoff: new Date("2026-01-10T13:00:00Z") }), "me@x.se");
    for (const kickoff of ["2025-04-06", "2025-09-21", "2024-05-05", "2024-10-06"]) {
      await seat(await trip({ opponent: "Kalmar", kickoff: new Date(`${kickoff}T13:00:00Z`) }), "me@x.se");
    }

    expect((await rewind("me@x.se")).topOpponent).toEqual({
      opponent: "Hammarby",
      trips: 3,
      thisPeriod: 1,
      since: subHours(new Date("2024-07-07T13:00:00Z"), 5),
      // The old trip has no match, so no result
      visits: [
        { date: new Date("2025-08-17T13:00:00Z"), siriusGoals: 2, opponentGoals: 1 },
        { date: new Date("2026-05-10T13:00:00Z"), siriusGoals: 2, opponentGoals: 1 }
      ]
    });
  });

  it("has a perfect season when I went to every away league game", async () => {
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2026-05-10T13:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Degerfors", kickoff: new Date("2026-06-14T13:00:00Z") }), "me@x.se");
    // Home games and cup games don't count towards it
    await createSiriusMatch({ kickoff: new Date("2026-07-01T15:00:00Z"), siriusHome: true, homeTeam: "Sirius", awayTeam: "AIK" });
    await createSiriusMatch({ kickoff: new Date("2026-07-08T15:00:00Z"), competition: "Svenska Cupen", competitionType: CompetitionType.CUP });

    expect((await rewind("me@x.se")).perfectSeason).toEqual({ competition: "Allsvenskan", matches: 2, travellers: 1 });
  });

  it("counts everyone who went to every away league game", async () => {
    const hammarby = await trip({ opponent: "Hammarby", kickoff: new Date("2026-05-10T13:00:00Z") });
    const degerfors = await trip({ opponent: "Degerfors", kickoff: new Date("2026-06-14T13:00:00Z") });
    for (const email of ["me@x.se", "Friend@x.se"]) {
      await seat(hammarby, email);
      await seat(degerfors, email);
    }
    await seat(hammarby, "once@x.se");

    expect((await rewind("me@x.se")).perfectSeason).toEqual({ competition: "Allsvenskan", matches: 2, travellers: 2 });
  });

  it("has no perfect season when I missed an away league game", async () => {
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2026-05-10T13:00:00Z") }), "me@x.se");
    await createSiriusMatch({ kickoff: new Date("2026-08-01T15:00:00Z") });

    expect((await rewind("me@x.se")).perfectSeason).toBeNull();
  });

  it("leaves a match the source no longer lists out of the win rate and the perfect season", async () => {
    await seat(await trip({ siriusGoals: 2, opponentGoals: 0 }), "me@x.se");
    // A duplicate the source replaced: Sirius never played it
    const { match } = await trip({ siriusGoals: 0, opponentGoals: 3, kickoff: new Date("2026-06-14T13:00:00Z") });
    await prisma.siriusMatch.update({ where: { id: match.id }, data: { missingFromSourceSince: new Date() } });

    const r = await rewind("me@x.se");

    expect(r.luckyCharm).toEqual({ withYou: 1, overall: 1 });
    expect(r.perfectSeason).toMatchObject({ matches: 1 });
  });

  it("maps where I went: each city once, in the order I first went there", async () => {
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2026-04-12T13:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Degerfors", kickoff: new Date("2026-05-10T13:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Djurgården", kickoff: new Date("2026-06-14T13:00:00Z") }), "me@x.se");
    // Not on the map: an opponent with no known arena
    await seat(await trip({ opponent: "Okänt FK", kickoff: new Date("2026-07-05T13:00:00Z") }), "me@x.se");

    expect((await rewind("me@x.se")).destinations).toEqual([
      { city: "Stockholm", lat: expect.any(Number), lng: expect.any(Number), trips: 2, opponents: ["Hammarby", "Djurgården"] },
      { city: "Degerfors", lat: expect.any(Number), lng: expect.any(Number), trips: 1, opponents: ["Degerfors"] }
    ]);
  });

  it("lists my matches' results with each opponent's abbreviation, one list per competition", async () => {
    await seat(await trip({ opponent: "Malmö FF", kickoff: new Date("2026-06-14T13:00:00Z"), siriusGoals: 1, opponentGoals: 2 }), "me@x.se");
    await seat(
      await trip({ opponent: "Kalmar", kickoff: new Date("2026-03-01T13:00:00Z"), siriusGoals: 3, opponentGoals: 1, competitionType: CompetitionType.CUP }),
      "me@x.se"
    );
    await seat(await trip({ opponent: "Degerfors", kickoff: new Date("2026-04-12T13:00:00Z"), siriusGoals: 4, opponentGoals: 0 }), "me@x.se");
    // Not listed: a match with no result yet
    await seat(await trip({ opponent: "Halmstad", kickoff: new Date("2026-07-05T13:00:00Z"), siriusGoals: null, opponentGoals: null }), "me@x.se");

    expect((await rewind("me@x.se")).results).toEqual([
      {
        team: "MEN",
        competition: "Allsvenskan",
        competitionType: "LEAGUE",
        matches: [
          { opponent: "Degerfors", abbreviation: "DEG", siriusGoals: 4, opponentGoals: 0, result: "won" },
          { opponent: "Malmö FF", abbreviation: "MFF", siriusGoals: 1, opponentGoals: 2, result: "lost" }
        ]
      },
      {
        team: "MEN",
        competition: "Svenska Cupen",
        competitionType: "CUP",
        matches: [{ opponent: "Kalmar", abbreviation: "KFF", siriusGoals: 3, opponentGoals: 1, result: "won" }]
      }
    ]);
  });

  it("keeps the women's team's matches apart, out of the men's points and results", async () => {
    await seat(await trip({ opponent: "Degerfors", siriusGoals: 1, opponentGoals: 1 }), "me@x.se");
    await seat(
      await trip({
        opponent: "Hammarby",
        kickoff: new Date("2026-05-17T11:00:00Z"),
        siriusGoals: 5,
        opponentGoals: 0,
        team: SiriusTeam.WOMEN,
        competition: "Elitettan"
      }),
      "me@x.se"
    );

    const r = await rewind("me@x.se");

    // Still an away trip with Västra Sidan
    expect(r.trips).toBe(2);
    expect(r.points).toBe(1);
    expect(r.record).toEqual({ won: 0, drawn: 1, lost: 0 });
    expect(r.biggestWin).toBeNull();
    expect(r.results.map((group) => [group.team, group.competition, group.matches.length])).toEqual([
      ["MEN", "Allsvenskan", 1],
      ["WOMEN", "Elitettan", 1]
    ]);
  });

  it("leaves the women's team's away games out of the men's win rate and perfect season", async () => {
    await seat(await trip({ siriusGoals: 2, opponentGoals: 0 }), "me@x.se");
    await trip({ siriusGoals: 0, opponentGoals: 1, team: SiriusTeam.WOMEN, competition: "Elitettan" });

    const r = await rewind("me@x.se");

    expect(r.luckyCharm).toEqual({ withYou: 1, overall: 1 });
    expect(r.perfectSeason).toMatchObject({ matches: 1 });
  });

  it("counts a trip with an unknown opponent without kilometres", async () => {
    await seat(await trip({ opponent: "Okänt FK" }), "me@x.se");

    const r = await rewind("me@x.se");

    expect(r).toMatchObject({ trips: 1, km: null, hours: null, tripsMissingDistance: 1, longestTrip: null });
  });

  it("finds the biggest win and the trips per month", async () => {
    await seat(await trip({ opponent: "Kalmar", kickoff: new Date("2026-04-12T13:00:00Z"), siriusGoals: 4, opponentGoals: 0 }), "me@x.se");
    await seat(await trip({ opponent: "Malmö FF", kickoff: new Date("2026-04-26T13:00:00Z"), siriusGoals: 1, opponentGoals: 0 }), "me@x.se");
    await seat(await trip({ opponent: "Halmstad", kickoff: new Date("2026-08-09T13:00:00Z"), siriusGoals: 0, opponentGoals: 0 }), "me@x.se");

    const r = await rewind("me@x.se");

    expect(r.biggestWin).toEqual({ opponent: "Kalmar", siriusGoals: 4, opponentGoals: 0, date: new Date("2026-04-12T13:00:00Z") });
    expect(r.perMonth).toEqual([0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0]);
    expect(r.topOpponent).toBeNull();
  });

  it("compares Sirius' away win rate with me and overall", async () => {
    await seat(await trip({ siriusGoals: 2, opponentGoals: 0 }), "me@x.se");
    // Away games I didn't travel to
    await trip({ siriusGoals: 0, opponentGoals: 1 });
    await trip({ siriusGoals: 0, opponentGoals: 1 });
    await trip({ siriusGoals: 3, opponentGoals: 0 });

    expect((await rewind("me@x.se")).luckyCharm).toEqual({ withYou: 1, overall: 0.5 });
  });

  it("ranks me among this year's travellers", async () => {
    const trips = await Promise.all([trip(), trip(), trip()]);
    for (const t of trips) await seat(t, "me@x.se");
    await seat(trips[0], "two@x.se");
    await seat(trips[1], "two@x.se");
    for (const email of ["c@x.se", "d@x.se", "e@x.se"]) await seat(trips[2], email);

    expect((await rewind("me@x.se")).topPercent).toBe(20);
    expect((await rewind("two@x.se")).topPercent).toBe(40);
    expect((await rewind("c@x.se")).topPercent).toBeNull();
  });

  it("counts the people I travelled with, each once", async () => {
    const [one, two, other] = await Promise.all([trip(), trip(), trip()]);
    await seat(one, "me@x.se");
    await seat(two, "me@x.se");
    await seat(one, "a@x.se");
    await seat(two, "a@x.se");
    await seat(one, "b@x.se");
    await seat(two, "B@x.se");
    // Not counted: someone on a trip I wasn't on, a cancelled seat, and a seat booked under my email
    await seat(other, "c@x.se");
    await seat(one, "d@x.se", { cancelled: true });
    await seat(two, "me@x.se");

    expect((await rewind("me@x.se")).travelledWith).toBe(2);
  });

  it("counts everyone who travelled with Västra Sidan that period", async () => {
    const [one, two] = await Promise.all([trip(), trip()]);
    await seat(one, "me@x.se");
    await seat(one, "a@x.se");
    await seat(two, "a@x.se");
    await seat(two, "b@x.se");
    // Another year, another sport, and a trip nobody held a seat on
    await seat(await trip({ kickoff: new Date("2025-05-10T13:00:00Z") }), "z@x.se");
    await seat(await trip({ sport: "BANDY", kickoff: new Date("2026-02-10T13:00:00Z") }), "y@x.se");
    await trip();

    // Four seats on two trips among three people
    expect((await rewind("me@x.se")).season).toEqual({ travellers: 3, trips: 2, averageTrips: 1.3 });
  });

  it("counts a transferred seat only for whoever got it, among travellers too", async () => {
    const [one, two] = await Promise.all([trip(), trip()]);
    await seat(one, "me@x.se");
    await seat(two, "me@x.se");
    await transfer(await seat(one, "giver@x.se"), "taker@x.se");
    await seat(two, "giver@x.se");

    const mine = await rewind("me@x.se");
    expect(mine.travelledWith).toBe(2);
    expect(mine.season).toEqual({ travellers: 3, trips: 2, averageTrips: 1.3 });
    const giver = await rewind("giver@x.se");
    expect(giver.trips).toBe(1);
    expect(giver.topPercent).toBeNull();
    expect((await rewind("taker@x.se")).trips).toBe(1);
  });

  it("times a transferred seat's booking from when it was handed over", async () => {
    // Departs 2026-05-10 08:00
    const t = await trip({ kickoff: new Date("2026-05-10T13:00:00Z") });
    const given = await seat(t, "giver@x.se", { createdAt: new Date("2026-04-01T08:00:00Z") });
    await transfer(given, "taker@x.se", new Date("2026-05-07T08:00:00Z"));

    expect((await rewind("taker@x.se")).medianDaysBookedAhead).toBe(3);
  });

  it("counts bus and train trips, how early I book, and my first trip this year", async () => {
    const first = await trip({ kickoff: new Date("2024-06-01T13:00:00Z") });
    await seat(first, "me@x.se");
    const bus = await trip({ kickoff: new Date("2026-05-10T13:00:00Z") });
    await seat(bus, "me@x.se", { createdAt: new Date("2026-04-30T08:00:00Z") });
    const train = await trip({ kickoff: new Date("2026-06-10T13:00:00Z"), description: "Vi åker tåg från Uppsala C" });
    await seat(train, "me@x.se", { createdAt: new Date("2026-06-06T08:00:00Z") });

    const r = await rewind("me@x.se");

    expect(r.transport).toEqual({ bus: 1, train: 1 });
    expect(r.medianDaysBookedAhead).toBe(7);
    // 2024's trip is in another rewind
    expect(r.firstTrip).toEqual({ opponent: "Degerfors", date: new Date("2026-05-10T13:00:00Z") });
  });

  it("returns zeros and nulls for a user with no trips", async () => {
    expect(await rewind("nobody@x.se")).toEqual({
      sport: "FOOTBALL",
      period: "2026",
      label: "2026",
      trips: 0,
      km: 0,
      hours: 0,
      tripsMissingDistance: 0,
      points: 0,
      record: { won: 0, drawn: 0, lost: 0 },
      goals: { scored: 0, conceded: 0 },
      biggestWin: null,
      longestTrip: null,
      topOpponent: null,
      perMonth: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      luckyCharm: null,
      topPercent: null,
      travelledWith: 0,
      season: { travellers: 0, trips: 0, averageTrips: 0 },
      transport: { bus: 0, train: 0 },
      medianDaysBookedAhead: null,
      firstTrip: null,
      destinations: [],
      results: [],
      champions: { title: "Svenska mästare", message: expect.any(String), sawItWon: null },
      perfectSeason: null
    });
  });

  it("names the title Sirius won that period", async () => {
    expect((await rewind("nobody@x.se")).champions).toMatchObject({ title: "Svenska mästare" });
  });

  it("knows I saw Sirius win the title at the season's last league game", async () => {
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2026-10-26T15:00:00Z") }), "me@x.se");
    await seat(await trip({ opponent: "Degerfors", kickoff: new Date("2026-11-08T14:00:00Z"), siriusGoals: 3, opponentGoals: 1 }), "me@x.se");
    // Not the last league game: a cup game after it
    await createSiriusMatch({ kickoff: new Date("2026-11-20T15:00:00Z"), competition: "Svenska Cupen", competitionType: CompetitionType.CUP });

    expect((await rewind("me@x.se")).champions).toEqual({
      title: "Svenska mästare",
      message: "Du såg Sirius ta sitt historiska första SM-guld, stort tack för att du valde att göra det genom att ta tåget med Västra Sidan!",
      sawItWon: { opponent: "Degerfors", date: new Date("2026-11-08T14:00:00Z"), siriusGoals: 3, opponentGoals: 1 }
    });
  });

  it("doesn't say I saw the title won when I missed the last league game", async () => {
    await seat(await trip({ opponent: "Hammarby", kickoff: new Date("2026-10-26T15:00:00Z") }), "me@x.se");
    // The last league game, at home
    await createSiriusMatch({ kickoff: new Date("2026-11-08T14:00:00Z"), siriusHome: true, homeTeam: "Sirius", awayTeam: "AIK" });

    expect((await rewind("me@x.se")).champions?.sawItWon).toBeNull();
  });

  it("has no title for a season Sirius didn't win", async () => {
    expect((await rewind("nobody@x.se", { sport: "BANDY", period: "2025-26" })).champions).toBeNull();
  });
});

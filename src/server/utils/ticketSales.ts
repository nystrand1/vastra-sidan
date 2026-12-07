import { captureMessage } from "@sentry/nextjs";
import { subDays, subMilliseconds } from "date-fns";
import { getTimezoneOffset } from "date-fns-tz";
import { Prisma, type PrismaClient } from "~/generated/prisma/client";

const SIRIUS_HOME_URL = "https://www.siriusfotboll.se";
const DEFAULT_MATCHINFO_URL = `${SIRIUS_HOME_URL}/ajax/matchinfo/`;

interface SiriusGame {
  place: string;
  start: number;
  home: { name: string; logo: string; score: string };
  away: { name: string; logo: string; score: string };
  tickets: {
    availible: number; // Sic. Sirius shows this number as "$NUM sålda biljetter"
    link: string;
  };
}

interface MatchInfoResponse {
  next?: SiriusGame | null;
  nextHome?: SiriusGame | null;
}

export type TicketSyncResult =
  | "recorded"
  | "no-widget"
  | "no-nonce"
  | "refused"
  | "no-home-game"
  | "kicked-off";

/**
 * Sirius' homepage widget (`js-siriusdata`) holds the matchinfo endpoint and the nonce it
 * needs. Off-season the widget is gone, so there is nothing to read.
 */
const readWidget = (html: string) => {
  const tag = /<[^>]*\bjs-siriusdata[^>]*>/.exec(html)?.[0];
  if (!tag) return null;
  return {
    nonce: /\bdata-nonce="([^"]*)"/.exec(tag)?.[1],
    endpoint: /\bdata-endpoint="([^"]*)"/.exec(tag)?.[1] ?? DEFAULT_MATCHINFO_URL
  };
};

/**
 * Sirius sends Stockholm wall-clock time written as if it were UTC (their own widget reads
 * it with getUTCHours), so take Stockholm's offset off to get the real instant.
 */
const toKickoff = (start: number) => {
  const wallClock = new Date(start * 1000);
  return subMilliseconds(wallClock, getTimezoneOffset("Europe/Stockholm", wallClock));
};

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/**
 * The game Sirius calls `nextHome`. A home game against the same opponent that hasn't been
 * played yet (or was due within the last day, for a match postponed on the day) is the same
 * fixture, even if Sirius has moved its kickoff since.
 */
const upsertGame = async (prisma: PrismaClient, nextHome: SiriusGame, kickoff: Date) => {
  const fields = {
    date: kickoff,
    homeTeam: nextHome.home.name,
    awayTeam: nextHome.away.name,
    ticketLink: nextHome.tickets.link,
    location: nextHome.place
  };

  const find = () =>
    prisma.fotballGame.findFirst({
      where: {
        homeTeam: fields.homeTeam,
        awayTeam: fields.awayTeam,
        date: { gte: subDays(new Date(), 1) }
      },
      orderBy: { date: "asc" }
    });

  const existing = await find();
  if (existing) {
    const changed =
      existing.date.getTime() !== kickoff.getTime() ||
      existing.ticketLink !== fields.ticketLink ||
      existing.location !== fields.location;
    return changed
      ? prisma.fotballGame.update({ where: { id: existing.id }, data: fields })
      : existing;
  }

  try {
    return await prisma.fotballGame.create({ data: fields });
  } catch (error) {
    // Another run created it a moment ago
    if (isUniqueViolation(error)) {
      const game = await find();
      if (game) return game;
    }
    throw error;
  }
};

/** Reads how many tickets are sold for Sirius' next home game, as siriusfotboll.se shows it. */
export const syncTicketSales = async (prisma: PrismaClient): Promise<TicketSyncResult> => {
  // Plain fetch: this is a third party, so nothing of ours (API keys) goes with it
  const homepage = await fetch(SIRIUS_HOME_URL);
  const widget = readWidget(await homepage.text());

  if (!widget) {
    console.info("Ticket sales: no match widget on siriusfotboll.se (off-season?)");
    return "no-widget";
  }
  if (!widget.nonce) {
    console.error("Ticket sales: match widget has no nonce");
    captureMessage("Ticket sales: siriusfotboll.se match widget has no nonce");
    return "no-nonce";
  }

  const url = new URL(widget.endpoint, SIRIUS_HOME_URL);
  url.searchParams.set("security", widget.nonce);
  const body = await (await fetch(url)).text();

  let matchInfo: MatchInfoResponse;
  try {
    matchInfo = JSON.parse(body) as MatchInfoResponse;
  } catch {
    // A stale or wrong nonce gets a 200 with "no access"
    console.error("Ticket sales: siriusfotboll.se refused matchinfo:", body.slice(0, 100));
    captureMessage("Ticket sales: siriusfotboll.se refused matchinfo");
    return "refused";
  }

  const { nextHome } = matchInfo;
  if (!nextHome) return "no-home-game";

  const kickoff = toKickoff(nextHome.start);
  // Sales after kickoff aren't sales before the match
  if (kickoff.getTime() <= Date.now()) return "kicked-off";

  const game = await upsertGame(prisma, nextHome, kickoff);

  // A row every run, unchanged numbers too, so the graph has no gaps
  await prisma.ticketSalesRecord.create({
    data: { ticketsSold: nextHome.tickets.availible, fotballGameId: game.id }
  });

  return "recorded";
};

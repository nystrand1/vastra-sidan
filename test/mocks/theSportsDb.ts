import { http, HttpResponse } from "msw";
import { server } from "./server";

export const THESPORTSDB_ROUND_URL = "https://www.thesportsdb.com/api/v1/json/:key/eventsround.php";

export interface TsdbEvent {
  idEvent: string;
  dateEvent: string;
  strTime: string | null;
  strHomeTeam: string;
  strAwayTeam: string;
  intHomeScore: string | null;
  intAwayScore: string | null;
  strVenue: string | null;
  strStatus: string | null;
}

let seq = 0;

/** A TheSportsDB event as `eventsround.php` returns it. Defaults to a finished Sirius away match. */
export const tsdbEvent = (overrides: Partial<TsdbEvent> = {}): TsdbEvent => ({
  idEvent: `tsdb-${++seq}`,
  dateEvent: "2026-05-10",
  strTime: "15:00:00",
  strHomeTeam: "Kalmar",
  strAwayTeam: "Sirius",
  intHomeScore: "1",
  intAwayScore: "2",
  strVenue: "Guldfågeln Arena",
  strStatus: "FT",
  ...overrides
});

/** Rounds nobody registered have no events, like a round TheSportsDB doesn't know. */
export const theSportsDbHandlers = [
  http.get(THESPORTSDB_ROUND_URL, () => HttpResponse.json({ events: null }))
];

/** What `eventsround.php?id={leagueId}&r={round}&s={season}` returns in this test. */
export const footballRound = (leagueId: string, season: string, round: number, events: TsdbEvent[]) =>
  server.use(
    http.get(THESPORTSDB_ROUND_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      if (params.get("id") !== leagueId || params.get("s") !== season || params.get("r") !== String(round)) {
        return undefined;
      }
      return HttpResponse.json({ events });
    })
  );

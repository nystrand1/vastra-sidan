import { readFileSync } from "node:fs";
import { http, HttpResponse } from "msw";
import { server } from "./server";

export const PROFIXIO_TEAM_URL = "https://www.profixio.com/app/:league/teams/:teamId";

/** A saved test fixture from `test/fixtures`. */
export const readFixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

/** Team pages nobody registered don't exist. */
export const profixioHandlers = [
  http.get(PROFIXIO_TEAM_URL, () => new HttpResponse("Not found", { status: 404 }))
];

/** What Profixio's classic team page `/app/leagueid{leagueId}/teams/{teamId}` shows in this test. */
export const profixioTeamPage = (leagueId: string, teamId: string, html: string) =>
  server.use(
    http.get(PROFIXIO_TEAM_URL, ({ params }) => {
      if (params.league !== `leagueid${leagueId}` || params.teamId !== teamId) return undefined;
      return HttpResponse.text(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    })
  );

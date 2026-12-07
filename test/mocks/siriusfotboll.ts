import { http, HttpResponse } from "msw";

export const SIRIUS_HOME_URL = "https://www.siriusfotboll.se/";
export const SIRIUS_MATCHINFO_URL = "https://www.siriusfotboll.se/ajax/matchinfo/";
const NONCE = "7af6512844";

export interface SiriusGameJson {
  place: string;
  start: number;
  home: { name: string; logo: string; score: string };
  away: { name: string; logo: string; score: string };
  tickets: { availible: number; link: string };
}

/**
 * A kickoff as Sirius sends it: Stockholm wall-clock time written as if it were UTC,
 * in seconds. `stockholmKickoff("2027-04-12T15:00")` is 15:00 in Uppsala.
 */
export const stockholmKickoff = (wallClock: string) => Date.parse(`${wallClock}:00Z`) / 1000;

export const siriusGame = (overrides: Partial<SiriusGameJson> = {}): SiriusGameJson => ({
  place: "Studenternas IP",
  start: stockholmKickoff("2027-04-12T15:00"),
  home: { name: "IK Sirius", logo: "", score: "" },
  away: { name: "AIK", logo: "", score: "" },
  tickets: { availible: 1200, link: "https://siriusfotboll.ebiljett.nu/" },
  ...overrides
});

/** The homepage in season: the match widget carries the endpoint and its nonce. */
export const homepageWithWidget = `<!DOCTYPE html><html><body>
<section data-ww="8009" class="u-background-beta js-siriusdata-custom" data-endpoint="${SIRIUS_MATCHINFO_URL}" data-nonce="${NONCE}" data-ww="8009">
<span class="js-siriusdata-special-tickets"> $NUM sålda biljetter </span>
</section></body></html>`;

/** The homepage off-season: no match widget at all. */
export const homepageWithoutWidget = "<!DOCTYPE html><html><body><p>Uppsala är blåsvart</p></body></html>";

export interface MatchInfoRequest {
  security: string | null;
  authorization: string | null;
}

/** Serves the homepage and matchinfo, and records what the matchinfo request carried. */
export const siriusHandlers = ({
  homepage = homepageWithWidget,
  matchinfo
}: {
  homepage?: string;
  matchinfo: { next?: SiriusGameJson | null; nextHome?: SiriusGameJson | null } | string;
}) => {
  const requests: MatchInfoRequest[] = [];
  const handlers = [
    http.get(SIRIUS_HOME_URL, () => HttpResponse.html(homepage)),
    http.get(SIRIUS_MATCHINFO_URL, ({ request }) => {
      const security = new URL(request.url).searchParams.get("security");
      requests.push({ security, authorization: request.headers.get("authorization") });
      // Sirius answers a bad nonce with 200 and plain text
      if (typeof matchinfo === "string" || security !== NONCE) {
        return HttpResponse.text(typeof matchinfo === "string" ? matchinfo : "no access");
      }
      return HttpResponse.json(matchinfo);
    })
  ];
  return { handlers, requests };
};

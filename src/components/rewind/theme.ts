import { Sport } from "~/generated/prisma/browser";

export interface RewindTheme {
  /** URL segment: /aret-som-gatt/fotboll/2026 */
  slug: string;
  sportName: string;
  /** Tailwind classes for the card background */
  background: string;
  accent: string;
  /** Hex colour for charts and the share image */
  accentHex: string;
  /** The background gradient's colours, for the share image (which can't use Tailwind) */
  gradientHex: [string, string, string];
  /** The intro reads "<yours> <period> med Västra Sidan": "Ditt 2026", "Din säsong 2025/26" */
  yours: string;
  /** "This period" in copy: "i år", "den här säsongen" */
  thisPeriod: string;
  /** Months in season order, as indexes into a Jan..Dec array */
  monthOrder: number[];
}

export const REWIND_THEMES: Record<Sport, RewindTheme> = {
  [Sport.FOOTBALL]: {
    slug: "fotboll",
    sportName: "Fotboll",
    background: "bg-gradient-to-br from-blue-950 via-blue-800 to-slate-950",
    accent: "text-sky-300",
    accentHex: "#7dd3fc",
    gradientHex: ["#172554", "#1e40af", "#020617"],
    yours: "Ditt",
    thisPeriod: "i år",
    monthOrder: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  },
  [Sport.BANDY]: {
    slug: "bandy",
    sportName: "Bandy",
    background: "bg-gradient-to-br from-slate-950 via-cyan-900 to-sky-950",
    accent: "text-cyan-200",
    accentHex: "#a5f3fc",
    gradientHex: ["#020617", "#164e63", "#082f49"],
    yours: "Din säsong",
    thisPeriod: "den här säsongen",
    monthOrder: [7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6]
  }
};

export const sportFromSlug = (slug: string): Sport | null =>
  (Object.entries(REWIND_THEMES).find(([, t]) => t.slug === slug)?.[0] as Sport | undefined) ?? null;

export const MONTH_NAMES = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

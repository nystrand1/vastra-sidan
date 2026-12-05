import { type inferRouterOutputs } from "@trpc/server";
import Link from "next/link";
import { type ReactNode } from "react";
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis } from "recharts";
import { type AppRouter } from "~/server/api/root";
import { REWIND_DISTANCE_FROM, REWIND_KM_PER_HOUR } from "~/utils/rewindAssumptions";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { formatNumber, hoursComparison, kmComparison, percent, plural } from "./copy";
import { MONTH_NAMES, type RewindTheme } from "./theme";

export type RewindData = inferRouterOutputs<AppRouter>["user"]["getRewind"];

export interface RewindCard {
  key: string;
  content: ReactNode;
  /** Small print at the bottom of the card, e.g. what an estimate assumes */
  footnote?: ReactNode;
}

/** The card's headline figure. `long` is for names (cities, opponents) that would overflow at full size. */
const Big = ({
  children,
  theme,
  long = false,
  accent = theme.accent
}: {
  children: ReactNode;
  theme: RewindTheme;
  long?: boolean;
  /** Text colour class, the theme's by default */
  accent?: string;
}) => (
  <p
    className={`font-black tracking-tight [overflow-wrap:anywhere] ${
      long ? "text-4xl md:text-6xl" : "text-6xl md:text-8xl"
    } ${accent}`}
  >
    {children}
  </p>
);

// Wider than a phone card at full size: "Hammarby" already is
const isLong = (text: string) => text.length > 6;

/** A title is gold, whatever the sport's colours (the share image uses the same #facc15) */
export const CHAMPIONS_GOLD = "text-yellow-400";

const Lead = ({ children }: { children: ReactNode }) => <p className="text-xl font-semibold md:text-2xl">{children}</p>;

const Note = ({ children }: { children: ReactNode }) => <p className="text-base text-white/80 md:text-lg">{children}</p>;

const MonthChart = ({ rewind, theme }: { rewind: RewindData; theme: RewindTheme }) => {
  const data = theme.monthOrder.map((i) => ({ month: MONTH_NAMES[i]!, trips: rewind.perMonth[i]! }));
  return (
    <div className="h-48 w-full max-w-md">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 20, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="month" stroke="#ffffffaa" tickLine={false} axisLine={false} fontSize={12} interval={0} />
          <Bar dataKey="trips" fill={theme.accentHex} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList
              dataKey="trips"
              position="top"
              fill="#ffffff"
              fontSize={12}
              formatter={(value: unknown) => (typeof value === "number" && value > 0 ? String(value) : "")}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

/**
 * One card per stat, in story order. A stat with nothing to show is skipped; a user with no trips
 * gets a single card pointing to the away trips page. `summary` is the last card's content.
 */
export const rewindCards = (rewind: RewindData, theme: RewindTheme, summary: ReactNode): RewindCard[] => {
  const champions: RewindCard | null = rewind.champions
    ? {
        key: "champions",
        content: (
          <>
            <Lead>Sirius vann {rewind.champions.competition}!</Lead>
            <Big theme={theme} long accent={CHAMPIONS_GOLD}>
              {rewind.champions.title} {rewind.label}
            </Big>
            <Note>
              {rewind.points > 0
                ? `Du var med och såg ${formatNumber(rewind.points)} av guldlagets ${plural(rewind.champions.seasonPoints, "poäng", "poäng")}.`
                : "Tack för att du stöttade guldlaget!"}
            </Note>
          </>
        )
      }
    : null;

  if (rewind.trips === 0) {
    return [
      ...(champions ? [champions] : []),
      {
        key: "empty",
        content: (
          <>
            <Lead>{rewind.label}</Lead>
            <Big theme={theme}>0 resor</Big>
            <Note>Du följde inte med Västra Sidan på någon bortaresa den här gången. Nästa gång kanske?</Note>
            <Link href="/bortaresor" className="rounded-md bg-white px-4 py-2 font-semibold text-black">
              Se kommande bortaresor
            </Link>
          </>
        )
      }
    ];
  }

  const cards: (RewindCard | null)[] = [
    {
      key: "intro",
      content: (
        <>
          <Note>Året som gått · {theme.sportName}</Note>
          <Big theme={theme} long={isLong(rewind.label)}>
            {rewind.label}
          </Big>
          <Lead>{theme.intro}</Lead>
          <Note>Svep för att se ditt år →</Note>
        </>
      )
    },
    {
      key: "trips",
      content: (
        <>
          <Lead>Du följde med på</Lead>
          {/* "bortaresor" alone is wider than a phone card at full size */}
          <Big theme={theme} long>
            {plural(rewind.trips, "bortaresa", "bortaresor")}
          </Big>
          <Note>med Västra Sidan.</Note>
        </>
      )
    },
    rewind.perfectSeason
      ? {
          key: "perfect-season",
          content: (
            <>
              <Lead>Perfekt säsong!</Lead>
              <Big theme={theme} accent={CHAMPIONS_GOLD}>
                {rewind.perfectSeason.matches} av {rewind.perfectSeason.matches}
              </Big>
              <Note>
                Du var med på varje bortamatch i {rewind.perfectSeason.competition} {theme.thisPeriod}. Det är få förunnat.
              </Note>
            </>
          )
        }
      : null,
    rewind.km
      ? {
          key: "km",
          content: (
            <>
              <Lead>Tillsammans blev det</Lead>
              <Big theme={theme}>{formatNumber(rewind.km)} km</Big>
              {kmComparison(rewind.km) && <Note>Det är {kmComparison(rewind.km)}.</Note>}
            </>
          ),
          footnote: (
            <>
              Uppskattat vägavstånd tur och retur från {REWIND_DISTANCE_FROM} till arenan.
              {rewind.tripsMissingDistance > 0 &&
                ` ${plural(rewind.tripsMissingDistance, "resa", "resor")} saknar avstånd och räknas inte.`}
            </>
          )
        }
      : null,
    rewind.hours
      ? {
          key: "hours",
          content: (
            <>
              <Lead>På vägen satt du i ungefär</Lead>
              <Big theme={theme}>{plural(rewind.hours, "timme", "timmar")}</Big>
              {hoursComparison(rewind.hours) && <Note>{hoursComparison(rewind.hours)}</Note>}
            </>
          ),
          footnote: `Baserat på en snitthastighet på ${REWIND_KM_PER_HOUR} km/h, utan pauser.`
        }
      : null,
    rewind.record.won + rewind.record.drawn + rewind.record.lost > 0
      ? {
          key: "points",
          content: (
            <>
              <Lead>Du såg Sirius ta</Lead>
              <Big theme={theme}>{plural(rewind.points, "poäng", "poäng")}</Big>
              <Note>
                {rewind.record.won} vinster, {rewind.record.drawn} oavgjorda, {rewind.record.lost} förluster.
                Målskillnad {rewind.goals.scored}–{rewind.goals.conceded}.
              </Note>
            </>
          )
        }
      : null,
    rewind.biggestWin
      ? {
          key: "biggest-win",
          content: (
            <>
              <Lead>Årets bästa resa</Lead>
              <Big theme={theme}>
                {rewind.biggestWin.siriusGoals}–{rewind.biggestWin.opponentGoals}
              </Big>
              <Note>
                Mot {rewind.biggestWin.opponent}, {formatSwedishTime(rewind.biggestWin.date, "d MMMM")}.
              </Note>
            </>
          )
        }
      : null,
    rewind.longestTrip
      ? {
          key: "longest",
          content: (
            <>
              <Lead>Längsta resan gick till</Lead>
              <Big theme={theme} long={isLong(rewind.longestTrip.city)}>
                {rewind.longestTrip.city}
              </Big>
              <Note>
                {formatNumber(rewind.longestTrip.km)} km tur och retur, mot {rewind.longestTrip.opponent}.
              </Note>
            </>
          )
        }
      : null,
    rewind.topOpponent
      ? {
          key: "top-opponent",
          content: (
            <>
              <Lead>Ditt vanligaste resmål</Lead>
              <Big theme={theme} long={isLong(rewind.topOpponent.opponent)}>
                {rewind.topOpponent.opponent}
              </Big>
              <Note>
                {rewind.topOpponent.thisPeriod === rewind.topOpponent.trips
                  ? `${plural(rewind.topOpponent.trips, "gång", "gånger")} ${theme.thisPeriod}.`
                  : `${plural(rewind.topOpponent.trips, "gång", "gånger")} sedan ${formatSwedishTime(rewind.topOpponent.since, "yyyy")}, varav ${formatNumber(rewind.topOpponent.thisPeriod)} ${theme.thisPeriod}.`}
              </Note>
            </>
          )
        }
      : null,
    rewind.trips >= 2
      ? {
          key: "months",
          content: (
            <>
              <Lead>Dina resor månad för månad</Lead>
              <MonthChart rewind={rewind} theme={theme} />
            </>
          )
        }
      : null,
    rewind.luckyCharm
      ? {
          key: "lucky-charm",
          content: (
            <>
              <Lead>{rewind.luckyCharm.withYou > rewind.luckyCharm.overall ? "Du är en lyckoamulett!" : "Med dig på läktaren"}</Lead>
              <Big theme={theme}>{percent(rewind.luckyCharm.withYou)}</Big>
              <Note>
                av bortamatcherna du var på vann Sirius. På alla bortamatcher: {percent(rewind.luckyCharm.overall)}.
              </Note>
            </>
          )
        }
      : null,
    rewind.topPercent
      ? {
          key: "top-percent",
          content: (
            <>
              <Lead>Du är en av de</Lead>
              <Big theme={theme}>topp {rewind.topPercent} %</Big>
              <Note>mest resande med Västra Sidan.</Note>
            </>
          )
        }
      : null,
    rewind.transport.train > 0
      ? {
          key: "transport",
          content: (
            <>
              <Lead>Buss eller tåg?</Lead>
              <Big theme={theme}>
                {rewind.transport.bus} + {rewind.transport.train}
              </Big>
              <Note>
                {plural(rewind.transport.bus, "resa", "resor")} med buss och {plural(rewind.transport.train, "resa", "resor")} med tåg.
              </Note>
            </>
          )
        }
      : null,
    rewind.medianDaysBookedAhead !== null
      ? {
          key: "booking",
          content: (
            <>
              <Lead>Du bokar oftast</Lead>
              <Big theme={theme}>{plural(rewind.medianDaysBookedAhead, "dag", "dagar")}</Big>
              <Note>{rewind.medianDaysBookedAhead >= 7 ? "innan avgång. Ute i god tid!" : "innan avgång. Sista minuten-resenär!"}</Note>
            </>
          )
        }
      : null,
    rewind.firstTrip
      ? {
          key: "first-trip",
          content: (
            <>
              <Lead>Din första resa med oss</Lead>
              <Big theme={theme}>{formatSwedishTime(rewind.firstTrip.date, "yyyy")}</Big>
              <Note>{rewind.firstTrip.eventName}</Note>
            </>
          )
        }
      : null,
    champions,
    { key: "summary", content: summary }
  ];
  return cards.filter((card): card is RewindCard => card !== null);
};

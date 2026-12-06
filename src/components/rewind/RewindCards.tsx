import { type inferRouterOutputs } from "@trpc/server";
import {
  Bus,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Clock,
  Clover,
  Crown,
  Flag,
  MapPin,
  Medal,
  Repeat,
  Route,
  Star,
  Ticket as TicketIcon,
  TrainFront,
  Trophy,
  Users
} from "lucide-react";
import Link from "next/link";
import { type ReactNode } from "react";
import { type AppRouter } from "~/server/api/root";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { REWIND_DISTANCE_FROM, REWIND_KM_PER_HOUR } from "~/utils/rewindAssumptions";
import { formatNumber, hoursComparison, kmComparison, percent, plural } from "./copy";
import styles from "./rewind.module.css";
import { CountUp, MonthBars, Results, RewindMap } from "./RewindVisuals";
import { BLUE, Big, BigWith, GOLD, Lead, Note, RED, type RewindCard } from "./Ticket";
import { type RewindTheme } from "./theme";

export type RewindData = inferRouterOutputs<AppRouter>["user"]["getRewind"];
export { type RewindCard } from "./Ticket";

// Wider than the ticket at full size: "Hammarby" already is
const nameSize = (text: string) => (text.length > 12 ? 40 : text.length > 7 ? 52 : 64);

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The "LEGEND!" stamp sits under the perfect season's text, where the card leaves room */
const BELOW_TEXT = { top: 332, left: 96 };

/**
 * One ticket per stat, in story order. A stat with nothing to show is skipped; a user with no trips
 * gets a single ticket pointing to the away trips page. `share` goes under the last ticket.
 */
export const rewindCards = (
  rewind: RewindData,
  theme: RewindTheme,
  { traveller, share }: { traveller?: string; share: ReactNode }
): RewindCard[] => {
  if (rewind.trips === 0) {
    return [
      {
        key: "empty",
        kicker: `Året som gått · ${theme.sportName}`,
        icon: CalendarDays,
        content: (
          <>
            <Lead>{rewind.label}</Lead>
            <Big size={96}>0 resor</Big>
            <Note>Du följde inte med Västra Sidan på någon bortaresa den här gången. Nästa gång kanske?</Note>
          </>
        ),
        action: (
          <Link href="/bortaresor" className="block rounded-xl bg-yellow-400 px-5 py-3.5 text-center font-extrabold text-zinc-900">
            Se kommande bortaresor
          </Link>
        )
      }
    ];
  }

  const period = rewind.period.replace("-", "/");
  const games = rewind.record.won + rewind.record.drawn + rewind.record.lost;
  const best = rewind.trips >= 2 ? theme.monthOrder.reduce((a, b) => (rewind.perMonth[b]! > rewind.perMonth[a]! ? b : a)) : null;
  const champions = rewind.champions?.sawItWon ? { ...rewind.champions, sawItWon: rewind.champions.sawItWon } : null;

  const cards: (RewindCard | null)[] = [
    {
      key: "intro",
      kicker: `Året som gått · ${theme.sportName}`,
      icon: CalendarDays,
      content: (
        <>
          <Lead>{theme.yours}</Lead>
          {/* "2025-26" reads 2025/26 */}
          <Big size={period.length > 4 ? 64 : 120}>{period}</Big>
          <Lead>med Västra Sidan</Lead>
        </>
      ),
      stub: [{ label: "Säsong", value: period }, ...(traveller ? [{ label: "Resenär", value: traveller }] : [])]
    },
    {
      key: "trips",
      kicker: "Bortaresor",
      icon: Bus,
      content: (
        <>
          <Lead>Du följde med på</Lead>
          <BigWith value={<CountUp value={rewind.trips} />} unit={rewind.trips === 1 ? "bortaresa" : "bortaresor"} />
          {rewind.destinations.length > 0 && <RewindMap destinations={rewind.destinations} />}
        </>
      ),
      stub: [
        { label: "Städer", value: formatNumber(rewind.destinations.length) },
        ...(rewind.longestTrip ? [{ label: "Längsta resa", value: rewind.longestTrip.opponent }] : []),
        ...(rewind.transport.train > 0
          ? [
              { label: "Buss", value: formatNumber(rewind.transport.bus) },
              { label: "Tåg", value: formatNumber(rewind.transport.train) }
            ]
          : [])
      ]
    },
    rewind.perfectSeason
      ? {
          key: "perfect-season",
          kicker: "Perfekt säsong",
          icon: Crown,
          content: (
            <>
              <Lead>Perfekt säsong!</Lead>
              <Big size={104} color="#18181b">
                {rewind.perfectSeason.matches}/{rewind.perfectSeason.matches}
              </Big>
              <Note>
                Du var med på varje bortamatch i {rewind.perfectSeason.competition} {theme.thisPeriod}.
              </Note>
            </>
          ),
          stub: [
            { label: "Klarade det", value: plural(rewind.perfectSeason.travellers, "person", "personer") },
            { label: "Bortamatcher", value: `${rewind.perfectSeason.matches} av ${rewind.perfectSeason.matches}` }
          ],
          stamp: { text: "Legend!", color: RED, style: BELOW_TEXT }
        }
      : null,
    rewind.km
      ? {
          key: "km",
          kicker: "Kilometer",
          icon: Route,
          content: (
            <>
              <Lead>Tillsammans blev det</Lead>
              <Big size={rewind.km >= 10000 ? 96 : 120}>
                <CountUp value={rewind.km} />
              </Big>
              <Big size={46} color="#18181b">
                km
              </Big>
              {kmComparison(rewind.km) && <Note>Det är {kmComparison(rewind.km)}.</Note>}
            </>
          ),
          footnote: <>Uppskattat vägavstånd tur och retur från {REWIND_DISTANCE_FROM} till arenan.</>,
          stub: [
            { label: "Från", value: "UKK" },
            ...(rewind.longestTrip ? [{ label: "Längst", value: rewind.longestTrip.city }] : []),
            { label: "Snitt", value: `${REWIND_KM_PER_HOUR} km/h` }
          ]
        }
      : null,
    rewind.hours
      ? {
          key: "hours",
          kicker: "Timmar på vägen",
          icon: Clock,
          content: (
            <>
              <Lead>På vägen satt du i ungefär</Lead>
              <BigWith value={<CountUp value={rewind.hours} />} unit={rewind.hours === 1 ? "timme" : "timmar"} />
              {hoursComparison(rewind.hours) && <Note>{hoursComparison(rewind.hours)}</Note>}
            </>
          ),
          footnote: `Baserat på en snitthastighet på ${REWIND_KM_PER_HOUR} km/h, utan pauser.`,
          stub: [
            { label: "Per resa", value: `${formatNumber(Math.round(rewind.hours / rewind.trips))} h` },
            { label: "Snitt", value: `${REWIND_KM_PER_HOUR} km/h` }
          ]
        }
      : null,
    games > 0
      ? {
          key: "points",
          kicker: "Poäng",
          icon: Trophy,
          content: (
            <>
              <Lead>Du såg blåsvart ta</Lead>
              <BigWith value={<CountUp value={rewind.points} />} unit="poäng" />
              <Results results={rewind.results} />
            </>
          ),
          stub: [
            { label: "Vinst", value: rewind.record.won },
            { label: "Oavgj.", value: rewind.record.drawn },
            { label: "Förlust", value: rewind.record.lost },
            { label: "Mål", value: `${rewind.goals.scored}–${rewind.goals.conceded}` }
          ]
        }
      : null,
    rewind.biggestWin
      ? {
          key: "biggest-win",
          kicker: "Årets bästa resa",
          icon: Star,
          content: (
            <>
              <Lead>Årets bästa resa</Lead>
              <Big size={120}>
                {rewind.biggestWin.siriusGoals}–{rewind.biggestWin.opponentGoals}
              </Big>
              <Note>
                Mot {rewind.biggestWin.opponent}, {formatSwedishTime(rewind.biggestWin.date, "d MMMM")}.
              </Note>
            </>
          ),
          stub: [
            { label: "Motståndare", value: rewind.biggestWin.opponent },
            { label: "Datum", value: formatSwedishTime(rewind.biggestWin.date, "d MMMM") }
          ]
        }
      : null,
    rewind.longestTrip
      ? {
          key: "longest",
          kicker: "Längsta resan",
          icon: MapPin,
          content: (
            <>
              <Lead>Längsta resan gick till</Lead>
              <Big size={nameSize(rewind.longestTrip.opponent)}>{rewind.longestTrip.opponent}</Big>
              <Note>{formatNumber(rewind.longestTrip.km)} km tur och retur.</Note>
            </>
          ),
          stub: [
            { label: "Stad", value: rewind.longestTrip.city },
            { label: "Tur och retur", value: `${formatNumber(rewind.longestTrip.km)} km` }
          ]
        }
      : null,
    rewind.topOpponent
      ? {
          key: "top-opponent",
          kicker: "Vanligaste resmål",
          icon: Repeat,
          content: (
            <>
              <Lead>Ditt vanligaste resmål</Lead>
              <Big size={nameSize(rewind.topOpponent.opponent)}>{rewind.topOpponent.opponent}</Big>
              <Note>
                {rewind.topOpponent.thisPeriod === rewind.topOpponent.trips
                  ? `${plural(rewind.topOpponent.trips, "gång", "gånger")} ${theme.thisPeriod}.`
                  : `${plural(rewind.topOpponent.trips, "gång", "gånger")} sedan ${formatSwedishTime(rewind.topOpponent.since, "yyyy")}, varav ${formatNumber(rewind.topOpponent.thisPeriod)} ${theme.thisPeriod}.`}
              </Note>
            </>
          ),
          stub: [
            { label: "Gånger", value: rewind.topOpponent.trips },
            { label: capitalise(theme.thisPeriod), value: rewind.topOpponent.thisPeriod },
            { label: "Sedan", value: formatSwedishTime(rewind.topOpponent.since, "yyyy") }
          ]
        }
      : null,
    best !== null
      ? {
          key: "months",
          kicker: "Månad för månad",
          icon: ChartColumn,
          content: (
            <>
              <Lead>Dina resor månad för månad</Lead>
              <MonthBars perMonth={rewind.perMonth} monthOrder={theme.monthOrder} />
            </>
          ),
          stub: [
            { label: "Bästa månad", value: capitalise(MONTHS[best]!) },
            ...(rewind.firstTrip ? [{ label: "Första resa", value: formatSwedishTime(rewind.firstTrip.date, "d MMMM") }] : [])
          ]
        }
      : null,
    rewind.luckyCharm
      ? {
          key: "lucky-charm",
          kicker: "Lyckoamulett",
          icon: Clover,
          content: (
            <>
              <Lead>{rewind.luckyCharm.withYou > rewind.luckyCharm.overall ? "Du är en lyckoamulett!" : "Med dig på läktaren"}</Lead>
              <Big size={96}>{percent(rewind.luckyCharm.withYou)}</Big>
              <Note>av bortamatcherna du var på vann Sirius.</Note>
            </>
          ),
          stub: [
            { label: "Med dig", value: percent(rewind.luckyCharm.withYou) },
            { label: "Alla bortamatcher", value: percent(rewind.luckyCharm.overall) }
          ]
        }
      : null,
    {
      key: "season",
      kicker: "Resenärer",
      icon: Users,
      content: (
        <>
          <BigWith
            value={<CountUp value={rewind.season.travellers} after={200} />}
            unit={rewind.season.travellers === 1 ? "person" : "personer"}
            size={56}
          />
          <Lead>åkte med Västra Sidan {theme.thisPeriod}.</Lead>
          {rewind.travelledWith > 0 && (
            <Note>
              Du har åkt tillsammans med <span className="font-bold text-blue-700">{formatNumber(rewind.travelledWith)}</span> av dem.
            </Note>
          )}
        </>
      ),
      stub: [
        { label: "Bortaresor", value: formatNumber(rewind.season.trips) },
        { label: "Med dig", value: formatNumber(rewind.travelledWith) }
      ]
    },
    rewind.topPercent
      ? {
          key: "top-percent",
          kicker: "Topplista",
          icon: Medal,
          content: (
            <>
              <Lead>Du är en av de</Lead>
              <Big size={60}>
                <span className="whitespace-nowrap">topp {rewind.topPercent} %</span>
              </Big>
              <Note>mest resande med Västra Sidan.</Note>
            </>
          ),
          stub: [
            { label: "Dina resor", value: formatNumber(rewind.trips) },
            { label: "Resenärer", value: formatNumber(rewind.season.travellers) }
          ]
        }
      : null,
    rewind.transport.train > 0
      ? {
          key: "transport",
          kicker: "Buss eller tåg?",
          icon: TrainFront,
          content: (
            <>
              <Lead>Buss eller tåg?</Lead>
              <Big size={96}>
                {rewind.transport.bus} + {rewind.transport.train}
              </Big>
              <Note>
                {plural(rewind.transport.bus, "resa", "resor")} med buss och {plural(rewind.transport.train, "resa", "resor")} med tåg.
              </Note>
            </>
          ),
          stub: [
            { label: "Buss", value: rewind.transport.bus },
            { label: "Tåg", value: rewind.transport.train }
          ]
        }
      : null,
    rewind.medianDaysBookedAhead !== null
      ? {
          key: "booking",
          kicker: "Framförhållning",
          icon: CalendarClock,
          content: (
            <>
              <Lead>Du bokar oftast</Lead>
              <BigWith
                value={rewind.medianDaysBookedAhead}
                unit={rewind.medianDaysBookedAhead === 1 ? "dag" : "dagar"}
                size={72}
              />
              <Note>{rewind.medianDaysBookedAhead >= 7 ? "innan avgång. Ute i god tid!" : "innan avgång. Sista minuten-resenär!"}</Note>
            </>
          ),
          stub: [{ label: "Bokade resor", value: formatNumber(rewind.trips) }]
        }
      : null,
    // With two trips or more the month card's stub says when the first was
    best === null && rewind.firstTrip
      ? {
          key: "first-trip",
          kicker: "Första resan",
          icon: Flag,
          content: (
            <>
              <Lead>Din första resa med oss {theme.thisPeriod}</Lead>
              <Big size={nameSize(rewind.firstTrip.opponent)}>{rewind.firstTrip.opponent}</Big>
              <Note>{formatSwedishTime(rewind.firstTrip.date, "d MMMM")}.</Note>
            </>
          ),
          stub: [{ label: "Datum", value: formatSwedishTime(rewind.firstTrip.date, "d MMMM") }]
        }
      : null,
    champions
      ? {
          key: "champions",
          kicker: champions.title,
          icon: Trophy,
          content: (
            <>
              <Lead>Du var där!</Lead>
              <Big size={nameSize(champions.title)} color={GOLD}>
                {champions.title}
              </Big>
              <Note>{champions.message}</Note>
            </>
          ),
          stub: [
            { label: "Match", value: champions.sawItWon.opponent },
            ...(champions.sawItWon.siriusGoals !== null && champions.sawItWon.opponentGoals !== null
              ? [{ label: "Resultat", value: `${champions.sawItWon.siriusGoals}–${champions.sawItWon.opponentGoals}` }]
              : []),
            { label: "Datum", value: formatSwedishTime(champions.sawItWon.date, "d MMM") }
          ]
        }
      : null,
    {
      key: "summary",
      kicker: `${rewind.label} i korthet`,
      icon: TicketIcon,
      content: (
        <>
          <Lead>{rewind.label} i korthet</Lead>
          <div className="grid grid-cols-2 gap-x-3 gap-y-[18px]">
            <SummaryFigure value={formatNumber(rewind.trips)} label={rewind.trips === 1 ? "bortaresa" : "bortaresor"} />
            {rewind.km !== null && <SummaryFigure value={formatNumber(rewind.km)} label="km" />}
            {rewind.hours !== null && <SummaryFigure value={formatNumber(rewind.hours)} label="timmar på vägen" />}
            <SummaryFigure value={formatNumber(rewind.points)} label="poäng till blåsvart" />
          </div>
          <Note>Tack för att du reste med Västra Sidan!</Note>
        </>
      ),
      action: share,
      // On the stub, which has no facts on this card
      stamp: rewind.perfectSeason ? { text: "Perfekt säsong", color: GOLD, style: { top: 404, right: 18 } } : undefined
    }
  ];
  return cards.filter((card): card is RewindCard => card !== null);
};

const SummaryFigure = ({ value, label }: { value: string; label: string }) => (
  <div>
    <p className={`${styles.display} m-0 text-[44px]`} style={{ color: BLUE }}>
      {value}
    </p>
    <p className="m-0 mt-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-zinc-500">{label}</p>
  </div>
);

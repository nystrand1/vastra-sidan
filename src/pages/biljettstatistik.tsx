import { sv } from "date-fns/locale/sv";
import Head from "next/head";
import { useRef, useState } from "react";
import { DailySalesChart } from "~/components/common/TicketStatistics/DailySalesChart";
import { KpiCards } from "~/components/common/TicketStatistics/KpiCards";
import { SalesCurveChart } from "~/components/common/TicketStatistics/SalesCurveChart";
import { SeasonOverview } from "~/components/common/TicketStatistics/SeasonOverview";
import { cn } from "~/lib/utils";
import { api } from "~/utils/api";
import { createSSRHelper } from "~/utils/createSSRHelper";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Allsvenskan runs within a calendar year, so a game's season is its year in Sweden. */
const seasonOf = (date: Date | number) => formatSwedishTime(date, "yyyy");

export const StatisticsPage = () => {
  const { data: homeGames } = api.public.getHomeGames.useQuery();
  const [pickedGame, setPickedGame] = useState<string | null>(null);
  // The latest game until the visitor picks one
  const selectedGame = pickedGame ?? homeGames?.[0]?.id ?? null;

  const gameSection = useRef<HTMLElement>(null);

  // The season follows the chosen game; picking a season jumps to its latest game
  const seasons = [...new Set((homeGames ?? []).map((g) => seasonOf(g.date)))];
  const chosenGame = homeGames?.find((g) => g.id === selectedGame);
  const season = chosenGame ? seasonOf(chosenGame.date) : seasons[0];
  const seasonGames = (homeGames ?? []).filter(
    (g) => seasonOf(g.date) === season
  );

  // Keep showing the last game and season while the next ones load
  const { data: overview, isFetching } = api.public.getTicketOverview.useQuery(
    { gameId: selectedGame as string },
    { enabled: !!selectedGame, placeholderData: (previous) => previous }
  );
  const { data: seasonOverview, isFetching: isFetchingSeason } =
    api.public.getSeasonOverview.useQuery(
      { season: Number(season) },
      { enabled: !!season, placeholderData: (previous) => previous }
    );

  if (!homeGames) return null;

  const openGame = (gameId: string) => {
    setPickedGame(gameId);
    gameSection.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const game = overview?.game;
  const kicker = game
    ? [
        game.upcoming ? "Nästa hemmamatch" : "Hemmamatch",
        game.competition,
        game.location
      ]
        .filter(Boolean)
        .join(" · ")
    : "Match";

  return (
    <>
      <Head>
        <title>Västra Sidan | Biljettstatistik</title>
        <meta
          name="title"
          key="title"
          content="Västra Sidan | Biljettstatistik"
        />
      </Head>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 text-slate-50">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-3xl font-extrabold leading-tight md:text-5xl">
              Biljettstatistik
            </h1>
            <p className="text-slate-300">
              Sålda biljetter till Sirius hemmamatcher, läst från
              siriusfotboll.se
            </p>
          </div>
          <label className="flex w-full flex-col gap-1.5 text-sm text-slate-400 sm:w-32">
            Säsong
            <select
              value={season ?? ""}
              onChange={(e) =>
                setPickedGame(
                  homeGames.find((g) => seasonOf(g.date) === e.target.value)
                    ?.id ?? null
                )
              }
              className="h-11 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 text-base text-slate-50"
            >
              {seasons.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>

        {seasonOverview && (
          <div className={cn(isFetchingSeason && "opacity-80")}>
            <SeasonOverview
              season={seasonOverview}
              selectedGameId={selectedGame}
              onSelectGame={openGame}
            />
          </div>
        )}

        <section
          ref={gameSection}
          className={cn(
            "flex scroll-mt-24 flex-col gap-6 border-t border-slate-700 pt-8",
            isFetching && "opacity-80"
          )}
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                {kicker}
              </p>
              <h2 className="text-2xl font-extrabold leading-tight md:text-4xl">
                {game ? `${game.homeTeam} – ${game.awayTeam}` : "Välj en match"}
              </h2>
              {game && (
                <p className="text-slate-300">
                  {capitalize(
                    formatSwedishTime(game.kickoff, "EEEE d MMMM yyyy, HH:mm", {
                      locale: sv
                    })
                  )}
                  {game.upcoming &&
                    overview.updatedAt &&
                    ` · Senast uppdaterad ${formatSwedishTime(overview.updatedAt, "d MMM HH:mm", { locale: sv })}`}
                </p>
              )}
            </div>
            <label className="flex w-full flex-col gap-1.5 text-sm text-slate-400 sm:w-auto">
              Byt match
              <select
                value={selectedGame ?? ""}
                onChange={(e) => setPickedGame(e.target.value)}
                className="h-11 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 text-base text-slate-50 sm:min-w-80"
              >
                {seasonGames.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.homeTeam} – {g.awayTeam} ·{" "}
                    {formatSwedishTime(g.date, "d MMM", { locale: sv })}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {overview && overview.sold !== null && (
            <>
              <KpiCards overview={overview} />
              <SalesCurveChart
                key={overview.game.id}
                overview={overview}
                homeGames={homeGames}
              />
              <DailySalesChart overview={overview} />
            </>
          )}
          {overview?.sold === null && (
            <p className="rounded-xl border border-slate-700 bg-slate-800 p-6 text-slate-300">
              Ingen biljettdata för den här matchen ännu.
            </p>
          )}
        </section>
      </div>
    </>
  );
};

export default StatisticsPage;

export const getStaticProps = async () => {
  const ssg = createSSRHelper();

  const homeGames = await ssg.public.getHomeGames.fetch();

  // Only the game and season shown first (the latest); others load when picked
  const latestGame = homeGames[0];
  if (latestGame) {
    await Promise.all([
      ssg.public.getTicketOverview.prefetch({ gameId: latestGame.id }),
      ssg.public.getSeasonOverview.prefetch({
        season: Number(seasonOf(latestGame.date))
      })
    ]);
  }
  return {
    props: {
      trpcState: ssg.dehydrate()
    },
    revalidate: 300
  };
};

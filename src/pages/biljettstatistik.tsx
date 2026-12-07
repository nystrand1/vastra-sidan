import { sv } from "date-fns/locale/sv";
import Head from "next/head";
import { useState } from "react";
import { DailySalesChart } from "~/components/common/TicketStatistics/DailySalesChart";
import { KpiCards } from "~/components/common/TicketStatistics/KpiCards";
import { SalesCurveChart } from "~/components/common/TicketStatistics/SalesCurveChart";
import { cn } from "~/lib/utils";
import { api } from "~/utils/api";
import { createSSRHelper } from "~/utils/createSSRHelper";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const StatisticsPage = () => {
  const { data: homeGames } = api.public.getHomeGames.useQuery();
  const [pickedGame, setPickedGame] = useState<string | null>(null);
  // The latest game until the visitor picks one
  const selectedGame = pickedGame ?? homeGames?.[0]?.id ?? null;

  const { data: overview, isFetching } = api.public.getTicketOverview.useQuery(
    { gameId: selectedGame as string },
    // Keep showing the last game while the next one loads
    { enabled: !!selectedGame, placeholderData: (previous) => previous }
  );

  if (!homeGames) return null;

  const game = overview?.game;
  const kicker = game
    ? [
        game.upcoming ? "Nästa hemmamatch" : "Hemmamatch",
        game.competition,
        game.location
      ]
        .filter(Boolean)
        .join(" · ")
    : "Biljettstatistik";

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
      <div
        className={cn(
          "mx-auto flex w-full max-w-6xl flex-col gap-6 text-slate-50",
          isFetching && "opacity-80"
        )}
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className="text-sm font-semibold uppercase tracking-wider text-slate-400">
              {kicker}
            </p>
            <h1 className="text-3xl font-extrabold leading-tight md:text-5xl">
              {game
                ? `${game.homeTeam} – ${game.awayTeam}`
                : "Biljettstatistik"}
            </h1>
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
              {homeGames.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.homeTeam} – {g.awayTeam} ·{" "}
                  {formatSwedishTime(g.date, "d MMM yyyy", { locale: sv })}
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
      </div>
    </>
  );
};

export default StatisticsPage;

export const getStaticProps = async () => {
  const ssg = createSSRHelper();

  const homeGames = await ssg.public.getHomeGames.fetch();

  // Only the game shown first (the latest); others load when picked
  const latestGame = homeGames[0];
  if (latestGame) {
    await ssg.public.getTicketOverview.prefetch({ gameId: latestGame.id });
  }
  return {
    props: {
      trpcState: ssg.dehydrate()
    },
    revalidate: 300
  };
};

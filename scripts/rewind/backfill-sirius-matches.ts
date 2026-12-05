// Fetches every configured Sirius season (or the ones named) and links past trips to their matches.
// The daily cron only fetches the current seasons; run this once after deploy, and after adding a season.
// Usage: pnpm script scripts/rewind/backfill-sirius-matches.ts [--football 2026,2026-2027] [--bandy 2026/27]
// (Allsvenskan seasons are years, Svenska Cupen seasons span two: see FOOTBALL_COMPETITIONS)
import { prisma } from "~/server/db";
import { BANDY_COMPETITIONS, FOOTBALL_COMPETITIONS } from "~/server/utils/rewind/config";
import { syncSiriusMatches } from "~/server/utils/rewind/syncMatches";

const option = (name: string): string[] | undefined => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : (process.argv[index + 1] ?? "").split(",").filter(Boolean);
};

const unique = (values: string[]) => [...new Set(values)];

const seasons = {
  football: option("football") ?? unique(FOOTBALL_COMPETITIONS.map((c) => c.season)),
  bandy: option("bandy") ?? unique(BANDY_COMPETITIONS.map((c) => c.season))
};
console.log(`Syncing ${JSON.stringify(seasons)}`);

syncSiriusMatches(prisma, { seasons })
  .then((result) => console.log(JSON.stringify(result, null, 2)))
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

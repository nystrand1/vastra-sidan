import Error from "next/error";
import Link from "next/link";
import { useRouter } from "next/router";
import { CHAMPIONS_GOLD, rewindCards } from "~/components/rewind/RewindCards";
import { RewindDeck } from "~/components/rewind/RewindDeck";
import { ShareButton } from "~/components/rewind/ShareButton";
import { formatNumber, plural } from "~/components/rewind/copy";
import { REWIND_THEMES, sportFromSlug } from "~/components/rewind/theme";
import { Role } from "~/generated/prisma/browser";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import LoginPage from "../../loggain";

export default function RewindPage() {
  const router = useRouter();
  const { user, isPending } = useAppSession();
  const sport = typeof router.query.sport === "string" ? sportFromSlug(router.query.sport) : null;
  const period = typeof router.query.period === "string" ? router.query.period : "";
  const validPeriod = /^\d{4}(-\d{2})?$/.test(period);
  // Admins see rewinds with the feature off, to check them before launch
  const allowed = featureFlags.ENABLE_REWIND || user?.role === Role.ADMIN;

  const { data: rewind, error } = api.user.getRewind.useQuery(
    { sport: sport!, period },
    {
      enabled: featureFlags.ENABLE_LOGIN && allowed && !!user && !!sport && validPeriod,
      retry: false
    }
  );

  if (!featureFlags.ENABLE_LOGIN) return <Error statusCode={404} />;
  if (!router.isReady || isPending) return <p className="text-center">Laddar...</p>;
  if (!user) return featureFlags.ENABLE_REWIND ? <LoginPage /> : <Error statusCode={404} />;
  if (!allowed || !sport || !validPeriod || error?.data?.code === "NOT_FOUND") return <Error statusCode={404} />;
  if (error) return <p className="text-center">Något gick fel. Försök igen senare.</p>;
  if (!rewind) return <p className="text-center">Laddar...</p>;

  const theme = REWIND_THEMES[sport];
  const summary = (
    <>
      <p className="text-xl font-semibold">{rewind.label} i korthet</p>
      {rewind.champions && (
        <p className={`text-lg font-black uppercase tracking-wide ${CHAMPIONS_GOLD}`}>
          Sirius – {rewind.champions.title.toLowerCase()}
        </p>
      )}
      {rewind.perfectSeason && (
        <p className={`text-lg font-black uppercase tracking-wide ${CHAMPIONS_GOLD}`}>Perfekt säsong</p>
      )}
      <ul className="space-y-2 text-2xl font-bold">
        <li>{plural(rewind.trips, "bortaresa", "bortaresor")}</li>
        {rewind.km !== null && <li>{formatNumber(rewind.km)} km</li>}
        {rewind.hours !== null && <li>{plural(rewind.hours, "timme", "timmar")} på vägen</li>}
        <li>{plural(rewind.points, "poäng", "poäng")} till blåsvart</li>
      </ul>
      <p className="text-white/80">Tack för att du reste med Västra Sidan!</p>
      {rewind.trips > 0 && <ShareButton sport={rewind.sport} period={rewind.period} />}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <Link href="/aret-som-gatt" className="text-sm text-white/80 hover:text-white">
        ← Året som gått
      </Link>
      <RewindDeck cards={rewindCards(rewind, theme, summary)} theme={theme} />
    </div>
  );
}

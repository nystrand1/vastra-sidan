import Error from "next/error";
import Link from "next/link";
import { REWIND_THEMES } from "~/components/rewind/theme";
import { Role } from "~/generated/prisma/browser";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import LoginPage from "../loggain";

export default function RewindIndex() {
  const { user, isPending } = useAppSession();
  // Admins see rewinds with the feature off, to check them before launch
  const allowed = featureFlags.ENABLE_REWIND || user?.role === Role.ADMIN;
  const { data: rewinds } = api.user.getAvailableRewinds.useQuery(undefined, {
    enabled: featureFlags.ENABLE_LOGIN && !!user && allowed
  });

  if (!featureFlags.ENABLE_LOGIN) return <Error statusCode={404} />;
  if (isPending) return <p className="text-center">Laddar...</p>;
  if (!user) return featureFlags.ENABLE_REWIND ? <LoginPage /> : <Error statusCode={404} />;
  if (!allowed) return <Error statusCode={404} />;
  if (!rewinds) return <p className="text-center">Laddar...</p>;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div className="space-y-2 text-center">
        <h1 className="text-4xl font-black">Året som gått</h1>
        <p className="text-white/80">Dina bortaresor med Västra Sidan, i siffror.</p>
      </div>
      {rewinds.length === 0 && <p className="text-center">Det finns ingen återblick att visa ännu.</p>}
      {rewinds.map((rewind) => {
        const theme = REWIND_THEMES[rewind.sport];
        return (
          <Link
            key={`${rewind.sport}-${rewind.period}`}
            href={`/aret-som-gatt/${theme.slug}/${rewind.period}`}
            className={`flex flex-col gap-1 rounded-2xl p-6 transition hover:scale-[1.01] ${theme.background}`}
          >
            <span className="text-sm text-white/80">{theme.sportName}</span>
            <span className={`text-3xl font-black ${theme.accent}`}>{rewind.label}</span>
            <span>Se din återblick →</span>
          </Link>
        );
      })}
    </div>
  );
}

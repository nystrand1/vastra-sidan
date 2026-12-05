import { readFile } from "fs/promises";
import { ImageResponse } from "next/og";
import { join } from "path";
import { formatNumber, plural } from "~/components/rewind/copy";
import { REWIND_THEMES } from "~/components/rewind/theme";
import { Role } from "~/generated/prisma/client";
import { auth, toAppSession } from "~/server/auth";
import { prisma } from "~/server/db";
import { canSeeRewind } from "~/server/utils/rewind/config";
import { getRewind, type Rewind } from "~/server/utils/user/getRewind";
import { rewindIdSchema } from "~/utils/zodSchemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store" };

/** Inter (SIL OFL, public/fonts): the image renderer's built-in font has no bold weight. */
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 800; style: "normal" }[]> | undefined;
const loadFonts = () =>
  (fonts ??= Promise.all(
    ([400, 800] as const).map(async (weight) => ({
      name: "Inter",
      data: await readFile(join(process.cwd(), "public", "fonts", `inter-${weight}.woff`)),
      weight,
      style: "normal" as const
    }))
  ));

const ShareImage = ({ rewind }: { rewind: Rewind }) => {
  const theme = REWIND_THEMES[rewind.sport];
  const [from, via, to] = theme.gradientHex;
  const rows = [
    plural(rewind.trips, "bortaresa", "bortaresor"),
    rewind.km !== null && rewind.trips > 0 ? `${formatNumber(rewind.km)} km` : null,
    rewind.hours !== null && rewind.trips > 0 ? `${plural(rewind.hours, "timme", "timmar")} på vägen` : null,
    rewind.record.won + rewind.record.drawn + rewind.record.lost > 0
      ? `${plural(rewind.points, "poäng", "poäng")} till blåsvart`
      : null
  ].filter((row): row is string => row !== null);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "140px 100px",
        color: "white",
        fontFamily: "Inter",
        backgroundImage: `linear-gradient(135deg, ${from}, ${via}, ${to})`
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <div style={{ fontSize: 48, opacity: 0.8 }}>{`Året som gått · ${theme.sportName}`}</div>
        <div style={{ fontSize: rewind.label.length > 9 ? 120 : 220, fontWeight: 800, color: theme.accentHex, lineHeight: 1 }}>
          {rewind.label}
        </div>
        {rewind.champions && (
          <div style={{ fontSize: 56, fontWeight: 800, color: "#facc15" }}>
            {`Sirius – ${rewind.champions.title.toLowerCase()}`}
          </div>
        )}
        {rewind.perfectSeason && (
          <div style={{ fontSize: 56, fontWeight: 800, color: "#facc15" }}>
            {`Perfekt säsong: ${rewind.perfectSeason.matches} av ${rewind.perfectSeason.matches} bortamatcher`}
          </div>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
        {rows.map((row) => (
          <div key={row} style={{ fontSize: 88, fontWeight: 800 }}>
            {row}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 56, fontWeight: 800 }}>Västra Sidan</div>
        <div style={{ fontSize: 40, opacity: 0.8 }}>Bortaresor med Sirius</div>
      </div>
    </div>
  );
};

/** The signed-in user's rewind summary as a 1080×1920 PNG, for sharing to stories. Never cached. */
export async function GET(request: Request) {
  const session = toAppSession(
    await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } })
  );
  if (!session) return new Response("Inte inloggad", { status: 401, headers: PRIVATE });

  const params = new URL(request.url).searchParams;
  const id = rewindIdSchema.safeParse({ sport: params.get("sport"), period: params.get("period") });
  if (!id.success || !canSeeRewind(id.data, new Date(), session.user.role === Role.ADMIN)) {
    return new Response("Hittades inte", { status: 404, headers: PRIVATE });
  }

  const rewind = await getRewind(prisma, session.user.email, id.data);
  return new ImageResponse(<ShareImage rewind={rewind} />, {
    width: 1080,
    height: 1920,
    fonts: await loadFonts(),
    headers: PRIVATE
  });
}

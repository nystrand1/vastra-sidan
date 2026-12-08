// Makes the app icons in public/icons from public/static/logo.png.
// Usage: pnpm script scripts/push/make-icons.ts
import path from "node:path";
import sharp from "sharp";

const logo = path.join(process.cwd(), "public/static/logo.png");
const out = (name: string) => path.join(process.cwd(), "public/icons", name);

const contained = (size: number) =>
  sharp(logo)
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

const main = async () => {
  await sharp(await contained(192)).toFile(out("icon-192.png"));
  await sharp(await contained(512)).toFile(out("icon-512.png"));

  // Maskable: logo at 70 % in the middle of a full-bleed background, inside the safe zone.
  await sharp({ create: { width: 512, height: 512, channels: 4, background: "#111827" } })
    .composite([{ input: await contained(Math.round(512 * 0.7)), gravity: "center" }])
    .png()
    .toFile(out("icon-512-maskable.png"));

  // Badge: a white silhouette of the logo's alpha channel (Android status bar).
  const alpha = await sharp(await contained(96)).ensureAlpha().extractChannel(3).toBuffer();
  await sharp({ create: { width: 96, height: 96, channels: 3, background: "#ffffff" } })
    .joinChannel(alpha)
    .png()
    .toFile(out("badge-96.png"));
  console.log("Wrote public/icons");
};

void main();

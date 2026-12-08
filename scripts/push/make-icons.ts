// Makes the app icons in public/icons, and the iPhone icons in public/favicon, from
// public/static/logo.png.
// Usage: pnpm script scripts/push/make-icons.ts
import path from "node:path";
import sharp from "sharp";

const logo = path.join(process.cwd(), "public/static/logo.png");
const out = (name: string) => path.join(process.cwd(), "public/icons", name);
const favicon = (name: string) => path.join(process.cwd(), "public/favicon", name);

const contained = (size: number) =>
  sharp(logo)
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

/** The app's dark theme colour (manifest `theme_color`), behind the logo where it can't be transparent */
const DARK = "#111827";
const APPLE_ICON_SIZES = [57, 60, 72, 76, 114, 120, 144, 152, 180];
/** How much of an iPhone icon's width the logo takes; iOS rounds the corners */
const APPLE_LOGO_SHARE = 0.8;

/** The logo at `share` of the width, centred on the dark colour, fully opaque */
const onDark = async (size: number, share: number) =>
  sharp({ create: { width: size, height: size, channels: 4, background: DARK } })
    .composite([{ input: await contained(Math.round(size * share)), gravity: "center" }])
    .png();

const BADGE_SIZE = 96;
const BADGE_PADDING = 4;
const BADGE_WORK_SIZE = 480;

/**
 * The logo's star as a mask (255 = star): the largest connected area of blue and black, which
 * leaves out the letters around it, with the "1997" inside it filled in.
 */
const starMask = async (size: number): Promise<Buffer> => {
  const { data } = await sharp(logo)
    .resize(size, size)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const count = size * size;
  // Blue and black: opaque and not yellow or white (both have a high red channel)
  const dark = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    dark[i] = data[i * 4 + 3]! > 128 && data[i * 4]! < 128 ? 1 : 0;
  }

  const neighbours = (i: number) => {
    const x = i % size;
    return [
      x > 0 ? i - 1 : -1,
      x < size - 1 ? i + 1 : -1,
      i - size,
      i + size
    ].filter((n) => n >= 0 && n < count);
  };
  const flood = (start: number, include: (i: number) => boolean, mark: Int32Array, id: number) => {
    const stack = [start];
    mark[start] = id;
    let filled = 0;
    while (stack.length > 0) {
      const i = stack.pop()!;
      filled++;
      for (const n of neighbours(i)) {
        if (mark[n] === 0 && include(n)) {
          mark[n] = id;
          stack.push(n);
        }
      }
    }
    return filled;
  };

  const component = new Int32Array(count);
  let largest = 0;
  let largestSize = 0;
  for (let i = 0, id = 1; i < count; i++) {
    if (dark[i] && component[i] === 0) {
      const filled = flood(i, (n) => dark[n] === 1, component, id);
      if (filled > largestSize) [largest, largestSize] = [id, filled];
      id++;
    }
  }

  // Fill the holes: everything outside the star that can't be reached from the edge
  const outside = new Int32Array(count);
  const notStar = (i: number) => component[i] !== largest;
  for (let i = 0; i < count; i++) {
    const x = i % size;
    const y = Math.floor(i / size);
    const onEdge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
    if (onEdge && notStar(i) && outside[i] === 0) flood(i, notStar, outside, 1);
  }
  return Buffer.from(Array.from({ length: count }, (_, i) => (outside[i] ? 0 : 255)));
};

const main = async () => {
  await sharp(await contained(192)).toFile(out("icon-192.png"));
  await sharp(await contained(512)).toFile(out("icon-512.png"));

  // Maskable: logo at 70 % in the middle of a full-bleed background, inside the safe zone.
  await (await onDark(512, 0.7)).toFile(out("icon-512-maskable.png"));

  // iPhone home screen: iOS fills transparency with white, so the logo goes on the dark theme
  // colour, fully opaque. Same files as the <link rel="apple-touch-icon"> tags in _app.
  for (const size of APPLE_ICON_SIZES) {
    await (await onDark(size, APPLE_LOGO_SHARE)).toFile(favicon(`apple-icon-${size}x${size}.png`));
  }
  for (const name of ["apple-icon.png", "apple-icon-precomposed.png"]) {
    await (await onDark(192, APPLE_LOGO_SHARE)).toFile(favicon(name));
  }

  // Badge (Android status bar): Android only uses its alpha channel, and the logo is a solid
  // disc, so its outline is just a circle. Use the star instead.
  const star = await starMask(BADGE_WORK_SIZE);
  const alpha = await sharp(star, {
    raw: { width: BADGE_WORK_SIZE, height: BADGE_WORK_SIZE, channels: 1 }
  })
    .resize(BADGE_SIZE - 2 * BADGE_PADDING, BADGE_SIZE - 2 * BADGE_PADDING)
    .extend({
      top: BADGE_PADDING,
      bottom: BADGE_PADDING,
      left: BADGE_PADDING,
      right: BADGE_PADDING,
      background: "#000000"
    })
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  await sharp({
    create: { width: BADGE_SIZE, height: BADGE_SIZE, channels: 3, background: "#ffffff" }
  })
    .joinChannel(alpha, { raw: { width: BADGE_SIZE, height: BADGE_SIZE, channels: 1 } })
    .png()
    .toFile(out("badge-96.png"));
  console.log("Wrote public/icons and the Apple icons in public/favicon");
};

void main();

// Builds the app's web-sized art from the design handoff's PNG paintings.
// Usage: node scripts/make-art.mjs <path to Handoff/art> <path to Handoff>
// The sources are not in the repo (.data/ is ignored); the output in src/art/ and src/app/fonts/ is.
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const [artDir = ".data/handoff/Handoff/art", handoff = ".data/handoff/Handoff"] = process.argv.slice(2);
const out = "src/art";
await mkdir(out, { recursive: true });

// 1-10 are dish paintings (300 px squares); 11-14 are the table scenes. The scene sources are
// 1024 px square, so they are kept at that size: enlarging them would add bytes, not detail.
for (let n = 1; n <= 14; n++) {
  const scene = n >= 11;
  const size = scene ? 1024 : 300;
  const file = scene ? `scene-${n}.webp` : `dish-${n}.webp`;
  await sharp(join(artDir, `${n}.png`)).resize(size, size).webp({ quality: scene ? 74 : 80, effort: 6 }).toFile(join(out, file));
}

// The brush swatch is five strokes stacked in one image, on cream paper. The prototype multiplies it
// onto the page. Here the cream is turned into transparency, worked out against the paper colour, so
// a button looks the same on paper, on a sheet or on a card without any blend mode.
const PAPER = [230, 225, 214];
const { data, info } = await sharp(join(artDir, "paint.png")).resize(768).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const rgba = Buffer.alloc(info.width * info.height * 4);
// The lightest pixels are the cream of the swatch's own paper.
let lightest = [0, 0, 0];
for (let i = 0; i < data.length; i += 3) for (let c = 0; c < 3; c++) lightest[c] = Math.max(lightest[c], data[i + c]);
for (let p = 0; p < info.width * info.height; p++) {
  const m = [0, 1, 2].map((c) => Math.min(1, data[p * 3 + c] / lightest[c]));
  const result = m.map((value, c) => PAPER[c] * value);
  // One alpha for all three channels: how much darker than paper the pixel is.
  const alpha = Math.min(1, Math.max(0, 1 - (result[0] * 0.3 + result[1] * 0.59 + result[2] * 0.11) / (PAPER[0] * 0.3 + PAPER[1] * 0.59 + PAPER[2] * 0.11)));
  for (let c = 0; c < 3; c++) {
    const colour = alpha < 0.004 ? 0 : (result[c] - PAPER[c] * (1 - alpha)) / alpha;
    rgba[p * 4 + c] = Math.max(0, Math.min(255, Math.round(colour)));
  }
  rgba[p * 4 + 3] = Math.round(alpha * 255);
}
await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 78, alphaQuality: 80, effort: 6 }).toFile(join(out, "paint.webp"));

// Paper fibres and flecks are the handoff's own SVGs.
await copyFile(join(handoff, "paper.svg"), join(out, "paper.svg"));
await copyFile(join(handoff, "fleck.svg"), join(out, "fleck.svg"));
await mkdir("src/app/fonts", { recursive: true });
for (const font of ["fraunces-latin-soft-italic.woff2", "fraunces-latin-soft-normal.woff2", "figtree-latin-wght-normal.woff2", "OFL-Figtree.txt", "OFL-Fraunces.txt"]) {
  await copyFile(join(artDir, font), join("src/app/fonts", font));
}

// Verifier (phase 12b): puts each 12b screenshot beside its handoff proof, two pairs to an image,
// so a difference can be seen at a glance. Not a test; run it by hand:
//   HANDOFF=<path to Final/Screens> node tests/verifier/phase12b-compare.mjs [out dir] [names...]
// With no names it pairs every PNG in verification/phase-12b. Output defaults to
// test-results/phase12b-compare (not committed: about 70 MB).
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const proofs = process.env.HANDOFF;
if (!proofs) throw new Error("Set HANDOFF to the handoff's Final/Screens folder.");
const shots = path.resolve("verification/phase-12b");
const [outArg, ...named] = process.argv.slice(2);
const out = path.resolve(outArg ?? "test-results/phase12b-compare");
mkdirSync(out, { recursive: true });
const names = named.length ? named : readdirSync(shots).filter((name) => name.endsWith(".png")).sort();

const scale = 0.9;
const width = Math.round(390 * scale);
const height = Math.round(844 * scale);
const image = (file) =>
  `<img src="${existsSync(file) ? `file://${file}` : ""}" style="width:${width}px;height:${height}px;object-fit:cover;object-position:top">`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2 * (2 * width + 12), height: height + 18 } });
for (let index = 0; index < names.length; index += 2) {
  const cells = names
    .slice(index, index + 2)
    .map(
      (name) =>
        `<div style="display:inline-block;margin-right:12px;vertical-align:top"><div style="font:bold 12px sans-serif;height:18px;background:#ff0">${name} PROOF | APP</div>${image(path.join(proofs, name))}${image(path.join(shots, name))}</div>`,
    )
    .join("");
  const html = path.join(out, "pair.html");
  writeFileSync(html, `<body style="margin:0;white-space:nowrap;background:#888">${cells}</body>`);
  await page.goto(`file://${html}`);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(out, `pair-${String(index / 2).padStart(3, "0")}.png`) });
}
await browser.close();

// Rebuilds the pictures of the public home page (public/landing/...) from three sources:
//   1. the rendered card designs (full-length PNGs from scripts/shoot-pages.mjs, named t<top>-full-390.png),
//   2. the free portrait and product photos in .lab/starter-assets,
//   3. the list of designs in src/lib/landing/designs.json (which design, which sample person and photo).
// Usage: node scripts/build-landing-assets.mjs [folder-with-the-card-renders]
// The renders folder defaults to $TEMP/shots2. Nothing is downloaded and no credit is needed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");
const shots = path.resolve(process.argv[2] ?? path.join(process.env.TEMP ?? os.tmpdir(), "shots2"));
const photos = path.join(web, ".lab", "starter-assets");
const out = path.join(web, "public", "landing");
const designs = JSON.parse(fs.readFileSync(path.join(web, "src", "lib", "landing", "designs.json"), "utf8"));

for (const d of ["cards", "people", "shop"]) fs.mkdirSync(path.join(out, d), { recursive: true });

let bytes = 0;
const save = async (pipeline, file) => {
  const buf = await pipeline.toBuffer();
  fs.writeFileSync(file, buf);
  bytes += buf.length;
};

// Cards: the top of each design at two sizes (md for the phone mockups and the gallery, sm for the moving rows).
for (const d of designs) {
  const src = path.join(shots, `t${d.top}-full-390.png`);
  if (!fs.existsSync(src)) throw new Error(`Missing card render ${src}. Run scripts/shoot-pages.mjs first or pass the folder as the first argument.`);
  const meta = await sharp(src).metadata();
  for (const [suffix, width, tall] of [["", 640, 1360], ["-sm", 320, 680]]) {
    const height = Math.min(Math.round((meta.height * width) / meta.width), tall);
    await save(sharp(src).resize({ width, kernel: "lanczos3" }).extract({ left: 0, top: 0, width, height }).webp({ quality: 78, effort: 5 }), path.join(out, "cards", `t${d.top}${suffix}.webp`));
  }
}

// The whole card, top to bottom (the phones of "Ways to start" scroll through it, and the preview popup lets you scroll it).
// The size of each picture is written back to designs.json (fw, fh) so the img tags keep the right shape.
for (const d of designs) {
  const meta = await sharp(path.join(shots, `t${d.top}-full-390.png`)).metadata();
  const width = 540;
  const height = Math.round((meta.height * width) / meta.width);
  await save(sharp(path.join(shots, `t${d.top}-full-390.png`)).resize({ width, kernel: "lanczos3" }).webp({ quality: 70, effort: 5 }), path.join(out, "cards", `t${d.top}-full.webp`));
  d.fw = width;
  d.fh = height;
}
fs.writeFileSync(path.join(web, "src", "lib", "landing", "designs.json"), JSON.stringify(designs, null, 1) + "\n");

// Portraits for the sample people in the sharing scenes.
for (const id of new Set(designs.map((d) => d.photo))) {
  await save(sharp(path.join(photos, `i${id}.jpg`)).resize(240, 240, { fit: "cover", position: "top" }).jpeg({ quality: 76 }), path.join(out, "people", `${id}.jpg`));
}

// The website picture in the badge scene.
await save(sharp(path.join(photos, "i48.jpg")).resize(600, 360, { fit: "cover" }).jpeg({ quality: 74 }), path.join(out, "shop", "site.jpg"));

// The iLAF logo for dark backgrounds: the black lettering and the grey words become light, the three colored dots stay as they are.
{
  const src = path.join(web, "public", "brand", "ilaf-logo.png");
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) < 40) {
      const v = Math.round(255 - ((r + g + b) / 3) * 0.35);
      data[i] = data[i + 1] = data[i + 2] = v;
    }
  }
  await save(sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9 }), path.join(web, "public", "brand", "ilaf-logo-white.png"));
}

// The sample shop: a cover photo and four square product photos.
const shop = { cover: ["market-stall-spices-4.jpg", 640, 320], rose: ["florist-bouquet-2.jpg", 320, 320], oud: ["perfume-bottle-5.jpg", 320, 320], juice: ["fresh-juice-2.jpg", 320, 320], dessert: ["ice-cream-2.jpg", 320, 320] };
for (const [name, [file, w, h]] of Object.entries(shop)) {
  await save(sharp(path.join(photos, file)).resize(w, h, { fit: "cover" }).jpeg({ quality: 74 }), path.join(out, "shop", `${name}.jpg`));
}

console.log(`${designs.length} designs, ${(bytes / 1024 / 1024).toFixed(1)} MB written to ${path.relative(web, out)}`);

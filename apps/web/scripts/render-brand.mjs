/**
 * Renders the icons and the link preview image from the SVGs in brand/ into
 * public/. Run it after changing one of them, and commit what it writes:
 *
 *   node scripts/render-brand.mjs
 *
 * The sources hold shapes only, no text, so the result is the same everywhere.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const INK = "#171819";
const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (name) => fs.readFileSync(file(`brand/${name}`), "utf8");

function png(svg, width) {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
}

/** An .ico holding PNG images, which every browser in use can read. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(({ data }) => data)]);
}

const mark = read("mark.svg");
const glyph = mark.match(/<g id="glyph">[\s\S]*?<\/g>/)?.[0];
if (!glyph) throw new Error('brand/mark.svg has no <g id="glyph">');

/**
 * Square to the edges, for systems that cut their own icon shape. `unit` is
 * the glyph's grid step in whole pixels, which keeps its edges sharp.
 */
const fullBleed = (size, unit) =>
  png(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${INK}"/>
  <g transform="translate(${size / 2} ${size / 2}) scale(${unit}) translate(-8 -8)">${glyph}</g>
</svg>`,
    size,
  );

const outputs = {
  "favicon.ico": ico(
    [16, 32, 48].map((size) => ({ size, data: png(mark, size) })),
  ),
  "icons/icon-192.png": png(mark, 192),
  "icons/icon-512.png": png(mark, 512),
  // Android may crop to a circle 80% as wide; the glyph's corners stay inside.
  "icons/maskable-512.png": fullBleed(512, 22),
  "icons/apple-touch-icon.png": fullBleed(180, 10),
  "og.png": png(read("link-preview.svg"), 1200),
};

fs.mkdirSync(file("public/icons"), { recursive: true });
for (const [name, data] of Object.entries(outputs)) {
  fs.writeFileSync(file(`public/${name}`), data);
  console.log(`public/${name}  ${data.length} bytes`);
}

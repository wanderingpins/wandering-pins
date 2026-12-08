// Renders the cork texture (same filters as design/cork-texture.svg) into one
// seamless tile, public/cork-tile.webp, that CorkBoard repeats as a CSS
// background. Drawing the four full-size SVG noise filters live made the
// browser re-rasterize fractal noise over the whole board on every page —
// seconds of work on a phone for a tall /pins board. stitchTiles="stitch"
// makes the noise wrap at the tile edges so the repeat has no seams.
//
//   node scripts/make-cork-tile.mjs
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const SIZE = 640;
const noise = (id, freq, octaves, seed, matrix) =>
  `<filter id="${id}" x="0" y="0" width="100%" height="100%" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${octaves}" seed="${seed}" stitchTiles="stitch"/><feColorMatrix type="matrix" values="${matrix}"/></filter>`;

const svg = `<svg width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" xmlns="http://www.w3.org/2000/svg"><defs>
${noise("ckMottle", 0.012, 3, 11, "0 0 0 0 0.42  0 0 0 0 0.27  0 0 0 0 0.12  1.4 0 0 0 -0.62")}
${noise("ckDark", 0.16, 2, 5, "0 0 0 0 0.30  0 0 0 0 0.17  0 0 0 0 0.06  3.4 0 0 0 -1.75")}
${noise("ckSpeck", 0.75, 1, 23, "0 0 0 0 0.26  0 0 0 0 0.14  0 0 0 0 0.05  4 0 0 0 -2.25")}
${noise("ckLight", 0.34, 2, 41, "0 0 0 0 0.90  0 0 0 0 0.78  0 0 0 0 0.56  3 0 0 0 -1.72")}
</defs>
<rect width="${SIZE}" height="${SIZE}" fill="#C08A4E"/>
<rect width="${SIZE}" height="${SIZE}" filter="url(#ckMottle)"/>
<rect width="${SIZE}" height="${SIZE}" filter="url(#ckLight)" opacity="0.75"/>
<rect width="${SIZE}" height="${SIZE}" filter="url(#ckDark)" opacity="0.85"/>
<rect width="${SIZE}" height="${SIZE}" filter="url(#ckSpeck)" opacity="0.55"/>
</svg>`;

const out = new URL("../public/cork-tile.webp", import.meta.url);
const info = await sharp(Buffer.from(svg)).webp({ quality: 70 }).toFile(fileURLToPath(out));
console.log(`wrote public/cork-tile.webp ${info.width}x${info.height}, ${Math.round(info.size / 1024)} KB`);

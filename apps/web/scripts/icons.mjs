// Produit les icônes PNG de l'application installable (CDC 23) à partir de
// src/app/icon.svg. À relancer seulement si le logo change :
//   node apps/web/scripts/icons.mjs
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const here = new URL("..", import.meta.url);
const svg = await readFile(new URL("src/app/icon.svg", here));
for (const size of [192, 512]) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(new URL(`public/icons/icon-${size}.png`, here).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
}
// Variante « maskable » : marge de sécurité de 10 % pour les découpes rondes d'Android.
const padded = Buffer.from(svg.toString().replace('<rect width="64" height="64" rx="12" fill="#0B1533"/>', '<rect width="64" height="64" fill="#0B1533"/>').replace("<svg ", '<svg transform="scale(0.8)" '));
await sharp({ create: { width: 512, height: 512, channels: 4, background: "#0B1533" } })
  .composite([{ input: await sharp(padded, { density: 384 }).resize(410, 410).png().toBuffer(), gravity: "center" }])
  .png()
  .toFile(new URL("public/icons/maskable-512.png", here).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
await sharp(svg, { density: 384 }).resize(180, 180).png().toFile(new URL("src/app/apple-icon.png", here).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
console.log("Icônes écrites.");

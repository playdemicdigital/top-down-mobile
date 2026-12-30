// Cuts the app icons from the Tripo-generated icon art (a ranger hat and bandana over crossed
// revolvers in front of a canyon sunset).
//   node tools/make-icons.mjs <icon-art> <out-dir> [crop]
// crop (a fraction, e.g. 0.07) trims that much off every side first. The generator drew the art
// as a rounded tile on white; tools/icon-art.jpg is that picture with 7% already trimmed off each
// side, so it needs no crop.
// Needs: npm i sharp
import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs';

const [src, out = 'icons', crop = '0'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const meta = await sharp(src).metadata();
const inset = Math.round(meta.width * Number(crop));
const art = await sharp(src).extract({ left: inset, top: inset, width: meta.width - inset * 2, height: meta.height - inset * 2 }).png().toBuffer();

for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  await sharp(art).resize(size, size).png({ palette: size > 256, quality: 90 }).toFile(path.join(out, name));
  console.log(name, size);
}

// The maskable icon keeps the art inside the middle 80% so any mask shape leaves it whole: the
// picture is shrunk, its edges feathered, and laid over a blurred copy of itself that fills the
// square, so no frame shows around it.
const inner = Math.round(512 * 0.82), feather = 28;
const backdrop = await sharp(art).resize(512, 512).blur(38).png().toBuffer();
const mask = await sharp({ create: { width: inner - feather * 2, height: inner - feather * 2, channels: 3, background: '#fff' } })
  .extend({ top: feather, bottom: feather, left: feather, right: feather, background: '#000' }).blur(feather / 2.2).toColourspace('b-w').raw().toBuffer();
const small = await sharp(art).resize(inner, inner).removeAlpha().joinChannel(mask, { raw: { width: inner, height: inner, channels: 1 } }).png().toBuffer();
await sharp(backdrop).composite([{ input: small, gravity: 'centre' }]).png({ palette: true, quality: 90 }).toFile(path.join(out, 'icon-maskable-512.png'));
console.log('icon-maskable-512.png 512 (art', meta.width - inset * 2, 'px)');

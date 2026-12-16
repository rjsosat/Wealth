// Rasteriza el ícono propio (public/icon.svg, mismas formas) a PNG sin dependencias,
// porque iOS exige PNG para apple-touch-icon. Uso: npm run icons
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function render(size, { rounded }) {
  const s = size / 512;
  const px = Buffer.alloc(size * size * 4);
  const inRoundRect = (x, y, rx, ry, w, h, r) => {
    if (x < rx || x > rx + w || y < ry || y > ry + h) return false;
    const cx = Math.min(Math.max(x, rx + r), rx + w - r);
    const cy = Math.min(Math.max(y, ry + r), ry + h - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  const blend = (i, [r, g, b], a) => {
    px[i] = Math.round(px[i] * (1 - a) + r * a);
    px[i + 1] = Math.round(px[i + 1] * (1 - a) + g * a);
    px[i + 2] = Math.round(px[i + 2] * (1 - a) + b * a);
    // Las formas están dentro del fondo opaco, así que el alfa del fondo se conserva.
  };
  const SS = 4; // supersampling
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      let bg = 0; let b1 = 0; let b2 = 0; let b3 = 0; let dot = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const X = (x + (sx + 0.5) / SS) / s;
        const Y = (y + (sy + 0.5) / SS) / s;
        if (!rounded || inRoundRect(X, Y, 0, 0, 512, 512, 112)) bg++;
        if (inRoundRect(X, Y, 120, 292, 64, 104, 20)) b1++;
        if (inRoundRect(X, Y, 224, 228, 64, 168, 20)) b2++;
        if (inRoundRect(X, Y, 328, 148, 64, 248, 20)) b3++;
        if ((X - 360) ** 2 + (Y - 104) ** 2 <= 22 * 22) dot++;
      }
      const n = SS * SS;
      const t = (x + y) / (2 * size);
      const base = [Math.round(0x16 + (0x0b - 0x16) * t), Math.round(0xa3 + (0x5e - 0xa3) * t), Math.round(0x7b + (0x48 - 0x7b) * t)];
      if (bg) { px[i] = base[0]; px[i + 1] = base[1]; px[i + 2] = base[2]; px[i + 3] = Math.round((bg / n) * 255); }
      if (b1) blend(i, [255, 255, 255], (b1 / n) * 0.72);
      if (b2) blend(i, [255, 255, 255], (b2 / n) * 0.86);
      if (b3) blend(i, [255, 255, 255], b3 / n);
      if (dot) blend(i, [255, 209, 102], dot / n);
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// iOS aplica su propia máscara: el apple-touch-icon va cuadrado y sin transparencia.
writeFileSync('public/apple-touch-icon.png', render(180, { rounded: false }));
writeFileSync('public/icon-192.png', render(192, { rounded: true }));
writeFileSync('public/icon-512.png', render(512, { rounded: true }));
writeFileSync('public/icon-maskable-512.png', render(512, { rounded: false }));
console.log('Íconos generados en public/');

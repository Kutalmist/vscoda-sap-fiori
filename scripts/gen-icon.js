const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 128;
const px = new Uint8Array(SIZE * SIZE * 4);

function setPixel(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  const srcA = a / 255;
  const dstA = px[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) {
    px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; px[i + 3] = 0;
    return;
  }
  px[i] = Math.round((r * srcA + px[i] * dstA * (1 - srcA)) / outA);
  px[i + 1] = Math.round((g * srcA + px[i + 1] * dstA * (1 - srcA)) / outA);
  px[i + 2] = Math.round((b * srcA + px[i + 2] * dstA * (1 - srcA)) / outA);
  px[i + 3] = Math.round(outA * 255);
}

function hex(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function fillRect(x0, y0, x1, y1, color, alpha = 255) {
  const [r, g, b] = hex(color);
  for (let y = Math.round(y0); y < Math.round(y1); y++) {
    for (let x = Math.round(x0); x < Math.round(x1); x++) setPixel(x, y, r, g, b, alpha);
  }
}

function strokeRoundedRect(x0, y0, x1, y1, radius, thickness, color) {
  const [r, g, b] = hex(color);
  for (let y = Math.round(y0 - thickness / 2); y < Math.round(y1 + thickness / 2); y++) {
    for (let x = Math.round(x0 - thickness / 2); x < Math.round(x1 + thickness / 2); x++) {
      const dx = x < x0 + radius ? x0 + radius - x : x > x1 - radius ? x - (x1 - radius) : 0;
      const dy = y < y0 + radius ? y0 + radius - y : y > y1 - radius ? y - (y1 - radius) : 0;
      let dist;
      if (dx > 0 && dy > 0) dist = Math.sqrt(dx * dx + dy * dy) - radius;
      else dist = Math.max(
        x0 - x, x - x1, y0 - y, y - y1
      );
      if (Math.abs(dist) <= thickness / 2) setPixel(x, y, r, g, b, 255);
    }
  }
}

function fillCircle(cx, cy, radius, color) {
  const [r, g, b] = hex(color);
  for (let y = Math.round(cy - radius); y <= Math.round(cy + radius); y++) {
    for (let x = Math.round(cx - radius); x <= Math.round(cx + radius); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) setPixel(x, y, r, g, b, 255);
    }
  }
}

function strokeLine(x0, y0, x1, y1, thickness, color) {
  const [r, g, b] = hex(color);
  const minY = Math.round(Math.min(y0, y1) - thickness);
  const maxY = Math.round(Math.max(y0, y1) + thickness);
  for (let y = minY; y <= maxY; y++) {
    if (Math.abs(y - y0) <= thickness / 2) {
      for (let x = Math.round(x0); x <= Math.round(x1); x++) setPixel(x, y, r, g, b, 255);
    }
  }
}

fillRect(0, 0, SIZE, SIZE, '#241b35', 255);

const scale = SIZE / 16;
strokeRoundedRect(1 * scale, 4 * scale, 15 * scale, 14 * scale, 1 * scale, 1.4 * scale, '#c586c0');
strokeLine(1 * scale, 7 * scale, 15 * scale, 7 * scale, 1 * scale, '#c586c0');
fillCircle(3.2 * scale, 5.5 * scale, 0.9 * scale, '#4ec9b0');
fillCircle(5 * scale, 5.5 * scale, 0.9 * scale, '#dcdcaa');
fillCircle(8.5 * scale, 10.3 * scale, 0.9 * scale, '#569cd6');
fillCircle(11 * scale, 10.3 * scale, 0.9 * scale, '#ce9178');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const rawRows = [];
for (let y = 0; y < SIZE; y++) {
  const row = Buffer.alloc(1 + SIZE * 4);
  row[0] = 0;
  for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 4;
    row[1 + x * 4] = px[i];
    row[1 + x * 4 + 1] = px[i + 1];
    row[1 + x * 4 + 2] = px[i + 2];
    row[1 + x * 4 + 3] = px[i + 3];
  }
  rawRows.push(row);
}
const raw = Buffer.concat(rawRows);
const idatData = zlib.deflateSync(raw, { level: 9 });

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = Buffer.concat([
  signature,
  chunk('IHDR', ihdr),
  chunk('IDAT', idatData),
  chunk('IEND', Buffer.alloc(0))
]);

const outPath = path.join(__dirname, '..', 'resources', 'icon.png');
fs.writeFileSync(outPath, png);
console.log('wrote', outPath, png.length, 'bytes');

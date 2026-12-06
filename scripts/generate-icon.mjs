import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// Generates a crisp 128x128 original RGBA PNG icon for VS Code Marketplace listing:
// Dark slate-indigo rounded badge + IDE window with glowing right-hand secondary sidebar + gold sparkle.

const OUT_W = 128;
const OUT_H = 128;
const SS = 4;

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const rowStart = y * (1 + w * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a, b, t) => a + (b - a) * t;
const mixRgb = (c0, c1, t) => [
  mix(c0[0], c1[0], t),
  mix(c0[1], c1[1], t),
  mix(c0[2], c1[2], t),
];

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function inSparkle(px, py, cx, cy, r) {
  const dx = Math.abs(px - cx) / r;
  const dy = Math.abs(py - cy) / r;
  if (dx > 1 || dy > 1) return false;
  return Math.pow(dx, 0.45) + Math.pow(dy, 0.45) <= 1.0;
}

function samplePixel(px, py) {
  const cardDist = sdRoundedBox(px, py, 64, 64, 58, 58, 24);
  if (cardDist > 0) return null;

  const bgT = clamp((px * 0.4 + py * 0.6) / 128, 0, 1);
  let rgb = mixRgb([14, 19, 36], [26, 34, 66], bgT);

  const glow = Math.exp(-((px - 86) ** 2 + (py - 56) ** 2) / (2 * 28 * 28));
  rgb = mixRgb(rgb, [56, 189, 248], glow * 0.22);

  if (cardDist > -2.0) {
    const rimT = clamp(px / 128, 0, 1);
    const rimCol = mixRgb([56, 189, 248], [168, 85, 247], rimT);
    rgb = mixRgb(rgb, rimCol, 0.42);
  }

  const winDist = sdRoundedBox(px, py, 64, 66, 41, 33, 9);
  if (winDist <= 0) {
    if (winDist > -2.2) {
      rgb = mixRgb(rgb, [148, 163, 184], 0.55);
    } else {
      rgb = mixRgb(rgb, [22, 29, 52], 0.85);
    }

    const bars = [
      { cx: 43, cy: 50, hw: 12, col: [100, 116, 139] },
      { cx: 46, cy: 61, hw: 15, col: [129, 140, 248] },
      { cx: 41, cy: 72, hw: 10, col: [100, 116, 139] },
      { cx: 44, cy: 83, hw: 13, col: [71, 85, 105] },
    ];
    for (const bar of bars) {
      if (sdRoundedBox(px, py, bar.cx, bar.cy, bar.hw, 2.5, 2.2) <= 0) {
        rgb = mixRgb(rgb, bar.col, 0.85);
      }
    }

    const sideDist = sdRoundedBox(px, py, 85.5, 66, 14.5, 28, 5.5);
    if (sideDist <= 0) {
      const sideT = clamp((py - 38) / 56, 0, 1);
      const sideCol = mixRgb([56, 189, 248], [129, 140, 248], sideT);
      rgb = mixRgb(rgb, sideCol, 0.96);
      if (sideDist > -1.4) {
        rgb = mixRgb(rgb, [224, 242, 254], 0.55);
      }
      if (sdRoundedBox(px, py, 85.5, 57, 8.5, 3, 2) <= 0) {
        rgb = mixRgb(rgb, [15, 23, 42], 0.45);
      }
      if (sdRoundedBox(px, py, 83.5, 68, 6.5, 3, 2) <= 0) {
        rgb = mixRgb(rgb, [255, 255, 255], 0.45);
      }
      if (sdRoundedBox(px, py, 85.5, 81, 9, 4, 2.5) <= 0) {
        rgb = mixRgb(rgb, [255, 255, 255], 0.78);
      }
    }
  }

  if (inSparkle(px, py, 96, 33, 15.5)) {
    const starT = clamp((px - 82 + (py - 20)) / 28, 0, 1);
    rgb = mixRgb([254, 240, 138], [251, 146, 60], starT);
  }
  if (inSparkle(px, py, 76, 26, 6.5)) {
    rgb = [254, 249, 195];
  }

  return rgb;
}

const out = Buffer.alloc(OUT_W * OUT_H * 4);
for (let y = 0; y < OUT_H; y++) {
  for (let x = 0; x < OUT_W; x++) {
    let rAcc = 0, gAcc = 0, bAcc = 0, hits = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const px = x + (sx + 0.5) / SS;
        const py = y + (sy + 0.5) / SS;
        const col = samplePixel(px, py);
        if (!col) continue;
        rAcc += col[0];
        gAcc += col[1];
        bAcc += col[2];
        hits++;
      }
    }
    if (hits > 0) {
      const dst = (y * OUT_W + x) * 4;
      out[dst] = Math.min(255, Math.round(rAcc / hits));
      out[dst + 1] = Math.min(255, Math.round(gAcc / hits));
      out[dst + 2] = Math.min(255, Math.round(bAcc / hits));
      out[dst + 3] = Math.round((hits / (SS * SS)) * 255);
    }
  }
}

const outPath = path.resolve("resources/icon.png");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, encodePng(OUT_W, OUT_H, out));
console.log(`Generated original Marketplace icon ${outPath} (${OUT_W}x${OUT_H})`);
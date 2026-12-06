import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// Generates a crisp 128x128 transparent RGBA PNG icon at resources/icon.png.
// When `--from <png>` is passed, performs area-averaged downscaling from the source PNG.
// Otherwise renders the multi-radial Google Antigravity gradient arch procedurally.

const OUT_W = 128;
const OUT_H = 128;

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

function decodePngRgba(filePath) {
  const buf = fs.readFileSync(filePath);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  let pos = 8;
  const idats = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    if (type === "IDAT") idats.push(buf.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const bpp = 4;
  const stride = w * bpp;
  const pixels = Buffer.alloc(h * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[srcOff + x];
      const a = x >= bpp ? pixels[dstOff + x - bpp] : 0;
      const b = y > 0 ? pixels[dstOff - stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[dstOff - stride + x - bpp] : 0;
      let out = val;
      if (f === 1) out = (val + a) & 255;
      else if (f === 2) out = (val + b) & 255;
      else if (f === 3) out = (val + ((a + b) >> 1)) & 255;
      else if (f === 4) out = (val + paeth(a, b, c)) & 255;
      pixels[dstOff + x] = out;
    }
  }
  return { w, h, pixels };
}

function downscaleAreaAverage(srcPath) {
  const { w: sw, h: sh, pixels } = decodePngRgba(srcPath);
  const out = Buffer.alloc(OUT_W * OUT_H * 4);
  for (let y = 0; y < OUT_H; y++) {
    const sy0 = (y * sh) / OUT_H;
    const sy1 = ((y + 1) * sh) / OUT_H;
    for (let x = 0; x < OUT_W; x++) {
      const sx0 = (x * sw) / OUT_W;
      const sx1 = ((x + 1) * sw) / OUT_W;
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0, wSum = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          const weight = wx * wy;
          const off = (sy * sw + sx) * 4;
          const a = pixels[off + 3] / 255;
          rSum += pixels[off] * a * weight;
          gSum += pixels[off + 1] * a * weight;
          bSum += pixels[off + 2] * a * weight;
          aSum += a * weight;
          wSum += weight;
        }
      }
      const dst = (y * OUT_W + x) * 4;
      const alpha = wSum > 0 ? aSum / wSum : 0;
      if (alpha > 0.001) {
        out[dst] = Math.min(255, Math.round(rSum / aSum));
        out[dst + 1] = Math.min(255, Math.round(gSum / aSum));
        out[dst + 2] = Math.min(255, Math.round(bSum / aSum));
        out[dst + 3] = Math.min(255, Math.round(alpha * 255));
      }
    }
  }
  return out;
}

function renderProcedural() {
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const blend = (base, overlay, alpha) => [
    base[0] * (1 - alpha) + overlay[0] * alpha,
    base[1] * (1 - alpha) + overlay[1] * alpha,
    base[2] * (1 - alpha) + overlay[2] * alpha,
  ];
  const radial = (px, py, cx, cy, r, c0, op0, c1, op1) => {
    const t = clamp(Math.hypot(px - cx, py - cy) / r, 0, 1);
    const col = [
      c0[0] + (c1[0] - c0[0]) * t,
      c0[1] + (c1[1] - c0[1]) * t,
      c0[2] + (c1[2] - c0[2]) * t,
    ];
    return { col, alpha: op0 + (op1 - op0) * t };
  };
  const colorAt = (x, y) => {
    const ux = (x / OUT_W) * 113;
    const uy = (y / OUT_H) * 113;
    let rgb = [0x31, 0x86, 0xff];
    for (const layer of [
      radial(ux, uy, 34, 40, 34, [0x4a, 0xb8, 0x52], 0.95, [0x31, 0x86, 0xff], 0),
      radial(ux, uy, 77, 34, 36, [0xf0, 0x45, 0x38], 0.95, [0x31, 0x86, 0xff], 0),
      radial(ux, uy, 55, 18, 24, [0xfb, 0xbc, 0x05], 1.0, [0xf5, 0x98, 0x27], 0),
      radial(ux, uy, 56, 64, 34, [0x31, 0x86, 0xff], 0.92, [0x31, 0x86, 0xff], 0),
    ]) {
      rgb = blend(rgb, layer.col, layer.alpha);
    }
    return rgb;
  };
  const cubic = (p0, p1, p2, p3, t) => {
    const mt = 1 - t;
    return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
  };
  const curves = [
    [[89.6992, 93.695], [94.3659, 97.195], [101.366, 94.8617], [94.9492, 88.445]],
    [[94.9492, 88.445], [75.6992, 69.7783], [79.7825, 18.445], [55.8659, 18.445]],
    [[55.8659, 18.445], [31.9492, 18.445], [36.0325, 69.7783], [16.7825, 88.445]],
    [[16.7825, 88.445], [9.78251, 95.445], [17.3658, 97.195], [22.0325, 93.695]],
    [[22.0325, 93.695], [40.1159, 81.445], [38.9492, 59.8617], [55.8659, 59.8617]],
    [[55.8659, 59.8617], [72.7825, 59.8617], [71.6159, 81.445], [89.6992, 93.695]],
  ];
  const poly = [];
  for (const [p0, p1, p2, p3] of curves) {
    for (let i = 0; i < 40; i++) {
      const t = i / 40;
      poly.push([
        (cubic(p0[0], p1[0], p2[0], p3[0], t) / 113) * OUT_W,
        (cubic(p0[1], p1[1], p2[1], p3[1], t) / 113) * OUT_H,
      ]);
    }
  }
  const inPoly = (x, y) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const out = Buffer.alloc(OUT_W * OUT_H * 4);
  const SS = 4;
  for (let y = 0; y < OUT_H; y++) {
    for (let x = 0; x < OUT_W; x++) {
      let rSum = 0, gSum = 0, bSum = 0, hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          if (!inPoly(px, py)) continue;
          const [r, g, b] = colorAt(px, py);
          rSum += r; gSum += g; bSum += b; hits++;
        }
      }
      if (hits > 0) {
        const dst = (y * OUT_W + x) * 4;
        out[dst] = Math.round(rSum / hits);
        out[dst + 1] = Math.round(gSum / hits);
        out[dst + 2] = Math.round(bSum / hits);
        out[dst + 3] = Math.round((hits / (SS * SS)) * 255);
      }
    }
  }
  return out;
}

const fromIdx = process.argv.indexOf("--from");
const srcPath = fromIdx >= 0 ? process.argv[fromIdx + 1] : undefined;
const rgba = srcPath && fs.existsSync(srcPath) ? downscaleAreaAverage(srcPath) : renderProcedural();
const outPath = path.resolve("resources/icon.png");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, encodePng(OUT_W, OUT_H, rgba));
console.log(`Generated ${outPath} (${OUT_W}x${OUT_H})`);

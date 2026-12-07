// 定位 PNG 中水平条纹的行区间与周期
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const file = process.argv[2];
const buf = readFileSync(file);
let pos = 8, idat = []; let W = 0, H = 0;
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.subarray(pos + 8, pos + 8 + len);
  if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); }
  if (type === 'IDAT') idat.push(data);
  if (type === 'IEND') break;
  pos += 12 + len;
}
const raw = inflateSync(Buffer.concat(idat));
const bpp = 4, stride = W * bpp;
const out = Buffer.alloc(H * stride);
let rp = 0;
for (let y = 0; y < H; y++) {
  const f = raw[rp++];
  const line = raw.subarray(rp, rp + stride);
  rp += stride;
  for (let x = 0; x < stride; x++) {
    const cur = line[x];
    const l = x >= bpp ? out[y * stride + x - bpp] : 0;
    const u = y > 0 ? out[(y - 1) * stride + x] : 0;
    const ul = y > 0 && x >= bpp ? out[(y - 1) * stride + x - bpp] : 0;
    let v;
    if (f === 0) v = cur;
    else if (f === 1) v = cur + l;
    else if (f === 2) v = cur + u;
    else if (f === 3) v = cur + ((l + u) >> 1);
    else { const p = l + u - ul, pa = Math.abs(p - l), pb = Math.abs(p - u), pc = Math.abs(p - ul); const pr = pa <= pb && pa <= pc ? l : pb <= pc ? u : ul; v = cur + pr; }
    out[y * stride + x] = v & 255;
  }
}
const lum = (x, y) => { const o = (y * W + x) * 4; return 0.299 * out[o] + 0.587 * out[o + 1] + 0.114 * out[o + 2]; };
// 每行的"条纹能量":相邻行在中央 60% 宽度上的平均绝对差
const x0 = Math.floor(W * 0.2), x1 = Math.floor(W * 0.8);
const energy = [];
for (let y = 1; y < H; y++) {
  let s = 0;
  for (let x = x0; x < x1; x += 2) s += Math.abs(lum(x, y) - lum(x, y - 1));
  energy.push(s / ((x1 - x0) / 2));
}
// 打印能量条带(每 10 行聚合)
console.log(`${file} ${W}x${H}`);
for (let y = 0; y < H - 1; y += 10) {
  const band = energy.slice(y, y + 10);
  const m = band.reduce((a, b) => a + b, 0) / band.length;
  const bar = '#'.repeat(Math.min(60, Math.round(m)));
  console.log(`y=${String(y).padStart(3)}-${String(y + 9).padStart(3)} energy=${m.toFixed(1).padStart(6)} ${bar}`);
}
// 找能量最高的行间隔周期(在高能量区间内自相关)
const hi = energy.map((e, i) => ({ e, y: i + 1 })).filter((o) => o.e > 12).map((o) => o.y);
if (hi.length) console.log('高能量行范围:', hi[0], '..', hi[hi.length - 1], '共', hi.length, '行');

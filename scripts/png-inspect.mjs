// 简易 PNG 解码 + 行亮度周期分析(诊断 GL 扫描线)
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const file = process.argv[2] ?? 'tmp-verify/gl/gl-06-finish-sample.png';
const buf = readFileSync(file);
let pos = 8;
let width = 0, height = 0, idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.subarray(pos + 8, pos + 8 + len);
  if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); }
  if (type === 'IDAT') idat.push(data);
  if (type === 'IEND') break;
  pos += 12 + len;
}
const raw = inflateSync(Buffer.concat(idat));
const bpp = 4;
const stride = width * bpp;
const out = Buffer.alloc(height * stride);
let rp = 0;
for (let y = 0; y < height; y++) {
  const filter = raw[rp++];
  const line = raw.subarray(rp, rp + stride);
  rp += stride;
  for (let x = 0; x < stride; x++) {
    const cur = line[x];
    const left = x >= bpp ? out[y * stride + x - bpp] : 0;
    const up = y > 0 ? out[(y - 1) * stride + x] : 0;
    const upLeft = y > 0 && x >= bpp ? out[(y - 1) * stride + x - bpp] : 0;
    let v;
    switch (filter) {
      case 0: v = cur; break;
      case 1: v = cur + left; break;
      case 2: v = cur + up; break;
      case 3: v = cur + ((left + up) >> 1); break;
      case 4: {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        const pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        v = cur + pred; break;
      }
      default: throw new Error('filter ' + filter);
    }
    out[y * stride + x] = v & 255;
  }
}
// 行平均亮度(取中间 60% 宽度,避开边缘)
const x0 = Math.floor(width * 0.2), x1 = Math.floor(width * 0.8);
const rowLum = [];
for (let y = 0; y < height; y++) {
  let s = 0, n = 0;
  for (let x = x0; x < x1; x += 2) {
    const o = (y * width + x) * 4;
    s += 0.299 * out[o] + 0.587 * out[o + 1] + 0.114 * out[o + 2];
    n++;
  }
  rowLum.push(s / n);
}
// 找高频行周期:对行亮度做差分,统计相邻行差
let diffSum = 0;
const diffs = [];
for (let y = 1; y < height; y++) { const d = rowLum[y] - rowLum[y - 1]; diffs.push(d); diffSum += Math.abs(d); }
console.log(`${file} ${width}x${height}`);
console.log('行亮度: min', Math.min(...rowLum).toFixed(1), 'max', Math.max(...rowLum).toFixed(1), 'mean', (rowLum.reduce((a, b) => a + b, 0) / height).toFixed(1));
console.log('相邻行平均绝对差:', (diffSum / diffs.length).toFixed(2));
// 打印前 60 行亮度(相对均值的偏移),看周期
const mean = rowLum.reduce((a, b) => a + b, 0) / height;
let profile = '';
for (let y = 0; y < Math.min(80, height); y++) {
  const d = rowLum[y] - mean;
  profile += (d > 6 ? '#' : d > 2 ? '+' : d < -6 ? 'B' : d < -2 ? '-' : '.');
}
console.log('行剖面(#亮 B暗):', profile);
// 自相关找周期
for (const period of [1, 2, 3, 4, 5, 6, 8]) {
  let c = 0, n = 0;
  for (let y = period; y < height; y++) { c += (rowLum[y] - mean) * (rowLum[y - period] - mean); n++; }
  const varr = rowLum.map((v) => (v - mean) ** 2).reduce((a, b) => a + b, 0) / height;
  console.log(`period ${period}: autocorr=${(c / n / varr).toFixed(3)}`);
}

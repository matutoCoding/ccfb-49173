// 裁剪 + 最近邻放大 PNG 区域
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';

const [file, out, x0s, y0s, x1s, y1s, scaleS] = process.argv.slice(2);
const x0 = +x0s, y0 = +y0s, x1 = +x1s, y1 = +y1s, scale = +(scaleS || 3);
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
const src = Buffer.alloc(H * stride);
let rp = 0;
for (let y = 0; y < H; y++) {
  const f = raw[rp++];
  const line = raw.subarray(rp, rp + stride);
  rp += stride;
  for (let x = 0; x < stride; x++) {
    const cur = line[x];
    const l = x >= bpp ? src[y * stride + x - bpp] : 0;
    const u = y > 0 ? src[(y - 1) * stride + x] : 0;
    const ul = y > 0 && x >= bpp ? src[(y - 1) * stride + x - bpp] : 0;
    let v;
    if (f === 0) v = cur; else if (f === 1) v = cur + l; else if (f === 2) v = cur + u;
    else if (f === 3) v = cur + ((l + u) >> 1);
    else { const p = l + u - ul, pa = Math.abs(p - l), pb = Math.abs(p - u), pc = Math.abs(p - ul); const pr = pa <= pb && pa <= pc ? l : pb <= pc ? u : ul; v = cur + pr; }
    src[y * stride + x] = v & 255;
  }
}
const cw = x1 - x0, ch = y1 - y0;
const OW = cw * scale, OH = ch * scale;
const outImg = Buffer.alloc(OH * (1 + OW * 4));
for (let oy = 0; oy < OH; oy++) {
  const sy = y0 + Math.floor(oy / scale);
  outImg[oy * (1 + OW * 4)] = 0;
  for (let ox = 0; ox < OW; ox++) {
    const sx = x0 + Math.floor(ox / scale);
    const si = (sy * W + sx) * 4;
    const di = oy * (1 + OW * 4) + 1 + ox * 4;
    outImg[di] = src[si]; outImg[di + 1] = src[si + 1]; outImg[di + 2] = src[si + 2]; outImg[di + 3] = 255;
  }
}
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(OW, 0); ihdr.writeUInt32BE(OH, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(outImg, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
writeFileSync(out, png);
console.log('wrote', out, OW + 'x' + OH);

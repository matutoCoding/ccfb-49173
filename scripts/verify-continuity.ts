// 对花连续性验证脚本(纯 Node,无 DOM):
//  1. 用 8 块测试荒料烘焙纹理
//  2. 构造对称拼 / 四方连拼 / 错误配对,计算接缝评分
//  3. 输出拼接效果图 PNG 到 tmp-verify/,供肉眼检查
// 运行: npm run verify
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SEED_BLOCKS } from '../src/core/blocks';
import { getBakedTexture } from '../src/core/stone-field';
import {
  buildBookLayout,
  buildFourwayLayout,
  evaluateLayout,
  layoutHealth,
  cellRects,
  composePanelImage,
  type TexProvider,
} from '../src/core/panel';
import type { LayoutState, TextureImage } from '../src/core/types';

const OUT_DIR = new URL('../tmp-verify/', import.meta.url);
mkdirSync(fileURLToPath(OUT_DIR), { recursive: true });

// ---------------- 极简 PNG 编码器 ----------------
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function writePng(path: string, img: TextureImage): void {
  const { width: W, height: H, data } = img;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(path, png);
  console.log('  wrote', path, `${W}x${H}`);
}

// ---------------- 把布局渲染成墙面拼图 ----------------
function renderBoard(layout: LayoutState, scale: number, seamColors: boolean): TextureImage {
  const { wall } = layout;
  const W = Math.round(wall.widthMm * scale);
  const H = Math.round(wall.heightMm * scale);
  const canvas: TextureImage = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  // 背景:深灰缝色
  for (let i = 0; i < W * H; i++) {
    canvas.data[i * 4] = 38;
    canvas.data[i * 4 + 1] = 36;
    canvas.data[i * 4 + 2] = 33;
    canvas.data[i * 4 + 3] = 255;
  }
  const provider: TexProvider = (block, p, longEdge) => getBakedTexture(block, p.slabIndex, p.face, longEdge);
  const blockMap = new Map(SEED_BLOCKS.map((b) => [b.id, b]));
  const rects = cellRects(wall);
  const rectByCell = new Map(rects.map((r) => [`${r.col},${r.row}`, r]));

  for (const p of layout.placements) {
    const r = rectByCell.get(`${p.col},${p.row}`)!;
    const block = blockMap.get(p.blockId)!;
    const pw = Math.max(8, Math.round(r.w * scale));
    const ph = Math.max(8, Math.round(r.h * scale));
    const tex = provider(block, p, 768);
    const panel = composePanelImage(tex, p.tr, r.w / r.h, pw, ph);
    const dx = Math.round(r.x * scale);
    const dy = Math.round(r.y * scale);
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const tx = dx + x;
        const ty = dy + y;
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const si = (y * pw + x) * 4;
        const di = (ty * W + tx) * 4;
        canvas.data[di] = panel.data[si];
        canvas.data[di + 1] = panel.data[si + 1];
        canvas.data[di + 2] = panel.data[si + 2];
        canvas.data[di + 3] = 255;
      }
    }
  }

  if (seamColors) {
    const reports = evaluateLayout(layout, SEED_BLOCKS, provider, 160);
    const scoreByKey = new Map(reports.map((r) => [r.key, r.score]));
    const byCell = new Map(layout.placements.map((p) => [`${p.col},${p.row}`, p]));
    const paintLine = (x0: number, y0: number, x1: number, y1: number, score: number) => {
      const green = score >= 78;
      const col = green ? [46, 204, 113] : score >= 60 ? [241, 196, 15] : [231, 76, 60];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = Math.round(x0 + (x1 - x0) * t);
        const y = Math.round(y0 + (y1 - y0) * t);
        for (let k = -2; k <= 2; k++) {
          const px = x + (y1 === y0 ? 0 : k);
          const py = y + (x1 === x0 ? 0 : k);
          if (px < 0 || py < 0 || px >= W || py >= H) continue;
          const o = (py * W + px) * 4;
          canvas.data[o] = col[0]; canvas.data[o + 1] = col[1]; canvas.data[o + 2] = col[2]; canvas.data[o + 3] = 255;
        }
      }
    };
    for (const p of layout.placements) {
      const r = rectByCell.get(`${p.col},${p.row}`)!;
      const right = byCell.get(`${p.col + 1},${p.row}`);
      if (right) {
        const rr = rectByCell.get(`${right.col},${right.row}`)!;
        const key = `${p.id}>>${right.id}`;
        const sc = scoreByKey.get(key) ?? 0;
        const sx = Math.round((r.x + r.w + (rr.x - (r.x + r.w)) / 2) * scale);
        paintLine(sx, Math.round(r.y * scale), sx, Math.round((r.y + r.h) * scale), sc);
      }
      const down = byCell.get(`${p.col},${p.row + 1}`);
      if (down) {
        const dr = rectByCell.get(`${down.col},${down.row}`)!;
        const key = `${p.id}>>${down.id}`;
        const sc = scoreByKey.get(key) ?? 0;
        const sy = Math.round((r.y + r.h + (dr.y - (r.y + r.h)) / 2) * scale);
        paintLine(Math.round(r.x * scale), sy, Math.round((r.x + r.w) * scale), sy, sc);
      }
    }
  }
  return canvas;
}

function printReport(name: string, layout: LayoutState): void {
  const provider: TexProvider = (block, p, le) => getBakedTexture(block, p.slabIndex, p.face, le);
  const reports = evaluateLayout(layout, SEED_BLOCKS, provider, 200);
  const h = layoutHealth(reports);
  console.log(`\n=== ${name} ===  接缝 ${h.total} 条, 平均 ${h.avg}, 最低 ${h.min}, 达标 ${h.matched}/${h.total}`);
  for (const r of reports) {
    console.log(
      `  [${r.orientation}] score=${String(r.score).padStart(3)} ΔRGB=${String(r.colorDist).padStart(5)} corr=${r.corr.toFixed(3)} ${r.matched ? '✓ 对花' : '✗ 错位'}  ${r.a.slice(-6)} -> ${r.b.slice(-6)}`,
    );
  }
}

// ---------------- 场景 ----------------
const b1 = SEED_BLOCKS[0]; // 爵士白 4x2 默认墙
const wallDefault = { widthMm: 6000, heightMm: 3000, cols: 4, rows: 2, gapMm: 3 };
const bookDefault: LayoutState = { wall: wallDefault, mode: 'book', finish: 'polished', blockId: b1.id, placements: buildBookLayout(wallDefault, b1) };
printReport('默认 爵士白 4列x2行 对称拼链', bookDefault);
writePng(fileURLToPath(new URL('book-default.png', OUT_DIR)), renderBoard(bookDefault, 0.22, true));

const b2 = SEED_BLOCKS[1]; // 鱼肚白 2x2 四方
const wall22 = { widthMm: 4800, heightMm: 3600, cols: 2, rows: 2, gapMm: 4 };
const four: LayoutState = { wall: wall22, mode: 'fourway', finish: 'polished', blockId: b2.id, placements: buildFourwayLayout(wall22, b2) };
printReport('鱼肚白 2x2 四方连拼', four);
writePng(fileURLToPath(new URL('fourway-calacatta.png', OUT_DIR)), renderBoard(four, 0.3, true));

// 爵士白 1x4 横向对称拼(最典型背景墙)
const wall14 = { widthMm: 6400, heightMm: 1800, cols: 4, rows: 1, gapMm: 3 };
const book14: LayoutState = { wall: wall14, mode: 'book', finish: 'polished', blockId: b1.id, placements: buildBookLayout(wall14, b1) };
printReport('爵士白 1行x4列 对称拼', book14);
writePng(fileURLToPath(new URL('book-row-jazz.png', OUT_DIR)), renderBoard(book14, 0.28, true));

// 波斯红玉 2x2 四方
const b7 = SEED_BLOCKS[6];
const fourRed: LayoutState = { wall: { widthMm: 4400, heightMm: 3200, cols: 2, rows: 2, gapMm: 4 }, mode: 'fourway', finish: 'polished', blockId: b7.id, placements: buildFourwayLayout({ widthMm: 4400, heightMm: 3200, cols: 2, rows: 2, gapMm: 4 }, b7) };
printReport('波斯红玉 2x2 四方连拼', fourRed);
writePng(fileURLToPath(new URL('fourway-red.png', OUT_DIR)), renderBoard(fourRed, 0.32, true));

// 错误配对对照:把第二块板换成蒙古黑(不同品种)接在爵士白旁边
const wrong: LayoutState = {
  wall: wall14, mode: 'free', finish: 'polished', blockId: b1.id,
  placements: book14.placements.map((p, i) => (i === 1 ? { ...p, blockId: SEED_BLOCKS[7].id, slabIndex: 3, face: 0 as const, tr: { ...p.tr, flipH: false } } : p)),
};
// 注意:evaluateLayout 的 blocks 列表需包含两块
printReport('错误配对对照(爵士白旁接蒙古黑)', wrong);
{
  const provider: TexProvider = (block, p, le) => getBakedTexture(block, p.slabIndex, p.face, le);
  const reports = evaluateLayout(wrong, [b1, SEED_BLOCKS[7]], provider, 200);
  for (const r of reports.slice(0, 2)) {
    console.log(`  错误缝 score=${r.score} ΔRGB=${r.colorDist} corr=${r.corr}`);
  }
}

// 8 块荒料各自第一张板缩略图 contact sheet
{
  const TW = 256, TH = 160, PAD = 8, COLS = 4;
  const rows = 2;
  const sheet: TextureImage = { width: COLS * (TW + PAD) + PAD, height: rows * (TH + PAD + 22) + PAD, data: new Uint8ClampedArray((COLS * (TW + PAD) + PAD) * (rows * (TH + PAD + 22) + PAD) * 4) };
  sheet.data.fill(245);
  const { bakeBlockThumb } = await import('../src/core/stone-field');
  SEED_BLOCKS.forEach((b, i) => {
    const thumb = bakeBlockThumb(b, 256);
    const col = i % COLS, row = Math.floor(i / COLS);
    const ox = PAD + col * (TW + PAD);
    const oy = PAD + row * (TH + PAD + 22);
    for (let y = 0; y < TH; y++) {
      for (let x = 0; x < TW; x++) {
        const sx = Math.min(thumb.width - 1, Math.floor((x / TW) * thumb.width));
        const sy = Math.min(thumb.height - 1, Math.floor((y / TH) * thumb.height));
        const si = (sy * thumb.width + sx) * 4;
        const di = ((oy + y) * sheet.width + ox + x) * 4;
        sheet.data[di] = thumb.data[si]; sheet.data[di + 1] = thumb.data[si + 1]; sheet.data[di + 2] = thumb.data[si + 2]; sheet.data[di + 3] = 255;
      }
    }
  });
  writePng(fileURLToPath(new URL('blocks-contact.png', OUT_DIR)), sheet);
}

console.log('\n验证完成,PNG 位于 tmp-verify/');

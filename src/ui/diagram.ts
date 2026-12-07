// ============================================================
// 订单排版图:高清 Canvas 绘制(纹理 + 接缝评分 + 尺寸标注 + 用料表)
// 用于订单详情、PNG 导出与打印。
// ============================================================

import type { MaterialStats, OrderRecord, SeamReport } from '../core/types';
import { FINISHES } from '../core/types';
import { slabsOf } from '../core/blocks';
import { cellRects } from '../core/panel';
import { placementImage, clearPanelImageCache } from './panel-images';
import { canvasFromImage, formatDate } from './dom';

const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
const MONO = '"JetBrains Mono",Consolas,monospace';

function scoreColor(s: number): string {
  return s >= 78 ? '#1f9d63' : s >= 60 ? '#d99a1f' : '#cf4f43';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 仅绘制墙面拼图(订单列表缩略图用) */
export function renderLayoutThumb(canvas: HTMLCanvasElement, order: Pick<OrderRecord, 'layout' | 'blocks'>): void {
  const { layout, blocks } = order;
  const W = 300;
  const H = 168;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#262421';
  ctx.fillRect(0, 0, W, H);
  const scale = Math.min((W - 10) / layout.wall.widthMm, (H - 10) / layout.wall.heightMm);
  const bw = layout.wall.widthMm * scale;
  const bh = layout.wall.heightMm * scale;
  const ox = (W - bw) / 2;
  const oy = (H - bh) / 2;
  const blockMap = new Map(blocks.map((b) => [b.id, b]));
  const rects = cellRects(layout.wall);
  const rectByCell = new Map(rects.map((r) => [`${r.col},${r.row}`, r]));
  for (const p of layout.placements) {
    const r = rectByCell.get(`${p.col},${p.row}`);
    const block = blockMap.get(p.blockId);
    if (!r || !block) continue;
    const px = Math.max(24, Math.round(Math.max(r.w, r.h) * scale * 2));
    const img = placementImage(block, p, layout.wall, px);
    const c = canvasFromImage(img);
    ctx.drawImage(c, ox + r.x * scale, oy + r.y * scale, r.w * scale, r.h * scale);
  }
}

/** 绘制完整订单排版图到给定 canvas(内部按 2x 提高清晰度) */
export function renderOrderDiagram(canvas: HTMLCanvasElement, order: OrderRecord, seams: SeamReport[], stats: MaterialStats): void {
  const { layout } = order;
  const { wall } = layout;
  const SCALE2 = 2; // 超采样
  const W = 1800;
  const marginL = 120;
  const topY = 196;
  const maxBoardW = W - marginL - 70;
  const maxBoardH = 760;
  const scale = Math.min(maxBoardW / wall.widthMm, maxBoardH / wall.heightMm);
  const boardW = wall.widthMm * scale;
  const boardH = wall.heightMm * scale;
  const bx = marginL;
  const by = topY;
  const footerY = by + boardH + 150;
  const H = footerY + 150;

  canvas.width = W * SCALE2;
  canvas.height = H * SCALE2;
  canvas.style.aspectRatio = `${W} / ${H}`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE2, SCALE2);

  // 背景
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#d8d2c4';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, W - 36, H - 36);

  // ---- 标题区 ----
  ctx.fillStyle = '#23262c';
  ctx.font = `700 38px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('石材大板排版图', 52, 78);
  ctx.fillStyle = '#b08a44';
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText('STONE SLAB LAYOUT · 对花连纹预览', 54, 108);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#23262c';
  ctx.font = `700 22px ${MONO}`;
  ctx.fillText(order.code, W - 52, 72);
  ctx.fillStyle = '#8a8f98';
  ctx.font = `15px ${FONT}`;
  ctx.fillText(`下单时间 ${formatDate(order.createdAt)}`, W - 52, 100);
  ctx.textAlign = 'left';

  // 信息条
  const finishName = FINISHES.find((f) => f.id === layout.finish)?.name ?? layout.finish;
  const info = [
    ['客户', order.customer],
    ['项目', order.project],
    ['表面工艺', finishName],
    ['墙面尺寸', `${wall.widthMm} × ${wall.heightMm} mm`],
    ['分格', `${wall.cols} 列 × ${wall.rows} 行 · 缝 ${wall.gapMm}mm`],
  ];
  let ix = 52;
  const iy = 140;
  ctx.font = `14px ${FONT}`;
  for (const [k, v] of info) {
    ctx.fillStyle = '#8a8f98';
    ctx.fillText(k, ix, iy);
    ctx.fillStyle = '#23262c';
    ctx.font = `600 15px ${FONT}`;
    const tw = ctx.measureText(v).width;
    ctx.fillText(v, ix + 44, iy);
    ctx.font = `14px ${FONT}`;
    ix += 44 + tw + 34;
    if (ix > W - 260) { ix = 52; }
  }
  ctx.strokeStyle = '#e2ddd2';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(52, 162);
  ctx.lineTo(W - 52, 162);
  ctx.stroke();

  // ---- 墙面棋盘 ----
  ctx.save();
  ctx.shadowColor = 'rgba(20,22,28,.25)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#262421';
  roundRect(ctx, bx - 6, by - 6, boardW + 12, boardH + 12, 6);
  ctx.fill();
  ctx.restore();

  const blockMap = new Map(order.blocks.map((b) => [b.id, b]));
  const rects = cellRects(wall);
  const rectByCell = new Map(rects.map((r) => [`${r.col},${r.row}`, r]));
  const slabCodeOf = (blockId: string, si: number): string => {
    const b = blockMap.get(blockId);
    if (!b) return `S${si + 1}`;
    const list = slabsOf(b);
    const s = list[Math.min(si, list.length - 1)];
    return `${b.id}·${String(si + 1).padStart(2, '0')}`;
  };

  for (const p of layout.placements) {
    const r = rectByCell.get(`${p.col},${p.row}`);
    const block = blockMap.get(p.blockId);
    if (!r || !block) continue;
    const dx = bx + r.x * scale;
    const dy = by + r.y * scale;
    const dw = r.w * scale;
    const dh = r.h * scale;
    const cellLong = Math.min(1100, Math.max(420, Math.round(Math.max(r.w, r.h) * scale * 1.4)));
    const img = placementImage(block, p, wall, cellLong);
    const c = canvasFromImage(img);
    ctx.save();
    roundRect(ctx, dx, dy, dw, dh, 2);
    ctx.clip();
    ctx.drawImage(c, dx, dy, dw, dh);
    ctx.restore();

    // 板号标签
    const label = slabCodeOf(p.blockId, p.slabIndex) + (p.face === 1 ? ' 高面' : ' 低面');
    ctx.font = `600 12px ${MONO}`;
    const lw = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(15,16,20,.72)';
    roundRect(ctx, dx + 7, dy + 7, lw, 24, 12);
    ctx.fill();
    ctx.fillStyle = '#f0ece2';
    ctx.fillText(label, dx + 15, dy + 23);
  }

  // ---- 接缝评分标注 ----
  const scoreByKey = new Map(seams.map((s) => [s.key, s]));
  const byCell = new Map(layout.placements.map((p) => [`${p.col},${p.row}`, p]));
  const drawBadge = (x: number, y: number, score: number) => {
    const text = `${score}`;
    ctx.font = `700 13px ${MONO}`;
    const tw = ctx.measureText(text).width + 18;
    ctx.fillStyle = scoreColor(score);
    roundRect(ctx, x - tw / 2, y - 12, tw, 24, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 5);
    ctx.textAlign = 'left';
  };
  for (const p of layout.placements) {
    const r = rectByCell.get(`${p.col},${p.row}`)!;
    const right = byCell.get(`${p.col + 1},${p.row}`);
    if (right) {
      const rr = rectByCell.get(`${right.col},${right.row}`)!;
      const sx = bx + (r.x + r.w + (rr.x - (r.x + r.w)) / 2) * scale;
      const sy = by + (r.y + r.h / 2) * scale;
      const rep = scoreByKey.get(`${p.id}>>${right.id}`);
      ctx.strokeStyle = rep ? scoreColor(rep.score) : '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(sx, by + r.y * scale);
      ctx.lineTo(sx, by + (r.y + r.h) * scale);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (rep) drawBadge(sx, sy, rep.score);
    }
    const down = byCell.get(`${p.col},${p.row + 1}`);
    if (down) {
      const dr = rectByCell.get(`${down.col},${down.row}`)!;
      const sy = by + (r.y + r.h + (dr.y - (r.y + r.h)) / 2) * scale;
      const sx = bx + (r.x + r.w / 2) * scale;
      const rep = scoreByKey.get(`${p.id}>>${down.id}`);
      ctx.strokeStyle = rep ? scoreColor(rep.score) : '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(bx + r.x * scale, sy);
      ctx.lineTo(bx + (r.x + r.w) * scale, sy);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (rep) drawBadge(sx, sy, rep.score);
    }
  }

  // ---- 尺寸标注 ----
  const dimY = by + boardH + 52;
  ctx.strokeStyle = '#6b6558';
  ctx.fillStyle = '#6b6558';
  ctx.lineWidth = 1.4;
  // 总宽
  ctx.beginPath();
  ctx.moveTo(bx, dimY);
  ctx.lineTo(bx + boardW, dimY);
  ctx.moveTo(bx, dimY - 7); ctx.lineTo(bx, dimY + 7);
  ctx.moveTo(bx + boardW, dimY - 7); ctx.lineTo(bx + boardW, dimY + 7);
  ctx.stroke();
  ctx.font = `600 15px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(`总宽 ${wall.widthMm} mm`, bx + boardW / 2, dimY + 24);
  // 列分格
  const cw = wall.widthMm / wall.cols;
  ctx.font = `12px ${MONO}`;
  for (let c = 0; c < wall.cols; c++) {
    const x = bx + (c + 0.5) * cw * scale;
    ctx.fillStyle = '#9a9384';
    ctx.fillText(`${Math.round(cw)}`, x, dimY - 10);
  }
  // 总高(左侧竖排)
  const dimX = bx - 46;
  ctx.strokeStyle = '#6b6558';
  ctx.fillStyle = '#6b6558';
  ctx.beginPath();
  ctx.moveTo(dimX, by);
  ctx.lineTo(dimX, by + boardH);
  ctx.moveTo(dimX - 7, by); ctx.lineTo(dimX + 7, by);
  ctx.moveTo(dimX - 7, by + boardH); ctx.lineTo(dimX + 7, by + boardH);
  ctx.stroke();
  ctx.save();
  ctx.translate(dimX - 16, by + boardH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `600 15px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(`总高 ${wall.heightMm} mm`, 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';

  // ---- 底部用料统计 ----
  ctx.strokeStyle = '#e2ddd2';
  ctx.beginPath();
  ctx.moveTo(52, footerY - 26);
  ctx.lineTo(W - 52, footerY - 26);
  ctx.stroke();

  const health = seams.length
    ? `对花评分 平均 ${Math.round(seams.reduce((s, r) => s + r.score, 0) / seams.length)} / 最低 ${Math.min(...seams.map((r) => r.score))} / 达标 ${seams.filter((r) => r.matched).length}/${seams.length}`
    : '暂无接缝评分';
  ctx.fillStyle = '#23262c';
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText('用料与切割统计', 52, footerY + 8);
  ctx.fillStyle = '#4a4f58';
  ctx.font = `14px ${FONT}`;
  const m2 = (mm2: number) => (mm2 / 1e6).toFixed(2);
  const lines = [
    `墙面面积 ${m2(stats.wallAreaMm2)} ㎡ · 板片 ${stats.panelCount} 块 · 耗用大板 ${stats.slabCount} 张(去重)`,
    `大板总面积 ${m2(stats.slabAreaMm2)} ㎡ · 成品面积 ${m2(stats.finishedAreaMm2)} ㎡ · 锯缝损耗 ${m2(stats.kerfAreaMm2)} ㎡ · 边角余料 ${m2(stats.offcutAreaMm2)} ㎡`,
    `综合损耗率 ${(stats.wasteRate * 100).toFixed(1)}% · 锯切总长度 ${(stats.kerfTotalMm / 1000).toFixed(1)} m`,
    health,
  ];
  lines.forEach((ln, i) => ctx.fillText(ln, 52, footerY + 40 + i * 26));

  // 右下签认栏
  ctx.strokeStyle = '#cfc8b8';
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = '#8a8f98';
  const signX = W - 360;
  const signY = footerY + 40;
  ctx.fillText('销售确认:', signX, signY);
  ctx.beginPath(); ctx.moveTo(signX, signY + 26); ctx.lineTo(W - 52, signY + 26); ctx.stroke();
  ctx.fillText('车间下料:', signX, signY + 78);
  ctx.beginPath(); ctx.moveTo(signX, signY + 104); ctx.lineTo(W - 52, signY + 104); ctx.stroke();
  ctx.fillText('质检对花:', signX, signY + 156);
  ctx.beginPath(); ctx.moveTo(signX, signY + 182); ctx.lineTo(W - 52, signY + 182); ctx.stroke();

  // 左下角系统水印
  ctx.fillStyle = '#b08a44';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText('石纹工坊 · 石材大板排版与抛光预览系统', 52, H - 40);

  // 释放缓存的 canvas 引用无需处理
  void clearPanelImageCache;
}

export function diagramDataURL(order: OrderRecord, seams: SeamReport[], stats: MaterialStats): string {
  const c = document.createElement('canvas');
  renderOrderDiagram(c, order, seams, stats);
  return c.toDataURL('image/png');
}

/** 打印排版图:打开新窗口写入图片并调起打印 */
export function printDiagram(order: OrderRecord, seams: SeamReport[], stats: MaterialStats): void {
  const url = diagramDataURL(order, seams, stats);
  const win = window.open('', '_blank');
  if (!win) {
    // 弹窗被拦截时退化为下载
    const a = document.createElement('a');
    a.href = url;
    a.download = `${order.code}-排版图.png`;
    a.click();
    return;
  }
  win.document.write(`<!doctype html><html><head><title>${order.code} 排版图</title><style>
    body{margin:0;display:grid;place-items:center;background:#eee;font-family:"Microsoft YaHei",sans-serif}
    img{max-width:100%;height:auto;background:#fff;box-shadow:0 4px 24px rgba(0,0,0,.2)}
    @media print{body{background:#fff}img{box-shadow:none;width:100%}}
  </style></head><body><img src="${url}" onload="setTimeout(()=>{window.print()},300)"></body></html>`);
  win.document.close();
}

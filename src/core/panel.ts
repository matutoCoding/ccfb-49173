// ============================================================
// 排版核心:面板变换 / 纯 TS 合成 / 接缝对花评分 / 自动排布。
// 评分直接基于"合成后画面"的接缝边缘剖面,与浏览器 Canvas、
// WebGL 预览走同一套映射,保证所见即所评。
// ============================================================

import type {
  BlockRecord,
  LayoutState,
  PanelTransform,
  Placement,
  SeamReport,
  TextureImage,
  WallConfig,
} from './types';
import { defaultTransform } from './types';
import { slabsOf } from './blocks';

// ---------------- 墙面分格几何(mm) ----------------

export interface CellRect {
  col: number;
  row: number;
  /** 格子占位(含缝)左上坐标,墙中心为原点时另行换算 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 实际板片尺寸(扣缝) */
  pw: number;
  ph: number;
}

/** 每格的名义宽高(按列/行均分墙尺寸) */
export function cellPitch(wall: WallConfig): { cw: number; ch: number } {
  return { cw: wall.widthMm / wall.cols, ch: wall.heightMm / wall.rows };
}

/** 实际板片尺寸(扣除板缝) */
export function panelSize(wall: WallConfig): { pw: number; ph: number } {
  const pw = (wall.widthMm - wall.gapMm * Math.max(0, wall.cols - 1)) / wall.cols;
  const ph = (wall.heightMm - wall.gapMm * Math.max(0, wall.rows - 1)) / wall.rows;
  return { pw, ph };
}

/** 以墙左上角为原点的格子矩形(板片本身,已扣缝并居中于格位) */
export function cellRects(wall: WallConfig): CellRect[] {
  const { cw, ch } = cellPitch(wall);
  const { pw, ph } = panelSize(wall);
  const rects: CellRect[] = [];
  for (let row = 0; row < wall.rows; row++) {
    for (let col = 0; col < wall.cols; col++) {
      const gx = col * cw;
      const gy = row * ch;
      rects.push({
        col,
        row,
        x: gx + (cw - pw) / 2,
        y: gy + (ch - ph) / 2,
        w: pw,
        h: ph,
        pw,
        ph,
      });
    }
  }
  return rects;
}

export function cellAspect(wall: WallConfig): number {
  const { pw, ph } = panelSize(wall);
  return pw / ph;
}

// ---------------- 裁剪框推导 ----------------

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * 由变换 + 格子宽高比 + 大板宽高比推导源裁剪框(UV,左上原点)。
 * zoom=1 时为 cover 铺满;旋转 90/270 时自动交换轴向。
 */
export function computeCropRect(tr: PanelTransform, cellAspect: number, slabAspect: number): CropRect {
  const swapped = tr.rot === 90 || tr.rot === 270;
  // 裁剪框物理宽高比 pa = (cw/ch) * slabAspect
  // 无旋转: pa = cellAspect; 旋转: 输出宽高比 = 1/pa
  const targetPA = swapped ? 1 / cellAspect : cellAspect;
  const k = targetPA / slabAspect; // cw / ch
  let bw: number, bh: number;
  if (k >= 1) {
    bw = 1;
    bh = 1 / k;
  } else {
    bh = 1;
    bw = k;
  }
  const zoom = Math.max(1, tr.zoom);
  let cw = bw / zoom;
  let ch = bh / zoom;
  cw = Math.min(1, cw);
  ch = Math.min(1, ch);
  // 平移:在可移动范围内偏移中心
  const cx = 0.5 + tr.panX * (1 - cw) * 0.5;
  const cy = 0.5 + tr.panY * (1 - ch) * 0.5;
  const x = clamp01(cx - cw / 2);
  const y = clamp01(cy - ch / 2);
  return { x, y, w: cw, h: ch };
}

/** 输出像素 UV(左上原点)→ 裁剪局部 UV(经旋转/镜像逆映射) */
export function outputToCropUV(u: number, v: number, tr: PanelTransform): [number, number] {
  const fh = tr.flipH;
  const fv = tr.flipV;
  switch (tr.rot) {
    case 0:
      return [fh ? 1 - u : u, fv ? 1 - v : v];
    case 90:
      return [fh ? v : 1 - v, fv ? 1 - u : u];
    case 180:
      return [fh ? u : 1 - u, fv ? v : 1 - v];
    default:
      return [fh ? 1 - v : v, fv ? u : 1 - u];
  }
}

function sampleBilinear(tex: TextureImage, su: number, sv: number): [number, number, number] {
  const W = tex.width;
  const H = tex.height;
  const fx = su * W - 0.5;
  const fy = sv * H - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const cx0 = Math.min(W - 1, Math.max(0, x0));
  const cx1 = Math.min(W - 1, Math.max(0, x0 + 1));
  const cy0 = Math.min(H - 1, Math.max(0, y0));
  const cy1 = Math.min(H - 1, Math.max(0, y0 + 1));
  const d = tex.data;
  const i00 = (cy0 * W + cx0) * 4;
  const i10 = (cy0 * W + cx1) * 4;
  const i01 = (cy1 * W + cx0) * 4;
  const i11 = (cy1 * W + cx1) * 4;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const top = d[i00 + c] * (1 - tx) + d[i10 + c] * tx;
    const bot = d[i01 + c] * (1 - tx) + d[i11 + c] * tx;
    out[c] = top * (1 - ty) + bot * ty;
  }
  return out;
}

/** 纯 TS 合成:把原始大板纹理按变换裁剪/旋转/镜像后绘制到输出图 */
export function composePanelImage(
  tex: TextureImage,
  tr: PanelTransform,
  cellAspect: number,
  outW: number,
  outH: number,
): TextureImage {
  const crop = computeCropRect(tr, cellAspect, tex.width / tex.height);
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let oy = 0; oy < outH; oy++) {
    const v = (oy + 0.5) / outH;
    for (let ox = 0; ox < outW; ox++) {
      const u = (ox + 0.5) / outW;
      const [cu, cv] = outputToCropUV(u, v, tr);
      const su = crop.x + cu * crop.w;
      const sv = crop.y + cv * crop.h;
      const [r, g, b] = sampleBilinear(tex, su, sv);
      const o = (oy * outW + ox) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
  return { width: outW, height: outH, data: out };
}

// ---------------- 接缝边缘剖面与评分 ----------------

export type CellEdge = 'l' | 'r' | 't' | 'b';

const SCORE_N = 128;

/** 从合成图提取某条边的 RGB 剖面(沿边方向 N 点,条带平均) */
export function extractEdgeProfile(img: TextureImage, edge: CellEdge, n = SCORE_N, stripPx = 4): Float32Array {
  const { width: W, height: H, data } = img;
  const prof = new Float32Array(n * 3);
  const horizontal = edge === 't' || edge === 'b';
  for (let i = 0; i < n; i++) {
    const p = (i + 0.5) / n;
    let accR = 0, accG = 0, accB = 0, cnt = 0;
    for (let s = 0; s < stripPx; s++) {
      let x: number, y: number;
      if (horizontal) {
        x = Math.min(W - 1, Math.floor(p * W));
        y = edge === 't' ? s : H - 1 - s;
      } else {
        x = edge === 'l' ? s : W - 1 - s;
        y = Math.min(H - 1, Math.floor(p * H));
      }
      const o = (y * W + x) * 4;
      accR += data[o];
      accG += data[o + 1];
      accB += data[o + 2];
      cnt++;
    }
    prof[i * 3] = accR / cnt;
    prof[i * 3 + 1] = accG / cnt;
    prof[i * 3 + 2] = accB / cnt;
  }
  return prof;
}

function pearson(a: Float32Array, b: Float32Array, n: number, stride = 3, channel = 0): number {
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i * stride + channel];
    mb += b[i * stride + channel];
  }
  ma /= n;
  mb /= n;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i * stride + channel] - ma;
    const db = b[i * stride + channel] - mb;
    cov += da * db;
    va += da * da;
    vb += db * db;
  }
  if (va < 1e-6 || vb < 1e-6) return 0;
  return Math.max(-1, Math.min(1, cov / Math.sqrt(va * vb)));
}

export interface SeamScore {
  score: number;
  colorDist: number;
  corr: number;
}

/** 比较两段已按屏幕方向对齐的边缘剖面 */
export function compareProfiles(pa: Float32Array, pb: Float32Array, n = SCORE_N): SeamScore {
  let distSum = 0;
  for (let i = 0; i < n; i++) {
    const dr = pa[i * 3] - pb[i * 3];
    const dg = pa[i * 3 + 1] - pb[i * 3 + 1];
    const db = pa[i * 3 + 2] - pb[i * 3 + 2];
    distSum += Math.sqrt(dr * dr + dg * dg + db * db);
  }
  const colorDist = distSum / n;
  // 亮度结构相关(对纹路对齐最敏感)
  const la = new Float32Array(n);
  const lb = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    la[i] = 0.299 * pa[i * 3] + 0.587 * pa[i * 3 + 1] + 0.114 * pa[i * 3 + 2];
    lb[i] = 0.299 * pb[i * 3] + 0.587 * pb[i * 3 + 1] + 0.114 * pb[i * 3 + 2];
  }
  const corr = pearson(la, lb, n, 1, 0);
  const colorScore = clamp01(1 - colorDist / 78);
  const structScore = (corr + 1) / 2;
  const score = Math.round(100 * (0.45 * colorScore + 0.55 * structScore));
  return { score: Math.max(0, Math.min(100, score)), colorDist, corr };
}

export const SEAM_MATCH_THRESHOLD = 78;

// ---------------- 布局评估 ----------------

export type TexProvider = (block: BlockRecord, p: Placement, longEdge: number) => TextureImage;

export function evaluateLayout(layout: LayoutState, blocks: BlockRecord[], provider: TexProvider, scoreRes = 200): SeamReport[] {
  const blockMap = new Map(blocks.map((b) => [b.id, b]));
  const aspect = cellAspect(layout.wall);
  const { pw, ph } = panelSize(layout.wall);
  const longEdge = Math.round(Math.max(pw, ph) / Math.min(pw, ph) >= 1 ? scoreRes : scoreRes);
  void longEdge;
  const outW = pw >= ph ? scoreRes : Math.round(scoreRes * (pw / ph));
  const outH = pw >= ph ? Math.round(scoreRes * (ph / pw)) : scoreRes;

  const byCell = new Map<string, Placement>();
  for (const p of layout.placements) byCell.set(`${p.col},${p.row}`, p);

  const composed = new Map<string, TextureImage>();
  const getComposed = (p: Placement): TextureImage => {
    const key = p.id;
    let img = composed.get(key);
    if (img) return img;
    const block = blockMap.get(p.blockId);
    if (!block) {
      img = { width: outW, height: outH, data: new Uint8ClampedArray(outW * outH * 4).fill(200) };
    } else {
      const tex = provider(block, p, 320);
      img = composePanelImage(tex, p.tr, aspect, outW, outH);
    }
    composed.set(key, img);
    return img;
  };

  const reports: SeamReport[] = [];
  const pushPair = (a: Placement, b: Placement, orientation: 'v' | 'h', edgeA: CellEdge, edgeB: CellEdge) => {
    const ia = getComposed(a);
    const ib = getComposed(b);
    const pa = extractEdgeProfile(ia, edgeA);
    const pb = extractEdgeProfile(ib, edgeB);
    const s = compareProfiles(pa, pb);
    reports.push({
      key: `${a.id}>>${b.id}`,
      orientation,
      a: a.id,
      b: b.id,
      score: s.score,
      colorDist: Math.round(s.colorDist * 10) / 10,
      corr: Math.round(s.corr * 1000) / 1000,
      matched: s.score >= SEAM_MATCH_THRESHOLD,
    });
  };

  for (const p of layout.placements) {
    const right = byCell.get(`${p.col + 1},${p.row}`);
    if (right) pushPair(p, right, 'v', 'r', 'l');
    const down = byCell.get(`${p.col},${p.row + 1}`);
    if (down) pushPair(p, down, 'h', 'b', 't');
  }
  return reports.sort((x, y) => x.score - y.score);
}

/** 布局整体对花健康度 */
export function layoutHealth(reports: SeamReport[]): { avg: number; min: number; matched: number; total: number } {
  if (reports.length === 0) return { avg: 100, min: 100, matched: 0, total: 0 };
  const avg = Math.round(reports.reduce((s, r) => s + r.score, 0) / reports.length);
  const min = reports.reduce((m, r) => Math.min(m, r.score), 100);
  const matched = reports.filter((r) => r.matched).length;
  return { avg, min, matched, total: reports.length };
}

// ---------------- 自动排布 ----------------

let autoId = 0;
function makePlacement(col: number, row: number, blockId: string, slabIndex: number, face: 0 | 1, tr: PanelTransform): Placement {
  autoId += 1;
  return { id: `pl-${autoId}-${Date.now().toString(36)}`, col, row, blockId, slabIndex, face, tr };
}

/**
 * 对称拼(书对花):每行按相邻两格成对。
 * 左板用第 k 块高面(靠锯口),右板用第 k+1 块低面(同一锯口另一侧),
 * 右板水平镜像 —— 接缝两侧采样同一石材场线、z 仅隔锯缝,纹路镜像对接。
 */
export function buildBookLayout(wall: WallConfig, block: BlockRecord, startSlab = 0): Placement[] {
  const n = slabsOf(block).length;
  const pls: Placement[] = [];
  let cursor = startSlab;
  for (let row = 0; row < wall.rows; row++) {
    // 奇数行整体垂直镜像:使相邻行之间的横缝两侧都映射到裁剪框同一条边,
    // 横向对花同样成立(配合 z 轴缓变石材场)。
    const rowFlipV = row % 2 === 1;
    const rowTr = (): PanelTransform => {
      const t = defaultTransform();
      t.flipV = rowFlipV;
      return t;
    };
    let col = 0;
    while (col < wall.cols) {
      if (col + 1 < wall.cols) {
        const k0 = Math.min(cursor, n - 2);
        const k1 = Math.min(cursor + 1, n - 1);
        pls.push(makePlacement(col, row, block.id, k0, 1, rowTr()));
        const rightTr = rowTr();
        rightTr.flipH = true;
        pls.push(makePlacement(col + 1, row, block.id, k1, 0, rightTr));
        cursor += 2;
        col += 2;
      } else {
        const k = Math.min(cursor, n - 1);
        pls.push(makePlacement(col, row, block.id, k, 1, rowTr()));
        cursor += 1;
        col += 1;
      }
    }
  }
  return pls;
}

/**
 * 四方连拼:以 2×2 为一个拼花单元,四块连续大板按
 * 原图 / 水平镜像 / 垂直镜像 / 双向镜像 排布,
 * 四条中心缝的对接边都映射到裁剪框同一条边,形成四面对称。
 */
export function buildFourwayLayout(wall: WallConfig, block: BlockRecord, startSlab = 0): Placement[] {
  const n = slabsOf(block).length;
  const pls: Placement[] = [];
  let cursor = startSlab;
  const used = new Set<string>();
  const take = (offset: number): number => {
    let k = Math.min(cursor + offset, n - 1);
    while (used.has(String(k)) && k < n - 1) k++;
    used.add(String(k));
    return k;
  };
  for (let tr = 0; tr + 1 < wall.rows; tr += 2) {
    for (let tc = 0; tc + 1 < wall.cols; tc += 2) {
      const k0 = take(0);
      const k1 = take(1);
      const k2 = take(2);
      const k3 = take(3);
      cursor += 4;
      const tl = defaultTransform();
      const trTr = defaultTransform(); trTr.flipH = true;
      const bl = defaultTransform(); bl.flipV = true;
      const br = defaultTransform(); br.flipH = true; br.flipV = true;
      pls.push(makePlacement(tc, tr, block.id, k0, 1, tl));
      pls.push(makePlacement(tc + 1, tr, block.id, k1, 0, trTr));
      pls.push(makePlacement(tc, tr + 1, block.id, k2, 1, bl));
      pls.push(makePlacement(tc + 1, tr + 1, block.id, k3, 0, br));
    }
  }
  // 剩余单行/单列
  for (let row = 0; row < wall.rows; row++) {
    for (let col = 0; col < wall.cols; col++) {
      if (pls.some((p) => p.col === col && p.row === row)) continue;
      const k = take(0);
      cursor += 1;
      pls.push(makePlacement(col, row, block.id, k, 1, defaultTransform()));
    }
  }
  return pls;
}

/** 8 种二面体取向(旋转 × 镜像的去重视觉组合) */
export function candidateTransforms(): PanelTransform[] {
  const out: PanelTransform[] = [];
  const rots: PanelTransform['rot'][] = [0, 90, 180, 270];
  for (const rot of rots) {
    for (const flipH of [false, true]) {
      const t = defaultTransform();
      t.rot = rot;
      t.flipH = flipH;
      // flipV 由 rot+flipH 组合已覆盖全部 8 种镜像取向;补一组 flipV 变体增强搜索
      out.push(t);
      const t2 = defaultTransform();
      t2.rot = rot;
      t2.flipV = true;
      out.push(t2);
    }
  }
  return out;
}

/**
 * 贪心智能优化:按行优先逐格选择"与已放置的左/上邻板接缝评分最高"的
 * 大板-面-取向组合。每块大板在同一布局中至多使用一次(物理上一块板一个墙面位)。
 */
export function greedyOptimize(
  layout: LayoutState,
  block: BlockRecord,
  provider: TexProvider,
  maxSlabs = 14,
): Placement[] {
  const wall = layout.wall;
  const aspect = cellAspect(wall);
  const slabAspect = block.lengthMm / (block.cutAxis === 'W' ? block.heightMm : block.stackMm);
  const totalSlabs = slabsOf(block).length;
  const candCount = Math.min(maxSlabs, totalSlabs);
  const transforms = candidateTransforms();
  const res = 110;
  const outW = wall.widthMm / wall.cols >= wall.heightMm / wall.rows ? res : Math.round(res * aspect);
  const outH = wall.widthMm / wall.cols >= wall.heightMm / wall.rows ? Math.round(res / aspect) : res;

  const baked = new Map<string, TextureImage>();
  const texOf = (si: number, face: 0 | 1): TextureImage => {
    const key = `${si}:${face}`;
    let t = baked.get(key);
    if (!t) {
      const p: Placement = { id: 'tmp', col: 0, row: 0, blockId: block.id, slabIndex: si, face, tr: defaultTransform() };
      t = provider(block, p, 200);
      baked.set(key, t);
    }
    return t;
  };
  const composedCache = new Map<string, TextureImage>();
  const comp = (si: number, face: 0 | 1, tr: PanelTransform): TextureImage => {
    const key = `${si}:${face}:${tr.rot}:${tr.flipH}:${tr.flipV}`;
    let img = composedCache.get(key);
    if (!img) {
      img = composePanelImage(texOf(si, face), tr, aspect, outW, outH);
      composedCache.set(key, img);
    }
    return img;
  };
  const edgeScore = (
    siA: number, fA: 0 | 1, trA: PanelTransform, eA: CellEdge,
    siB: number, fB: 0 | 1, trB: PanelTransform, eB: CellEdge,
  ): number => {
    const pa = extractEdgeProfile(comp(siA, fA, trA), eA, 96, 3);
    const pb = extractEdgeProfile(comp(siB, fB, trB), eB, 96, 3);
    return compareProfiles(pa, pb, 96).score;
  };

  const result: Placement[] = [];
  const grid = new Map<string, Placement>();
  const usedSlabs = new Set<number>();

  for (let row = 0; row < wall.rows; row++) {
    for (let col = 0; col < wall.cols; col++) {
      const left = col > 0 ? grid.get(`${col - 1},${row}`) : undefined;
      const top = row > 0 ? grid.get(`${col},${row - 1}`) : undefined;
      let best: { si: number; face: 0 | 1; tr: PanelTransform; score: number } | null = null;
      for (let si = 0; si < candCount; si++) {
        if (usedSlabs.has(si)) continue;
        for (const face of [1, 0] as const) {
          for (const tr of transforms) {
            let sc = 0;
            let cnt = 0;
            if (left) {
              sc += edgeScore(left.slabIndex, left.face, left.tr, 'r', si, face, tr, 'l');
              cnt++;
            }
            if (top) {
              sc += edgeScore(top.slabIndex, top.face, top.tr, 'b', si, face, tr, 't');
              cnt++;
            }
            const avg = cnt ? sc / cnt : 80;
            // 轻微偏好靠前板号与默认取向,保证结果稳定
            const tie = avg - si * 0.02 - (tr.rot === 0 && !tr.flipH && !tr.flipV ? 0.5 : 0);
            if (!best || tie > best.score) best = { si, face, tr, score: tie };
          }
        }
      }
      const chosen = best ?? { si: 0, face: 1 as const, tr: defaultTransform(), score: 0 };
      usedSlabs.add(chosen.si);
      const p = makePlacement(col, row, block.id, chosen.si, chosen.face, { ...chosen.tr });
      result.push(p);
      grid.set(`${col},${row}`, p);
    }
  }
  return result;
}

/** 统计布局中实际使用的不同大板数 */
export function countDistinctSlabs(placements: Placement[]): number {
  return new Set(placements.map((p) => `${p.blockId}:${p.slabIndex}`)).size;
}

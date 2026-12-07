// ============================================================
// 程序化石材场 + 大板纹理烘焙。
// 同一块荒料的每一块大板、每一个面都采样同一个连续 3D 场,
// 仅在锯切堆叠轴(z)上取不同切片 —— 对花连续性由此保证。
// 本模块纯 TS(无 DOM),可在 Node 验证脚本中直接运行。
// ============================================================

import type { BlockRecord, SlabInfo, TextureImage } from './types';
import { styleOf } from './styles';
import { hashString, fbm3, valueNoise3, hash3i } from './rng';
import { faceZNormalized, slabAt, slabsOf } from './blocks';

export interface BakedTex {
  img: TextureImage;
  seed: number;
  /** 该纹理对应的场坐标信息(调试/评分用) */
  bx0?: number;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix3 = (a: number[], b: number[], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * 采样石材场一个点。
 * @param s 沿纹理走向坐标(已按荒料纹理角旋转,0..1)
 * @param t 垂直纹理走向坐标
 * @param r 锯切堆叠轴坐标(0..1)
 */
function sampleField(
  styleId: BlockRecord['styleId'],
  seed: number,
  s: number,
  t: number,
  r: number,
): [number, number, number] {
  const st = styleOf(styleId);
  const isMarble = st.kind === 'marble';
  // z 方向刻意放缓:相邻锯切片(甚至隔几块)的场值高度接近 → 对花连续
  const rz = r * 0.55;

  // 大尺度底色云团
  const cloud = fbm3(s * 1.8 + 3.1, t * 1.8 + 7.7, rz * 1.1 + 1.3, seed, 4);
  let col = mix3(st.base, st.base2, smoothstep(0.25, 0.82, cloud) * 0.85);
  const tone = fbm3(s * 0.6 + 11.3, t * 0.6 + 5.1, rz * 0.5 + 2.2, seed + 77, 3);
  col = mix3(col, st.base2, tone * 0.18);

  if (isMarble) {
    // ---- 大理石:域扭曲等值线 = 细脉芯 + 宽柔晕 ----
    const warpN = fbm3(s * 1.2 + 21.0, t * 1.2 + 13.0, rz * 0.8 + 4.0, seed + 201, 3) - 0.5;
    const warpN2 = fbm3(s * 1.2 + 55.0, t * 1.2 + 31.0, rz * 0.8 + 9.0, seed + 307, 3) - 0.5;
    const ws = s * st.freqAlong * 2.0 + warpN * st.warp * 1.5;
    const wt = t * st.freqAcross * 2.0 + warpN2 * st.warp * 2.0;
    const wr = rz * st.freqZ * 0.8 + warpN * 0.5;

    const wv = fbm3(ws, wt, wr, seed + 401, 5);
    const band = Math.abs(wv - 0.5);
    const haloW = 0.09 + st.veinWidth * 0.55;
    const coreW = 0.010 + st.veinWidth * 0.05;
    const halo = 1 - smoothstep(0.012, haloW, band);
    const core = 1 - smoothstep(0.0, coreW, band);
    col = mix3(col, st.vein, halo * 0.30 * st.veinDensity);
    col = mix3(col, st.veinCore, core * 0.92 * st.veinDensity);

    // 分叉细脉(更高频等值线)
    const wv2 = fbm3(ws * 2.8 + 9.0, wt * 2.8 + 3.0, wr * 1.6 + 1.0, seed + 503, 4);
    const b2 = Math.abs(wv2 - 0.5);
    const fineCore = 1 - smoothstep(0.0, 0.015, b2);
    const fineHalo = 1 - smoothstep(0.01, 0.055, b2);
    col = mix3(col, st.vein, fineHalo * 0.22 * st.veinDensity + fineCore * 0.5 * st.veinDensity);

    // 点缀色(金纹等):稀疏的独立等高线,细芯 + 淡晕
    if (st.accent) {
      const wv3 = fbm3(ws * 1.1 + 40.0, wt * 1.1 + 17.0, wr * 0.7 + 2.0, seed + 601, 4);
      const ba = Math.abs(wv3 - 0.68);
      const aCore = 1 - smoothstep(0.0, 0.018, ba);
      const aHalo = 1 - smoothstep(0.01, 0.085, ba);
      col = mix3(col, st.accent, aHalo * 0.26 + aCore * 0.7);
    }
  } else {
    // ---- 花岗岩:低频斑驳 + 多尺度格点晶体(锐利麻点) ----
    const mottle = fbm3(s * 2.4 + 2.0, t * 2.4 + 8.0, rz * 1.5, seed + 5, 4);
    col = mix3(col, st.base2, mottle * 0.4);

    const crystalLayers: { scale: number; chance: number; rad: number; alpha: number; palette: number[][] }[] = [
      { scale: 20, chance: 0.30, rad: 0.22, alpha: 0.85, palette: [st.veinCore, st.vein, st.base2] },
      { scale: 48, chance: 0.40, rad: 0.17, alpha: 0.8, palette: [st.vein, st.base2, st.veinCore] },
      { scale: 105, chance: 0.52, rad: 0.13, alpha: 0.72, palette: [st.vein, st.veinCore, st.accent ?? st.base2] },
    ];
    for (let li = 0; li < crystalLayers.length; li++) {
      const L = crystalLayers[li];
      const gs = L.scale;
      const gx = Math.floor(s * gs);
      const gy = Math.floor(t * gs);
      const gz = Math.floor(r * 8);
      const h = hash3i(gx, gy, gz, seed + li * 131 + 17);
      if (h > 1 - L.chance * st.speckle + (1 - st.speckle) * 0.25) continue;
      const jx = hash3i(gx, gy, gz, seed + 101 + li) - 0.5;
      const jy = hash3i(gx, gy, gz, seed + 202 + li) - 0.5;
      const fx = s * gs - gx - 0.5 - jx * 0.7;
      const fy = t * gs - gy - 0.5 - jy * 0.7;
      const rr = L.rad * (0.55 + h * 0.9);
      const d = Math.sqrt(fx * fx + fy * fy);
      const dot = 1 - smoothstep(rr * 0.55, rr, d);
      const pick = hash3i(gx + 991, gy + 71, gz, seed + 303 + li);
      const pal = L.palette[Math.min(L.palette.length - 1, Math.floor(pick * L.palette.length))];
      col = mix3(col, pal, dot * L.alpha * (0.5 + 0.5 * h));
    }

    // 少量矿物大斑(柔和)
    const big = fbm3(s * 7 + 3, t * 7 + 6, rz * 3, seed + 71, 3);
    col = mix3(col, st.vein, smoothstep(0.74, 0.88, big) * 0.18 * st.speckle);
  }

  // 微观颗粒明暗
  const micro = fbm3(s * 70 + 2, t * 70 + 9, r * 22, seed + 909, 2) - 0.5;
  const shade = 1 + micro * (isMarble ? 0.05 : 0.12);
  return [clamp255(col[0] * shade), clamp255(col[1] * shade), clamp255(col[2] * shade)];
}

export interface BakeOptions {
  longEdge?: number;   // 纹理长边像素
  /** 只渲染低分辨率(评分/验证用) */
  detail?: number;     // 额外细节倍率预留
}

/**
 * 烘焙一块大板某个面的原始纹理(行序:y=0 为画面顶部,对应荒料高处)。
 */
export function bakeSlabTexture(
  block: BlockRecord,
  slab: SlabInfo,
  face: 0 | 1,
  longEdge = 512,
): TextureImage {
  const seed = hashString(block.id + ':' + block.styleId);
  const faceW = slab.faceW;
  const faceH = slab.faceH;
  const aspect = faceW / faceH;
  let W: number, H: number;
  if (aspect >= 1) {
    W = Math.round(longEdge);
    H = Math.max(8, Math.round(longEdge / aspect));
  } else {
    H = Math.round(longEdge);
    W = Math.max(8, Math.round(longEdge * aspect));
  }

  const data = new Uint8ClampedArray(W * H * 4);
  const zNorm = faceZNormalized(block, slab, face);
  const grain = (block.grainAngleDeg * Math.PI) / 180;
  const ca = Math.cos(grain);
  const sa = Math.sin(grain);
  // cutAxis='H' 时,板面第二轴对应 stackMm,堆叠轴对应 heightMm —— 场坐标仍用归一化三维。
  const stackAlongHeight = block.cutAxis === 'H';

  for (let py = 0; py < H; py++) {
    const fv = (py + 0.5) / H;          // 顶→下
    const byFaceUp = 1 - fv;            // 面内向上坐标 0..1
    for (let px = 0; px < W; px++) {
      const fu = (px + 0.5) / W;        // 左→右(沿 length)
      // 三维归一化块坐标
      const bx = fu;
      let by: number, rz: number;
      if (stackAlongHeight) {
        by = zNorm;                     // 堆叠沿 height:z 场轴取高度归一
        rz = byFaceUp;                  // 板面竖直轴对应 stack 维度
      } else {
        by = byFaceUp;
        rz = zNorm;
      }
      // 旋转到"沿纹路 s / 跨纹路 t"坐标系
      const dx = bx - 0.5;
      const dy = by - 0.5;
      const s = 0.5 + dx * ca + dy * sa;
      const t = 0.5 - dx * sa + dy * ca;

      const [r, g, b] = sampleField(block.styleId, seed, s, t, rz);
      const o = (py * W + px) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}

/** 荒料卡片缩略图:取第一块板的高面(靠近第一道锯口) */
export function bakeBlockThumb(block: BlockRecord, longEdge = 256): TextureImage {
  const slabs = slabsOf(block);
  return bakeSlabTexture(block, slabs[0], 1, longEdge);
}

// ---------------- 纹理缓存 ----------------

const texCache = new Map<string, TextureImage>();
const MAX_CACHE = 120;

export function getBakedTexture(
  block: BlockRecord,
  slabIndex: number,
  face: 0 | 1,
  longEdge = 512,
): TextureImage {
  const info = slabAt(block, slabIndex);
  const key = `${block.id}|${slabIndex}|${face}|${longEdge}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const tex = bakeSlabTexture(block, info, face, longEdge);
  if (texCache.size >= MAX_CACHE) {
    const firstKey = texCache.keys().next().value;
    if (firstKey) texCache.delete(firstKey);
  }
  texCache.set(key, tex);
  return tex;
}

export function clearTextureCache(): void {
  texCache.clear();
}

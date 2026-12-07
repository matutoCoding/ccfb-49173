// ============================================================
// 切割损耗与用料统计:墙面积 / 板片面积 / 锯缝损耗 / 边角余料 / 损耗率
// ============================================================

import type { BlockRecord, MaterialStats, Placement, SlabUsage } from './types';
import { slabsOf } from './blocks';
import { panelSize } from './panel';

export function computeStats(layout: { wall: import('./types').WallConfig; placements: Placement[] }, blocks: BlockRecord[]): MaterialStats {
  const { wall, placements } = layout;
  const blockMap = new Map(blocks.map((b) => [b.id, b]));
  const { pw, ph } = panelSize(wall);
  const pieceArea = pw * ph;
  const wallArea = wall.widthMm * wall.heightMm;

  // 每个 placement 对应一块板的一次开料(本系统模型:一格一板位)
  const usages: SlabUsage[] = [];
  const slabAgg = new Map<string, { blockId: string; blockCode: string; slabCode: string; index: number; face: 0 | 1; area: number; used: number }>();

  let kerfLength = 0;
  for (const p of placements) {
    const block = blockMap.get(p.blockId);
    if (!block) continue;
    const slabs = slabsOf(block);
    const slab = slabs[Math.min(p.slabIndex, slabs.length - 1)];
    const slabArea = slab.faceW * slab.faceH;
    const utilization = pieceArea / slabArea;
    usages.push({
      blockId: block.id,
      blockCode: block.code,
      slabCode: slab.code,
      slabIndex: p.slabIndex,
      face: p.face,
      cellW: Math.round(pw),
      cellH: Math.round(ph),
      areaMm2: Math.round(pieceArea),
      slabAreaMm2: slabArea,
      utilization: Math.min(1, utilization),
    });
    // 开一块矩形板片:四条切边,锯切长度 ≈ 2*(pw+ph)(含走线)
    kerfLength += 2 * (pw + ph);
    const key = `${p.blockId}:${p.slabIndex}`;
    const agg = slabAgg.get(key) ?? {
      blockId: block.id, blockCode: block.code, slabCode: slab.code, index: p.slabIndex, face: p.face,
      area: slabArea, used: 0,
    };
    agg.used += pieceArea;
    slabAgg.set(key, agg);
  }

  const slabCount = slabAgg.size;
  const slabAreaTotal = [...slabAgg.values()].reduce((s, a) => s + a.area, 0);
  const finishedArea = placements.length * pieceArea;
  // 锯缝损耗面积 ≈ 锯缝宽 × 切长(每条切缝的料损)
  const avgKerf = usages.reduce((s, u) => {
    const b = blockMap.get(u.blockId);
    return s + (b?.kerfMm ?? 4);
  }, 0) / Math.max(1, usages.length);
  const kerfArea = kerfLength * avgKerf;
  const offcutArea = Math.max(0, slabAreaTotal - finishedArea - kerfArea);
  const wasteRate = slabAreaTotal > 0 ? 1 - finishedArea / slabAreaTotal : 0;

  const byBlockMap = new Map<string, { blockId: string; blockCode: string; slabs: number; area: number; used: number }>();
  for (const a of slabAgg.values()) {
    const cur = byBlockMap.get(a.blockId) ?? { blockId: a.blockId, blockCode: a.blockCode, slabs: 0, area: 0, used: 0 };
    cur.slabs += 1;
    cur.area += a.area;
    cur.used += a.used;
    byBlockMap.set(a.blockId, cur);
  }

  return {
    wallAreaMm2: Math.round(wallArea),
    panelCount: placements.length,
    slabCount,
    slabAreaMm2: Math.round(slabAreaTotal),
    finishedAreaMm2: Math.round(finishedArea),
    kerfAreaMm2: Math.round(kerfArea),
    offcutAreaMm2: Math.round(offcutArea),
    wasteRate: Math.max(0, Math.min(1, wasteRate)),
    kerfTotalMm: Math.round(kerfLength),
    usages,
    byBlock: [...byBlockMap.values()],
  };
}

export function mm2ToM2(mm2: number): number {
  return mm2 / 1_000_000;
}

export function formatM2(mm2: number, digits = 2): string {
  return mm2ToM2(mm2).toFixed(digits);
}

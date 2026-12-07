import type { BlockRecord, SlabInfo } from './types';

// ============================================================
// 测试荒料:8 块,覆盖白/米黄/黑/麻/红等典型别墅背景墙品种。
// 尺寸单位 mm;stackMm 为锯切堆叠方向的荒料尺寸。
// ============================================================

const DAY = 1733_000_000_000; // 固定基准时间,保证种子数据稳定

export const SEED_BLOCKS: BlockRecord[] = [
  {
    id: 'BK-001', code: 'HL-YN-2601', origin: '云南 · 大理苍山', variety: '爵士白', styleId: 'jazz-white',
    lengthMm: 3200, heightMm: 1800, stackMm: 1200, thicknessMm: 18, kerfMm: 4,
    cutAxis: 'W', grainAngleDeg: 0, createdAt: DAY, seeded: true,
    note: '白底灰纹,纹路沿荒料长度方向延展,适合横向连纹背景墙。',
  },
  {
    id: 'BK-002', code: 'HL-IT-2602', origin: '意大利 · 卡拉拉', variety: '鱼肚白(卡拉拉金)', styleId: 'calacatta',
    lengthMm: 3000, heightMm: 1900, stackMm: 1100, thicknessMm: 20, kerfMm: 5,
    cutAxis: 'W', grainAngleDeg: 12, createdAt: DAY + 1, seeded: true,
    note: '白底粗金灰纹,纹带大气,做对称拼出效果最好。',
  },
  {
    id: 'BK-003', code: 'HL-SC-2603', origin: '四川 · 雅安宝兴', variety: '蜀金米黄', styleId: 'gold-beige',
    lengthMm: 2800, heightMm: 1700, stackMm: 1200, thicknessMm: 18, kerfMm: 4,
    cutAxis: 'W', grainAngleDeg: -8, createdAt: DAY + 2, seeded: true,
    note: '米黄底金色斜纹,暖调,适配新中式与轻奢别墅。',
  },
  {
    id: 'BK-004', code: 'HL-FJ-2604', origin: '福建 · 泉州晋江', variety: '芝麻黑(G654)', styleId: 'sesame-black',
    lengthMm: 3000, heightMm: 1800, stackMm: 900, thicknessMm: 25, kerfMm: 5,
    cutAxis: 'W', grainAngleDeg: 0, createdAt: DAY + 3, seeded: true,
    note: '黑底灰白麻点,花岗岩硬脆,常用荔枝面/火烧面。',
  },
  {
    id: 'BK-005', code: 'HL-SD-2605', origin: '山东 · 莱州', variety: '黄金麻', styleId: 'gold-granite',
    lengthMm: 2900, heightMm: 1750, stackMm: 1000, thicknessMm: 25, kerfMm: 5,
    cutAxis: 'W', grainAngleDeg: 4, createdAt: DAY + 4, seeded: true,
    note: '金黄麻点花岗岩,外墙与背景墙两用,火烧面质感突出。',
  },
  {
    id: 'BK-006', code: 'HL-GX-2606', origin: '广西 · 贺州', variety: '贺州白(G439)', styleId: 'hezhou-white',
    lengthMm: 3100, heightMm: 1850, stackMm: 1100, thicknessMm: 20, kerfMm: 5,
    cutAxis: 'W', grainAngleDeg: 20, createdAt: DAY + 5, seeded: true,
    note: '白麻花岗岩,晶粒均匀,哑光与荔枝面都耐看。',
  },
  {
    id: 'BK-007', code: 'HL-IR-2607', origin: '伊朗 · 亚兹德', variety: '波斯红玉', styleId: 'persian-red',
    lengthMm: 2700, heightMm: 1600, stackMm: 1000, thicknessMm: 18, kerfMm: 4,
    cutAxis: 'W', grainAngleDeg: 25, createdAt: DAY + 6, seeded: true,
    note: '深红底浅金纹,名贵装饰大理石,四方连拼视觉冲击力强。',
  },
  {
    id: 'BK-008', code: 'HL-NM-2608', origin: '内蒙古 · 赤峰', variety: '蒙古黑', styleId: 'mongolia-black',
    lengthMm: 3200, heightMm: 1900, stackMm: 900, thicknessMm: 30, kerfMm: 6,
    cutAxis: 'W', grainAngleDeg: 0, createdAt: DAY + 7, seeded: true,
    note: '纯黑细密花岗岩,厚板,抛光后镜面反射极强。',
  },
];

let uidCounter = 0;
export function uid(prefix = 'id'): string {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function nextBlockId(existing: BlockRecord[]): string {
  let max = 0;
  for (const b of existing) {
    const m = /^BK-(\d+)$/.exec(b.id);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `BK-${String(max + 1).padStart(3, '0')}`;
}

/**
 * 按锯切方向把荒料切成大板序列。
 * 堆叠节距 pitch = 板厚 + 锯缝;第 i 块板占据 [i*pitch, i*pitch+thickness]。
 */
export function buildSlabs(block: BlockRecord): SlabInfo[] {
  const pitch = block.thicknessMm + block.kerfMm;
  const count = Math.max(1, Math.floor((block.stackMm + block.kerfMm) / pitch));
  const faceW = block.lengthMm;
  const faceH = block.cutAxis === 'W' ? block.heightMm : block.stackMm;
  const slabs: SlabInfo[] = [];
  for (let i = 0; i < count; i++) {
    const zLow = i * pitch;
    const zHigh = zLow + block.thicknessMm;
    slabs.push({
      id: `${block.id}-S${String(i).padStart(2, '0')}`,
      blockId: block.id,
      index: i,
      code: `${block.code}-${String(i + 1).padStart(2, '0')}`,
      faceW,
      faceH,
      thickness: block.thicknessMm,
      zLow,
      zHigh,
      zCut: zHigh + block.kerfMm / 2,
      slabCount: count,
    });
  }
  return slabs;
}

const slabCache = new Map<string, SlabInfo[]>();
export function slabsOf(block: BlockRecord): SlabInfo[] {
  let s = slabCache.get(block.id);
  if (!s) {
    s = buildSlabs(block);
    slabCache.set(block.id, s);
  }
  return s;
}

export function slabAt(block: BlockRecord, index: number): SlabInfo {
  const list = slabsOf(block);
  return list[Math.max(0, Math.min(list.length - 1, index))];
}

/** 板某一面在堆叠轴上的归一化坐标 0..1(供 3D 场采样) */
export function faceZNormalized(block: BlockRecord, slab: SlabInfo, face: 0 | 1): number {
  const z = face === 0 ? slab.zLow : slab.zHigh;
  return Math.min(1, Math.max(0, z / block.stackMm));
}

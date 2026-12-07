// ============================================================
// 石纹工坊 —— 领域类型定义
// ============================================================

/** 表面工艺:抛光 / 哑光 / 荔枝面 / 火烧面 */
export type FinishId = 'polished' | 'matte' | 'bushhammered' | 'flamed';

export interface FinishMeta {
  id: FinishId;
  name: string;
  short: string;
  glossGu: number;          // 光泽度(参考值 GU)
  roughness: number;        // 着色器粗糙度 0..1
  bumpStrength: number;     // 法线扰动强度
  desc: string;
}

export const FINISHES: FinishMeta[] = [
  {
    id: 'polished', name: '抛光面', short: '抛光', glossGu: 92, roughness: 0.07, bumpStrength: 0.18,
    desc: '树脂磨抛至镜面,纹路清晰、反射强,背景墙首选。',
  },
  {
    id: 'matte', name: '哑光面', short: '哑光', glossGu: 28, roughness: 0.52, bumpStrength: 0.5,
    desc: '细磨不抛,光泽柔和不反光,适合极简与暖色空间。',
  },
  {
    id: 'bushhammered', name: '荔枝面', short: '荔枝', glossGu: 9, roughness: 0.86, bumpStrength: 1.6,
    desc: '合金锤敲击出密集凹点,防滑粗犷,立体感强。',
  },
  {
    id: 'flamed', name: '火烧面', short: '火烧', glossGu: 6, roughness: 0.92, bumpStrength: 1.1,
    desc: '高温火焰灼烧表层,晶粒爆裂、质感粗粝,色差略深。',
  },
];

export function finishMeta(id: FinishId): FinishMeta {
  return FINISHES.find((f) => f.id === id) ?? FINISHES[0];
}

/** 石材风格(程序化石材场预设) */
export type StoneStyleId =
  | 'jazz-white'      // 爵士白(白大理石 灰纹)
  | 'calacatta'       // 鱼肚白(白底 金灰粗纹)
  | 'gold-beige'      // 蜀金米黄(米黄 金纹)
  | 'sesame-black'    // 芝麻黑(黑花岗岩 灰白细点)
  | 'gold-granite'    // 黄金麻(黄花岗岩 麻点)
  | 'hezhou-white'    // 贺州白(白花岗岩)
  | 'persian-red'     // 波斯红玉(红大理石)
  | 'mongolia-black'; // 蒙古黑(纯黑花岗岩)

export type StoneKind = 'marble' | 'granite';

export interface StoneStyle {
  id: StoneStyleId;
  name: string;
  kind: StoneKind;
  /** 底色(sRGB 0-255) */
  base: [number, number, number];
  /** 云纹副色 */
  base2: [number, number, number];
  /** 主纹颜色 */
  vein: [number, number, number];
  /** 纹芯颜色 */
  veinCore: [number, number, number];
  /** 点缀纹(如金纹) */
  accent?: [number, number, number];
  /** 主纹密度 0..1 */
  veinDensity: number;
  /** 纹带宽度(归一化坐标) */
  veinWidth: number;
  /** 域扭曲强度 */
  warp: number;
  /** 沿纹理走向的频率(低 → 纹路拉长) */
  freqAlong: number;
  /** 垂直纹理走向的频率(高 → 纹带/变化) */
  freqAcross: number;
  /** z(锯切堆叠方向)频率,低 → 相邻切片高度连续 */
  freqZ: number;
  /** 花岗岩麻点强度 */
  speckle: number;
  /** 缩略图主色(UI 用) */
  swatch: string;
}

/** 锯切堆叠轴:W=沿荒料宽度叠切(板面 L×H);H=沿高度叠切(板面 L×W) */
export type CutAxis = 'W' | 'H';

/** 荒料(测试数据 8 块 + 用户新增) */
export interface BlockRecord {
  id: string;               // BK-001
  code: string;             // 荒料编号
  origin: string;           // 产地
  variety: string;          // 品种名称
  styleId: StoneStyleId;
  lengthMm: number;         // 长 L(板面水平方向)
  heightMm: number;         // 高 H(板面竖直方向)
  stackMm: number;          // 堆叠方向总尺寸 W 或 H
  thicknessMm: number;      // 大板厚度
  kerfMm: number;           // 锯缝(刀路损耗)
  cutAxis: CutAxis;         // 锯切方向
  grainAngleDeg: number;    // 纹理走向:纹路相对长度轴的角度
  createdAt: number;
  seeded?: boolean;
  note?: string;
}

/** 由荒料按锯切方向生成的大板元数据 */
export interface SlabInfo {
  id: string;               // BK-001-S00
  blockId: string;
  index: number;            // 0 起
  code: string;             // 板号
  faceW: number;            // 板面宽 mm
  faceH: number;            // 板面高 mm
  thickness: number;
  /** 低面(下切面)在堆叠轴上的 mm 坐标 */
  zLow: number;
  /** 高面(上切面)mm 坐标 */
  zHigh: number;
  /** 锯缝位置(与下一块之间) */
  zCut: number;
  slabCount: number;
}

/** 面板变换:90° 整数倍旋转 + 镜像 + 封面缩放/平移。
 *  源裁剪矩形由 computeCropRect() 依据格子宽高比与大板宽高比推导。 */
export interface PanelTransform {
  rot: 0 | 90 | 180 | 270;  // 顺时针
  flipH: boolean;
  flipV: boolean;
  zoom: number;             // 1 = 刚好 cover 填满;>1 放大
  panX: number;             // -1..1 裁剪中心水平偏移
  panY: number;             // -1..1 裁剪中心垂直偏移
}

export function defaultTransform(): PanelTransform {
  return { rot: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0 };
}

export type SlabFace = 0 | 1; // 0=低面 1=高面

/** 墙格内的一块排版面板 */
export interface Placement {
  id: string;
  col: number;              // 0 起列
  row: number;              // 0 起行(0 = 最上行)
  blockId: string;
  slabIndex: number;
  face: SlabFace;
  tr: PanelTransform;
}

export interface WallConfig {
  widthMm: number;          // 墙宽
  heightMm: number;          // 墙高
  cols: number;
  rows: number;
  gapMm: number;            // 板缝
}

export type LayoutMode = 'free' | 'book' | 'fourway' | 'grain';

export interface LayoutState {
  wall: WallConfig;
  mode: LayoutMode;
  finish: FinishId;
  blockId: string;           // 当前选用荒料(排版池)
  placements: Placement[];
}

/** 一条接缝的对花评分 */
export interface SeamReport {
  key: string;
  /** 接缝方向 */
  orientation: 'v' | 'h';
  /** 相邻两个 placement id */
  a: string;
  b: string;
  score: number;            // 0..100
  colorDist: number;        // 平均 RGB 距离
  corr: number;              // 亮度剖面相关 -1..1
  matched: boolean;         // >= 阈值
}

export interface SlabUsage {
  blockId: string;
  blockCode: string;
  slabCode: string;
  slabIndex: number;
  face: SlabFace;
  cellW: number;
  cellH: number;
  areaMm2: number;           // 切下成品面积
  slabAreaMm2: number;      // 大板板面面积
  utilization: number;      // 0..1
}

export interface MaterialStats {
  wallAreaMm2: number;
  panelCount: number;
  slabCount: number;         // 涉及大板数(去重)
  slabAreaMm2: number;       // 大板总面积
  finishedAreaMm2: number;   // 成品总面积
  kerfAreaMm2: number;       // 锯缝损耗面积
  offcutAreaMm2: number;     // 边角余料面积
  wasteRate: number;         // 综合损耗率(1 - 成品/大板总面积)
  kerfTotalMm: number;       // 锯切总长度
  usages: SlabUsage[];
  byBlock: { blockId: string; blockCode: string; slabs: number; area: number; used: number }[];
}

export type OrderStatus = 'draft' | 'confirmed' | 'producing' | 'done';

export interface OrderRecord {
  id: string;               // ORD-...
  code: string;             // 订单号
  customer: string;          // 客户
  project: string;           // 项目名称(别墅背景墙等)
  phone?: string;
  note?: string;
  status: OrderStatus;
  createdAt: number;
  layout: LayoutState;
  seams: SeamReport[];
  stats: MaterialStats;
  blocks: BlockRecord[];     // 荒料快照
}

/** 渲染用纹理图像(纯 RGBA,行序:y=0 为画面顶部) */
export interface TextureImage {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA
}

// ============================================================
// 全局应用状态(轻量响应式 store)+ 草稿持久化(localStorage)
// ============================================================

import type {
  BlockRecord,
  FinishId,
  LayoutState,
  OrderRecord,
  Placement,
  WallConfig,
} from './types';
import { SEED_BLOCKS, nextBlockId, uid } from './blocks';
import { buildBookLayout } from './panel';
import { loadCustomBlocks, loadOrders, saveBlock, saveOrder, deleteOrder as idbDeleteOrder, deleteBlockRecord, clearAllData } from './db';

const DRAFT_KEY = 'sls-draft-v2';
const PREFS_KEY = 'sls-prefs-v1';

export interface Prefs {
  lightAzimuth: number;   // 灯光方位角(度)
  lightElevation: number; // 灯光仰角(度)
  lightIntensity: number;
  envReflection: number;  // 环境反射强度
  dprCap: number;
  showSeams: boolean;
  autoRotateLight: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  lightAzimuth: -35,
  lightElevation: 52,
  lightIntensity: 1.15,
  envReflection: 1,
  dprCap: 1.75,
  showSeams: true,
  autoRotateLight: false,
};

function defaultWall(): WallConfig {
  return { widthMm: 6000, heightMm: 3000, cols: 4, rows: 2, gapMm: 3 };
}

function defaultLayout(blocks: BlockRecord[]): LayoutState {
  const block = blocks[0];
  const wall = defaultWall();
  return {
    wall,
    mode: 'book',
    finish: 'polished',
    blockId: block.id,
    placements: buildBookLayout(wall, block),
  };
}

function loadDraft(): LayoutState | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as LayoutState;
    if (!d.wall || !Array.isArray(d.placements)) return null;
    return d;
  } catch {
    return null;
  }
}

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

type Listener = () => void;

class AppStore {
  blocks: BlockRecord[] = [...SEED_BLOCKS];
  orders: OrderRecord[] = [];
  layout: LayoutState = defaultLayout(this.blocks);
  prefs: Prefs = loadPrefs();
  ready = false;
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  async init(): Promise<void> {
    try {
      const [custom, orders] = await Promise.all([loadCustomBlocks(), loadOrders()]);
      this.blocks = [...SEED_BLOCKS, ...custom.filter((c) => !SEED_BLOCKS.some((s) => s.id === c.id))];
      this.orders = orders;
      const draft = loadDraft();
      if (draft && this.blocks.some((b) => b.id === draft.blockId)) {
        this.layout = draft;
      }
      this.ready = true;
      this.emit();
    } catch (e) {
      console.error('初始化失败', e);
      this.ready = true;
      this.emit();
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    this.listeners.forEach((l) => l());
  }

  // ---------- 草稿持久化(防抖) ----------
  persistDraft(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(this.layout));
      } catch {
        /* 配额满等情况忽略 */
      }
    }, 250);
  }

  updateLayout(mut: (l: LayoutState) => void): void {
    mut(this.layout);
    this.layout = { ...this.layout, wall: { ...this.layout.wall }, placements: [...this.layout.placements] };
    this.persistDraft();
    this.emit();
  }

  setWall(patch: Partial<WallConfig>): void {
    this.updateLayout((l) => {
      l.wall = { ...l.wall, ...patch };
    });
    // 分格变化后清理越界 placement(保留仍在格内的)
    this.updateLayout((l) => {
      l.placements = l.placements.filter((p) => p.col < l.wall.cols && p.row < l.wall.rows);
    });
  }

  setFinish(f: FinishId): void {
    this.updateLayout((l) => {
      l.finish = f;
    });
  }

  setLayoutBlock(blockId: string): void {
    this.updateLayout((l) => {
      l.blockId = blockId;
    });
  }

  setPlacements(placements: Placement[], mode?: LayoutState['mode']): void {
    this.updateLayout((l) => {
      l.placements = placements;
      if (mode) l.mode = mode;
    });
  }

  setPrefs(patch: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      /* ignore */
    }
    this.emit();
  }

  // ---------- 荒料 ----------
  async addBlock(input: Omit<BlockRecord, 'id' | 'createdAt'>): Promise<BlockRecord> {
    const block: BlockRecord = { ...input, id: nextBlockId(this.blocks), createdAt: Date.now() };
    this.blocks = [...this.blocks, block];
    await saveBlock(block);
    this.emit();
    return block;
  }

  async removeBlock(id: string): Promise<void> {
    const b = this.blocks.find((x) => x.id === id);
    if (b?.seeded) return; // 种子不可删
    this.blocks = this.blocks.filter((x) => x.id !== id);
    await deleteBlockRecord(id);
    if (this.layout.blockId === id) {
      this.setLayoutBlock(SEED_BLOCKS[0].id);
    }
    this.emit();
  }

  async resetAll(): Promise<void> {
    await clearAllData();
    localStorage.removeItem(DRAFT_KEY);
    this.blocks = [...SEED_BLOCKS];
    this.orders = [];
    this.layout = defaultLayout(this.blocks);
    this.emit();
  }

  // ---------- 订单 ----------
  async createOrder(input: { customer: string; project: string; phone?: string; note?: string }): Promise<OrderRecord> {
    const now = Date.now();
    const seq = this.orders.length + 1;
    const code = `ORD-${new Date(now).toISOString().slice(0, 10).replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
    const usedBlockIds = [...new Set(this.layout.placements.map((p) => p.blockId))];
    const snapshots = this.blocks.filter((b) => usedBlockIds.includes(b.id));
    const order: OrderRecord = {
      id: uid('ord'),
      code,
      customer: input.customer || '未命名客户',
      project: input.project || '别墅背景墙',
      phone: input.phone,
      note: input.note,
      status: 'confirmed',
      createdAt: now,
      layout: JSON.parse(JSON.stringify(this.layout)) as LayoutState,
      seams: [],
      stats: undefined as never,
      blocks: JSON.parse(JSON.stringify(snapshots)) as BlockRecord[],
    };
    await saveOrder(order);
    this.orders = [order, ...this.orders];
    this.emit();
    return order;
  }

  async attachOrderAnalysis(id: string, seams: OrderRecord['seams'], stats: OrderRecord['stats']): Promise<void> {
    const o = this.orders.find((x) => x.id === id);
    if (!o) return;
    o.seams = seams;
    o.stats = stats;
    await saveOrder(o);
    this.emit();
  }

  async setOrderStatus(id: string, status: OrderRecord['status']): Promise<void> {
    const o = this.orders.find((x) => x.id === id);
    if (!o) return;
    o.status = status;
    await saveOrder(o);
    this.emit();
  }

  async removeOrder(id: string): Promise<void> {
    await idbDeleteOrder(id);
    this.orders = this.orders.filter((o) => o.id !== id);
    this.emit();
  }

  getBlock(id: string): BlockRecord | undefined {
    return this.blocks.find((b) => b.id === id);
  }
}

export const store = new AppStore();

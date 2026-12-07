// ============================================================
// 页面 4:排版对花 —— 墙面分格 / 大板拖拽 / 变换 / 接缝评分 /
//          对称拼 / 四方连拼 / 智能优化 / 用料统计 / 下单
// ============================================================

import { h, svgIcon, toast, openModal, canvasFromImage, numberField, textField } from '../dom';
import { store } from '../../core/store';
import { uid, slabsOf } from '../../core/blocks';
import { getBakedTexture } from '../../core/stone-field';
import {
  cellRects, evaluateLayout,
  buildBookLayout, buildFourwayLayout, greedyOptimize, layoutHealth,
  type TexProvider,
} from '../../core/panel';
import { computeStats, mm2ToM2 } from '../../core/stats';
import { placementImage } from '../panel-images';
import { navigate } from '../app';
import type { Placement, SeamReport, WallConfig } from '../../core/types';

const texProvider: TexProvider = (block, p, longEdge) => getBakedTexture(block, p.slabIndex, p.face, longEdge);

export function mountLayoutPage(root: HTMLElement): () => void {
  let selectedId: string | null = null;
  let reports: SeamReport[] = [];
  let poolVisible = 18;
  let busy = false;
  let scale = 0.1;
  let resizeObs: ResizeObserver | null = null;
  let orderModal: ReturnType<typeof openModal> | null = null;

  // ---------- 引用 ----------
  const boardEl = h('div', { class: 'wall-board', id: 'wall-board' });
  const boardWrap = h('div', { class: 'board-wrap' }, boardEl);
  const healthChip = h('span', { class: 'badge badge-gray', id: 'health-chip' }, '尚未评估');
  const busyMask = h('div', { class: 'loading-mask', hidden: true }, h('div', { class: 'spinner' }));
  const boardCard = h('div', { class: 'card board-card', style: { position: 'relative' } },
    h('div', { class: 'board-toolbar' },
      h('strong', { style: { fontSize: '14px' } }, '墙面排版棋盘'),
      healthChip,
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted', style: { fontSize: '11.5px' } }, '绿≥78 对花 · 黄 60-77 · 红<60'),
    ),
    boardWrap,
    busyMask,
  );

  const inspectorBox = h('div', { class: 'inspector-section' });
  const seamListBox = h('div', { class: 'score-list' });
  const statsBox = h('div', null);
  const poolBox = h('div', { class: 'slab-pool' });

  // ---------- 墙格设置 ----------
  const wall = store.layout.wall;
  const wW = numberField('墙宽 (mm)', wall.widthMm, { min: 1000, max: 30000, step: 100 });
  const wH = numberField('墙高 (mm)', wall.heightMm, { min: 800, max: 12000, step: 100 });
  const wC = numberField('列数', wall.cols, { min: 1, max: 12, step: 1 });
  const wR = numberField('行数', wall.rows, { min: 1, max: 8, step: 1 });
  const wG = numberField('板缝 (mm)', wall.gapMm, { min: 0, max: 20, step: 1 });
  const commitWall = () => {
    const patch: Partial<WallConfig> = {
      widthMm: Math.max(1000, parseInt(wW.input.value) || wall.widthMm),
      heightMm: Math.max(800, parseInt(wH.input.value) || wall.heightMm),
      cols: Math.max(1, Math.min(12, parseInt(wC.input.value) || wall.cols)),
      rows: Math.max(1, Math.min(8, parseInt(wR.input.value) || wall.rows)),
      gapMm: Math.max(0, Math.min(20, parseInt(wG.input.value) || wall.gapMm)),
    };
    store.setWall(patch);
    // 同步输入框(钳制后)
    wW.input.value = String(patch.widthMm); wH.input.value = String(patch.heightMm);
    wC.input.value = String(patch.cols); wR.input.value = String(patch.rows); wG.input.value = String(patch.gapMm);
    toast('墙面分格已更新', 'info', 1400);
  };
  [wW, wH, wC, wR, wG].forEach((f) => f.input.addEventListener('change', commitWall));

  const blockSelect = h('select', { class: 'input' }) as HTMLSelectElement;
  for (const b of store.blocks) blockSelect.appendChild(h('option', { attrs: { value: b.id } }, `${b.id} ${b.variety}`) as HTMLOptionElement);
  blockSelect.value = store.layout.blockId;
  blockSelect.addEventListener('change', () => { store.setLayoutBlock(blockSelect.value); poolVisible = 18; renderPool(); });

  // ---------- 模式按钮 ----------
  const modeBtns: Record<string, HTMLButtonElement> = {};
  const mkMode = (key: string, icon: string, label: string, sub: string, onClick: () => void) => {
    const btn = h('button', { class: 'mode-btn', attrs: { type: 'button' }, on: { click: onClick } },
      svgIcon(icon, 20), h('span', null, label), h('small', null, sub));
    modeBtns[key] = btn;
    return btn;
  };
  const setBusy = (b: boolean) => { busy = b; busyMask.hidden = !b; };

  const runAuto = async (kind: 'book' | 'fourway' | 'grain') => {
    const block = store.getBlock(blockSelect.value) ?? store.blocks[0];
    if (!block) return;
    if (store.layout.blockId !== block.id) store.setLayoutBlock(block.id);
    setBusy(true);
    await new Promise((r) => setTimeout(r, 40));
    try {
      if (kind === 'book') {
        store.setPlacements(buildBookLayout(store.layout.wall, block), 'book');
        toast(`对称拼完成:${store.layout.wall.cols}×${store.layout.wall.rows} 格,相邻锯口板镜像对接`, 'success', 3200);
      } else if (kind === 'fourway') {
        if (store.layout.wall.cols < 2 || store.layout.wall.rows < 2) {
          toast('四方连拼至少需要 2 列 × 2 行,已按 2×2 演示排布', 'info');
          const w2 = { ...store.layout.wall, cols: Math.max(2, store.layout.wall.cols), rows: Math.max(2, store.layout.wall.rows) };
          store.setWall(w2);
          store.setPlacements(buildFourwayLayout(w2, block), 'fourway');
        } else {
          store.setPlacements(buildFourwayLayout(store.layout.wall, block), 'fourway');
        }
        toast('四方连拼完成:2×2 单元四面对称,中心缝对花', 'success', 3200);
      } else {
        const optimized = greedyOptimize(store.layout, block, texProvider, Math.min(14, slabsOf(block).length));
        store.setPlacements(optimized, 'grain');
        toast('智能优化完成:逐格搜索最佳板号/面/取向,最大化接缝评分', 'success', 3400);
      }
      selectedId = null;
      refresh();
    } catch (e) {
      console.error(e);
      toast('自动排版失败:' + (e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const modeGrid = h('div', { class: 'mode-grid' },
    mkMode('book', 'flipH', '对称拼', '相邻锯口·镜像对花', () => void runAuto('book')),
    mkMode('fourway', 'layout', '四方连拼', '2×2 四面对称', () => void runAuto('fourway')),
    mkMode('grain', 'spark', '智能优化', '逐格搜索最优取向', () => void runAuto('grain')),
    h('button', { class: 'mode-btn', attrs: { type: 'button' }, on: { click: () => { selectedId = null; renderInspector(); renderBoard(); } } },
      svgIcon('close', 20), h('span', null, '取消选中'), h('small', null, '回到总览')),
  );

  // ---------- 左栏 ----------
  const leftCol = h('div', { class: 'layout-col' },
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('layout', 17), '墙面分格'),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
        wW.wrap, wH.wrap, wC.wrap, wR.wrap, h('div', { style: { gridColumn: '1 / -1' } }, wG.wrap),
      ),
    ),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('spark', 17), '自动拼花'),
      h('div', { class: 'field mb-12' }, h('span', { class: 'field-label' }, '选用荒料'), blockSelect),
      modeGrid,
    ),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('slab', 17), '大板池', h('span', { class: 'sub' }, '拖入棋盘格,或点击放入')),
      poolBox,
      h('button', { class: 'btn btn-sm mt-12', style: { width: '100%' }, on: { click: () => { poolVisible += 18; renderPool(); } } }, '显示更多大板'),
    ),
  );

  // ---------- 右栏 ----------
  const rightCol = h('div', { class: 'layout-right layout-col' },
    h('div', { class: 'card' }, h('div', { class: 'card-pad' }, h('div', { class: 'section-title' }, svgIcon('finish', 17), '选中面板'), inspectorBox)),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('check', 17), '接缝对花评分'),
      seamListBox,
    ),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('order', 17), '切割损耗与用料'),
      statsBox,
      h('button', { class: 'btn btn-primary mt-16', style: { width: '100%' }, on: { click: openOrderModal } }, svgIcon('order', 16), '保存为订单 · 出排版图'),
    ),
  );

  const pageHead = h('div', { class: 'page-head' },
    h('div', null, h('h2', null, '排版对花工作台'),
      h('p', null, '按墙面尺寸分格,把大板拖入格子;系统基于同一连续石材场计算每条接缝的对花评分。对称拼/四方连拼一键自动排,最在意的纹路接续以评分与绿/红缝直观呈现。')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', on: { click: () => navigate('#/finish') } }, svgIcon('finish', 16), '表面工艺'),
      h('button', { class: 'btn btn-dark', on: { click: () => navigate('#/preview') } }, svgIcon('preview', 16), '墙面预览 ≥45FPS'),
      h('button', { class: 'btn btn-primary', on: { click: openOrderModal } }, svgIcon('order', 16), '生成订单'),
    ),
  );

  const page = h('div', null, pageHead, h('div', { class: 'layout-page' }, leftCol, boardCard, rightCol));
  root.appendChild(page);

  // ---------- 大板池 ----------
  function renderPool(): void {
    poolBox.innerHTML = '';
    const block = store.getBlock(blockSelect.value) ?? store.blocks[0];
    if (!block) return;
    const slabs = slabsOf(block);
    for (const slab of slabs.slice(0, poolVisible)) {
      const item = h('div', {
        class: 'pool-item',
        attrs: { draggable: 'true', title: `${slab.code} · ${slab.faceW}×${slab.faceH}` },
        on: { click: () => assignToFirstAvailable(block.id, slab.index, 1) },
      });
      item.addEventListener('dragstart', (e) => {
        const dt = (e as DragEvent).dataTransfer;
        if (dt) {
          dt.setData('application/x-slab', JSON.stringify({ blockId: block.id, slabIndex: slab.index, face: 1 }));
          dt.effectAllowed = 'copy';
        }
      });
      try { item.appendChild(canvasFromImage(getBakedTexture(block, slab.index, 1, 200))); } catch { /* ignore */ }
      item.appendChild(h('div', { class: 'pi-code' }, `${String(slab.index + 1).padStart(2, '0')} ${block.id}`));
      poolBox.appendChild(item);
    }
  }

  function assignToFirstAvailable(blockId: string, slabIndex: number, face: 0 | 1): void {
    const { wall, placements } = store.layout;
    let target: { col: number; row: number } | null = null;
    if (selectedId) {
      const sel = placements.find((p) => p.id === selectedId);
      if (sel) target = { col: sel.col, row: sel.row };
    }
    if (!target) {
      outer: for (let r = 0; r < wall.rows; r++) for (let c = 0; c < wall.cols; c++) {
        if (!placements.some((p) => p.col === c && p.row === r)) { target = { col: c, row: r }; break outer; }
      }
    }
    if (!target) { toast('所有格子都已占用,请先选中格子替换或增加分格', 'info'); return; }
    applySlabToCell(target.col, target.row, { blockId, slabIndex, face });
  }

  function applySlabToCell(col: number, row: number, payload: { blockId: string; slabIndex: number; face: 0 | 1 }): void {
    store.updateLayout((l) => {
      const exist = l.placements.find((p) => p.col === col && p.row === row);
      if (exist) {
        exist.blockId = payload.blockId;
        exist.slabIndex = payload.slabIndex;
        exist.face = payload.face;
        exist.tr = { rot: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0 };
        selectedId = exist.id;
      } else {
        const p: Placement = { id: uid('pl'), col, row, ...payload, tr: { rot: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0 } };
        l.placements.push(p);
        selectedId = p.id;
      }
    });
    toast('大板已放入格子,接缝评分已更新', 'success', 1600);
  }

  function movePlacement(id: string, col: number, row: number): void {
    store.updateLayout((l) => {
      const drag = l.placements.find((p) => p.id === id);
      if (!drag) return;
      const occupant = l.placements.find((p) => p.col === col && p.row === row && p.id !== id);
      if (occupant) {
        occupant.col = drag.col;
        occupant.row = drag.row;
      }
      drag.col = col;
      drag.row = row;
      selectedId = id;
    });
  }

  // ---------- 棋盘渲染 ----------
  function computeScale(): number {
    const avail = boardWrap.clientWidth - 30;
    return Math.max(0.02, avail / store.layout.wall.widthMm);
  }

  function renderBoard(): void {
    const l = store.layout;
    scale = computeScale();
    const Wpx = l.wall.widthMm * scale;
    const Hpx = l.wall.heightMm * scale;
    boardEl.style.width = `${Wpx}px`;
    boardEl.style.height = `${Hpx}px`;
    boardEl.innerHTML = '';

    const rects = cellRects(l.wall);
    const rectByCell = new Map(rects.map((r) => [`${r.col},${r.row}`, r]));
    const byCell = new Map(l.placements.map((p) => [`${p.col},${p.row}`, p]));
    const blockMap = new Map(store.blocks.map((b) => [b.id, b]));
    const reportByPair = new Map(reports.map((r) => [r.key, r]));

    for (const r of rects) {
      const p = byCell.get(`${r.col},${r.row}`);
      const cell = h('div', {
        class: 'wall-cell' + (p ? '' : ' empty') + (p && p.id === selectedId ? ' selected' : ''),
        style: {
          left: `${r.x * scale}px`, top: `${r.y * scale}px`,
          width: `${r.w * scale}px`, height: `${r.h * scale}px`,
        },
        dataset: { col: String(r.col), row: String(r.row) },
        attrs: p ? { draggable: 'true' } : {},
      });
      if (p) {
        const block = blockMap.get(p.blockId);
        const cellPxLong = Math.max(300, Math.min(760, Math.round(Math.max(r.w, r.h) * scale * 1.6)));
        if (block) {
          const img = placementImage(block, p, l.wall, cellPxLong);
          const cv = canvasFromImage(img);
          cv.classList.add('cell-canvas');
          cell.appendChild(cv);
        }
        const tag = h('span', { class: 'cell-tag' }, `${block?.id ?? '?'}·${String(p.slabIndex + 1).padStart(2, '0')}${p.face === 1 ? '▲' : '▼'}`);
        cell.appendChild(tag);
        cell.addEventListener('click', (e) => { e.stopPropagation(); selectedId = p.id; renderBoard(); renderInspector(); });
        cell.addEventListener('dragstart', (e) => {
          const dt = (e as DragEvent).dataTransfer;
          if (dt) { dt.setData('application/x-placement', p.id); dt.effectAllowed = 'move'; }
        });
      } else {
        cell.appendChild(h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'rgba(255,255,255,.4)', fontSize: '12px' } }, '拖入大板'));
        cell.addEventListener('click', () => { selectedId = null; renderBoard(); renderInspector(); });
      }
      cell.addEventListener('dragover', (e) => { e.preventDefault(); cell.classList.add('drag-over'); });
      cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        cell.classList.remove('drag-over');
        const dt = (e as DragEvent).dataTransfer;
        if (!dt) return;
        const slabData = dt.getData('application/x-slab');
        const placeId = dt.getData('application/x-placement');
        if (slabData) {
          try {
            const d = JSON.parse(slabData) as { blockId: string; slabIndex: number; face: 0 | 1 };
            applySlabToCell(r.col, r.row, d);
          } catch { /* ignore */ }
        } else if (placeId) {
          movePlacement(placeId, r.col, r.row);
        }
      });
      boardEl.appendChild(cell);
    }

    // 接缝线 + 评分徽章
    for (const rep of reports) {
      const a = l.placements.find((p) => p.id === rep.a);
      const b = l.placements.find((p) => p.id === rep.b);
      if (!a || !b) continue;
      const ra = rectByCell.get(`${a.col},${a.row}`)!;
      const rb = rectByCell.get(`${b.col},${b.row}`)!;
      const color = rep.score >= 78 ? '#1f9d63' : rep.score >= 60 ? '#d99a1f' : '#cf4f43';
      if (rep.orientation === 'v') {
        const sx = (ra.x + ra.w + (rb.x - (ra.x + ra.w)) / 2) * scale;
        const y0 = Math.min(ra.y, rb.y) * scale;
        const hh = Math.max(ra.h, rb.h) * scale;
        boardEl.appendChild(h('div', { class: 'seam-line', style: { left: `${sx - 1}px`, top: `${y0}px`, width: '2.5px', height: `${hh}px`, background: color, opacity: '.55' } }));
        const badge = h('div', { class: `seam-badge ${rep.matched ? 'good' : rep.score >= 60 ? 'warn' : 'bad'}`, title: `接缝评分 ${rep.score} · 色差 ${rep.colorDist} · 亮度相关 ${rep.corr}` }, String(rep.score));
        badge.style.left = `${sx}px`;
        badge.style.top = `${(ra.y + ra.h / 2) * scale}px`;
        badge.addEventListener('click', () => { selectedId = rep.a; renderBoard(); renderInspector(); });
        boardEl.appendChild(badge);
      } else {
        const sy = (ra.y + ra.h + (rb.y - (ra.y + ra.h)) / 2) * scale;
        const x0 = Math.min(ra.x, rb.x) * scale;
        const ww = Math.max(ra.w, rb.w) * scale;
        boardEl.appendChild(h('div', { class: 'seam-line', style: { left: `${x0}px`, top: `${sy - 1}px`, width: `${ww}px`, height: '2.5px', background: color, opacity: '.55' } }));
        const badge = h('div', { class: `seam-badge ${rep.matched ? 'good' : rep.score >= 60 ? 'warn' : 'bad'}`, title: `接缝评分 ${rep.score} · 色差 ${rep.colorDist} · 亮度相关 ${rep.corr}` }, String(rep.score));
        badge.style.left = `${(ra.x + ra.w / 2) * scale}px`;
        badge.style.top = `${sy}px`;
        badge.addEventListener('click', () => { selectedId = rep.a; renderBoard(); renderInspector(); });
        boardEl.appendChild(badge);
      }
    }
    void reportByPair;
  }

  // ---------- 检查器 ----------
  function renderInspector(): void {
    inspectorBox.innerHTML = '';
    const p = store.layout.placements.find((x) => x.id === selectedId);
    if (!p) {
      inspectorBox.appendChild(h('div', { class: 'empty-state', style: { padding: '26px 10px' } },
        svgIcon('drag', 26), h('p', { style: { margin: '8px 0 0', fontSize: '12.5px' } }, '点击棋盘里的面板进行旋转、镜像、缩放与换面;或从大板池拖入新板。')));
      return;
    }
    const block = store.getBlock(p.blockId);
    const info = h('div', { style: { fontSize: '12.5px', marginBottom: '10px' } },
      h('div', { class: 'mono', style: { fontWeight: 700 } }, `${block?.id ?? '?'} · 第 ${p.slabIndex + 1} 块 · ${p.face === 1 ? '高面' : '低面'}`),
      h('div', { class: 'muted', style: { fontSize: '11.5px' } }, `格子 (列${p.col + 1}, 行${p.row + 1}) · 旋转 ${p.tr.rot}°`),
    );
    const btn = (icon: string, title: string, fn: () => void) => h('button', { class: 'icon-btn', title, attrs: { type: 'button' }, on: { click: fn } }, svgIcon(icon, 17));
    const transformGrid = h('div', { class: 'transform-grid mb-12' },
      btn('rotate', '顺时针旋转 90°', () => mutate((q) => { q.tr.rot = (((q.tr.rot + 90) % 360) as 0 | 90 | 180 | 270); })),
      btn('flipH', '水平镜像', () => mutate((q) => { q.tr.flipH = !q.tr.flipH; })),
      btn('flipV', '垂直镜像', () => mutate((q) => { q.tr.flipV = !q.tr.flipV; })),
      btn('close', '移除面板', () => {
        store.updateLayout((l) => { l.placements = l.placements.filter((x) => x.id !== p.id); });
        selectedId = null;
        renderBoard();
        renderInspector();
      }),
    );
    const zoomIn = h('button', { class: 'btn btn-sm', style: { flex: 1 }, on: { click: () => mutate((q) => { q.tr.zoom = Math.min(3, +(q.tr.zoom + 0.15).toFixed(2)); }) } }, '放大 +');
    const zoomOut = h('button', { class: 'btn btn-sm', style: { flex: 1 }, on: { click: () => mutate((q) => { q.tr.zoom = Math.max(1, +(q.tr.zoom - 0.15).toFixed(2)); }) } }, '缩小 −');
    const zoomRow = h('div', { class: 'flex mb-12' }, zoomOut, zoomIn);

    const panX = h('input', { class: 'input range', attrs: { type: 'range', min: -1, max: 1, step: 0.02, value: String(p.tr.panX) } }) as HTMLInputElement;
    const panY = h('input', { class: 'input range', attrs: { type: 'range', min: -1, max: 1, step: 0.02, value: String(p.tr.panY) } }) as HTMLInputElement;
    const zoomRange = h('input', { class: 'input range', attrs: { type: 'range', min: 1, max: 3, step: 0.05, value: String(p.tr.zoom) } }) as HTMLInputElement;
    const bindRange = (inp: HTMLInputElement, apply: (v: number) => void) => {
      const fill = () => inp.style.setProperty('--fill', `${((parseFloat(inp.value) - parseFloat(inp.min)) / (parseFloat(inp.max) - parseFloat(inp.min))) * 100}%`);
      fill();
      inp.addEventListener('input', () => { apply(parseFloat(inp.value)); fill(); });
    };
    bindRange(panX, (v) => mutate((q) => { q.tr.panX = v; }, false));
    bindRange(panY, (v) => mutate((q) => { q.tr.panY = v; }, false));
    bindRange(zoomRange, (v) => mutate((q) => { q.tr.zoom = v; }, false));

    const faceRow = h('div', { class: 'chip-row mt-8' },
      h('button', { class: 'chip' + (p.face === 0 ? ' active' : ''), on: { click: () => mutate((q) => { q.face = 0; }) } }, '低面'),
      h('button', { class: 'chip' + (p.face === 1 ? ' active' : ''), on: { click: () => mutate((q) => { q.face = 1; }) } }, '高面(锯口)'),
    );

    inspectorBox.append(info, transformGrid, zoomRow,
      h('div', { class: 'field mb-8' }, h('span', { class: 'field-label' }, '水平平移'), panX),
      h('div', { class: 'field mb-8' }, h('span', { class: 'field-label' }, '垂直平移'), panY),
      h('div', { class: 'field mb-8' }, h('span', { class: 'field-label' }, '裁剪缩放'), zoomRange),
      faceRow);
  }

  /** 更新选中面板;rebuildInspector=false 时不重建检查器(拖动滑块时保持焦点) */
  function mutate(fn: (p: Placement) => void, rebuildInspector = true): void {
    store.updateLayout((l) => {
      const p = l.placements.find((x) => x.id === selectedId);
      if (p) fn(p);
    });
    if (rebuildInspector) renderInspector();
  }

  // ---------- 评分列表 / 统计 ----------
  function renderSeamList(): void {
    seamListBox.innerHTML = '';
    if (reports.length === 0) {
      seamListBox.appendChild(h('div', { class: 'muted', style: { fontSize: '12.5px', padding: '6px 2px' } }, '至少放入两块相邻面板后,这里会列出每条接缝的对花评分。'));
      return;
    }
    const sorted = [...reports].sort((a, b) => a.score - b.score);
    for (const r of sorted) {
      const color = r.score >= 78 ? '#1f9d63' : r.score >= 60 ? '#d99a1f' : '#cf4f43';
      const row = h('div', { class: 'score-row', on: { click: () => { selectedId = r.a; renderBoard(); renderInspector(); } } },
        h('span', { class: 'score-num', style: { color } }, String(r.score)),
        h('div', { class: 'score-bar progress' }, h('i', { style: { width: `${r.score}%`, background: color } })),
        h('span', { class: 'score-meta' }, `${r.orientation === 'v' ? '竖缝' : '横缝'} · r=${r.corr.toFixed(2)}`),
      );
      seamListBox.appendChild(row);
    }
  }

  function renderStats(): void {
    const stats = computeStats(store.layout, store.blocks);
    statsBox.innerHTML = '';
    const tile = (label: string, value: string, unit?: string, bar?: number, barClass?: string) =>
      h('div', { style: { marginBottom: '10px' } },
        h('div', { class: 'flex', style: { justifyContent: 'space-between', marginBottom: '5px', flexWrap: 'wrap', gap: '2px 8px' } },
          h('span', { class: 'muted', style: { fontSize: '12.5px' } }, label),
          h('span', { style: { fontFamily: 'var(--mono)', fontWeight: 700, fontSize: '13.5px', whiteSpace: 'nowrap' } }, value, unit ? h('small', { class: 'muted', style: { fontWeight: 400, marginLeft: '2px' } }, unit) : null)),
        bar !== undefined ? h('div', { class: `progress ${barClass ?? ''}` }, h('i', { style: { width: `${Math.round(bar * 100)}%` } })) : null,
      );
    statsBox.append(
      tile('墙面净面积', mm2ToM2(stats.wallAreaMm2).toFixed(2), '㎡'),
      tile('板片 / 耗用大板', `${stats.panelCount} / ${stats.slabCount}`, '块/张'),
      tile('大板总面积', mm2ToM2(stats.slabAreaMm2).toFixed(2), '㎡'),
      tile('成品面积', mm2ToM2(stats.finishedAreaMm2).toFixed(2), '㎡'),
      tile('锯缝损耗 + 余料', `${mm2ToM2(stats.kerfAreaMm2).toFixed(2)} + ${mm2ToM2(stats.offcutAreaMm2).toFixed(2)}`, '㎡'),
      tile('综合损耗率', (stats.wasteRate * 100).toFixed(1), '%', stats.wasteRate, stats.wasteRate > 0.55 ? 'red' : 'green'),
    );
    if (stats.byBlock.length > 1) {
      const wrap = h('div', { style: { borderTop: '1px dashed var(--line)', paddingTop: '10px', marginTop: '4px' } });
      for (const bb of stats.byBlock) {
        wrap.appendChild(h('div', { class: 'flex', style: { fontSize: '12px', padding: '3px 0' } },
          h('span', { class: 'mono' }, bb.blockCode), h('span', { class: 'spacer' }),
          h('span', { class: 'muted' }, `${bb.slabs} 张 · ${mm2ToM2(bb.area).toFixed(1)}㎡`)));
      }
      statsBox.appendChild(wrap);
    }
  }

  function refreshReports(): void {
    if (store.layout.placements.length < 2) { reports = []; return; }
    try {
      reports = evaluateLayout(store.layout, store.blocks, texProvider, 180);
    } catch (e) { console.error('评分失败', e); reports = []; }
    const health = layoutHealth(reports);
    if (reports.length === 0) {
      healthChip.textContent = '无相邻接缝';
      healthChip.className = 'badge badge-gray';
    } else {
      healthChip.textContent = `均分 ${health.avg} · 最低 ${health.min} · 达标 ${health.matched}/${health.total}`;
      healthChip.className = 'badge ' + (health.min >= 78 ? 'badge-green' : health.min >= 60 ? 'badge-amber' : 'badge-red');
    }
    // 模式按钮高亮
    const mode = store.layout.mode;
    for (const [k, btn] of Object.entries(modeBtns)) {
      if (k === 'book' || k === 'fourway' || k === 'grain') btn.classList.toggle('active', k === mode);
    }
  }

  function refresh(inspector = true): void {
    refreshReports();
    renderBoard();
    renderSeamList();
    renderStats();
    if (inspector) renderInspector();
  }

  // ---------- 下单弹窗 ----------
  function openOrderModal(): void {
    const customer = textField('客户名称 *', '', { placeholder: '如:陈先生 / 绿城别墅 12-3' });
    const project = textField('项目名称', '别墅背景墙', { placeholder: '如:XX 别墅客厅背景墙' });
    const phone = textField('联系电话(可选)', '');
    const note = h('textarea', { class: 'input', attrs: { rows: 2, placeholder: '备注:安装时间、包装要求等' } }) as HTMLTextAreaElement;
    const summary = h('div', { class: 'card card-pad', style: { background: 'var(--surface-2)', fontSize: '12.5px', color: 'var(--ink-2)' } },
      `当前排版:${store.layout.wall.cols}×${store.layout.wall.rows} 格 · ${store.layout.placements.length} 块面板 · 工艺 ${store.layout.finish}。订单将保存排版快照、接缝评分与用料统计到 IndexedDB,并生成高清排版图。`);
    const form = h('div', null,
      h('div', { class: 'form-grid' }, customer.wrap, project.wrap, phone.wrap,
        h('label', { class: 'field full' }, h('span', { class: 'field-label' }, '备注'), note)),
      summary);
    const submit = h('button', { class: 'btn btn-primary', on: { click: async () => {
      if (!customer.input.value.trim()) { toast('请填写客户名称', 'error'); return; }
      submit.disabled = true;
      try {
        const order = await store.createOrder({ customer: customer.input.value.trim(), project: project.input.value.trim() || '别墅背景墙', phone: phone.input.value.trim(), note: note.value.trim() });
        const seams = evaluateLayout(store.layout, store.blocks, texProvider, 220);
        const stats = computeStats(store.layout, store.blocks);
        await store.attachOrderAnalysis(order.id, seams, stats);
        orderModal?.close();
        toast(`订单 ${order.code} 已保存到 IndexedDB`, 'success', 3000);
        navigate(`#/order/${order.id}`);
      } catch (e) {
        console.error(e);
        toast('订单保存失败:' + (e as Error).message, 'error');
        submit.disabled = false;
      }
    } } }, svgIcon('check', 16), '保存并出排版图');
    const cancel = h('button', { class: 'btn', on: { click: () => orderModal?.close() } }, '取消');
    orderModal = openModal('生成订单', form, { width: 620, footer: h('div', { class: 'flex' }, h('span', { class: 'muted', style: { marginRight: 'auto', fontSize: '12px' } }, '数据存储于浏览器 IndexedDB'), cancel, submit) });
  }

  // ---------- 初始化 ----------
  renderPool();
  refresh();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObs = new ResizeObserver(() => { renderBoard(); });
    resizeObs.observe(boardWrap);
  }
  const unsub = store.subscribe(() => {
    // 外部状态变化(如工艺切换、荒料增删、草稿恢复)后刷新;
    // 检查器不在此重建,避免拖动滑块时输入元素被替换
    blockSelect.value = store.layout.blockId;
    refresh(false);
  });

  return () => {
    unsub();
    resizeObs?.disconnect();
    orderModal?.close();
  };
}

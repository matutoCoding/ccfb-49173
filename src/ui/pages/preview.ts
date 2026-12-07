// ============================================================
// 页面 5:墙面预览 —— WebGL2 整墙实时渲染 + 光照/工艺交互 + FPS
// ============================================================

import { h, svgIcon, toast, downloadDataUrl } from '../dom';
import { store } from '../../core/store';
import { FINISHES, type FinishId } from '../../core/types';
import { WallRenderer, type RenderStats } from '../../gl/wall-renderer';
import { buildScenePanels } from '../panel-images';
import { evaluateLayout, layoutHealth } from '../../core/panel';
import { getBakedTexture } from '../../core/stone-field';
import { navigate } from '../app';
import type { SeamReport } from '../../core/types';

const texProvider = (block: Parameters<typeof getBakedTexture>[0], p: { slabIndex: number; face: 0 | 1 }, le: number) =>
  getBakedTexture(block, p.slabIndex, p.face, le);

function fillRange(inp: HTMLInputElement): void {
  const min = parseFloat(inp.min || '0');
  const max = parseFloat(inp.max || '100');
  const v = parseFloat(inp.value);
  inp.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
}

export function mountPreviewPage(root: HTMLElement): () => void {
  let renderer: WallRenderer | null = null;
  let disposed = false;
  let sceneSig = '';
  let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  let reports: SeamReport[] = [];

  // ---- FPS 仪表 ----
  const fpsNum = h('span', { class: 'fps-num' }, '--');
  const fpsChip = h('div', { class: 'fps-chip good' }, svgIcon('preview', 15), h('span', null, 'FPS'), fpsNum);
  const qualText = h('span', { style: { color: 'rgba(255,255,255,.6)', fontSize: '11px', fontFamily: 'var(--mono)' } }, '');
  const healthChip = h('span', { class: 'badge badge-green' }, '对花评估中…');

  const canvas = h('canvas', { class: 'gl-canvas' }) as HTMLCanvasElement;
  const stage = h('div', { class: 'stage preview-stage' },
    canvas,
    h('div', { class: 'stage-overlay' }, fpsChip, h('div', { class: 'fps-chip', style: { pointerEvents: 'none' } }, healthChip)),
    h('div', { class: 'stage-hint' }, '左键拖拽旋转 · 滚轮缩放 · 右侧调节光照角度'),
    h('div', { style: { position: 'absolute', right: 14, top: 14, display: 'flex', gap: 8 } },
      h('button', { class: 'icon-btn', title: '重置视角', style: { background: 'rgba(18,20,26,.78)', color: '#e8ecf3', border: '1px solid rgba(255,255,255,.14)' }, on: { click: () => renderer?.resetCamera() } }, svgIcon('rotate', 17)),
      h('button', { class: 'icon-btn', title: '全屏预览', style: { background: 'rgba(18,20,26,.78)', color: '#e8ecf3', border: '1px solid rgba(255,255,255,.14)' }, on: { click: () => {
        const el = stage.parentElement as HTMLElement;
        if (document.fullscreenElement) void document.exitFullscreen();
        else void el.requestFullscreen?.();
      } } }, svgIcon('preview', 17)),
    ),
  );

  // ---- 工艺选择 ----
  const finishBtns: Record<string, HTMLButtonElement> = {};
  const finishInfo = h('div', { class: 'muted mt-8', style: { fontSize: '12px' } }, '');
  const finishRow = h('div', { class: 'chip-row' });
  for (const f of FINISHES) {
    const b = h('button', { class: 'chip', attrs: { type: 'button' }, on: { click: () => store.setFinish(f.id as FinishId) } }, f.name);
    finishBtns[f.id] = b;
    finishRow.appendChild(b);
  }

  // ---- 光照滑块 ----
  const p = store.prefs;
  const azInp = h('input', { class: 'input range', attrs: { type: 'range', min: -180, max: 180, step: 1, value: String(p.lightAzimuth) } }) as HTMLInputElement;
  const elInp = h('input', { class: 'input range', attrs: { type: 'range', min: 8, max: 89, step: 1, value: String(p.lightElevation) } }) as HTMLInputElement;
  const intInp = h('input', { class: 'input range', attrs: { type: 'range', min: 0.3, max: 2.2, step: 0.05, value: String(p.lightIntensity) } }) as HTMLInputElement;
  const refInp = h('input', { class: 'input range', attrs: { type: 'range', min: 0, max: 1.6, step: 0.05, value: String(p.envReflection) } }) as HTMLInputElement;
  const azVal = h('span', { class: 'val' }, `${p.lightAzimuth}°`);
  const elVal = h('span', { class: 'val' }, `${p.lightElevation}°`);
  const intVal = h('span', { class: 'val' }, p.lightIntensity.toFixed(2));
  const refVal = h('span', { class: 'val' }, p.envReflection.toFixed(2));
  [azInp, elInp, intInp, refInp].forEach(fillRange);

  const applyLight = () => {
    const patch = {
      lightAzimuth: parseFloat(azInp.value),
      lightElevation: parseFloat(elInp.value),
      lightIntensity: parseFloat(intInp.value),
      envReflection: parseFloat(refInp.value),
    };
    store.setPrefs(patch);
    renderer?.setLight({ azimuthDeg: patch.lightAzimuth, elevationDeg: patch.lightElevation, intensity: patch.lightIntensity, reflect: patch.envReflection });
    azVal.textContent = `${patch.lightAzimuth}°`;
    elVal.textContent = `${patch.lightElevation}°`;
    intVal.textContent = patch.lightIntensity.toFixed(2);
    refVal.textContent = patch.envReflection.toFixed(2);
    [azInp, elInp, intInp, refInp].forEach(fillRange);
  };
  [azInp, elInp, intInp, refInp].forEach((inp) => inp.addEventListener('input', applyLight));

  const presetRow = h('div', { class: 'light-presets' },
    ...[{ label: '正面光', az: 0, el: 62 }, { label: '左 45°', az: -45, el: 50 }, { label: '右 45°', az: 45, el: 50 }, { label: '低角度', az: -70, el: 15 }].map((pr) =>
      h('button', { class: 'light-preset', on: { click: () => { azInp.value = String(pr.az); elInp.value = String(pr.el); applyLight(); } } }, pr.label)));

  const spinBtn = h('button', { class: 'btn btn-sm', attrs: { type: 'button' } }, svgIcon('sun', 15), '灯光环绕');
  let spinning = false;
  spinBtn.addEventListener('click', () => {
    spinning = !spinning;
    spinBtn.classList.toggle('btn-primary', spinning);
    renderer?.setLight({ spin: spinning });
  });

  // ---- 对花状态摘要 ----
  const seamSummary = h('div', null);
  const renderSeamSummary = () => {
    seamSummary.innerHTML = '';
    const health = layoutHealth(reports);
    if (reports.length === 0) {
      seamSummary.appendChild(h('p', { class: 'muted', style: { fontSize: '12.5px', margin: 0 } }, '当前布局面板不足两块,请先在排版页放入大板。'));
      return;
    }
    healthChip.textContent = `对花 ${health.matched}/${health.total} 达标 · 最低 ${health.min}`;
    healthChip.className = 'badge ' + (health.min >= 78 ? 'badge-green' : health.min >= 60 ? 'badge-amber' : 'badge-red');
    const worst = [...reports].sort((a, b) => a.score - b.score).slice(0, 3);
    for (const r of worst) {
      const color = r.score >= 78 ? 'var(--green)' : r.score >= 60 ? 'var(--amber)' : 'var(--red)';
      seamSummary.appendChild(h('div', { class: 'flex', style: { fontSize: '12.5px', padding: '4px 0' } },
        h('span', { class: 'mono', style: { color, fontWeight: 700, width: 38 } }, String(r.score)),
        h('span', { class: 'muted' }, r.orientation === 'v' ? '竖缝' : '横缝'),
        h('span', { class: 'spacer' }),
        h('span', { class: 'mono muted' }, `r=${r.corr.toFixed(2)}`)));
    }
  };

  const exportBtn = h('button', { class: 'btn btn-primary', style: { width: '100%' }, on: { click: () => {
    if (!renderer) return;
    try {
      const url = renderer.capturePNG();
      downloadDataUrl(url, `墙面预览-${store.layout.wall.widthMm}x${store.layout.wall.heightMm}.png`);
      toast('预览图已导出 PNG', 'success');
    } catch (e) { console.error(e); toast('导出失败', 'error'); }
  } } }, svgIcon('download', 16), '导出预览图 PNG');

  const controlPanel = h('div', { class: 'preview-controls' },
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('finish', 17), '表面工艺'),
      finishRow,
      finishInfo,
    ),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('sun', 17), '光照角度与反射'),
      h('div', { class: 'control-row' }, h('label', null, '方位'), azInp, azVal),
      h('div', { class: 'control-row mt-12' }, h('label', null, '仰角'), elInp, elVal),
      h('div', { class: 'control-row mt-12' }, h('label', null, '光强'), intInp, intVal),
      h('div', { class: 'control-row mt-12' }, h('label', null, '反射'), refInp, refVal),
      h('div', { class: 'mt-12' }, presetRow),
      h('div', { class: 'flex mt-12' }, spinBtn, qualText),
    ),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('check', 17), '对花连续性'),
      seamSummary,
      h('button', { class: 'btn btn-sm mt-12', style: { width: '100%' }, on: { click: () => navigate('#/layout') } }, svgIcon('layout', 15), '回到排版调整'),
    ),
    h('div', { class: 'card card-pad' }, exportBtn,
      h('button', { class: 'btn mt-8', style: { width: '100%' }, on: { click: () => navigate('#/orders') } }, svgIcon('order', 16), '查看订单'),
    ),
  );

  const head = h('div', { class: 'page-head' },
    h('div', null, h('h2', null, '墙面效果预览'),
      h('p', null, 'WebGL2 自研着色器:程序化石材纹理 + 四种表面工艺的法线/粗糙度/环境反射 + 可调光照。渲染循环常驻,FPS 低于 46 时自动降低渲染分辨率以保证流畅(目标 ≥45 帧)。')),
    h('div', { class: 'actions' }, h('span', { class: 'badge badge-gold' }, `墙 ${store.layout.wall.widthMm}×${store.layout.wall.heightMm}mm · ${store.layout.placements.length} 块板`)),
  );

  root.append(head, h('div', { class: 'preview-layout' }, h('div', { class: 'card preview-stage-card', style: { padding: 0, overflow: 'hidden' } }, stage), controlPanel));

  // ---- GL 初始化 ----
  const onStats = (s: RenderStats) => {
    fpsNum.textContent = String(s.fps);
    fpsChip.className = 'fps-chip ' + (s.fps >= 45 ? 'good' : s.fps >= 30 ? 'warn' : 'bad');
    qualText.textContent = `质量 ${Math.round(s.quality * 100)}% · ${s.pixelW}×${s.pixelH}`;
  };
  try {
    renderer = new WallRenderer(canvas, onStats);
    renderer.setDprCap(store.prefs.dprCap);
    renderer.setLight({ azimuthDeg: store.prefs.lightAzimuth, elevationDeg: store.prefs.lightElevation, intensity: store.prefs.lightIntensity, reflect: store.prefs.envReflection });
    renderer.start();
  } catch (e) {
    console.error(e);
    stage.innerHTML = '';
    stage.appendChild(h('div', { class: 'empty-state' }, h('h3', null, 'WebGL2 不可用'), h('p', null, '请使用支持 WebGL2 的现代浏览器并开启硬件加速。')));
  }

  const computeReports = () => {
    try { reports = evaluateLayout(store.layout, store.blocks, texProvider, 180); } catch { reports = []; }
    renderSeamSummary();
  };

  const syncScene = (force = false) => {
    if (!renderer || disposed) return;
    const l = store.layout;
    const sig = JSON.stringify({
      w: l.wall,
      p: l.placements.map((p) => [p.id, p.col, p.row, p.blockId, p.slabIndex, p.face, p.tr]),
      bn: store.blocks.length,
    });
    if (!force && sig === sceneSig) {
      renderer.finish = l.finish;
      return;
    }
    sceneSig = sig;
    const panels = buildScenePanels(l, store.blocks, 760);
    renderer.setScene(l.wall.widthMm, l.wall.heightMm, panels, l.finish);
    computeReports();
  };

  const scheduleSync = () => {
    if (rebuildTimer) clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => syncScene(), 90);
  };

  // 工艺按钮态
  const syncFinishBtns = () => {
    const f = FINISHES.find((x) => x.id === store.layout.finish) ?? FINISHES[0];
    for (const fin of FINISHES) finishBtns[fin.id].classList.toggle('active', fin.id === store.layout.finish);
    finishInfo.textContent = `当前:${f.name} · 粗糙度 ${f.roughness} · 光泽 ${f.glossGu} GU`;
    if (renderer) renderer.finish = store.layout.finish;
  };
  syncFinishBtns();
  syncScene(true);

  const unsub = store.subscribe(() => {
    syncFinishBtns();
    // 光照偏好若被其他页面改动,同步到渲染器
    renderer?.setLight({ azimuthDeg: store.prefs.lightAzimuth, elevationDeg: store.prefs.lightElevation, intensity: store.prefs.lightIntensity, reflect: store.prefs.envReflection });
    scheduleSync();
  });

  return () => {
    disposed = true;
    unsub();
    if (rebuildTimer) clearTimeout(rebuildTimer);
    renderer?.dispose();
  };
}

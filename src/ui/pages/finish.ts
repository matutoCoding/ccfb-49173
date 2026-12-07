// ============================================================
// 页面 3:表面工艺实验室(抛光/哑光/荔枝面/火烧面 + 光照角度)
// ============================================================

import { h, svgIcon, toast, canvasFromImage } from '../dom';
import { store, DEFAULT_PREFS } from '../../core/store';
import { FINISHES, type FinishId } from '../../core/types';
import { WallRenderer } from '../../gl/wall-renderer';
import { buildScenePanels } from '../panel-images';
import { getBakedTexture } from '../../core/stone-field';
import { defaultTransform, type LayoutState, type Placement } from '../../core/types';
import { navigate } from '../app';

const SAMPLE_WALL = { widthMm: 1700, heightMm: 1150, cols: 1, rows: 1, gapMm: 0 };

function fillRange(inp: HTMLInputElement): void {
  const min = parseFloat(inp.min || '0');
  const max = parseFloat(inp.max || '100');
  const v = parseFloat(inp.value);
  inp.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
}

export function mountFinishPage(root: HTMLElement): () => void {
  let renderer: WallRenderer | null = null;
  let sampleBlockId = store.layout.blockId;
  let sampleSlab = 0;
  let sampleFace: 0 | 1 = 1;
  let disposed = false;

  // ---- 工艺卡片 ----
  const swatchCanvases: HTMLCanvasElement[] = [];
  const finishCards: HTMLElement[] = [];
  const finishList = h('div', { class: 'finish-list' });
  for (const f of FINISHES) {
    const swatch = h('div', { class: `finish-swatch sw-${f.id}` });
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    c.style.width = '100%'; c.style.height = '100%'; c.style.objectFit = 'cover';
    swatch.appendChild(c);
    swatchCanvases.push(c);
    const glossPct = Math.min(100, f.glossGu);
    const card = h('button', { class: 'finish-card', attrs: { type: 'button' }, on: { click: () => {
      store.setFinish(f.id);
      toast(`工艺切换为「${f.name}」,已同步到当前排版`, 'success');
    } } },
      swatch,
      h('div', { style: { minWidth: 0 } },
        h('h4', null, f.name, h('span', { class: 'badge badge-gray' }, `GU ${f.glossGu}`)),
        h('p', null, f.desc),
        h('div', { class: 'gu-bar', title: `参考光泽度 ${f.glossGu} GU` }, h('i', { style: { width: `${glossPct}%` } })),
      ),
    );
    finishCards.push(card);
    finishList.appendChild(card);
  }

  // ---- 样本选择 ----
  const blockSelect = h('select', { class: 'input' }) as HTMLSelectElement;
  for (const b of store.blocks) {
    blockSelect.appendChild(h('option', { attrs: { value: b.id } }, `${b.id} ${b.variety}(${b.origin})`) as HTMLOptionElement);
  }
  blockSelect.value = sampleBlockId;
  const slabSelect = h('select', { class: 'input' }) as HTMLSelectElement;
  const faceSelect = h('select', { class: 'input' },
    h('option', { attrs: { value: '1' } }, '高面(靠锯口)'),
    h('option', { attrs: { value: '0' } }, '低面'),
  ) as HTMLSelectElement;
  const rebuildSlabOptions = () => {
    const b = store.getBlock(sampleBlockId);
    const n = b ? Math.floor((b.stackMm + b.kerfMm) / (b.thicknessMm + b.kerfMm)) : 1;
    slabSelect.innerHTML = '';
    for (let i = 0; i < n; i++) {
      slabSelect.appendChild(h('option', { attrs: { value: String(i) } }, `第 ${String(i + 1).padStart(2, '0')} 块大板`) as HTMLOptionElement);
    }
    slabSelect.value = String(sampleSlab);
  };
  rebuildSlabOptions();

  // ---- 光照控件 ----
  const azInp = h('input', { class: 'input range', attrs: { type: 'range', min: -180, max: 180, step: 1, value: String(store.prefs.lightAzimuth) } }) as HTMLInputElement;
  const elInp = h('input', { class: 'input range', attrs: { type: 'range', min: 8, max: 89, step: 1, value: String(store.prefs.lightElevation) } }) as HTMLInputElement;
  const intInp = h('input', { class: 'input range', attrs: { type: 'range', min: 0.3, max: 2.2, step: 0.05, value: String(store.prefs.lightIntensity) } }) as HTMLInputElement;
  const refInp = h('input', { class: 'input range', attrs: { type: 'range', min: 0, max: 1.6, step: 0.05, value: String(store.prefs.envReflection) } }) as HTMLInputElement;
  const azVal = h('span', { class: 'val' }, `${store.prefs.lightAzimuth}°`);
  const elVal = h('span', { class: 'val' }, `${store.prefs.lightElevation}°`);
  const intVal = h('span', { class: 'val' }, store.prefs.lightIntensity.toFixed(2));
  const refVal = h('span', { class: 'val' }, store.prefs.envReflection.toFixed(2));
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
  azInp.addEventListener('input', applyLight);
  elInp.addEventListener('input', applyLight);
  intInp.addEventListener('input', applyLight);
  refInp.addEventListener('input', applyLight);

  const presets = [
    { label: '正面光', az: 0, el: 62 },
    { label: '左侧光', az: -58, el: 46 },
    { label: '右侧光', az: 58, el: 46 },
    { label: '低角度侧光', az: -72, el: 16 },
  ];
  const presetRow = h('div', { class: 'light-presets' }, ...presets.map((p) =>
    h('button', { class: 'light-preset', on: { click: () => {
      azInp.value = String(p.az); elInp.value = String(p.el);
      applyLight();
    } } }, p.label)));

  const autoSpin = h('button', { class: 'btn btn-sm', attrs: { type: 'button' } }, svgIcon('sun', 15), '自动转灯');
  let spinning = false;
  autoSpin.addEventListener('click', () => {
    spinning = !spinning;
    autoSpin.classList.toggle('btn-primary', spinning);
    renderer?.setLight({ spin: spinning });
  });

  // ---- 舞台 ----
  const fpsNum = h('span', { class: 'fps-num' }, '--');
  const fpsChip = h('div', { class: 'fps-chip good' }, h('span', null, 'FPS'), fpsNum, h('span', { class: 'muted', style: { color: 'rgba(255,255,255,.55)', fontSize: '11px' } }, 'WebGL2'));
  const canvas = h('canvas', { class: 'gl-canvas' }) as HTMLCanvasElement;
  const stage = h('div', { class: 'stage' },
    canvas,
    h('div', { class: 'stage-overlay' }, fpsChip),
    h('div', { class: 'stage-hint' }, '拖拽旋转视角 · 滚轮缩放 · 拖动滑块改变光照角度'),
  );
  const stageCard = h('div', { class: 'card stage-card' }, stage);

  const controlPanel = h('div', { class: 'preview-controls' },
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('sun', 17), '光照与反射'),
      h('div', { class: 'control-row' }, h('label', null, '方位角'), azInp, azVal),
      h('div', { class: 'control-row mt-12' }, h('label', null, '仰角'), elInp, elVal),
      h('div', { class: 'control-row mt-12' }, h('label', null, '光强'), intInp, intVal),
      h('div', { class: 'control-row mt-12' }, h('label', null, '反射'), refInp, refVal),
      h('div', { class: 'mt-12' }, presetRow),
      h('div', { class: 'flex mt-12' }, autoSpin, h('span', { class: 'muted', style: { fontSize: '12px' } }, '抛光面可见柔光箱反射与高光移动')),
    ),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('slab', 17), '样本大板'),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, '荒料品种'), blockSelect),
      h('div', { class: 'form-grid mt-12', style: { gridTemplateColumns: '1fr 1fr' } },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, '大板'), slabSelect),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, '板面'), faceSelect),
      ),
      h('button', { class: 'btn btn-primary mt-16', style: { width: '100%' }, on: { click: () => navigate('#/preview') } }, svgIcon('preview', 16), '查看整墙预览'),
    ),
  );

  const layout = h('div', { class: 'finish-layout' },
    h('div', { class: 'layout-col' }, finishList,
      h('div', { class: 'card card-pad', style: { fontSize: '12.5px', color: 'var(--ink-2)', lineHeight: 1.8 } },
        h('strong', { style: { color: 'var(--ink)' } }, '工艺说明:'),
        '抛光面粗糙度低、带清漆层与环境反射;哑光面仅柔和漫反射;荔枝面与火烧面通过着色器高度场法线扰动呈现凹凸颗粒。光照角度变化时,高光与反射位置实时移动。',
      ),
    ),
    h('div', { class: 'layout-col' }, stageCard, controlPanel),
  );

  const head = h('div', { class: 'page-head' },
    h('div', null, h('h2', null, '表面工艺实验室'), h('p', null, '选择工艺与样本,在 WebGL2 着色器中实时查看光泽、反射与表面凹凸;参数同步到排版与墙面预览。')),
  );
  root.append(head, layout);

  // ---- 初始化 GL ----
  try {
    renderer = new WallRenderer(canvas, (s) => {
      fpsNum.textContent = String(s.fps);
      fpsChip.className = 'fps-chip ' + (s.fps >= 45 ? 'good' : s.fps >= 30 ? 'warn' : 'bad');
    });
    renderer.setDprCap(store.prefs.dprCap);
    renderer.setLight({ azimuthDeg: store.prefs.lightAzimuth, elevationDeg: store.prefs.lightElevation, intensity: store.prefs.lightIntensity, reflect: store.prefs.envReflection });
    renderer.start();
  } catch (e) {
    console.error(e);
    stage.innerHTML = '';
    stage.appendChild(h('div', { class: 'empty-state' }, h('h3', null, 'WebGL2 不可用'), h('p', null, '请使用支持 WebGL2 的现代浏览器(Chrome/Edge/Firefox)并开启硬件加速。')));
  }

  const refreshSampleSwatches = () => {
    const b = store.getBlock(sampleBlockId) ?? store.blocks[0];
    if (!b) return;
    const tex = getBakedTexture(b, sampleSlab, sampleFace, 256);
    for (const c of swatchCanvases) {
      const src = canvasFromImage(tex);
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 128, 128);
      ctx.drawImage(src, 0, 0, 128, 128);
    }
  };

  const rebuildScene = () => {
    if (!renderer || disposed) return;
    const b = store.getBlock(sampleBlockId);
    if (!b) return;
    const p: Placement = { id: 'finish-sample', col: 0, row: 0, blockId: b.id, slabIndex: sampleSlab, face: sampleFace, tr: defaultTransform() };
    const fakeLayout = { wall: SAMPLE_WALL, placements: [p], finish: store.layout.finish, blockId: b.id, mode: 'free' } as LayoutState;
    const panels = buildScenePanels(fakeLayout, store.blocks, 760);
    renderer.setScene(SAMPLE_WALL.widthMm, SAMPLE_WALL.heightMm, panels, store.layout.finish);
    renderer.resetCamera();
    refreshSampleSwatches();
  };

  blockSelect.addEventListener('change', () => { sampleBlockId = blockSelect.value; sampleSlab = 0; rebuildSlabOptions(); rebuildScene(); });
  slabSelect.addEventListener('change', () => { sampleSlab = parseInt(slabSelect.value) || 0; rebuildScene(); });
  faceSelect.addEventListener('change', () => { sampleFace = (parseInt(faceSelect.value) as 0 | 1); rebuildScene(); });

  // 同步工艺选中态(来自 store 的变化,例如其他页面修改)
  const syncFinish = () => {
    const f = store.layout.finish;
    finishCards.forEach((card, i) => card.classList.toggle('active', FINISHES[i].id === f));
    if (renderer) renderer.finish = f;
  };
  const unsub = store.subscribe(syncFinish);
  syncFinish();
  rebuildScene();

  return () => {
    disposed = true;
    unsub();
    renderer?.dispose();
  };
}

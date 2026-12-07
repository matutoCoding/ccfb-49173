// ============================================================
// 页面 2:大板 —— 按荒料锯切方向生成的连续纹理大板列表
// ============================================================

import { h, svgIcon, openModal, toast, canvasFromImage } from '../dom';
import { store } from '../../core/store';
import { slabsOf } from '../../core/blocks';
import { getBakedTexture } from '../../core/stone-field';
import { buildBookLayout } from '../../core/panel';
import { navigate } from '../app';
import type { BlockRecord, SlabInfo } from '../../core/types';

const PAGE_SIZE = 12;

export function mountSlabsPage(root: HTMLElement, params: { blockId?: string }): () => void {
  let currentBlockId = params.blockId && store.blocks.some((b) => b.id === params.blockId)
    ? params.blockId
    : store.layout.blockId;
  let visibleCount = PAGE_SIZE;
  let detailModal: ReturnType<typeof openModal> | null = null;

  const blockTabs = (): HTMLElement => {
    const tabs = h('div', { class: 'block-tabs' });
    for (const b of store.blocks) {
      const style = b.styleId;
      const dotColor = {
        'jazz-white': '#e8e7e4', calacatta: '#f4f2ed', 'gold-beige': '#e2cda8',
        'sesame-black': '#2e3034', 'gold-granite': '#c9a868', 'hezhou-white': '#e4e4e0',
        'persian-red': '#a83a34', 'mongolia-black': '#16171a',
      }[style] ?? '#ccc';
      const tab = h('button', {
        class: 'block-tab' + (b.id === currentBlockId ? ' active' : ''),
        on: { click: () => { currentBlockId = b.id; visibleCount = PAGE_SIZE; render(); } },
      }, h('span', { class: 'swatch-dot', style: { background: dotColor } }), `${b.id} ${b.variety}`);
      tabs.appendChild(tab);
    }
    return tabs;
  };

  const openSlabDetail = (block: BlockRecord, slab: SlabInfo, face: 0 | 1) => {
    const imgBox = h('div', { style: { borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--line)', background: '#eee', display: 'grid', placeItems: 'center' } });
    const draw = (f: 0 | 1) => {
      imgBox.innerHTML = '';
      const tex = getBakedTexture(block, slab.index, f, 900);
      const c = canvasFromImage(tex);
      c.style.width = '100%';
      c.style.height = 'auto';
      c.style.display = 'block';
      imgBox.appendChild(c);
      faceLabel.textContent = f === 1 ? '高面(靠近上一道锯口)' : '低面(靠近下一道锯口)';
    };
    const faceLabel = h('div', { class: 'muted', style: { fontSize: '12.5px', marginTop: '8px' } });
    draw(face);
    const faceSwitch = h('div', { class: 'chip-row', style: { marginTop: '10px' } },
      h('button', { class: 'chip' + (face === 0 ? ' active' : ''), on: { click: () => { draw(0); setActive(0); } } }, '低面 z=' + Math.round(slab.zLow) + 'mm'),
      h('button', { class: 'chip' + (face === 1 ? ' active' : ''), on: { click: () => { draw(1); setActive(1); } } }, '高面 z=' + Math.round(slab.zHigh) + 'mm'),
    );
    const setActive = (f: 0 | 1) => {
      faceSwitch.querySelectorAll('.chip').forEach((el, i) => el.classList.toggle('active', (f === 0 && i === 0) || (f === 1 && i === 1)));
    };
    const info = h('div', { class: 'block-meta', style: { gridTemplateColumns: '1fr 1fr 1fr', marginTop: '14px' } },
      h('span', null, '板号 ', h('b', { class: 'mono' }, slab.code)),
      h('span', null, '板面 ', h('b', { class: 'mono' }, `${slab.faceW}×${slab.faceH}`)),
      h('span', null, '厚度 ', h('b', { class: 'mono' }, `${slab.thickness}mm`)),
      h('span', null, '序位 ', h('b', { class: 'mono' }, `第 ${slab.index + 1} / ${slab.slabCount} 块`)),
      h('span', null, '荒料 ', h('b', null, `${block.id} ${block.origin}`)),
      h('span', null, '走向 ', h('b', { class: 'mono' }, `${block.grainAngleDeg}°`)),
    );
    const tip = h('div', { class: 'card card-pad', style: { background: 'var(--gold-soft)', borderColor: '#e3d3ac', marginTop: '14px', fontSize: '12.5px', color: '#6d5320', display: 'flex', gap: '9px' } },
      svgIcon('spark', 17),
      h('span', null, '同一块荒料切出的相邻大板共享同一个连续 3D 石材场;对称拼时左板取高面、右板取相邻板低面并镜像,接缝两侧纹路在数学上连续(验证评分常达 95+)。'),
    );
    const toLayout = h('button', { class: 'btn btn-primary', on: { click: () => {
      store.setLayoutBlock(block.id);
      store.setPlacements(buildBookLayout(store.layout.wall, block), 'book');
      detailModal?.close();
      toast(`已用 ${block.id} 生成对称拼排版`, 'success');
      navigate('#/layout');
    } } }, svgIcon('layout', 16), '用此荒料自动排版');
    const close = h('button', { class: 'btn', on: { click: () => detailModal?.close() } }, '关闭');
    detailModal = openModal(`大板 ${slab.code}`, h('div', null, imgBox, faceLabel, faceSwitch, info, tip), {
      width: 860,
      footer: h('div', { class: 'flex' }, h('span', { class: 'muted', style: { marginRight: 'auto', fontSize: '12px' } }, '纹理为程序化石材场实时烘焙'), close, toLayout),
    });
  };

  const render = () => {
    const block = store.getBlock(currentBlockId) ?? store.blocks[0];
    currentBlockId = block.id;
    const slabs = slabsOf(block);
    root.innerHTML = '';

    const head = h('div', { class: 'page-head' },
      h('div', null,
        h('h2', null, `大板 · ${block.variety}`),
        h('p', null, `${block.origin} · 荒料 ${block.code}。锯切节距 ${block.thicknessMm}+${block.kerfMm}mm,共出板 ${slabs.length} 块;每块板按其在堆叠方向的位置从同一石材场切出连续纹理。`),
      ),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', on: { click: () => navigate(`#/blocks/${block.id}`) } }, svgIcon('block', 16), '荒料档案'),
        h('button', { class: 'btn btn-primary', on: { click: () => {
          store.setLayoutBlock(block.id);
          store.setPlacements(buildBookLayout(store.layout.wall, block), 'book');
          navigate('#/layout');
        } } }, svgIcon('layout', 16), '自动对称拼'),
      ),
    );

    const toolbar = h('div', { class: 'slab-toolbar' }, blockTabs(), h('span', { class: 'badge badge-gray', style: { marginLeft: 'auto' } }, `显示 ${Math.min(visibleCount, slabs.length)} / ${slabs.length}`));

    const grid = h('div', { class: 'slab-grid' });
    for (const slab of slabs.slice(0, visibleCount)) {
      const card = h('div', {
        class: 'slab-card',
        attrs: { draggable: 'true' },
        dataset: { slab: JSON.stringify({ blockId: block.id, slabIndex: slab.index }) },
        on: { click: (e: Event) => {
          // 拖拽后不触发 click 的判断由浏览器保证;点击打开详情
          if ((e as MouseEvent).detail === 0) return;
          openSlabDetail(block, slab, 1);
        } },
      });
      card.addEventListener('dragstart', (e) => {
        const dt = (e as DragEvent).dataTransfer;
        if (dt) {
          dt.setData('application/x-slab', JSON.stringify({ blockId: block.id, slabIndex: slab.index, face: 1 }));
          dt.effectAllowed = 'copy';
        }
      });
      const thumb = h('div', { class: 'slab-thumb' }, h('span', { class: 'badge badge-gold slab-face-tag' }, `#${String(slab.index + 1).padStart(2, '0')}`));
      try {
        thumb.appendChild(canvasFromImage(getBakedTexture(block, slab.index, 1, 300)));
      } catch { /* ignore */ }
      card.append(thumb, h('div', { class: 'slab-info' },
        h('div', { class: 'slab-code' }, slab.code),
        h('div', { class: 'slab-dims' }, `${slab.faceW}×${slab.faceH}×${slab.thickness}mm`),
      ));
      grid.appendChild(card);
    }

    const more = visibleCount < slabs.length
      ? h('button', { class: 'btn', style: { margin: '16px auto 0', display: 'flex' }, on: { click: () => { visibleCount += PAGE_SIZE; render(); } } }, '加载更多大板')
      : null;

    root.append(head, toolbar, grid, more ?? h('div', { style: { height: '8px' } }));
  };

  render();
  const unsub = store.subscribe(render);
  return () => { unsub(); detailModal?.close(); };
}

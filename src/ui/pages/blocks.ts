// ============================================================
// 页面 1:荒料库(8 块测试荒料 + 新增/删除)
// ============================================================

import { h, svgIcon, openModal, toast, canvasFromImage, type ModalHandle } from '../dom';
import { store } from '../../core/store';
import { SEED_BLOCKS } from '../../core/blocks';
import { STYLE_LIST } from '../../core/styles';
import { getBakedTexture } from '../../core/stone-field';
import { slabsOf } from '../../core/blocks';
import { buildBookLayout } from '../../core/panel';
import { navigate } from '../app';
import type { BlockRecord, StoneStyleId, CutAxis } from '../../core/types';

export function mountBlocksPage(root: HTMLElement): () => void {
  let modal: ModalHandle | null = null;

  const openAddModal = () => {
    const styleSelect = h('select', { class: 'input' }) as HTMLSelectElement;
    for (const s of STYLE_LIST) {
      const opt = h('option', { attrs: { value: s.id } }, `${s.name}（${s.kind === 'marble' ? '大理石' : '花岗岩'}）`) as HTMLOptionElement;
      styleSelect.appendChild(opt);
    }
    const originInp = h('input', { class: 'input', attrs: { type: 'text', placeholder: '如:云南 · 大理苍山', required: true } }) as HTMLInputElement;
    const varietyInp = h('input', { class: 'input', attrs: { type: 'text', value: STYLE_LIST[0].name } }) as HTMLInputElement;
    styleSelect.addEventListener('change', () => {
      const st = STYLE_LIST.find((x) => x.id === styleSelect.value);
      if (st) varietyInp.value = st.name;
    });
    const num = (label: string, val: number, unit: string, min = 1) => {
      const inp = h('input', { class: 'input num', attrs: { type: 'number', value: String(val), min, step: 1 } }) as HTMLInputElement;
      return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label),
        h('div', { class: 'input-unit' }, inp, h('span', { class: 'unit' }, unit)));
    };
    const lenF = num('荒料长 L(板面宽)', 3000, 'mm', 500);
    const hF = num('荒料高 H(板面高)', 1800, 'mm', 500);
    const stackF = num('堆叠尺寸 S(锯切方向)', 1100, 'mm', 200);
    const thickF = num('大板厚度', 18, 'mm', 8);
    const kerfF = num('锯缝宽度', 4, 'mm', 1);
    const angleInp = h('input', { class: 'input num', attrs: { type: 'number', value: '0', min: -90, max: 90, step: 1 } }) as HTMLInputElement;
    const angleF = h('label', { class: 'field' }, h('span', { class: 'field-label' }, '纹理走向角(相对长度轴)'),
      h('div', { class: 'input-unit' }, angleInp, h('span', { class: 'unit' }, '°')));
    const axisSelect = h('select', { class: 'input' },
      h('option', { attrs: { value: 'W' } }, '沿 S 方向叠切(板面 L × H)'),
      h('option', { attrs: { value: 'H' } }, '沿 H 方向叠切(板面 L × S)'),
    ) as HTMLSelectElement;
    const axisF = h('label', { class: 'field' }, h('span', { class: 'field-label' }, '锯切方向'), axisSelect);
    const noteInp = h('textarea', { class: 'input', attrs: { rows: 2, placeholder: '备注(可选)' } }) as HTMLTextAreaElement;

    const nextId = (() => {
      let max = 0;
      for (const b of store.blocks) {
        const m = /^BK-(\d+)$/.exec(b.id);
        if (m) max = Math.max(max, +m[1]);
      }
      return `BK-${String(max + 1).padStart(3, '0')}`;
    })();

    const form = h('div', null,
      h('div', { class: 'form-grid' },
        h('label', { class: 'field full' }, h('span', { class: 'field-label' }, '荒料编号(自动)'), h('input', { class: 'input', attrs: { value: nextId, disabled: true } })),
        h('label', { class: 'field full' }, h('span', { class: 'field-label' }, '产地 *'), originInp),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, '石材风格'), styleSelect),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, '品种名称'), varietyInp),
        lenF, hF, stackF,
        h('div', { style: { display: 'contents' } }, thickF, kerfF),
        angleF, axisF,
        h('label', { class: 'field full' }, h('span', { class: 'field-label' }, '备注'), noteInp),
      ),
    );

    const submit = h('button', { class: 'btn btn-primary', on: { click: async () => {
      if (!originInp.value.trim()) { toast('请填写产地', 'error'); return; }
      const block: Omit<BlockRecord, 'id' | 'createdAt'> = {
        code: `HL-NEW-${Date.now().toString(36).toUpperCase()}`,
        origin: originInp.value.trim(),
        variety: varietyInp.value.trim() || STYLE_LIST.find((s) => s.id === styleSelect.value)!.name,
        styleId: styleSelect.value as StoneStyleId,
        lengthMm: parseInt((lenF.querySelector('input') as HTMLInputElement).value) || 3000,
        heightMm: parseInt((hF.querySelector('input') as HTMLInputElement).value) || 1800,
        stackMm: parseInt((stackF.querySelector('input') as HTMLInputElement).value) || 1100,
        thicknessMm: parseInt((thickF.querySelector('input') as HTMLInputElement).value) || 18,
        kerfMm: parseInt((kerfF.querySelector('input') as HTMLInputElement).value) || 4,
        cutAxis: axisSelect.value as CutAxis,
        grainAngleDeg: parseFloat(angleInp.value) || 0,
        note: noteInp.value.trim() || undefined,
      };
      const b = await store.addBlock(block);
      modal?.close();
      toast(`荒料 ${b.id} 已入库,生成 ${slabsOf(b).length} 块大板`, 'success');
    } } }, svgIcon('check', 16), '保存荒料');
    const cancel = h('button', { class: 'btn', on: { click: () => modal?.close() } }, '取消');
    modal = openModal('新增荒料', form, { width: 720, footer: h('div', { class: 'flex' }, h('span', { class: 'muted', style: { marginRight: 'auto', fontSize: '12px' } }, '纹理场按荒料种子确定性生成,同料大板共享连续纹理'), cancel, submit) });
  };

  const renderCard = (b: BlockRecord): HTMLElement => {
    const style = STYLE_LIST.find((s) => s.id === b.styleId)!;
    const slabCount = slabsOf(b).length;
    const thumbBox = h('div', { class: 'block-thumb' },
      h('span', { class: `badge ${b.seeded ? 'badge-gold' : 'badge-blue'} thumb-tag` }, b.seeded ? '测试荒料' : '自定义'),
      h('span', { class: 'thumb-grain' }, `走向 ${b.grainAngleDeg}°`),
    );
    try {
      const tex = getBakedTexture(b, 0, 1, 320);
      thumbBox.appendChild(canvasFromImage(tex));
    } catch (e) { console.error('缩略图失败', e); }
    thumbBox.addEventListener('click', () => navigate(`#/slabs/${b.id}`));

    const goSlabs = h('button', { class: 'btn btn-sm', on: { click: () => navigate(`#/slabs/${b.id}`) } }, svgIcon('slab', 15), '查看大板');
    const useBtn = h('button', { class: 'btn btn-sm btn-primary', on: { click: () => {
      store.setLayoutBlock(b.id);
      store.setPlacements(buildBookLayout(store.layout.wall, b), 'book');
      toast(`已选用 ${b.id} ${b.variety},并生成对称拼排版`, 'success');
      navigate('#/layout');
    } } }, svgIcon('layout', 15), '去排版');
    const delBtn = b.seeded ? null : h('button', {
      class: 'icon-btn danger', title: '删除荒料',
      on: { click: () => {
        if (confirm(`确定删除自定义荒料 ${b.id} ${b.origin}?`)) {
          void store.removeBlock(b.id);
          toast('荒料已删除', 'info');
        }
      } },
    }, svgIcon('trash', 16));

    return h('article', { class: 'card block-card' },
      thumbBox,
      h('div', { class: 'block-body' },
        h('div', { class: 'block-name' },
          h('span', null, b.variety),
          h('span', { class: 'badge badge-gray mono' }, b.id),
        ),
        h('div', { class: 'block-origin' }, svgIcon('block', 14), `${b.origin} · ${b.code}`),
        h('div', { class: 'block-meta' },
          h('span', null, '尺寸 ', h('b', null, `${b.lengthMm}×${b.heightMm}×${b.stackMm}`), ' mm'),
          h('span', null, '出板 ', h('b', null, `${slabCount}`), ' 块'),
          h('span', null, '板厚 ', h('b', null, `${b.thicknessMm}`), ' mm'),
          h('span', null, '风格 ', h('b', null, style.name)),
        ),
        b.note ? h('p', { class: 'muted', style: { fontSize: '12px', margin: 0 } }, b.note) : null,
        h('div', { class: 'block-actions' }, goSlabs, useBtn, delBtn),
      ),
    );
  };

  const render = () => {
    root.innerHTML = '';
    const head = h('div', { class: 'page-head' },
      h('div', null,
        h('h2', null, '荒料库'),
        h('p', null, `已建档 ${store.blocks.length} 块荒料(含 ${SEED_BLOCKS.length} 块测试荒料)。每块荒料记录产地、三维尺寸与纹理走向;大板纹理由同一个连续 3D 石材场按锯切方向切片生成,保证对花连续。`),
      ),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-primary btn-lg', on: { click: openAddModal } }, svgIcon('plus', 18), '录入荒料'),
      ),
    );
    const grid = h('div', { class: 'block-grid' }, ...store.blocks.map(renderCard));
    root.append(head, grid);
  };

  render();
  const unsub = store.subscribe(render);
  return () => { unsub(); modal?.close(); };
}

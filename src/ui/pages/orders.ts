// ============================================================
// 页面 6:订单(IndexedDB)—— 订单列表 + 详情排版图/导出/打印
// ============================================================

import { h, svgIcon, toast, openModal, canvasFromImage, downloadDataUrl, formatDate, textField } from '../dom';
import { store } from '../../core/store';
import { evaluateLayout } from '../../core/panel';
import { computeStats } from '../../core/stats';
import { renderOrderDiagram, diagramDataURL, printDiagram, renderLayoutThumb } from '../diagram';
import { navigate } from '../app';
import type { OrderRecord, OrderStatus, SeamReport, MaterialStats } from '../../core/types';
import { getBakedTexture } from '../../core/stone-field';

const texProvider = (block: Parameters<typeof getBakedTexture>[0], p: { slabIndex: number; face: 0 | 1 }, le: number) =>
  getBakedTexture(block, p.slabIndex, p.face, le);

const STATUS_META: Record<OrderStatus, { label: string; cls: string }> = {
  draft: { label: '草稿', cls: 'badge-gray' },
  confirmed: { label: '已确认', cls: 'badge-blue' },
  producing: { label: '生产中', cls: 'badge-amber' },
  done: { label: '已完成', cls: 'badge-green' },
};

function ensureAnalysis(order: OrderRecord): { seams: SeamReport[]; stats: MaterialStats } {
  let seams = order.seams ?? [];
  let stats = order.stats;
  if (!stats || seams.length === 0) {
    seams = evaluateLayout(order.layout, order.blocks, texProvider, 200);
    stats = computeStats(order.layout, order.blocks);
    void store.attachOrderAnalysis(order.id, seams, stats);
  }
  return { seams, stats: stats! };
}

function openCreateOrderModal(after?: (id: string) => void): void {
  const customer = textField('客户名称 *', '', { placeholder: '如:陈先生 / 绿城别墅 12-3' });
  const project = textField('项目名称', '别墅背景墙');
  const phone = textField('联系电话(可选)', '');
  const note = h('textarea', { class: 'input', attrs: { rows: 2, placeholder: '备注' } }) as HTMLTextAreaElement;
  const form = h('div', null,
    h('div', { class: 'form-grid' }, customer.wrap, project.wrap, phone.wrap,
      h('label', { class: 'field full' }, h('span', { class: 'field-label' }, '备注'), note)));
  const submit = h('button', { class: 'btn btn-primary', on: { click: async () => {
    if (!customer.input.value.trim()) { toast('请填写客户名称', 'error'); return; }
    submit.disabled = true;
    try {
      const order = await store.createOrder({ customer: customer.input.value.trim(), project: project.input.value.trim() || '别墅背景墙', phone: phone.input.value.trim(), note: note.value.trim() });
      const seams = evaluateLayout(store.layout, store.blocks, texProvider, 220);
      const stats = computeStats(store.layout, store.blocks);
      await store.attachOrderAnalysis(order.id, seams, stats);
      modal.close();
      toast(`订单 ${order.code} 已保存`, 'success');
      after?.(order.id);
    } catch (e) {
      console.error(e);
      toast('保存失败:' + (e as Error).message, 'error');
      submit.disabled = false;
    }
  } } }, svgIcon('check', 16), '保存订单');
  const cancel = h('button', { class: 'btn', on: { click: () => modal.close() } }, '取消');
  const modal = openModal('新建订单(基于当前排版)', form, {
    width: 560,
    footer: h('div', { class: 'flex' }, h('span', { class: 'muted', style: { marginRight: 'auto', fontSize: '12px' } }, '订单写入 IndexedDB,含排版快照与排版图数据'), cancel, submit),
  });
}

// ---------------- 订单列表 ----------------
export function mountOrdersPage(root: HTMLElement): () => void {
  const render = () => {
    root.innerHTML = '';
    const head = h('div', { class: 'page-head' },
      h('div', null, h('h2', null, '订单'), h('p', null, `共 ${store.orders.length} 张订单,全部持久化在浏览器 IndexedDB;每张订单保存排版快照、接缝评分、用料统计与可打印的高清排版图。`)),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', on: { click: () => navigate('#/layout') } }, svgIcon('layout', 16), '去排版'),
        h('button', { class: 'btn btn-primary', on: { click: () => openCreateOrderModal((id) => navigate(`#/order/${id}`)) } }, svgIcon('plus', 18), '新建订单'),
      ),
    );
    root.appendChild(head);

    if (store.orders.length === 0) {
      root.appendChild(h('div', { class: 'card empty-state' },
        svgIcon('order', 52),
        h('h3', null, '还没有订单'),
        h('p', null, '在排版页完成对花后,点击「保存为订单 · 出排版图」,订单会存入 IndexedDB。'),
        h('button', { class: 'btn btn-primary btn-lg', on: { click: () => navigate('#/layout') } }, svgIcon('layout', 18), '前往排版工作台'),
      ));
      return;
    }

    const list = h('div', { class: 'order-list' });
    for (const o of store.orders) {
      const { seams, stats } = (() => { try { return ensureAnalysis(o); } catch { return { seams: o.seams ?? [], stats: o.stats }; } })();
      const thumb = h('div', { class: 'order-thumb' });
      const thumbCanvas = document.createElement('canvas');
      thumb.appendChild(thumbCanvas);
      try { renderLayoutThumb(thumbCanvas, o); } catch (e) { console.error('缩略图失败', e); }
      // renderLayoutThumb 需要 canvas 已在 DOM;上面的兜底会创建
      const statusSel = h('select', { class: 'status-select', on: { change: (e) => void store.setOrderStatus(o.id, (e.target as HTMLSelectElement).value as OrderStatus) } },
        ...(Object.entries(STATUS_META) as [OrderStatus, { label: string }][]).map(([k, m]) => h('option', { attrs: { value: k }, ...(o.status === k ? { selected: true } : {}) }, m.label) as HTMLOptionElement));

      const seamAvg = seams.length ? Math.round(seams.reduce((s, r) => s + r.score, 0) / seams.length) : null;
      const card = h('article', { class: 'card order-card' },
        thumb,
        h('div', { class: 'order-main' },
          h('div', { class: 'flex' }, h('span', { class: 'order-code' }, o.code), h('span', { class: `badge ${STATUS_META[o.status].cls}` }, STATUS_META[o.status].label)),
          h('h4', { style: { marginTop: '5px' } }, `${o.customer} · ${o.project}`),
          h('div', { class: 'meta' },
            h('span', null, svgIcon('order', 13), ' ', formatDate(o.createdAt)),
            h('span', { class: 'mono' }, `墙 ${o.layout.wall.widthMm}×${o.layout.wall.heightMm} / ${o.layout.wall.cols}×${o.layout.wall.rows}`),
            h('span', null, `工艺 ${o.layout.finish}`),
            seamAvg !== null ? h('span', { class: seamAvg >= 78 ? 'badge badge-green' : 'badge badge-amber' }, `对花均分 ${seamAvg}`) : null,
            stats ? h('span', { class: 'muted' }, `用板 ${stats.slabCount} 张 · 损耗 ${(stats.wasteRate * 100).toFixed(1)}%`) : null,
          ),
        ),
        h('div', { class: 'order-actions' },
          statusSel,
          h('button', { class: 'btn btn-sm btn-primary', on: { click: () => navigate(`#/order/${o.id}`) } }, svgIcon('preview', 15), '排版图'),
          h('button', { class: 'icon-btn danger', title: '删除订单', on: { click: () => {
            if (confirm(`确定删除订单 ${o.code}?此操作不可恢复。`)) void store.removeOrder(o.id);
          } } }, svgIcon('trash', 16)),
        ),
      );
      list.appendChild(card);
    }
    root.appendChild(list);
  };

  render();
  const unsub = store.subscribe(render);
  return () => unsub();
}

// ---------------- 订单详情 ----------------
export function mountOrderDetailPage(root: HTMLElement, orderId: string): () => void {
  let disposed = false;
  const render = () => {
    if (disposed) return;
    const order = store.orders.find((o) => o.id === orderId);
    root.innerHTML = '';
    if (!order) {
      root.appendChild(h('div', { class: 'card empty-state' },
        h('div', { class: 'spinner', style: { margin: '0 auto 16px' } }),
        h('h3', null, '正在从 IndexedDB 读取订单…'),
        h('p', null, '若订单不存在,请返回订单列表。'),
        h('button', { class: 'btn', on: { click: () => navigate('#/orders') } }, '返回订单列表')));
      return;
    }
    const { seams, stats } = ensureAnalysis(order);

    const head = h('div', { class: 'page-head' },
      h('div', null,
        h('button', { class: 'btn btn-sm', style: { marginBottom: '10px' }, on: { click: () => navigate('#/orders') } }, svgIcon('arrow', 15), '返回订单列表'),
        h('h2', { class: 'mono', style: { fontSize: '20px' } }, order.code),
        h('p', null, `${order.customer} · ${order.project} · 下单于 ${formatDate(order.createdAt)}`)),
      h('div', { class: 'actions no-print' },
        h('select', { class: 'status-select', on: { change: (e) => void store.setOrderStatus(order.id, (e.target as HTMLSelectElement).value as OrderStatus) } },
          ...(Object.entries(STATUS_META) as [OrderStatus, { label: string }][]).map(([k, m]) => h('option', { attrs: { value: k }, ...(order.status === k ? { selected: true } : {}) }, m.label) as HTMLOptionElement)),
        h('button', { class: 'btn', on: { click: () => {
          const url = diagramDataURL(order, seams, stats);
          downloadDataUrl(url, `${order.code}-排版图.png`);
          toast('排版图已导出 PNG(2x 高清)', 'success');
        } } }, svgIcon('download', 16), '下载排版图'),
        h('button', { class: 'btn', on: { click: () => { printDiagram(order, seams, stats); toast('已调起打印', 'info'); } } }, svgIcon('print', 16), '打印'),
        h('button', { class: 'btn btn-primary', on: { click: () => {
          store.layout = JSON.parse(JSON.stringify(order.layout)) as typeof store.layout;
          store.persistDraft();
          store.emit();
          toast('订单排版已载入工作台,可继续调整', 'success');
          navigate('#/layout');
        } } }, svgIcon('layout', 16), '载入排版继续编辑'),
        h('button', { class: 'icon-btn danger', title: '删除订单', on: { click: () => {
          if (confirm(`确定删除订单 ${order.code}?`)) { void store.removeOrder(order.id); navigate('#/orders'); }
        } } }, svgIcon('trash', 17)),
      ),
    );

    const diagramCard = h('div', { class: 'diagram-wrap' }, h('canvas', { id: 'order-diagram-canvas' }));
    // 异步绘制(让容器先布局)
    requestAnimationFrame(() => {
      const cv = diagramCard.querySelector('canvas')!;
      try { renderOrderDiagram(cv, order, seams, stats); } catch (e) { console.error('排版图绘制失败', e); toast('排版图绘制失败', 'error'); }
    });

    const infoRows: [string, string][] = [
      ['客户', order.customer],
      ['项目', order.project],
      ['联系电话', order.phone || '—'],
      ['表面工艺', order.layout.finish],
      ['墙面尺寸', `${order.layout.wall.widthMm} × ${order.layout.wall.heightMm} mm`],
      ['分格', `${order.layout.wall.cols} 列 × ${order.layout.wall.rows} 行,缝 ${order.layout.wall.gapMm}mm`],
      ['面板数', String(order.layout.placements.length)],
      ['备注', order.note || '—'],
    ];
    const infoCard = h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('order', 17), '订单信息'),
      h('div', { class: 'order-info-list' }, ...infoRows.map(([k, v]) => h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, k), h('span', { class: 'oi-v' }, v))))
    );

    const statsCard = h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('slab', 17), '用料统计'),
      h('div', { class: 'order-info-list' },
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '墙面面积'), h('span', { class: 'oi-v mono' }, `${(stats.wallAreaMm2 / 1e6).toFixed(2)} ㎡`)),
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '耗用大板'), h('span', { class: 'oi-v mono' }, `${stats.slabCount} 张`)),
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '大板总面积'), h('span', { class: 'oi-v mono' }, `${(stats.slabAreaMm2 / 1e6).toFixed(2)} ㎡`)),
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '成品面积'), h('span', { class: 'oi-v mono' }, `${(stats.finishedAreaMm2 / 1e6).toFixed(2)} ㎡`)),
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '锯缝损耗'), h('span', { class: 'oi-v mono' }, `${(stats.kerfAreaMm2 / 1e6).toFixed(3)} ㎡`)),
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '边角余料'), h('span', { class: 'oi-v mono' }, `${(stats.offcutAreaMm2 / 1e6).toFixed(2)} ㎡`)),
        h('div', { class: 'oi-row' }, h('span', { class: 'oi-k' }, '综合损耗率'), h('span', { class: 'oi-v', style: { color: stats.wasteRate > 0.55 ? 'var(--red)' : 'var(--gold-deep)' } }, `${(stats.wasteRate * 100).toFixed(1)}%`)),
      ),
    );

    const seamCard = h('div', { class: 'card card-pad' },
      h('div', { class: 'section-title' }, svgIcon('check', 17), `接缝对花评分 (${seams.length})`),
      h('div', { class: 'score-list', style: { maxHeight: '320px' } },
        ...[...seams].sort((a, b) => a.score - b.score).map((r) => {
          const color = r.score >= 78 ? 'var(--green)' : r.score >= 60 ? 'var(--amber)' : 'var(--red)';
          return h('div', { class: 'score-row' },
            h('span', { class: 'score-num', style: { color } }, String(r.score)),
            h('div', { class: 'score-bar progress' }, h('i', { style: { width: `${r.score}%`, background: color } })),
            h('span', { class: 'score-meta' }, `${r.orientation === 'v' ? '竖缝' : '横缝'} · Δ${r.colorDist} · r${r.corr.toFixed(2)}`));
        }),
      ),
    );

    root.append(head, h('div', { class: 'order-detail-grid' },
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 } }, diagramCard, seamCard),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } }, infoCard, statsCard),
    ));
  };

  render();
  const unsub = store.subscribe(() => render());
  return () => { disposed = true; unsub(); };
}

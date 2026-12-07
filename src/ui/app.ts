// ============================================================
// 应用外壳 + 哈希路由(六个页面 + 订单详情)
// ============================================================

import '../styles.css';
import { h, svgIcon } from './dom';
import { store } from '../core/store';
import { mountBlocksPage } from './pages/blocks';
import { mountSlabsPage } from './pages/slabs';
import { mountFinishPage } from './pages/finish';
import { mountLayoutPage } from './pages/layout';
import { mountPreviewPage } from './pages/preview';
import { mountOrdersPage, mountOrderDetailPage } from './pages/orders';

export interface RouteParams {
  blockId?: string;
  orderId?: string;
}

interface NavDef {
  hash: string;
  name: string;
  label: string;
  icon: string;
  mount: (root: HTMLElement, params: RouteParams) => () => void;
}

const NAV: NavDef[] = [
  { hash: '#/blocks', name: 'blocks', label: '荒料库', icon: 'block', mount: mountBlocksPage },
  { hash: '#/slabs', name: 'slabs', label: '大板', icon: 'slab', mount: mountSlabsPage },
  { hash: '#/finish', name: 'finish', label: '表面工艺', icon: 'finish', mount: mountFinishPage },
  { hash: '#/layout', name: 'layout', label: '排版对花', icon: 'layout', mount: mountLayoutPage },
  { hash: '#/preview', name: 'preview', label: '墙面预览', icon: 'preview', mount: mountPreviewPage },
  { hash: '#/orders', name: 'orders', label: '订单', icon: 'order', mount: mountOrdersPage },
];

const TITLES: Record<string, { title: string; crumb: string }> = {
  blocks: { title: '荒料库', crumb: '荒料档案 · 产地 / 尺寸 / 纹理走向' },
  slabs: { title: '大板', crumb: '按锯切方向生成的连续纹理大板' },
  finish: { title: '表面工艺', crumb: '抛光 / 哑光 / 荔枝面 / 火烧面 · 实时光泽预览' },
  layout: { title: '排版对花', crumb: '墙面分格 · 拖拽大板 · 接缝评分 · 自动拼花' },
  preview: { title: '墙面预览', crumb: 'WebGL2 实时渲染 · 光照角度 / 光泽反射 · ≥45 FPS' },
  orders: { title: '订单', crumb: 'IndexedDB 持久化 · 排版图出图' },
  order: { title: '订单详情', crumb: '排版图 / 用料统计 / 生产状态' },
};

function parseRoute(): { def: NavDef | null; params: RouteParams; key: string } {
  const hash = location.hash || '#/blocks';
  if (hash.startsWith('#/order/')) {
    return { def: null, params: { orderId: decodeURIComponent(hash.slice('#/order/'.length)) }, key: 'order' };
  }
  if (hash.startsWith('#/slabs/')) {
    const id = decodeURIComponent(hash.slice('#/slabs/'.length));
    const def = NAV.find((n) => n.name === 'slabs')!;
    return { def, params: { blockId: id }, key: 'slabs' };
  }
  const path = hash.split('?')[0];
  const def = NAV.find((n) => path === n.hash || path === n.hash + '/') ?? NAV[0];
  return { def, params: {}, key: def.name };
}

export function navigate(hash: string): void {
  if (location.hash === hash) {
    // 同路由强制刷新
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = hash;
  }
  window.scrollTo({ top: 0 });
}

export function startApp(): void {
  const view = h('main', { class: 'content', id: 'view' });
  const titleEl = h('h1', { id: 'topbar-title' }, '荒料库');
  const crumbEl = h('span', { class: 'crumb', id: 'topbar-crumb' }, '');
  const orderBadge = h('span', { class: 'nav-badge', id: 'order-badge', attrs: { hidden: true } }, '0');

  const nav = h('nav', { class: 'nav' },
    h('div', { class: 'nav-label' }, '生产流程'),
    ...NAV.map((n) =>
      h('a', {
        class: 'nav-item',
        href: n.hash,
        dataset: { route: n.name },
      }, svgIcon(n.icon, 19), h('span', null, n.label), n.name === 'orders' ? orderBadge : null),
    ),
    h('div', { class: 'nav-label', style: { marginTop: '10px' } }, '数据'),
    h('div', { class: 'nav-item', attrs: { role: 'button', tabindex: '0' }, on: { click: () => {
      if (confirm('确定清空全部订单与自定义荒料,并恢复 8 块测试荒料?')) {
        store.resetAll().then(() => {
          location.hash = '#/blocks';
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
      }
    } } }, svgIcon('rotate', 19), h('span', null, '重置测试数据')),
  );

  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('div', { class: 'brand-mark' }, svgIcon('cube', 24)),
      h('div', { class: 'brand-text' },
        h('div', { class: 'brand-title' }, '石纹工坊'),
        h('div', { class: 'brand-sub' }, 'STONE LAYOUT STUDIO'),
      ),
    ),
    nav,
    h('div', { class: 'sidebar-foot' },
      h('div', null, h('span', { class: 'dot' }), 'WebGL2 · TypeScript'),
      h('div', null, '订单与荒料存于 IndexedDB'),
      h('div', null, '测试荒料 8 块 · 程序化石材场'),
    ),
  );

  const topbar = h('header', { class: 'topbar' },
    h('div', null, titleEl, h('div', null, crumbEl)),
    h('div', { class: 'topbar-spacer' }),
    h('span', { class: 'badge badge-gold', id: 'topbar-block-count' }, ''),
  );

  const shell = h('div', { class: 'app-shell' }, sidebar, h('div', { class: 'main' }, topbar, view));
  document.getElementById('app')!.appendChild(shell);

  let destroy: (() => void) | null = null;

  const refreshBadges = () => {
    const n = store.orders.length;
    orderBadge.textContent = String(n);
    orderBadge.hidden = n === 0;
    const bc = document.getElementById('topbar-block-count');
    if (bc) bc.textContent = `荒料 ${store.blocks.length} · 订单 ${n}`;
  };
  store.subscribe(refreshBadges);
  refreshBadges();

  const renderRoute = () => {
    if (destroy) {
      try { destroy(); } catch (e) { console.error(e); }
      destroy = null;
    }
    view.innerHTML = '';
    const route = parseRoute();
    const meta = TITLES[route.key] ?? TITLES.blocks;
    titleEl.textContent = meta.title;
    crumbEl.textContent = meta.crumb;
    document.querySelectorAll<HTMLElement>('.nav-item[data-route]').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route.key);
    });
    if (route.key === 'order' && route.params.orderId) {
      destroy = mountOrderDetailPage(view, route.params.orderId);
    } else if (route.def) {
      destroy = route.def.mount(view, route.params);
    }
    refreshBadges();
  };

  window.addEventListener('hashchange', renderRoute);
  if (!location.hash) location.hash = '#/blocks';
  renderRoute();
}

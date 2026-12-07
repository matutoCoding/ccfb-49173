// 轻量 DOM 构建辅助(无框架)

export type HChild = Node | string | number | null | undefined | false;

export type StyleProps = string | Partial<Record<string, string | number>>;

export interface HProps {
  class?: string;
  className?: string;
  style?: StyleProps;
  attrs?: Record<string, string | number | boolean | undefined | null>;
  dataset?: Record<string, string | number | boolean | undefined>;
  on?: Record<string, EventListenerOrEventListenerObject>;
  html?: string;
  [key: string]: unknown;
}

/** 数值型 CSS 长度属性(数字自动补 px;0 与无单位属性除外) */
const LENGTH_KEYS = new Set([
  'top', 'right', 'bottom', 'left', 'inset',
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
  'padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'gap', 'rowGap', 'columnGap',
  'fontSize', 'borderWidth', 'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius',
  'borderBottomLeftRadius', 'borderBottomRightRadius',
  'top', 'bottom', 'left', 'right',
]);

function applyStyle(el: HTMLElement, style: StyleProps): void {
  if (typeof style === 'string') {
    el.setAttribute('style', style);
    return;
  }
  for (const [k, v] of Object.entries(style)) {
    if (v === undefined || v === null) continue;
    let val: string;
    if (typeof v === 'number') {
      val = v !== 0 && LENGTH_KEYS.has(k) ? `${v}px` : String(v);
    } else {
      val = v;
    }
    (el.style as unknown as Record<string, string>)[k] = val;
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: HProps | null,
  ...children: HChild[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    if (props.class || props.className) el.className = props.class || props.className || '';
    if (props.style) {
      applyStyle(el, props.style as StyleProps);
    }
    if (props.attrs) {
      for (const [k, v] of Object.entries(props.attrs)) {
        if (v === undefined || v === null || v === false) continue;
        el.setAttribute(k, String(v));
      }
    }
    if (props.dataset) {
      for (const [k, v] of Object.entries(props.dataset)) {
        if (v === undefined) continue;
        el.dataset[k] = String(v);
      }
    }
    if (props.on) {
      for (const [evt, fn] of Object.entries(props.on)) el.addEventListener(evt, fn);
    }
    if (props.html !== undefined) el.innerHTML = props.html;
    // 其余顶层属性:事件 onXxx 绑定;已知 DOM 属性直接赋值(id/title/hidden/draggable…),
    // 其余按 attribute 设置
    const HANDLED = new Set(['class', 'className', 'style', 'attrs', 'dataset', 'on', 'html']);
    for (const [k, v] of Object.entries(props)) {
      if (HANDLED.has(k)) continue;
      if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
        continue;
      }
      if (v === null || v === undefined) continue;
      try {
        if (k in el) {
          (el as unknown as Record<string, unknown>)[k] = v;
        } else {
          el.setAttribute(k, String(v));
        }
      } catch {
        el.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false || child === '') continue;
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return el;
}

export function svgIcon(name: string, size = 18): SVGSVGElement {
  const paths: Record<string, string> = {
    block: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
    slab: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M9 4v16"/>',
    finish: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
    preview: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    order: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h6M9 17h6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
    print: '<path d="M6 9V3h12v6M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>',
    rotate: '<path d="M21 12a9 9 0 11-3-6.7M21 3v6h-6"/>',
    flipH: '<path d="M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
    flipV: '<path d="M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    drag: '<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>',
    cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 12l9-5M12 12v10M12 12L3 7"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  };
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = paths[name] ?? paths.spark;
  return svg;
}

// ---------------- Toast ----------------
let toastContainer: HTMLDivElement | null = null;
export function toast(message: string, type: 'info' | 'success' | 'error' = 'info', ms = 2600): void {
  if (!toastContainer) {
    toastContainer = h('div', { class: 'toast-container' });
    document.body.appendChild(toastContainer);
  }
  const icon = type === 'success' ? svgIcon('check', 16) : type === 'error' ? svgIcon('warn', 16) : svgIcon('spark', 16);
  const t = h('div', { class: `toast toast-${type}` }, icon, h('span', null, message));
  toastContainer.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------------- Modal ----------------
export interface ModalHandle {
  close: () => void;
  body: HTMLDivElement;
}

export function openModal(title: string, content: HTMLElement | string, opts?: { width?: number; footer?: HTMLElement; onClose?: () => void }): ModalHandle {
  const overlay = h('div', { class: 'modal-overlay' });
  const body = h('div', { class: 'modal-body' });
  const closeBtn = h('button', { class: 'icon-btn modal-close', attrs: { 'aria-label': '关闭' }, on: { click: () => handle.close() } }, svgIcon('close', 18));
  const header = h('div', { class: 'modal-header' }, h('h3', null, title), closeBtn);
  const contentWrap = h('div', { class: 'modal-content' }, typeof content === 'string' ? h('div', { html: content }) : content);
  const modal = h('div', { class: 'modal', style: opts?.width ? { width: opts.width, maxWidth: '94vw' } : undefined }, header, contentWrap);
  if (opts?.footer) modal.appendChild(h('div', { class: 'modal-footer' }, opts.footer));
  overlay.appendChild(modal);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) handle.close();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') handle.close();
  };
  document.addEventListener('keydown', onKey);
  const handle: ModalHandle = {
    body: contentWrap,
    close: () => {
      overlay.classList.remove('show');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => overlay.remove(), 180);
      opts?.onClose?.();
    },
  };
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  return handle;
}

/** 数字输入 + 标签的便捷构造 */
export function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'field-hint' }, hint) : null);
}

export interface NumberField {
  wrap: HTMLElement;
  input: HTMLInputElement;
}

export function numberField(label: string, value: number, opts?: { min?: number; max?: number; step?: number; unit?: string; onInput?: (v: number) => void }): NumberField {
  const input = h('input', {
    class: 'input num',
    attrs: { type: 'number', value: String(value), min: opts?.min, max: opts?.max, step: opts?.step ?? 1 },
  }) as HTMLInputElement;
  if (opts?.onInput) input.addEventListener('input', () => opts.onInput!(parseFloat(input.value) || 0));
  const inner = opts?.unit
    ? h('div', { class: 'input-unit' }, input, h('span', { class: 'unit' }, opts.unit))
    : input;
  const wrap = h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), inner);
  return { wrap, input };
}

export function textField(label: string, value: string, opts?: { placeholder?: string; onInput?: (v: string) => void }): NumberField & { input: HTMLInputElement } {
  const input = h('input', {
    class: 'input',
    attrs: { type: 'text', value, placeholder: opts?.placeholder ?? '' },
  }) as HTMLInputElement;
  if (opts?.onInput) input.addEventListener('input', () => opts.onInput!(input.value));
  const wrap = h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input);
  return { wrap, input };
}

export function selectField<T extends string>(label: string, value: T, options: { value: T; label: string }[], onChange: (v: T) => void): { wrap: HTMLElement; select: HTMLSelectElement } {
  const select = h('select', { class: 'input' }) as HTMLSelectElement;
  for (const o of options) {
    const opt = h('option', { attrs: { value: o.value } }, o.label) as HTMLOptionElement;
    if (o.value === value) opt.selected = true;
    select.appendChild(opt);
  }
  select.addEventListener('change', () => onChange(select.value as T));
  const wrap = h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), select);
  return { wrap, select };
}

export function canvasFromImage(img: { width: number; height: number; data: Uint8ClampedArray }): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;
  const id = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  ctx.putImageData(id, 0, 0);
  return c;
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function formatDate(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 浏览器端到端自检:puppeteer-core + 系统 Chrome(SwiftShader WebGL2)
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../tmp-verify/shots/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const shot = (name) => new URL(name, OUT).pathname.replace(/^\//, '');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://127.0.0.1:5180/';

const errors = [];
const consoleMsgs = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  protocolTimeout: 60000,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--window-size=1600,1000',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-dev-shm-usage',
  ],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('console', (msg) => {
  const t = msg.type();
  consoleMsgs.push(`[${t}] ${msg.text()}`);
  if (t === 'error') errors.push('console.error: ' + msg.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gotoHash(hash, wait = 2500) {
  await page.goto(BASE + hash, { waitUntil: 'networkidle0', timeout: 30000 });
  await sleep(wait);
}
async function clickText(text) {
  return await page.evaluate((t) => {
    const els = [...document.querySelectorAll('button, .chip, .mode-btn, .nav-item')];
    const el = els.find((e) => e.textContent && e.textContent.replace(/\s+/g, '').includes(t.replace(/\s+/g, '')));
    if (el) { el.click(); return true; }
    return false;
  }, text);
}
async function textOf(sel) {
  return await page.evaluate((s) => {
    const el = document.querySelector(s);
    return el ? el.textContent.trim() : null;
  }, sel);
}

try {
  // 1. 荒料库
  await gotoHash('#/blocks', 3000);
  const blockCards = await page.$$eval('.block-card', (els) => els.length);
  const blockCanvases = await page.$$eval('.block-thumb canvas', (els) => els.length);
  await page.screenshot({ path: shot('01-blocks.png'), fullPage: true });
  console.log(`[blocks] cards=${blockCards} thumbCanvases=${blockCanvases}`);

  // 2. 大板
  await gotoHash('#/slabs', 2500);
  const slabCards = await page.$$eval('.slab-card', (els) => els.length);
  await page.screenshot({ path: shot('02-slabs.png'), fullPage: true });
  console.log(`[slabs] cards=${slabCards}`);

  // 3. 工艺实验室
  await gotoHash('#/finish', 4000);
  const finishFps = await textOf('.fps-chip .fps-num');
  const glCanvas = await page.evaluate(() => {
    const c = document.querySelector('canvas.gl-canvas');
    if (!c) return null;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return gl ? gl.getParameter(gl.VERSION) : 'no-context';
  });
  await page.screenshot({ path: shot('03-finish.png') });
  console.log(`[finish] fps=${finishFps} gl=${glCanvas}`);

  // 4. 排版页(默认 4x2 对称拼)
  await gotoHash('#/layout', 4000);
  const health1 = await textOf('#health-chip');
  const seamBadges = await page.$$eval('.seam-badge', (els) => els.length);
  const cells = await page.$$eval('.wall-cell', (els) => els.length);
  const cellCanvases = await page.$$eval('.wall-cell canvas.cell-canvas', (els) => els.length);
  await page.screenshot({ path: shot('04-layout-default.png'), fullPage: false });
  console.log(`[layout] cells=${cells} cellCanvases=${cellCanvases} seamBadges=${seamBadges} health="${health1}"`);

  // 5. 切四方连拼
  const clickedFour = await clickText('四方连拼');
  await sleep(3500);
  const health2 = await textOf('#health-chip');
  await page.screenshot({ path: shot('05-layout-fourway.png') });
  console.log(`[layout-fourway] clicked=${clickedFour} health="${health2}" badges=${await page.$$eval('.seam-badge', (e) => e.length)}`);

  // 回到默认对称拼再测预览
  await clickText('对称拼');
  await sleep(2500);

  // 6. 墙面预览
  await gotoHash('#/preview', 5000);
  let previewFps = '--';
  for (let i = 0; i < 12; i++) {
    previewFps = (await textOf('.fps-chip .fps-num')) || '--';
    if (/^\d+$/.test(previewFps) && parseInt(previewFps) > 0) break;
    await sleep(500);
  }
  const qual = await textOf('.fps-chip .muted, .fps-chip span:last-child');
  const healthPreview = await textOf('.stage-overlay .badge');
  // GL 直接读回诊断(独立于 CDP 截图)
  const glDiag = await page.evaluate(() => {
    const c = document.querySelector('canvas.gl-canvas');
    if (!c) return { err: 'no canvas' };
    const gl = c.getContext('webgl2');
    if (!gl) return { err: 'no gl' };
    const px = new Uint8Array(4);
    gl.readPixels(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const url = c.toDataURL('image/png');
    return { w: c.width, h: c.height, center: Array.from(px), dataUrlLen: url.length };
  });
  console.log('[gl-diag polished]', JSON.stringify(glDiag));
  try {
    const dataUrl = await page.evaluate(() => document.querySelector('canvas.gl-canvas').toDataURL('image/png'));
    writeFileSync(new URL('../tmp-verify/shots/gl-readback-polished.png', import.meta.url), Buffer.from(dataUrl.split(',')[1], 'base64'));
  } catch (e) { console.log('readback save failed', e.message); }
  await page.screenshot({ path: shot('06-preview-polished.png') });
  console.log(`[preview] fps=${previewFps} health="${healthPreview}"`);

  // 切换荔枝面
  const clickedBush = await clickText('荔枝面');
  await sleep(2000);
  await page.screenshot({ path: shot('07-preview-bushhammered.png') });
  console.log(`[preview-bush] clicked=${clickedBush}`);

  // 拖动光照滑块(方位角)并截图
  await page.evaluate(() => {
    const inp = document.querySelectorAll('.preview-controls input[type=range]')[0];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, '-72');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(1500);
  await page.screenshot({ path: shot('08-preview-side-light.png') });

  // 7. 走通下单流程(在排版页)
  await gotoHash('#/layout', 3000);
  const opened = await clickText('生成订单');
  await sleep(600);
  await page.evaluate(() => {
    const inp = document.querySelector('.modal input[type="text"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, '浏览器自检客户');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const submitted = await clickText('保存并出排版图');
  await sleep(5000);
  const hashAfterOrder = await page.evaluate(() => location.hash);
  const diagramCanvas = await page.$$eval('#order-diagram-canvas', (els) => els.length);
  const diagramSize = await page.evaluate(() => {
    const c = document.querySelector('#order-diagram-canvas');
    return c ? `${c.width}x${c.height}` : null;
  });
  await page.screenshot({ path: shot('09-order-detail.png'), fullPage: true });
  console.log(`[order] modalOpened=${opened} submitted=${submitted} hash=${hashAfterOrder} diagramCanvas=${diagramCanvas} size=${diagramSize}`);

  // 8. 订单列表(IndexedDB 持久化验证:新开页面上下文读取)
  await gotoHash('#/orders', 2500);
  const orderCards = await page.$$eval('.order-card', (els) => els.length);
  const idbCount = await page.evaluate(async () => {
    return await new Promise((resolve) => {
      const req = indexedDB.open('stone-layout-studio-db');
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('orders')) return resolve('no-store');
        const tx = db.transaction('orders', 'readonly');
        const r = tx.objectStore('orders').count();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => resolve('err');
      };
      req.onerror = () => resolve('open-err');
    });
  });
  await page.screenshot({ path: shot('10-orders-list.png'), fullPage: true });
  console.log(`[orders] cards=${orderCards} idbOrders=${idbCount}`);

  // 9. 刷新页面后订单仍在(IndexedDB 持久化)
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(2500);
  await page.goto(BASE + '#/orders', { waitUntil: 'networkidle0' });
  await sleep(2000);
  const orderCardsAfterReload = await page.$$eval('.order-card', (els) => els.length);
  console.log(`[orders-after-reload] cards=${orderCardsAfterReload}`);

  console.log('\n===== 控制台错误 =====');
  if (errors.length === 0) console.log('无 console.error / pageerror');
  else errors.forEach((e) => console.log('✗', e));
  const shaderErrs = consoleMsgs.filter((m) => /shader|Shader|WebGL|GL_|compile|link/i.test(m));
  if (shaderErrs.length) { console.log('--- GL 相关日志 ---'); shaderErrs.forEach((m) => console.log(m)); }

  const fpsOk = parseInt(previewFps) >= 45;
  console.log(`\n===== 结论 =====`);
  console.log(`预览 FPS=${previewFps} (要求 ≥45): ${fpsOk ? 'PASS' : 'FAIL'}`);
  console.log(`订单端到端: ${hashAfterOrder.startsWith('#/order/') && diagramCanvas === 1 ? 'PASS' : 'FAIL'}`);
  console.log(`IndexedDB 持久化: idbCount=${idbCount} reloadCards=${orderCardsAfterReload}`);
  console.log(`JS 错误数: ${errors.length}`);

  await browser.close();
  process.exit(errors.length > 0 || !fpsOk ? 1 : 0);
} catch (e) {
  console.error('自检脚本异常:', e);
  try { await page.screenshot({ path: shot('error.png') }); } catch { /* ignore */ }
  await browser.close();
  process.exit(2);
}

// GL 着色器视觉专项:四种工艺各取 canvas readback 存图
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../tmp-verify/gl/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--window-size=1600,1000', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE.ERROR:', m.text()); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function saveCanvas(name) {
  const url = await page.evaluate(() => {
    const c = document.querySelector('canvas.gl-canvas');
    return c ? c.toDataURL('image/png') : null;
  });
  if (url) {
    writeFileSync(new URL(name, OUT), Buffer.from(url.split(',')[1], 'base64'));
    console.log('saved', name);
  }
  const fps = await page.evaluate(() => document.querySelector('.fps-chip .fps-num')?.textContent);
  console.log('  fps =', fps);
}
async function clickChip(text) {
  await page.evaluate((t) => {
    const el = [...document.querySelectorAll('.chip')].find((e) => e.textContent.includes(t));
    el?.click();
  }, text);
  await sleep(1800);
}

await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'networkidle0' });
await sleep(7000); // 等待烘焙 + 自适应稳定
await saveCanvas('gl-01-polished.png');
await page.screenshot({ path: new URL('shot-preview-polished.png', OUT).pathname.replace(/^\//, '') });

await clickChip('哑光面');
await saveCanvas('gl-02-matte.png');
await clickChip('荔枝面');
await saveCanvas('gl-03-bush.png');
await clickChip('火烧面');
await saveCanvas('gl-04-flamed.png');

// 光照角度变化(抛光回到抛光 + 低角度侧光)
await clickChip('抛光面');
await page.evaluate(() => {
  const inp = document.querySelectorAll('.preview-controls input[type=range]')[0];
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(inp, '-72');
  inp.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(1800);
await saveCanvas('gl-05-polished-side.png');

// 工艺页单板实验室
await page.goto('http://127.0.0.1:5180/#/finish', { waitUntil: 'networkidle0' });
await sleep(6000);
await page.screenshot({ path: new URL('shot-finish.png', OUT).pathname.replace(/^\//, '') });
await saveCanvas('gl-06-finish-sample.png');

await browser.close();
console.log('GL CHECK DONE');

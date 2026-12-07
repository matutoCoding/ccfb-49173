// 工艺页条纹隔离诊断:全新浏览器直接加载 #/finish
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--window-size=1600,1000', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE.ERROR:', m.text()); });

await page.goto('http://127.0.0.1:5180/#/finish', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 9000));

const diag = await page.evaluate(() => {
  const c = document.querySelector('canvas.gl-canvas');
  if (!c) return { err: 'no canvas' };
  const gl = c.getContext('webgl2');
  const W = c.width, H = c.height;
  const strip = new Uint8Array(H * 4 * 4);
  gl.readPixels(Math.floor(W / 2) - 2, 0, 4, H, gl.RGBA, gl.UNSIGNED_BYTE, strip);
  const lum = [];
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let x = 0; x < 4; x++) {
      const o = (y * 4 + x) * 4;
      s += 0.299 * strip[o] + 0.587 * strip[o + 1] + 0.114 * strip[o + 2];
    }
    lum.push(s / 4);
  }
  return { W, H, glError: gl.getError(), fps: document.querySelector('.fps-chip .fps-num')?.textContent, lum };
});
console.log('canvas', diag.W + 'x' + diag.H, 'glError', diag.glError, 'fps', diag.fps);
const lum = diag.lum;
const a = Math.floor(lum.length * 0.3), b = Math.floor(lum.length * 0.7);
const seg = lum.slice(a, b);
const mean = seg.reduce((x, y) => x + y, 0) / seg.length;
const dev = seg.map((v) => Math.round(v - mean));
console.log('row dev profile:', dev.map((d) => (d > 10 ? '#' : d > 3 ? '+' : d < -10 ? 'B' : d < -3 ? '-' : '.')).join(''));
console.log('dev values:', dev.join(' '));

const url = await page.evaluate(() => document.querySelector('canvas.gl-canvas').toDataURL('image/png'));
writeFileSync(new URL('../tmp-verify/gl/finish-isolated.png', import.meta.url), Buffer.from(url.split(',')[1], 'base64'));
await page.screenshot({ path: 'D:/work/biaozhu/userFeedBack/task-data/49173/workspace/tmp-verify/gl/finish-isolated-shot.png' });
console.log('saved finish-isolated.png');
await browser.close();

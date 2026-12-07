// 导出预览页渲染器持有的 8 张合成面板图像(分割 CPU 合成 vs GL 绘制)
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--window-size=1600,1000', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 7000));

const urls = await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  return w.panels.map((p) => {
    const c = document.createElement('canvas');
    c.width = p.image.width; c.height = p.image.height;
    const ctx = c.getContext('2d');
    ctx.putImageData(new ImageData(new Uint8ClampedArray(p.image.data), p.image.width, p.image.height), 0, 0);
    return { key: p.key, url: c.toDataURL('image/png') };
  });
});
for (let i = 0; i < urls.length; i++) {
  writeFileSync(new URL(`../tmp-verify/gl/panel-${i}-${urls[i].key.split('|')[0]}.png`, import.meta.url), Buffer.from(urls[i].url.split(',')[1], 'base64'));
  console.log('panel', i, urls[i].key);
}
await browser.close();
console.log('DUMP DONE');

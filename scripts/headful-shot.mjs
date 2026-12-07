// 有头模式截图:验证真实浏览器(非 headless)下预览是否干净
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: { width: 1600, height: 1000 },
  args: ['--no-sandbox', '--window-size=1600,1000', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 9000));
await page.screenshot({ path: 'D:/work/biaozhu/userFeedBack/task-data/49173/workspace/tmp-verify/gl/headful-preview.png' });
const fps = await page.evaluate(() => document.querySelector('.fps-chip .fps-num')?.textContent);
console.log('headful fps =', fps);
await browser.close();
console.log('HEADFUL DONE');

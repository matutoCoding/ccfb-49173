import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
  args: ['--no-sandbox','--window-size=1600,1000','--ignore-gpu-blocklist','--use-angle=d3d11','--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', e => console.log('PAGEERROR:', e.message));
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function cap(route, name) {
  await page.goto('http://127.0.0.1:5180/'+route, { waitUntil:'networkidle0' });
  await sleep(7000);
  await page.screenshot({ path: `D:/work/biaozhu/userFeedBack/task-data/49173/workspace/tmp-verify/gl/gpu-${name}-shot.png` });
  const url = await page.evaluate(() => document.querySelector('canvas.gl-canvas').toDataURL('image/png'));
  writeFileSync(new URL(`../tmp-verify/gl/gpu-${name}.png`, import.meta.url), Buffer.from(url.split(',')[1],'base64'));
  const fps = await page.evaluate(() => document.querySelector('.fps-chip .fps-num')?.textContent);
  console.log(name, 'fps', fps);
}
await cap('#/preview', 'preview');
await cap('#/finish', 'finish');
await browser.close();

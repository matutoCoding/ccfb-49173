// 默认 GL 路径(不强制 angle/swiftshader)验证预览
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--window-size=1600,1000'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE.ERROR:', m.text().slice(0, 200)); });
await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 9000));
const info = await page.evaluate(() => {
  const c = document.querySelector('canvas.gl-canvas');
  const gl = c?.getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    size: c ? `${c.width}x${c.height}` : null,
    renderer: gl && dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    fps: document.querySelector('.fps-chip .fps-num')?.textContent,
  };
});
console.log('DEFAULT-GL', JSON.stringify(info));
await page.screenshot({ path: 'D:/work/biaozhu/userFeedBack/task-data/49173/workspace/tmp-verify/gl/default-preview.png' });
await browser.close();
console.log('DONE');

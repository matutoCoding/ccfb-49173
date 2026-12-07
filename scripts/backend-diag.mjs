// GL 后端对比:swiftshader / d3d11 / gl
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const backend = process.env.BACKEND || 'swiftshader';
const args = ['--no-sandbox', '--window-size=1600,1000', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'];
if (backend === 'swiftshader') args.push('--enable-unsafe-swiftshader', '--use-angle=swiftshader');
else if (backend === 'd3d11') args.push('--use-angle=d3d11');
else if (backend === 'gl') args.push('--use-angle=gl');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto('http://127.0.0.1:5180/#/finish', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 8000));
const info = await page.evaluate(() => {
  const c = document.querySelector('canvas.gl-canvas');
  const gl = c.getContext('webgl2');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    W: c.width, H: c.height,
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    fps: document.querySelector('.fps-chip .fps-num')?.textContent,
  };
});
console.log('BACKEND=' + backend, JSON.stringify(info));
const url = await page.evaluate(() => document.querySelector('canvas.gl-canvas').toDataURL('image/png'));
writeFileSync(new URL(`../tmp-verify/gl/finish-${backend}.png`, import.meta.url), Buffer.from(url.split(',')[1], 'base64'));
await browser.close();

// GL 条纹对照实验(真实 D3D11 GPU)
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--window-size=1600,1000', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = async (name) => {
  const url = await page.evaluate(() => document.querySelector('canvas.gl-canvas').toDataURL('image/png'));
  writeFileSync(new URL(`../tmp-verify/gl/dbg-${name}.png`, import.meta.url), Buffer.from(url.split(',')[1], 'base64'));
  console.log('saved', name);
};

await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'networkidle0' });
await sleep(7000);

const info = await page.evaluate(() => {
  const w = window.__walls?.[window.__walls.length - 1];
  if (!w) return { err: 'no wall hook' };
  const gl = w.gl;
  return {
    canvas: `${w.canvas.width}x${w.canvas.height}`,
    ranges: w.ranges.length,
    panels: w.panels.map((p) => `${p.key}:${p.image.width}x${p.image.height}`),
    errors: [gl.getError()],
  };
});
console.log('INFO', JSON.stringify(info, null, 1));
await save('0-baseline');

// 实验 1:关闭所有纹理 mipmap,只用 LINEAR
await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  const gl = w.gl;
  for (const r of w.ranges) {
    gl.bindTexture(gl.TEXTURE_2D, r.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  w.render();
});
await sleep(300);
await save('1-nomip');

// 实验 2:恢复 mipmap 过滤但关闭各向异性(重设参数)
await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  const gl = w.gl;
  for (const r of w.ranges) {
    gl.bindTexture(gl.TEXTURE_2D, r.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  w.render();
});
await sleep(300);
await save('2-mip-restored');

// 实验 3:把每个面板纹理用其 image 重新上传(显式 RGBA),重新生成 mip
await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  const gl = w.gl;
  w.panels.forEach((p, i) => {
    const r = w.ranges[i];
    gl.bindTexture(gl.TEXTURE_2D, r.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, p.image.width, p.image.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, p.image.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  });
  w.render();
  return gl.getError();
}).then((e) => console.log('reupload glError', e));
await sleep(300);
await save('3-reupload');

await browser.close();
console.log('DBG DONE');

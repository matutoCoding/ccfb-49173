// 槽位/纹理互换实验:定位条纹跟随绘制槽位还是纹理对象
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
  writeFileSync(new URL(`../tmp-verify/gl/swap-${name}.png`, import.meta.url), Buffer.from(url.split(',')[1], 'base64'));
  console.log('saved', name);
};

await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'networkidle0' });
await sleep(7000);

// 实验 A:交换槽位 0 与槽位 4 的纹理对象
await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  const t0 = w.ranges[0].tex, t4 = w.ranges[4].tex;
  w.ranges[0].tex = t4;
  w.ranges[4].tex = t0;
  w.render();
});
await sleep(400);
await save('A-tex-swap-0-4');

// 实验 B:把所有槽位的 bump 影响降到 0(通过替换 panel 程序为无光照直出 shader)
const swapped = await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  const gl = w.gl;
  // 先换回纹理
  const t0 = w.ranges[0].tex, t4 = w.ranges[4].tex;
  w.ranges[0].tex = t4; w.ranges[4].tex = t0;
  // 编译一个极简片元:直接输出纹理(无光照/法线)
  const vs = `#version 300 es
  precision highp float; in vec2 aPos; in vec2 aUv; uniform mat4 uVP; out vec2 vUv;
  void main(){ vUv=aUv; gl_Position=uVP*vec4(aPos,0.0,1.0); }`;
  const fs = `#version 300 es
  precision highp float; in vec2 vUv; uniform sampler2D uTex; out vec4 o;
  void main(){ o = texture(uTex, vUv); }`;
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  w.__testProg = prog;
  w.panelProg.program = prog;
  w.panelProg.uniforms = { uVP: gl.getUniformLocation(prog, 'uVP'), uTex: gl.getUniformLocation(prog, 'uTex') };
  w.render();
  return 'ok';
});
console.log('shader swap:', swapped);
await sleep(400);
await save('B-flat-shader');

await browser.close();
console.log('SWAP DONE');

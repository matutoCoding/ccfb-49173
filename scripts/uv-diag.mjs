// VBO 读回 + UV 可视化 + 纯白片元 实验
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
  writeFileSync(new URL(`../tmp-verify/gl/uv-${name}.png`, import.meta.url), Buffer.from(url.split(',')[1], 'base64'));
  console.log('saved', name);
};
const installProgram = (fsSrc) => page.evaluate((fs) => {
  const w = window.__walls[window.__walls.length - 1];
  const gl = w.gl;
  const vs = `#version 300 es
  precision highp float; in vec2 aPos; in vec2 aUv; uniform mat4 uVP; out vec2 vUv;
  void main(){ vUv=aUv; gl_Position=uVP*vec4(aPos,0.0,1.0); }`;
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  w.panelProg.program = prog;
  w.panelProg.uniforms = { uVP: gl.getUniformLocation(prog, 'uVP') };
  w.render();
  return 'ok';
}, fsSrc);

await page.goto('http://127.0.0.1:5180/#/preview', { waitUntil: 'domcontentloaded', timeout: 30000 });
await sleep(9000);

// 1) 读回 VBO 前 16 个顶点(64 floats)
const vbo = await page.evaluate(() => {
  const w = window.__walls[window.__walls.length - 1];
  const gl = w.gl;
  gl.bindBuffer(gl.ARRAY_BUFFER, w.vbo);
  const data = new Float32Array(48 * 4);
  if (typeof gl.getBufferSubData === 'function') {
    gl.getBufferSubData(gl.ARRAY_BUFFER, 0, data);
  } else {
    return { unsupported: true };
  }
  const verts = [];
  for (let i = 0; i < 16; i++) verts.push(Array.from(data.slice(i * 4, i * 4 + 4)).map((n) => Math.round(n * 100) / 100));
  return { verts };
});
console.log('VBO first 16 verts [x,y,u,v]:', JSON.stringify(vbo));

// 2) UV 可视化:R=u, G=v
await installProgram(`#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
void main(){ o = vec4(vUv.r, vUv.g, 0.0, 1.0); }`);
await sleep(400);
await save('uv-gradient');

// 3) 纯白
await installProgram(`#version 300 es
precision highp float; out vec4 o;
void main(){ o = vec4(1.0, 1.0, 1.0, 1.0); }`);
await sleep(400);
await save('solid-white');

await browser.close();
console.log('UV DIAG DONE');

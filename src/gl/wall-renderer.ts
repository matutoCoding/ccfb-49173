// ============================================================
// WebGL2 墙面渲染器:多面板纹理 + 工艺光照 + 轨道相机 + FPS 自适应
// ============================================================

import { PANEL_VERT, PANEL_FRAG, FLAT_VERT, FLAT_FRAG, BG_VERT, BG_FRAG } from './shaders';
import { mat4Perspective, mat4LookAt, mat4Multiply, type Mat4 } from './math';
import type { FinishId, TextureImage } from '../core/types';
import { finishMeta } from '../core/types';

export interface ScenePanel {
  key: string;
  image: TextureImage;
  /** 中心坐标(mm,墙中心原点,y 向上) */
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface LightParams {
  azimuthDeg: number;
  elevationDeg: number;
  intensity: number;
  reflect: number;
  spin?: boolean;
}

export interface RenderStats {
  fps: number;
  frameMs: number;
  quality: number;
  pixelW: number;
  pixelH: number;
  draws: number;
}

interface ProgramInfo {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('着色器编译失败: ' + log);
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext, vs: string, fs: string, uniformNames: string[]): ProgramInfo {
  const p = gl.createProgram()!;
  gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('程序链接失败: ' + gl.getProgramInfoLog(p));
  }
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(p, name);
  return { program: p, uniforms };
}

export class WallRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private panelProg: ProgramInfo;
  private flatProg: ProgramInfo;
  private bgProg: ProgramInfo;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private bgVao: WebGLVertexArrayObject;
  private backingVao: WebGLVertexArrayObject;
  private backingVbo: WebGLBuffer;

  private texCache = new WeakMap<TextureImage, WebGLTexture>();
  private ranges: { tex: WebGLTexture; start: number; count: number }[] = [];

  private wallW = 6000;
  private wallH = 3000;
  private panels: ScenePanel[] = [];
  finish: FinishId = 'polished';
  light: LightParams = { azimuthDeg: -35, elevationDeg: 52, intensity: 1.15, reflect: 1 };

  // 相机
  yaw = 0;
  pitch = 0.03;
  dist = 5200;
  private fitDist = 5200;
  fov = (42 * Math.PI) / 180;

  // 质量 / 统计
  private dprCap = 1.75;
  private quality = 1;
  private raf = 0;
  private running = false;
  private lastT = 0;
  private fpsEma = 60;
  private frameMsEma = 16.7;
  private statAccum = 0;
  private statFrames = 0;
  private lowFpsSamples = 0;
  private elapsed = 0;
  private onStats?: (s: RenderStats) => void;
  private resizeObserver?: ResizeObserver;
  private disposers: (() => void)[] = [];
  private vp: Mat4 = new Float32Array(16);
  private proj: Mat4 = new Float32Array(16);
  private view: Mat4 = new Float32Array(16);

  constructor(canvas: HTMLCanvasElement, onStats?: (s: RenderStats) => void) {
    this.canvas = canvas;
    this.onStats = onStats;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;

    this.panelProg = createProgram(gl, PANEL_VERT, PANEL_FRAG, [
      'uVP', 'uTex', 'uFinish', 'uLightDir', 'uLightColor', 'uLightIntensity', 'uCamPos', 'uReflect', 'uTime',
    ]);
    this.flatProg = createProgram(gl, FLAT_VERT, FLAT_FRAG, ['uVP', 'uColor']);
    this.bgProg = createProgram(gl, BG_VERT, BG_FRAG, []);

    // 面板几何 VAO
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const locPos = gl.getAttribLocation(this.panelProg.program, 'aPos');
    const locUv = gl.getAttribLocation(this.panelProg.program, 'aUv');
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(locUv);
    gl.vertexAttribPointer(locUv, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);

    // 背景全屏三角形
    this.bgVao = gl.createVertexArray()!;
    const bgBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.bgVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const bgLoc = gl.getAttribLocation(this.bgProg.program, 'aPos');
    gl.enableVertexAttribArray(bgLoc);
    gl.vertexAttribPointer(bgLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // 墙基底(板缝/底色)
    this.backingVao = gl.createVertexArray()!;
    this.backingVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.backingVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.backingVbo);
    const flatLoc = gl.getAttribLocation(this.flatProg.program, 'aPos');
    gl.enableVertexAttribArray(flatLoc);
    gl.vertexAttribPointer(flatLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);

    this.bindControls();
    this.observeResize();
    this.resize();

    if (import.meta.env.DEV) {
      const g = globalThis as unknown as { __walls?: WallRenderer[] };
      (g.__walls ??= []).push(this);
    }

    const onLost = (e: Event) => {
      e.preventDefault();
      console.warn('WebGL 上下文丢失');
    };
    canvas.addEventListener('webglcontextlost', onLost);
    this.disposers.push(() => canvas.removeEventListener('webglcontextlost', onLost));
  }

  // ---------------- 场景 ----------------
  setScene(wallW: number, wallH: number, panels: ScenePanel[], finish: FinishId): void {
    this.wallW = wallW;
    this.wallH = wallH;
    this.panels = panels;
    this.finish = finish;
    this.buildGeometry();
    this.computeFit();
    this.dist = this.fitDist;
  }

  setLight(patch: Partial<LightParams>): void {
    this.light = { ...this.light, ...patch };
  }

  setDprCap(cap: number): void {
    this.dprCap = cap;
    this.resize();
  }

  resetCamera(): void {
    this.yaw = 0;
    this.pitch = 0.03;
    this.dist = this.fitDist;
  }

  private computeFit(): void {
    const aspect = Math.max(0.3, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    const tan = Math.tan(this.fov / 2);
    const dH = this.wallH / 2 / tan;
    const dW = this.wallW / 2 / (tan * aspect);
    this.fitDist = Math.max(dH, dW) * 1.12;
  }

  private getTexture(img: TextureImage): WebGLTexture {
    const gl = this.gl;
    const cached = this.texCache.get(img);
    if (cached) return cached;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, img.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic') as { MAX_TEXTURE_MAX_ANISOTROPY_EXT?: number; TEXTURE_MAX_ANISOTROPY_EXT?: number } | null;
    if (ext) {
      const max = gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT ?? 0x84ff) as number;
      gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT ?? 0x84fe, Math.min(8, max));
    }
    this.texCache.set(img, tex);
    return tex;
  }

  private buildGeometry(): void {
    const gl = this.gl;
    const verts: number[] = [];
    this.ranges = [];
    for (const p of this.panels) {
      const x0 = p.cx - p.w / 2, x1 = p.cx + p.w / 2;
      const y0 = p.cy - p.h / 2, y1 = p.cy + p.h / 2;
      // 四个角(世界坐标 + UV;UV 顶边 v=0 对齐烘焙行序)
      const TL = [x0, y1, 0, 0];
      const TR = [x1, y1, 1, 0];
      const BL = [x0, y0, 0, 1];
      const BR = [x1, y0, 1, 1];
      const base = verts.length / 4;
      // 三角形 1: TL BL TR ;三角形 2: TR BL BR
      for (const v of [TL, BL, TR, TR, BL, BR]) verts.push(v[0], v[1], v[2], v[3]);
      this.ranges.push({ tex: this.getTexture(p.image), start: base, count: 6 });
    }
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);

    // 基底 quad(墙尺寸,略外扩 12mm 避免边缘漏底)
    const m = 12;
    const bx0 = -this.wallW / 2 - m, bx1 = this.wallW / 2 + m;
    const by0 = -this.wallH / 2 - m, by1 = this.wallH / 2 + m;
    const bv = new Float32Array([
      bx0, by1, bx0, by0, bx1, by1,
      bx1, by1, bx0, by0, bx1, by0,
    ]);
    gl.bindVertexArray(this.backingVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.backingVbo);
    gl.bufferData(gl.ARRAY_BUFFER, bv, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  // ---------------- 交互 ----------------
  private bindControls(): void {
    const c = this.canvas;
    let dragging = false;
    let lastX = 0, lastY = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      c.setPointerCapture(e.pointerId);
      c.style.cursor = 'grabbing';
    };
    const move = (e: PointerEvent) => {
      if (!dragging) {
        c.style.cursor = 'grab';
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.yaw -= dx * 0.0052;
      this.pitch = Math.max(-1.15, Math.min(1.15, this.pitch + dy * 0.0042));
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      try { c.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      c.style.cursor = 'grab';
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0011);
      this.dist = Math.max(this.fitDist * 0.28, Math.min(this.fitDist * 3.2, this.dist * factor));
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: false });
    c.style.cursor = 'grab';
    this.disposers.push(() => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('wheel', wheel);
    });
  }

  private observeResize(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
    }
    const onWin = () => this.resize();
    window.addEventListener('resize', onWin);
    this.disposers.push(() => window.removeEventListener('resize', onWin));
  }

  resize(): void {
    const gl = this.gl;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap) * this.quality;
    const pw = Math.round(cssW * dpr);
    const ph = Math.round(cssH * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);
    this.computeFit();
  }

  // ---------------- 渲染循环 ----------------
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    const loop = (t: number) => {
      if (!this.running) return;
      const dt = Math.min(100, t - this.lastT);
      this.lastT = t;
      this.elapsed += dt / 1000;
      this.frameMsEma = this.frameMsEma * 0.92 + dt * 0.08;
      this.fpsEma = this.fpsEma * 0.9 + (1000 / Math.max(1, dt)) * 0.1;
      this.render();
      this.statAccum += dt;
      this.statFrames += 1;
      if (this.statAccum >= 500) {
        const fps = (this.statFrames * 1000) / this.statAccum;
        this.adaptQuality(fps);
        this.onStats?.({
          fps: Math.round(this.fpsEma),
          frameMs: Math.round(this.frameMsEma * 10) / 10,
          quality: Math.round(this.quality * 100) / 100,
          pixelW: this.canvas.width,
          pixelH: this.canvas.height,
          draws: this.ranges.length + 2,
        });
        this.statAccum = 0;
        this.statFrames = 0;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** 帧率不足时自动降低渲染分辨率,保证预览不低于 45 帧 */
  private adaptQuality(fps: number): void {
    if (fps < 46) {
      this.lowFpsSamples += 1;
      if (this.lowFpsSamples >= 2 && this.quality > 0.6) {
        this.quality = Math.max(0.6, this.quality - 0.12);
        this.lowFpsSamples = 0;
        this.resize();
      }
    } else {
      this.lowFpsSamples = 0;
      if (fps > 57 && this.quality < 1) {
        this.quality = Math.min(1, this.quality + 0.05);
        this.resize();
      }
    }
  }

  private render(): void {
    const gl = this.gl;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    mat4Perspective(this.proj, this.fov, aspect, 10, Math.max(200000, this.dist * 30));

    const yaw = this.yaw;
    const pitch = this.pitch;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const eye = [
      this.dist * cp * Math.sin(yaw),
      this.dist * sp,
      this.dist * cp * Math.cos(yaw),
    ];
    mat4LookAt(this.view, eye, [0, 0, 0], [0, 1, 0]);
    mat4Multiply(this.vp, this.proj, this.view);

    gl.clearColor(0.05, 0.06, 0.075, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 背景
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.bgProg.program);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);

    // 墙基底
    gl.useProgram(this.flatProg.program);
    gl.uniformMatrix4fv(this.flatProg.uniforms.uVP, false, this.vp);
    gl.uniform3f(this.flatProg.uniforms.uColor, 0.145, 0.132, 0.118);
    gl.bindVertexArray(this.backingVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // 面板
    const pm = this.panelProg;
    gl.useProgram(pm.program);
    gl.uniformMatrix4fv(pm.uniforms.uVP, false, this.vp);
    gl.uniform1i(pm.uniforms.uTex, 0);
    const finishIndex = this.finish === 'polished' ? 0 : this.finish === 'matte' ? 1 : this.finish === 'bushhammered' ? 2 : 3;
    gl.uniform1i(pm.uniforms.uFinish, finishIndex);
    const az = ((this.light.azimuthDeg + (this.light.spin ? this.elapsed * 14 : 0)) * Math.PI) / 180;
    const el = (this.light.elevationDeg * Math.PI) / 180;
    const L = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    gl.uniform3f(pm.uniforms.uLightDir, L[0], L[1], L[2]);
    gl.uniform3f(pm.uniforms.uLightColor, 1.0, 0.97, 0.92);
    gl.uniform1f(pm.uniforms.uLightIntensity, this.light.intensity);
    gl.uniform3f(pm.uniforms.uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform1f(pm.uniforms.uReflect, this.light.reflect);
    gl.uniform1f(pm.uniforms.uTime, this.elapsed);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    for (const r of this.ranges) {
      gl.bindTexture(gl.TEXTURE_2D, r.tex);
      gl.drawArrays(gl.TRIANGLES, r.start, r.count);
    }
    gl.bindVertexArray(null);
  }

  /** 立即渲染一帧并导出 PNG dataURL */
  capturePNG(): string {
    this.render();
    return this.canvas.toDataURL('image/png');
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    this.disposers.forEach((d) => d());
    const gl = this.gl;
    gl.deleteProgram(this.panelProg.program);
    gl.deleteProgram(this.flatProg.program);
    gl.deleteProgram(this.bgProg.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteVertexArray(this.bgVao);
    gl.deleteVertexArray(this.backingVao);
    gl.deleteBuffer(this.vbo);
    gl.deleteBuffer(this.backingVbo);
    // 纹理随 WeakMap 不可枚举;强制丢失上下文释放
    const ext = gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
  }
}

export { finishMeta };

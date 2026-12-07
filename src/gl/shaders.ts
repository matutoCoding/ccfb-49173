// ============================================================
// WebGL2 着色器:石材面板 + 四种表面工艺 + 光照/反射
// 全部自己编写,不依赖任何 3D 库。
// ============================================================

export const PANEL_VERT = `#version 300 es
precision highp float;
in vec2 aPos;     // 世界平面坐标(mm,墙中心为原点)
in vec2 aUv;     // 合成面板纹理 UV(顶边 v=0,与烘焙行序一致)
uniform mat4 uVP;
out vec2 vUv;
out vec3 vWorld;
void main() {
  vUv = aUv;
  vWorld = vec3(aPos, 0.0);
  gl_Position = uVP * vec4(aPos, 0.0, 1.0);
}`;

export const PANEL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vWorld;
uniform sampler2D uTex;
uniform int uFinish;      // 0 抛光 1 哑光 2 荔枝面 3 火烧面
uniform vec3 uLightDir;   // 由表面指向光源(归一化)
uniform vec3 uLightColor;
uniform float uLightIntensity;
uniform vec3 uCamPos;
uniform float uReflect;   // 环境反射强度系数
uniform float uTime;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.07 + vec2(11.3, 7.7);
    a *= 0.5;
  }
  return v;
}

// 工艺相关的表面高度场(用于法线扰动)
float surfaceHeight(vec2 uv) {
  // 频率刻意控制在"跨面板数十个起伏",避免纹理缩小时高频混叠成椒盐噪点
  if (uFinish == 0) {
    // 抛光:几乎平整,仅极细微起伏
    return fbm2(uv * 22.0) * 0.5;
  } else if (uFinish == 1) {
    // 哑光:细磨颗粒感
    return fbm2(uv * 30.0) * 0.8;
  } else if (uFinish == 2) {
    // 荔枝面:锤击凹点的大块起伏 + 少量细粒
    return fbm2(uv * 26.0) * 0.9 + fbm2(uv * 55.0) * 0.18;
  }
  // 火烧面:粗粝爆裂
  return fbm2(uv * 24.0) * 0.9 + fbm2(uv * 50.0) * 0.22;
}

// 程序化展厅环境:暖灰渐变 + 两扇柔光箱,供抛光面反射
vec3 environment(vec3 R) {
  float y = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 ceiling = vec3(0.86, 0.89, 0.95);
  vec3 wallMid = vec3(0.52, 0.50, 0.47);
  vec3 floorC = vec3(0.26, 0.23, 0.20);
  vec3 c = mix(floorC, wallMid, smoothstep(0.05, 0.45, y));
  c = mix(c, ceiling, smoothstep(0.45, 0.95, y));
  float box1 = smoothstep(0.84, 0.985, dot(R, normalize(vec3(-0.45, 0.62, 0.64))));
  float box2 = smoothstep(0.90, 0.995, dot(R, normalize(vec3(0.72, 0.38, 0.58))));
  float strip = smoothstep(0.97, 1.0, dot(R, normalize(vec3(0.1, 0.95, 0.28))));
  c += vec3(1.0, 0.965, 0.90) * box1 * 1.7;
  c += vec3(0.92, 0.96, 1.0) * box2 * 1.0;
  c += vec3(1.0, 0.98, 0.94) * strip * 0.8;
  return c;
}

void main() {
  vec3 tex = texture(uTex, vUv).rgb;
  vec3 albedo = pow(tex, vec3(2.2));

  float rough;
  float bumpK;
  if (uFinish == 0)      { rough = 0.07; bumpK = 3.2; }
  else if (uFinish == 1) { rough = 0.52; bumpK = 5.5; }
  else if (uFinish == 2) { rough = 0.88; bumpK = 7.5; }
  else                  { rough = 0.92; bumpK = 6.5; }

  // 表面高度 + 屏幕空间导数求法线(低频高度场,稳定无混叠)
  float h = surfaceHeight(vUv);
  vec3 N = normalize(vec3(-dFdx(h) * bumpK, -dFdy(h) * bumpK, 1.0));

  // 火烧面表层灼烧色差
  if (uFinish == 3) {
    float burn = fbm2(vUv * vec2(40.0, 40.0));
    albedo *= 0.86 + burn * 0.24;
  }
  // 荔枝面凹点内略暗
  if (uFinish == 2) {
    albedo *= 1.0 - smoothstep(0.55, 0.95, h) * 0.16;
  }

  vec3 V = normalize(uCamPos - vWorld);
  vec3 L = normalize(uLightDir);
  float ndl = max(dot(N, L), 0.0);

  // 半球环境光
  vec3 hemi = mix(vec3(0.40, 0.36, 0.31), vec3(0.74, 0.80, 0.90), N.y * 0.5 + 0.5);
  vec3 col = albedo * (hemi * 0.60 + uLightColor * ndl * uLightIntensity * 1.05);

  // 直接光高光(Blinn-Phong,粗糙度控制光泽锐度)
  vec3 H = normalize(L + V);
  float shininess = mix(900.0, 16.0, rough);
  float spec = pow(max(dot(N, H), 0.0), shininess);
  float specStrength = mix(1.7, 0.10, rough);
  col += uLightColor * spec * specStrength * (0.30 + 0.70 * ndl);

  // 抛光面清漆层锐利高光
  if (uFinish == 0) {
    float coat = pow(max(dot(N, H), 0.0), 1400.0);
    col += vec3(1.0, 0.98, 0.94) * coat * 1.35 * uLightIntensity;
  }

  // 环境反射(菲涅耳)
  vec3 R = reflect(-V, N);
  vec3 env = environment(R);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float reflAmount = mix(0.66, 0.035, rough) * uReflect;
  col = mix(col, env * (0.55 + 0.45 * albedo), clamp(reflAmount * (0.22 + fres * 0.95), 0.0, 0.88));

  // 色调映射 + sRGB 编码
  col = (col * (1.0 + col * 0.35)) / (col + 0.72);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  // 极轻微动态颗粒,避免色带
  col += (hash21(vUv * 1024.0 + fract(uTime) * 7.0) - 0.5) * 0.004;
  outColor = vec4(col, 1.0);
}`;

export const FLAT_VERT = `#version 300 es
precision highp float;
in vec2 aPos;
uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(aPos, 0.0, 1.0); }`;

export const FLAT_FRAG = `#version 300 es
precision highp float;
uniform vec3 uColor;
out vec4 outColor;
void main() { outColor = vec4(uColor, 1.0); }`;

export const BG_VERT = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.999, 1.0); }`;

export const BG_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 top = vec3(0.115, 0.135, 0.175);
  vec3 bot = vec3(0.055, 0.060, 0.072);
  vec3 c = mix(bot, top, smoothstep(0.0, 1.0, vUv.y));
  // 中心微光
  float d = length((vUv - vec2(0.5, 0.52)) * vec2(1.25, 1.0));
  c += vec3(0.10, 0.09, 0.075) * smoothstep(0.75, 0.0, d) * 0.5;
  outColor = vec4(c, 1.0);
}`;

// ============================================================
// 确定性随机与 3D 值噪声 / fBm —— 同一荒料的所有大板共享
// 同一个连续 3D 石材场,这是对花连续性的数学基础。
// ============================================================

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 确定性伪随机数发生器 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mix32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** 整数格点哈希 → [0,1) */
export function hash3i(ix: number, iy: number, iz: number, seed: number): number {
  let h = seed >>> 0;
  h = Math.imul(h ^ (ix | 0), 0x27d4eb2d);
  h = Math.imul(h ^ (iy | 0), 0x165667b1);
  h = Math.imul(h ^ (iz | 0), 0x9e3779b1);
  return mix32(h) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 三维值噪声,输入可为任意实数坐标 */
export function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const fx = smooth(x - x0), fy = smooth(y - y0), fz = smooth(z - z0);

  const c000 = hash3i(x0, y0, z0, seed);
  const c100 = hash3i(x0 + 1, y0, z0, seed);
  const c010 = hash3i(x0, y0 + 1, z0, seed);
  const c110 = hash3i(x0 + 1, y0 + 1, z0, seed);
  const c001 = hash3i(x0, y0, z0 + 1, seed);
  const c101 = hash3i(x0 + 1, y0, z0 + 1, seed);
  const c011 = hash3i(x0, y0 + 1, z0 + 1, seed);
  const c111 = hash3i(x0 + 1, y0 + 1, z0 + 1, seed);

  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);
  const y0v = lerp(x00, x10, fy);
  const y1v = lerp(x01, x11, fy);
  return lerp(y0v, y1v, fz);
}

/** 分形布朗运动(叠加多倍频噪声) */
export function fbm3(
  x: number,
  y: number,
  z: number,
  seed: number,
  octaves = 4,
  lacunarity = 2.03,
  gain = 0.5,
): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise3(x * freq + o * 17.13, y * freq + o * 9.71, z * freq + o * 5.37, seed + o * 1013);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** 二维值噪声(用 z=0 切片) */
export function valueNoise2(x: number, y: number, seed: number): number {
  return valueNoise3(x, y, 0.37, seed);
}

// ============================================================
// 面板合成图像缓存 + 为 Canvas 2D / WebGL 提供统一的面板图像
// ============================================================

import type { BlockRecord, LayoutState, Placement, TextureImage } from '../core/types';
import { getBakedTexture } from '../core/stone-field';
import { composePanelImage, cellRects, cellAspect } from '../core/panel';
import type { ScenePanel } from '../gl/wall-renderer';

const composeCache = new Map<string, TextureImage>();
const COMPOSE_CACHE_MAX = 220;

function outputDims(aspect: number, longEdge: number): { w: number; h: number } {
  if (aspect >= 1) return { w: longEdge, h: Math.max(8, Math.round(longEdge / aspect)) };
  return { h: longEdge, w: Math.max(8, Math.round(longEdge * aspect)) };
}

/** 取得某块排版面板合成后的最终图像(含裁剪/旋转/镜像) */
export function placementImage(
  block: BlockRecord,
  p: Placement,
  wall: LayoutState['wall'],
  longEdge = 640,
): TextureImage {
  const aspect = cellAspect(wall);
  const { w, h } = outputDims(aspect, longEdge);
  const tr = p.tr;
  const key = [
    block.id, p.slabIndex, p.face,
    tr.rot, tr.flipH ? 1 : 0, tr.flipV ? 1 : 0,
    tr.zoom.toFixed(3), tr.panX.toFixed(3), tr.panY.toFixed(3),
    aspect.toFixed(4), w, h,
  ].join('|');
  const hit = composeCache.get(key);
  if (hit) return hit;
  // 源纹理取不小于输出长边的烘焙分辨率,保证放大清晰
  const srcLong = Math.max(512, longEdge);
  const tex = getBakedTexture(block, p.slabIndex, p.face, srcLong);
  const img = composePanelImage(tex, tr, aspect, w, h);
  if (composeCache.size >= COMPOSE_CACHE_MAX) {
    const k = composeCache.keys().next().value;
    if (k) composeCache.delete(k);
  }
  composeCache.set(key, img);
  return img;
}

/** 清空合成缓存(荒料数据被重置时) */
export function clearPanelImageCache(): void {
  composeCache.clear();
}

/** 把当前布局转换为 GL 场景面板(坐标:墙中心原点,y 向上,mm) */
export function buildScenePanels(layout: LayoutState, blocks: BlockRecord[], longEdge = 720): ScenePanel[] {
  const blockMap = new Map(blocks.map((b) => [b.id, b]));
  const rects = cellRects(layout.wall);
  const rectByCell = new Map(rects.map((r) => [`${r.col},${r.row}`, r]));
  const panels: ScenePanel[] = [];
  for (const p of layout.placements) {
    const r = rectByCell.get(`${p.col},${p.row}`);
    const block = blockMap.get(p.blockId);
    if (!r || !block) continue;
    const img = placementImage(block, p, layout.wall, longEdge);
    panels.push({
      key: p.id + '|' + img.width + 'x' + img.height,
      image: img,
      cx: r.x + r.w / 2 - layout.wall.widthMm / 2,
      cy: layout.wall.heightMm / 2 - (r.y + r.h / 2),
      w: r.w,
      h: r.h,
    });
  }
  return panels;
}

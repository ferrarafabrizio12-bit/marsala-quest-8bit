import { MARSALA_POIS } from "../../shared/pois";

export interface VoronoiWorkspace {
  offscreen: HTMLCanvasElement;
  gw: number;
  gh: number;
  imgData: ImageData;
  ownerGrid: Int16Array;
  poiX: Float32Array;
  poiY: Float32Array;
  poiUnlocked: Uint8Array;
}

export function createVoronoiWorkspace(): VoronoiWorkspace {
  return {
    offscreen: document.createElement("canvas"),
    gw: 0,
    gh: 0,
    imgData: new ImageData(1, 1),
    ownerGrid: new Int16Array(0),
    poiX: new Float32Array(MARSALA_POIS.length),
    poiY: new Float32Array(MARSALA_POIS.length),
    poiUnlocked: new Uint8Array(MARSALA_POIS.length),
  };
}

/**
 * Renderizza la maschera Voronoi a tessere sbloccate (trasparenti) e bloccate (grigio)
 * con linee dorate di confine tra zone conquistate e zone ancora da scoprire.
 */
export function renderVoronoiFogMask(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  unlockedIds: ReadonlySet<string>;
  projectPoi: (lat: number, lng: number) => { x: number; y: number };
  compositeOperation?: GlobalCompositeOperation;
  seamColor?: string;
  smoothEdges?: boolean;
  workspace?: VoronoiWorkspace;
}): void {
  const {
    ctx,
    width,
    height,
    unlockedIds,
    projectPoi,
    compositeOperation = "source-over",
    seamColor = "rgba(255, 209, 102, 0.35)",
    smoothEdges = true,
    workspace,
  } = params;

  const unlockedCount = unlockedIds.size;
  if (unlockedCount >= MARSALA_POIS.length) return;

  if (unlockedCount === 0 && compositeOperation === "source-over") {
    ctx.fillStyle = "rgb(128, 128, 128)";
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const step = 4;
  const gw = Math.max(1, Math.ceil(width / step));
  const gh = Math.max(1, Math.ceil(height / step));

  const ws = workspace ?? createVoronoiWorkspace();
  const off = ws.offscreen;
  if (off.width !== gw || off.height !== gh) {
    off.width = gw;
    off.height = gh;
  }

  const octx = off.getContext("2d");
  if (!octx) return;

  if (ws.gw !== gw || ws.gh !== gh) {
    ws.gw = gw;
    ws.gh = gh;
    ws.imgData = octx.createImageData(gw, gh);
    ws.ownerGrid = new Int16Array(gw * gh);
  }

  const { imgData, ownerGrid, poiX, poiY, poiUnlocked } = ws;
  const data = imgData.data;
  const count = MARSALA_POIS.length;

  for (let i = 0; i < count; i++) {
    const p = MARSALA_POIS[i];
    const pt = projectPoi(p.lat, p.lng);
    poiX[i] = pt.x / step;
    poiY[i] = pt.y / step;
    poiUnlocked[i] = unlockedIds.has(p.id) ? 1 : 0;
  }

  for (let y = 0; y < gh; y++) {
    const rowOffset = y * gw;
    for (let x = 0; x < gw; x++) {
      let bestIdx = 0;
      let bestDist = Infinity;

      for (let i = 0; i < count; i++) {
        const dx = x - poiX[i];
        const dy = y - poiY[i];
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDist) {
          bestDist = distSq;
          bestIdx = i;
        }
      }

      ownerGrid[rowOffset + x] = bestIdx;
      const pIdx = (rowOffset + x) * 4;

      if (poiUnlocked[bestIdx]) {
        data[pIdx] = 0;
        data[pIdx + 1] = 0;
        data[pIdx + 2] = 0;
        data[pIdx + 3] = 0;
      } else {
        data[pIdx] = 128;
        data[pIdx + 1] = 128;
        data[pIdx + 2] = 128;
        data[pIdx + 3] = 255;
      }
    }
  }

  octx.putImageData(imgData, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = compositeOperation;
  ctx.imageSmoothingEnabled = smoothEdges;
  ctx.drawImage(off, 0, 0, gw, gh, 0, 0, width, height);
  ctx.restore();

  if (unlockedCount > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = seamColor;
    for (let y = 1; y < gh; y++) {
      const rowOffset = y * gw;
      for (let x = 1; x < gw; x++) {
        const cur = ownerGrid[rowOffset + x];
        const left = ownerGrid[rowOffset + x - 1];
        const up = ownerGrid[rowOffset - gw + x];
        if (
          (cur !== left && poiUnlocked[cur] !== poiUnlocked[left]) ||
          (cur !== up && poiUnlocked[cur] !== poiUnlocked[up])
        ) {
          ctx.fillRect(x * step, y * step, step, step);
        }
      }
    }
    ctx.restore();
  }
}

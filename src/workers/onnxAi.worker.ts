import { loadOrDownloadOnnxModel } from '../ai/modelCache';
import { ONNX_MODELS, formatModelMb } from '../ai/modelRegistry';
import type { AiExecutionBackend, AiModelId, AiToolId } from '../types/photo';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OrtModule = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OrtSession = any;

interface WorkerStartMessage {
  type: 'run';
  requestId: number;
  origin: string;
  rgbaBuffer: ArrayBuffer;
  width: number;
  height: number;
  tool: AiToolId;
  scale: 2 | 4;
}

interface WorkerCancelMessage {
  type: 'cancel';
  requestId: number;
}

type WorkerIncoming = WorkerStartMessage | WorkerCancelMessage;

interface SessionEntry {
  session: OrtSession;
  provider: AiExecutionBackend;
}

const MAX_OUTPUT_PIXELS = 4096 * 4096;
const OVERLAP = 12;

// OpenCV YuNet constants
const DETECT_INPUT = 640;
const SCORE_THRESHOLD = 0.45;
const NMS_IOU = 0.3;

// FFHQ 512x512 canonical 5-point landmarks (left eye, right eye, nose, left mouth, right mouth)
const FFHQ_TEMPLATE: [number, number][] = [
  [192.98138, 239.94708],
  [318.90277, 240.1936],
  [256.63416, 314.01935],
  [201.26117, 371.41043],
  [313.08905, 371.15118],
];
const FACE_SIZE = 512;
const MASK_CENTER: [number, number] = [256.0, 300.0];
const MASK_SEMI: [number, number] = [150.0, 200.0];

let ortWebgpuMod: OrtModule | null = null;
let ortWasmMod: OrtModule | null = null;
let cachedWebgpuChecked = false;
let cachedWebgpuWorks = false;

const sessionCache = new Map<string, SessionEntry>();
const gpuBrokenModels = new Set<AiModelId>();
const cancelledRequests = new Set<number>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const workerScope = self as any;

function emitProgress(requestId: number, stage: string, percent: number, detail?: string) {
  workerScope.postMessage({
    type: 'progress',
    requestId,
    stage,
    percent: Math.round(Math.max(0, Math.min(100, percent))),
    detail,
  });
}

function throwIfCancelled(requestId: number) {
  if (cancelledRequests.has(requestId)) {
    throw new Error('AI enhancement cancelled.');
  }
}

function yieldTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function detectWebGpuAvailable(): Promise<boolean> {
  if (cachedWebgpuChecked) return cachedWebgpuWorks;
  cachedWebgpuChecked = true;
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown | null> } };
    if (!nav || !nav.gpu) {
      cachedWebgpuWorks = false;
      return false;
    }
    const adapter = await nav.gpu.requestAdapter();
    cachedWebgpuWorks = Boolean(adapter);
  } catch {
    cachedWebgpuWorks = false;
  }
  return cachedWebgpuWorks;
}

async function getOrt(origin: string, backend: AiExecutionBackend): Promise<OrtModule> {
  const wasmBase = `${origin.replace(/\/+$/, '')}/ort/`;
  const isolated =
    typeof self !== 'undefined' &&
    Boolean((self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated);
  const wasmThreads = isolated
    ? Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2))
    : 1;

  if (backend === 'webgpu') {
    if (!ortWebgpuMod) {
      ortWebgpuMod = await import('onnxruntime-web/webgpu');
      ortWebgpuMod.env.wasm.wasmPaths = wasmBase;
      ortWebgpuMod.env.wasm.numThreads = wasmThreads;
      ortWebgpuMod.env.logLevel = 'error';
    }
    return ortWebgpuMod;
  }
  if (!ortWasmMod) {
    ortWasmMod = await import('onnxruntime-web/wasm');
    ortWasmMod.env.wasm.wasmPaths = wasmBase;
    ortWasmMod.env.wasm.numThreads = wasmThreads;
    ortWasmMod.env.logLevel = 'error';
  }
  return ortWasmMod;
}

async function getModelSession(params: {
  modelId: AiModelId;
  origin: string;
  requestId: number;
  pad?: number;
  forceWasm?: boolean;
  progressStart: number;
  progressEnd: number;
}): Promise<{
  entry: SessionEntry;
  ort: OrtModule;
  fromCache: boolean;
}> {
  const { modelId, origin, requestId, pad = 0, forceWasm = false, progressStart, progressEnd } = params;

  const canTryGpu = !forceWasm && !gpuBrokenModels.has(modelId) && (await detectWebGpuAvailable());
  const targetProvider: AiExecutionBackend = canTryGpu ? 'webgpu' : 'wasm';
  const cacheKey = `${modelId}:${pad}:${targetProvider}`;

  const existing = sessionCache.get(cacheKey);
  if (existing) {
    const ort = await getOrt(origin, existing.provider);
    return { entry: existing, ort, fromCache: true };
  }

  const modelSpec = ONNX_MODELS[modelId];
  let lastReportedPct = -1;
  const { bytes, fromCache } = await loadOrDownloadOnnxModel(modelId, (loaded, total) => {
    const frac = Math.min(1, loaded / Math.max(1, total));
    const pct = Math.round(progressStart + frac * (progressEnd - progressStart) * 0.8);
    if (pct !== lastReportedPct) {
      lastReportedPct = pct;
      emitProgress(
        requestId,
        `Downloading ${modelSpec.name} (${formatModelMb(loaded)} / ${formatModelMb(total)})`,
        pct,
        `${modelSpec.license} · Cached in IndexedDB after first download`
      );
    }
  });

  throwIfCancelled(requestId);

  emitProgress(
    requestId,
    `Initializing ${modelSpec.name} on ${targetProvider.toUpperCase()}...`,
    Math.round(progressStart + (progressEnd - progressStart) * 0.9)
  );

  const createSessionWithProvider = async (provider: AiExecutionBackend): Promise<{ entry: SessionEntry; ort: OrtModule }> => {
    const ort = await getOrt(origin, provider);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sessionOpts: Record<string, any> = {
      executionProviders: [provider],
      graphOptimizationLevel: 'all',
      enableMemPattern: false,
      logSeverityLevel: 3,
    };
    if (pad > 0) {
      sessionOpts.freeDimensionOverrides = { height: pad, width: pad };
    }
    // Pass a copy of the bytes because ORT worker transfer/init may detach or consume the view
    const modelBufferCopy = bytes.slice().buffer;
    const session = await ort.InferenceSession.create(modelBufferCopy, sessionOpts);
    const entry: SessionEntry = { session, provider };
    return { entry, ort };
  };

  if (targetProvider === 'webgpu') {
    try {
      const created = await createSessionWithProvider('webgpu');
      sessionCache.set(`${modelId}:${pad}:webgpu`, created.entry);
      return { ...created, fromCache };
    } catch (gpuErr) {
      console.warn(`${modelId}: WebGPU session failed, falling back to WASM:`, gpuErr);
      gpuBrokenModels.add(modelId);
    }
  }

  const fallback = await createSessionWithProvider('wasm');
  sessionCache.set(`${modelId}:${pad}:wasm`, fallback.entry);
  return { ...fallback, fromCache };
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

function resizeRgbaBilinear(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) return src;
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const ty = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const tx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const dstIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src[i00 + c] * (1 - tx) + src[i10 + c] * tx;
        const bot = src[i01 + c] * (1 - tx) + src[i11 + c] * tx;
        out[dstIdx + c] = Math.round(top * (1 - ty) + bot * ty);
      }
    }
  }
  return out;
}

function computeTileStarts(length: number, tileSize: number, overlap: number): number[] {
  if (length <= tileSize) return [0];
  const starts: number[] = [];
  let x = 0;
  while (x + tileSize < length) {
    starts.push(x);
    x += tileSize;
  }
  const last = length - tileSize;
  if (starts.length === 0 || last > starts[starts.length - 1] + overlap) {
    starts.push(last);
  }
  return starts;
}

interface TileBox {
  // Expanded region in source pixels
  x: number;
  y: number;
  w: number;
  h: number;
  // Padding amounts inside pad x pad square (top/left border is 0 unless needed)
  hasLeftOverlap: boolean;
  hasTopOverlap: boolean;
  hasRightOverlap: boolean;
  hasBottomOverlap: boolean;
}

function buildTilePlan(width: number, height: number, tileSize: number, overlap: number): TileBox[] {
  const xs = computeTileStarts(width, tileSize, overlap);
  const ys = computeTileStarts(height, tileSize, overlap);
  const tiles: TileBox[] = [];

  for (const y of ys) {
    const coreH = Math.min(tileSize, height - y);
    for (const x of xs) {
      const coreW = Math.min(tileSize, width - x);
      const x0 = Math.max(0, x - overlap);
      const y0 = Math.max(0, y - overlap);
      const x1 = Math.min(width, x + coreW + overlap);
      const y1 = Math.min(height, y + coreH + overlap);
      tiles.push({
        x: x0,
        y: y0,
        w: x1 - x0,
        h: y1 - y0,
        hasLeftOverlap: x0 > 0,
        hasTopOverlap: y0 > 0,
        hasRightOverlap: x1 < width,
        hasBottomOverlap: y1 < height,
      });
    }
  }
  return tiles;
}

function extractPaddedTileNchw(
  rgba: Uint8ClampedArray,
  imgW: number,
  tile: TileBox,
  pad: number
): Float32Array {
  const plane = pad * pad;
  const out = new Float32Array(3 * plane);
  const inv255 = 1 / 255;

  for (let py = 0; py < pad; py++) {
    const sy = tile.y + Math.min(tile.h - 1, py);
    for (let px = 0; px < pad; px++) {
      const sx = tile.x + Math.min(tile.w - 1, px);
      const srcIdx = (sy * imgW + sx) * 4;
      const dstIdx = py * pad + px;
      out[dstIdx] = rgba[srcIdx] * inv255;
      out[plane + dstIdx] = rgba[srcIdx + 1] * inv255;
      out[2 * plane + dstIdx] = rgba[srcIdx + 2] * inv255;
    }
  }
  return out;
}

async function runTiledRealEsrgan(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  modelId: AiModelId;
  targetScale: 1 | 2 | 4;
  origin: string;
  requestId: number;
  progressStart: number;
  progressEnd: number;
}): Promise<{
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  backend: AiExecutionBackend;
  fromCache: boolean;
}> {
  const { rgba, width, height, modelId, targetScale, origin, requestId, progressStart, progressEnd } = params;

  const isGpu = (await detectWebGpuAvailable()) && !gpuBrokenModels.has(modelId);
  const tileSize = modelId === 'realesrgan-x4plus' ? (isGpu ? 192 : 128) : 256;
  const pad = tileSize + 2 * OVERLAP;
  const modelScale = 4;

  let { entry, ort, fromCache } = await getModelSession({
    modelId,
    origin,
    requestId,
    pad,
    progressStart,
    progressEnd: progressStart + (progressEnd - progressStart) * 0.25,
  });

  const outW = Math.max(1, Math.round(width * targetScale));
  const outH = Math.max(1, Math.round(height * targetScale));

  const accumRgb = new Float32Array(outW * outH * 3);
  const accumWeight = new Float32Array(outW * outH);
  const tiles = buildTilePlan(width, height, tileSize, OVERLAP);
  const tileLoopStart = progressStart + (progressEnd - progressStart) * 0.28;

  for (let i = 0; i < tiles.length; i++) {
    throwIfCancelled(requestId);
    const tile = tiles[i];
    const inputNchw = extractPaddedTileNchw(rgba, width, tile, pad);
    const inputTensor = new ort.Tensor('float32', inputNchw, [1, 3, pad, pad]);
    const inputName = entry.session.inputNames[0] || 'input';
    const outputName = entry.session.outputNames[0] || 'output';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let outputs: Record<string, any>;
    try {
      outputs = await entry.session.run({ [inputName]: inputTensor });
    } catch (runErr) {
      if (entry.provider === 'webgpu') {
        console.warn(`${modelId}: WebGPU tile failed, switching to WASM CPU fallback:`, runErr);
        gpuBrokenModels.add(modelId);
        entry.session.release?.();
        sessionCache.delete(`${modelId}:${pad}:webgpu`);
        const fallback = await getModelSession({
          modelId,
          origin,
          requestId,
          pad,
          forceWasm: true,
          progressStart: tileLoopStart,
          progressEnd: tileLoopStart,
        });
        entry = fallback.entry;
        ort = fallback.ort;
        const cpuTensor = new ort.Tensor('float32', inputNchw, [1, 3, pad, pad]);
        outputs = await entry.session.run({ [inputName]: cpuTensor });
      } else {
        throw runErr;
      }
    }

    const outTensor = outputs[outputName];
    const outData = outTensor.data as Float32Array;
    const modelOutPad = pad * modelScale;
    const plane = modelOutPad * modelOutPad;

    // Resample valid tile area directly into targetScale coordinates & accumulate with overlap feathering
    const dstX0 = Math.round(tile.x * targetScale);
    const dstY0 = Math.round(tile.y * targetScale);
    const dstTileW = Math.min(outW - dstX0, Math.round(tile.w * targetScale));
    const dstTileH = Math.min(outH - dstY0, Math.round(tile.h * targetScale));
    const validSrcW4 = tile.w * modelScale;
    const validSrcH4 = tile.h * modelScale;
    const rampPx = Math.max(1, OVERLAP * targetScale);

    for (let dy = 0; dy < dstTileH; dy++) {
      const wyTop = tile.hasTopOverlap ? Math.min(1, (dy + 0.5) / rampPx) : 1;
      const wyBot = tile.hasBottomOverlap ? Math.min(1, (dstTileH - dy - 0.5) / rampPx) : 1;
      const wy = Math.min(wyTop, wyBot);

      const sy = Math.min(validSrcH4 - 1, ((dy + 0.5) * modelScale) / targetScale - 0.5);
      const syClamped = Math.max(0, sy);
      const y0 = Math.floor(syClamped);
      const y1 = Math.min(validSrcH4 - 1, y0 + 1);
      const ty = syClamped - y0;

      for (let dx = 0; dx < dstTileW; dx++) {
        const wxLeft = tile.hasLeftOverlap ? Math.min(1, (dx + 0.5) / rampPx) : 1;
        const wxRight = tile.hasRightOverlap ? Math.min(1, (dstTileW - dx - 0.5) / rampPx) : 1;
        const w = Math.max(0.001, Math.min(wy, wxLeft, wxRight));

        const sx = Math.min(validSrcW4 - 1, ((dx + 0.5) * modelScale) / targetScale - 0.5);
        const sxClamped = Math.max(0, sx);
        const x0 = Math.floor(sxClamped);
        const x1 = Math.min(validSrcW4 - 1, x0 + 1);
        const tx = sxClamped - x0;

        const i00 = y0 * modelOutPad + x0;
        const i10 = y0 * modelOutPad + x1;
        const i01 = y1 * modelOutPad + x0;
        const i11 = y1 * modelOutPad + x1;

        const globalIdx = (dstY0 + dy) * outW + (dstX0 + dx);
        const rgbIdx = globalIdx * 3;

        for (let c = 0; c < 3; c++) {
          const offset = c * plane;
          const top = outData[offset + i00] * (1 - tx) + outData[offset + i10] * tx;
          const bot = outData[offset + i01] * (1 - tx) + outData[offset + i11] * tx;
          const val = (top * (1 - ty) + bot * ty) * 255;
          accumRgb[rgbIdx + c] += val * w;
        }
        accumWeight[globalIdx] += w;
      }
    }

    outTensor.dispose?.();
    inputTensor.dispose?.();

    await yieldTask();
    const frac = (i + 1) / tiles.length;
    emitProgress(
      requestId,
      `AI Neural Processing (${entry.provider.toUpperCase()} · Tile ${i + 1}/${tiles.length})`,
      tileLoopStart + frac * (progressEnd - tileLoopStart)
    );
  }

  const outRgba = new Uint8ClampedArray(outW * outH * 4);
  for (let i = 0; i < outW * outH; i++) {
    const w = accumWeight[i] > 0 ? accumWeight[i] : 1;
    const rIdx = i * 3;
    const oIdx = i * 4;
    outRgba[oIdx] = clampByte(accumRgb[rIdx] / w);
    outRgba[oIdx + 1] = clampByte(accumRgb[rIdx + 1] / w);
    outRgba[oIdx + 2] = clampByte(accumRgb[rIdx + 2] / w);
    // Preserve original alpha (scaled nearest/bilinear if non-opaque, else 255)
    outRgba[oIdx + 3] = 255;
  }

  // Copy source alpha if source had transparency
  let hasTransparency = false;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 250) {
      hasTransparency = true;
      break;
    }
  }
  if (hasTransparency) {
    const resizedSrc = resizeRgbaBilinear(rgba, width, height, outW, outH);
    for (let i = 3; i < outRgba.length; i += 4) {
      outRgba[i] = resizedSrc[i];
    }
  }

  return {
    rgba: outRgba,
    width: outW,
    height: outH,
    backend: entry.provider,
    fromCache,
  };
}

// ---------------- YuNet Face Detection & GFPGAN v1.4 Face Restoration ----------------

interface DetectedFace {
  score: number;
  bbox: [number, number, number, number];
  landmarks: [number, number][]; // 5 points in source pixels
}

function bboxIou(a: [number, number, number, number], b: [number, number, number, number]): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]);
  const y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union <= 0 ? 0 : inter / union;
}

async function detectFacesWithYuNet(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  origin: string;
  requestId: number;
}): Promise<DetectedFace[]> {
  const { rgba, width, height, origin, requestId } = params;
  const { entry, ort } = await getModelSession({
    modelId: 'yunet-face-detector',
    origin,
    requestId,
    progressStart: 10,
    progressEnd: 22,
  });

  const scale = DETECT_INPUT / Math.max(width, height);
  const nw = Math.max(1, Math.min(DETECT_INPUT, Math.round(width * scale)));
  const nh = Math.max(1, Math.min(DETECT_INPUT, Math.round(height * scale)));
  const resized = resizeRgbaBilinear(rgba, width, height, nw, nh);

  const plane = DETECT_INPUT * DETECT_INPUT;
  const input = new Float32Array(3 * plane);
  // YuNet expects BGR 0..255 NCHW letterboxed inside 640x640
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const sIdx = (y * nw + x) * 4;
      const dIdx = y * DETECT_INPUT + x;
      input[dIdx] = resized[sIdx + 2]; // B
      input[plane + dIdx] = resized[sIdx + 1]; // G
      input[2 * plane + dIdx] = resized[sIdx]; // R
    }
  }

  const tensor = new ort.Tensor('float32', input, [1, 3, DETECT_INPUT, DETECT_INPUT]);
  const inputName = entry.session.inputNames[0] || 'input';
  const outputs = await entry.session.run({ [inputName]: tensor });

  const faces: DetectedFace[] = [];
  for (const stride of [8, 16, 32]) {
    const cls = outputs[`cls_${stride}`]?.data as Float32Array | undefined;
    const obj = outputs[`obj_${stride}`]?.data as Float32Array | undefined;
    const bbox = outputs[`bbox_${stride}`]?.data as Float32Array | undefined;
    const kps = outputs[`kps_${stride}`]?.data as Float32Array | undefined;
    if (!cls || !obj || !bbox || !kps) continue;

    const cols = DETECT_INPUT / stride;
    for (let r = 0; r < cols; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const cl = Math.max(0, Math.min(1, cls[i]));
        const ob = Math.max(0, Math.min(1, obj[i]));
        const score = Math.sqrt(cl * ob);
        if (score < SCORE_THRESHOLD) continue;

        const cx = (c + bbox[i * 4]) * stride;
        const cy = (r + bbox[i * 4 + 1]) * stride;
        const bw = Math.exp(bbox[i * 4 + 2]) * stride;
        const bh = Math.exp(bbox[i * 4 + 3]) * stride;

        const landmarks: [number, number][] = [];
        for (let k = 0; k < 5; k++) {
          landmarks.push([
            ((c + kps[i * 10 + k * 2]) * stride) / scale,
            ((r + kps[i * 10 + k * 2 + 1]) * stride) / scale,
          ]);
        }

        faces.push({
          score,
          bbox: [(cx - bw / 2) / scale, (cy - bh / 2) / scale, bw / scale, bh / scale],
          landmarks,
        });
      }
    }
  }

  tensor.dispose?.();
  for (const t of Object.values(outputs)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (t as any)?.dispose?.();
  }

  faces.sort((a, b) => b.score - a.score);
  const kept: DetectedFace[] = [];
  for (const f of faces) {
    if (kept.every((k) => bboxIou(k.bbox, f.bbox) < NMS_IOU)) {
      kept.push(f);
    }
  }
  return kept;
}

interface SimilarityTransform {
  a: number;
  b: number;
  tx: number;
  ty: number;
}

function fitSimilarity(src: [number, number][], dst: [number, number][]): SimilarityTransform {
  const n = src.length;
  let sx = 0;
  let sy = 0;
  let ux = 0;
  let uy = 0;
  for (let i = 0; i < n; i++) {
    sx += src[i][0];
    sy += src[i][1];
    ux += dst[i][0];
    uy += dst[i][1];
  }
  sx /= n;
  sy /= n;
  ux /= n;
  uy /= n;

  let numA = 0;
  let numB = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const x = src[i][0] - sx;
    const y = src[i][1] - sy;
    const u = dst[i][0] - ux;
    const v = dst[i][1] - uy;
    numA += x * u + y * v;
    numB += x * v - y * u;
    den += x * x + y * y;
  }
  if (Math.abs(den) < 1e-9) den = 1e-9;
  const a = numA / den;
  const b = numB / den;
  return {
    a,
    b,
    tx: ux - a * sx + b * sy,
    ty: uy - b * sx - a * sy,
  };
}

function applySimilarity(t: SimilarityTransform, x: number, y: number): [number, number] {
  return [t.a * x - t.b * y + t.tx, t.b * x + t.a * y + t.ty];
}

function invertSimilarity(t: SimilarityTransform, u: number, v: number): [number, number] {
  const du = u - t.tx;
  const dv = v - t.ty;
  const s2 = t.a * t.a + t.b * t.b || 1e-9;
  return [(t.a * du + t.b * dv) / s2, (t.a * dv - t.b * du) / s2];
}

function canonicalLandmarks(landmarks: [number, number][]): [number, number][] {
  const l = landmarks.map((p): [number, number] => [p[0], p[1]]);
  if (l[0][0] > l[1][0]) [l[0], l[1]] = [l[1], l[0]];
  if (l[3][0] > l[4][0]) [l[3], l[4]] = [l[4], l[3]];
  return l;
}

function sampleRgba(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number
): [number, number, number] | null {
  if (x < -0.5 || y < -0.5 || x > w - 0.5 || y > h - 0.5) return null;
  const cx = Math.max(0, Math.min(w - 1, x));
  const cy = Math.max(0, Math.min(h - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const top = rgba[i00 + c] * (1 - tx) + rgba[i10 + c] * tx;
    const bot = rgba[i01 + c] * (1 - tx) + rgba[i11 + c] * tx;
    out[c] = top * (1 - ty) + bot * ty;
  }
  return out;
}

function looksDegenerateOutput(data: Float32Array): boolean {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi - lo < 0.5;
}

function extractAlignedFaceCrop(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  landmarks: [number, number][]
): { nchw: Float32Array; transform: SimilarityTransform } {
  const transform = fitSimilarity(canonicalLandmarks(landmarks), FFHQ_TEMPLATE);
  const plane = FACE_SIZE * FACE_SIZE;
  const nchw = new Float32Array(3 * plane);

  for (let v = 0; v < FACE_SIZE; v++) {
    for (let u = 0; u < FACE_SIZE; u++) {
      const [sx, sy] = invertSimilarity(transform, u, v);
      const px = sampleRgba(srcRgba, srcW, srcH, sx, sy) ?? [135, 133, 132];
      const idx = v * FACE_SIZE + u;
      nchw[idx] = px[0] / 127.5 - 1;
      nchw[plane + idx] = px[1] / 127.5 - 1;
      nchw[2 * plane + idx] = px[2] / 127.5 - 1;
    }
  }
  return { nchw, transform };
}

function pasteRestoredFace(params: {
  targetRgba: Uint8ClampedArray;
  targetW: number;
  targetH: number;
  ratio: number;
  transform: SimilarityTransform;
  restoredNchw: Float32Array;
  strength: number;
  featherCropPx: number;
}) {
  const { targetRgba, targetW, targetH, ratio, transform, restoredNchw, strength, featherCropPx } = params;
  const plane = FACE_SIZE * FACE_SIZE;

  const restoredRgba = new Uint8ClampedArray(plane * 4);
  for (let i = 0; i < plane; i++) {
    restoredRgba[i * 4] = clampByte((restoredNchw[i] + 1) * 127.5);
    restoredRgba[i * 4 + 1] = clampByte((restoredNchw[plane + i] + 1) * 127.5);
    restoredRgba[i * 4 + 2] = clampByte((restoredNchw[2 * plane + i] + 1) * 127.5);
    restoredRgba[i * 4 + 3] = 255;
  }

  // Compute bounding box of the 512x512 crop in target coordinates
  const corners: [number, number][] = [
    invertSimilarity(transform, 0, 0),
    invertSimilarity(transform, FACE_SIZE, 0),
    invertSimilarity(transform, 0, FACE_SIZE),
    invertSimilarity(transform, FACE_SIZE, FACE_SIZE),
  ];

  let minX = targetW;
  let minY = targetH;
  let maxX = 0;
  let maxY = 0;
  for (const [cx, cy] of corners) {
    minX = Math.min(minX, cx * ratio);
    minY = Math.min(minY, cy * ratio);
    maxX = Math.max(maxX, cx * ratio);
    maxY = Math.max(maxY, cy * ratio);
  }

  const x0 = Math.max(0, Math.floor(minX) - 2);
  const y0 = Math.max(0, Math.floor(minY) - 2);
  const x1 = Math.min(targetW - 1, Math.ceil(maxX) + 2);
  const y1 = Math.min(targetH - 1, Math.ceil(maxY) + 2);

  const featherNorm = Math.max(1, featherCropPx) / MASK_SEMI[0];
  const innerLimit = Math.max(0, 1 - featherNorm);

  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const [u, v] = applySimilarity(transform, tx / ratio, ty / ratio);
      if (u < 0 || u >= FACE_SIZE - 1 || v < 0 || v >= FACE_SIZE - 1) continue;

      const dx = (u - MASK_CENTER[0]) / MASK_SEMI[0];
      const dy = (v - MASK_CENTER[1]) / MASK_SEMI[1];
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist >= 1) continue;

      const alpha =
        dist <= innerLimit
          ? strength
          : strength * (1 - (dist - innerLimit) / Math.max(0.001, featherNorm));
      if (alpha <= 0.002) continue;

      const sampled = sampleRgba(restoredRgba, FACE_SIZE, FACE_SIZE, u, v);
      if (!sampled) continue;

      const tIdx = (ty * targetW + tx) * 4;
      const inv = 1 - alpha;
      targetRgba[tIdx] = clampByte(targetRgba[tIdx] * inv + sampled[0] * alpha);
      targetRgba[tIdx + 1] = clampByte(targetRgba[tIdx + 1] * inv + sampled[1] * alpha);
      targetRgba[tIdx + 2] = clampByte(targetRgba[tIdx + 2] * inv + sampled[2] * alpha);
    }
  }
}

async function runGfpganFaces(params: {
  srcRgba: Uint8ClampedArray;
  srcW: number;
  srcH: number;
  targetRgba: Uint8ClampedArray;
  targetW: number;
  targetH: number;
  faces: DetectedFace[];
  origin: string;
  requestId: number;
  progressStart: number;
  progressEnd: number;
}): Promise<{ backend: AiExecutionBackend; fromCache: boolean }> {
  const { srcRgba, srcW, srcH, targetRgba, targetW, targetH, faces, origin, requestId, progressStart, progressEnd } = params;

  let { entry, ort, fromCache } = await getModelSession({
    modelId: 'gfpgan-v1.4',
    origin,
    requestId,
    progressStart,
    progressEnd: progressStart + (progressEnd - progressStart) * 0.65,
  });

  const ratio = targetW / srcW;
  const loopStart = progressStart + (progressEnd - progressStart) * 0.65;

  for (let i = 0; i < faces.length; i++) {
    throwIfCancelled(requestId);
    const { nchw, transform } = extractAlignedFaceCrop(srcRgba, srcW, srcH, faces[i].landmarks);
    const inputName = entry.session.inputNames[0] || 'input';
    const outputName = entry.session.outputNames[0] || 'output';
    let tensor = new ort.Tensor('float32', nchw, [1, 3, FACE_SIZE, FACE_SIZE]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let outputs: Record<string, any>;
    try {
      outputs = await entry.session.run({ [inputName]: tensor });
    } catch (err) {
      if (entry.provider === 'webgpu') {
        gpuBrokenModels.add('gfpgan-v1.4');
        entry.session.release?.();
        sessionCache.delete('gfpgan-v1.4:0:webgpu');
        const fallback = await getModelSession({
          modelId: 'gfpgan-v1.4',
          origin,
          requestId,
          forceWasm: true,
          progressStart: loopStart,
          progressEnd: loopStart,
        });
        entry = fallback.entry;
        ort = fallback.ort;
        tensor.dispose?.();
        tensor = new ort.Tensor('float32', nchw, [1, 3, FACE_SIZE, FACE_SIZE]);
        outputs = await entry.session.run({ [inputName]: tensor });
      } else {
        throw err;
      }
    }

    let outTensor = outputs[outputName];
    let outData = outTensor.data as Float32Array;

    // Catch known WebGPU half-precision flat-wash overflow on GFPGAN and fall back cleanly to WASM
    if (entry.provider === 'webgpu' && looksDegenerateOutput(outData)) {
      outTensor.dispose?.();
      gpuBrokenModels.add('gfpgan-v1.4');
      entry.session.release?.();
      sessionCache.delete('gfpgan-v1.4:0:webgpu');
      const fallback = await getModelSession({
        modelId: 'gfpgan-v1.4',
        origin,
        requestId,
        forceWasm: true,
        progressStart: loopStart,
        progressEnd: loopStart,
      });
      entry = fallback.entry;
      ort = fallback.ort;
      tensor.dispose?.();
      tensor = new ort.Tensor('float32', nchw, [1, 3, FACE_SIZE, FACE_SIZE]);
      outputs = await entry.session.run({ [inputName]: tensor });
      outTensor = outputs[outputName];
      outData = outTensor.data as Float32Array;
    }

    pasteRestoredFace({
      targetRgba,
      targetW,
      targetH,
      ratio,
      transform,
      restoredNchw: outData,
      strength: 0.85,
      featherCropPx: 26,
    });

    outTensor.dispose?.();
    tensor.dispose?.();
    await yieldTask();

    emitProgress(
      requestId,
      `Restoring face ${i + 1}/${faces.length} with GFPGAN v1.4 (${entry.provider.toUpperCase()})`,
      loopStart + ((i + 1) / faces.length) * (progressEnd - loopStart)
    );
  }

  return { backend: entry.provider, fromCache };
}

workerScope.onmessage = async (e: MessageEvent<WorkerIncoming>) => {
  const msg = e.data;
  if (msg.type === 'cancel') {
    cancelledRequests.add(msg.requestId);
    return;
  }

  const { requestId, origin, rgbaBuffer, width, height, tool, scale } = msg;
  const startedAt = performance.now();

  try {
    const rawRgba = new Uint8ClampedArray(rgbaBuffer);
    const hasGpu = await detectWebGpuAvailable();

    // Determine safe working bounds for zero-budget browser memory limits
    const requestedOutScale: 1 | 2 | 4 =
      tool === 'hd-upscale' ? scale : tool === 'old-photo-restore' ? 2 : 1;

    const maxInputEdge =
      requestedOutScale === 4
        ? hasGpu
          ? 960
          : 512
        : requestedOutScale === 2
          ? hasGpu
            ? 1440
            : 640
          : hasGpu
            ? 1920
            : 640;

    let workW = width;
    let workH = height;
    let workRgba: Uint8ClampedArray = rawRgba;
    let memoryNote: string | undefined;

    if (Math.max(workW, workH) > maxInputEdge) {
      const ratio = maxInputEdge / Math.max(workW, workH);
      workW = Math.max(1, Math.round(workW * ratio));
      workH = Math.max(1, Math.round(workH * ratio));
      workRgba = resizeRgbaBilinear(rawRgba, width, height, workW, workH);
      memoryNote = hasGpu
        ? `Scaled working input to ${workW}×${workH} px to stay safely within GPU memory limits.`
        : `Optimized working input to ${workW}×${workH} px for faster on-device WASM CPU processing (WebGPU unavailable in this browser).`;
    }

    if (workW * requestedOutScale * (workH * requestedOutScale) > MAX_OUTPUT_PIXELS) {
      const capScale = Math.sqrt(
        MAX_OUTPUT_PIXELS / (workW * requestedOutScale * workH * requestedOutScale)
      );
      workW = Math.max(1, Math.round(workW * capScale));
      workH = Math.max(1, Math.round(workH * capScale));
      workRgba = resizeRgbaBilinear(rawRgba, width, height, workW, workH);
      memoryNote = `Capped output below 16.7 MP (${workW * requestedOutScale}×${workH * requestedOutScale} px) to prevent mobile browser out-of-memory errors.`;
    }

    let finalRgba: Uint8ClampedArray = workRgba;
    let finalW = workW;
    let finalH = workH;
    let modelUsed = '';
    let usedBackend: AiExecutionBackend = hasGpu ? 'webgpu' : 'wasm';
    let fromCache = true;
    let facesRestored = 0;

    if (tool === 'face-restore') {
      emitProgress(requestId, 'Detecting faces on-device with YuNet...', 8);
      const faces = await detectFacesWithYuNet({
        rgba: workRgba,
        width: workW,
        height: workH,
        origin,
        requestId,
      });

      if (faces.length === 0) {
        throw new Error(
          'No faces were detected in this photo for GFPGAN face restoration. Try "AI Enhance" or "HD Upscale" instead.'
        );
      }

      // First run fast Real-ESRGAN background/context enhancement at 1x, then restore faces with GFPGAN v1.4
      const sr = await runTiledRealEsrgan({
        rgba: workRgba,
        width: workW,
        height: workH,
        modelId: 'realesr-general-x4v3-dn50',
        targetScale: 1,
        origin,
        requestId,
        progressStart: 22,
        progressEnd: 52,
      });

      finalRgba = sr.rgba;
      finalW = sr.width;
      finalH = sr.height;

      const gfp = await runGfpganFaces({
        srcRgba: workRgba,
        srcW: workW,
        srcH: workH,
        targetRgba: finalRgba,
        targetW: finalW,
        targetH: finalH,
        faces,
        origin,
        requestId,
        progressStart: 54,
        progressEnd: 98,
      });

      facesRestored = faces.length;
      modelUsed = `GFPGAN v1.4 + YuNet + Real-ESRGAN (${faces.length} face${faces.length > 1 ? 's' : ''})`;
      usedBackend = gfp.backend;
      fromCache = sr.fromCache && gfp.fromCache;
    } else if (tool === 'old-photo-restore') {
      emitProgress(requestId, 'Scanning photo for faces with YuNet...', 8);
      const faces = await detectFacesWithYuNet({
        rgba: workRgba,
        width: workW,
        height: workH,
        origin,
        requestId,
      });

      const sr = await runTiledRealEsrgan({
        rgba: workRgba,
        width: workW,
        height: workH,
        modelId: 'realesrgan-x4plus',
        targetScale: 2,
        origin,
        requestId,
        progressStart: 15,
        progressEnd: faces.length > 0 ? 64 : 96,
      });

      finalRgba = sr.rgba;
      finalW = sr.width;
      finalH = sr.height;
      usedBackend = sr.backend;
      fromCache = sr.fromCache;

      if (faces.length > 0) {
        const gfp = await runGfpganFaces({
          srcRgba: workRgba,
          srcW: workW,
          srcH: workH,
          targetRgba: finalRgba,
          targetW: finalW,
          targetH: finalH,
          faces,
          origin,
          requestId,
          progressStart: 65,
          progressEnd: 98,
        });
        facesRestored = faces.length;
        usedBackend = gfp.backend;
        fromCache = sr.fromCache && gfp.fromCache;
        modelUsed = `Real-ESRGAN x4plus + GFPGAN v1.4 (${faces.length} face${faces.length > 1 ? 's' : ''})`;
      } else {
        modelUsed = 'Real-ESRGAN x4plus (RRDBNet 2x Restoration)';
      }
    } else {
      // 'ai-enhance' | 'blur-removal' | 'hd-upscale'
      const modelId: AiModelId =
        tool === 'hd-upscale' ? 'realesr-general-x4v3' : 'realesr-general-x4v3-dn50';

      const sr = await runTiledRealEsrgan({
        rgba: workRgba,
        width: workW,
        height: workH,
        modelId,
        targetScale: requestedOutScale,
        origin,
        requestId,
        progressStart: 5,
        progressEnd: 98,
      });

      finalRgba = sr.rgba;
      finalW = sr.width;
      finalH = sr.height;
      usedBackend = sr.backend;
      fromCache = sr.fromCache;
      modelUsed =
        tool === 'hd-upscale'
          ? `Real-ESRGAN General x4v3 (${requestedOutScale}× Upscale)`
          : tool === 'blur-removal'
            ? 'Real-ESRGAN General x4v3 (Deblur & Detail Recovery)'
            : 'Real-ESRGAN General x4v3 (AI Enhance)';
    }

    throwIfCancelled(requestId);
    emitProgress(requestId, 'Finalizing restored image...', 100);

    const outCopy = finalRgba.buffer.slice(0);
    workerScope.postMessage(
      {
        type: 'done',
        requestId,
        rgbaBuffer: outCopy,
        width: finalW,
        height: finalH,
        modelUsed,
        backend: usedBackend,
        facesRestored,
        fromCache,
        processingMs: Math.round(performance.now() - startedAt),
        note: memoryNote,
      },
      [outCopy]
    );
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const friendlyMsg = /memory|allocation|oom|rangeerror/i.test(rawMsg)
      ? 'Insufficient browser memory to process this photo size with AI. Try a smaller photo or close other browser tabs.'
      : rawMsg;

    workerScope.postMessage({
      type: 'error',
      requestId,
      message: friendlyMsg,
    });
  } finally {
    cancelledRequests.delete(requestId);
  }
};

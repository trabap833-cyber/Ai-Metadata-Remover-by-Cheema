import { listCachedModelIds } from '../ai/modelCache';
import type {
  AiExecutionBackend,
  AiRestorationResult,
  AiToolId,
  CropTransform,
  ExportedPhotoResult,
  FilterId,
  LocalAiCapabilities,
  ManualAdjustments,
  OutputFormat,
  ProcessingProgress,
  SupportedMimeType,
  UploadedPhotoInfo,
} from '../types/photo';
import { DEFAULT_CROP_TRANSFORM, ZERO_ADJUSTMENTS } from '../types/photo';
import {
  analyzeImageMetadata,
  injectPreservedProvenance,
  type PreservedProvenance,
} from './metadataCleaner';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
const MAX_MOBILE_CANVAS_PIXELS = 4096 * 4096;
const PREVIEW_MAX_EDGE = 960;

export class AiClientError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function validateImageFile(
  file: File
): { valid: boolean; mimeType?: SupportedMimeType; error?: string } {
  const lowerName = file.name.toLowerCase();
  let mimeType: SupportedMimeType | undefined;

  if (
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg')
  ) {
    mimeType = 'image/jpeg';
  } else if (file.type === 'image/png' || lowerName.endsWith('.png')) {
    mimeType = 'image/png';
  } else if (file.type === 'image/webp' || lowerName.endsWith('.webp')) {
    mimeType = 'image/webp';
  }

  if (!mimeType) {
    return {
      valid: false,
      error: 'Unsupported format. Please select a JPG, JPEG, PNG, or WEBP photo.',
    };
  }

  if (file.size === 0) {
    return { valid: false, error: 'The selected file is empty.' };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: 'File is larger than 50 MB. Please choose a smaller photo for safe browser processing.',
    };
  }

  return { valid: true, mimeType };
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Could not decode this photo. The file may be corrupted.'));
    img.src = url;
  });
}

async function decodeBlobDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const dims = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dims;
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(url);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function inspectUploadedPhoto(
  file: File
): Promise<{ info: UploadedPhotoInfo; preserved: PreservedProvenance }> {
  const validation = validateImageFile(file);
  if (!validation.valid || !validation.mimeType) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const previewUrl = URL.createObjectURL(file);

  try {
    const { width, height } = await decodeBlobDimensions(file);
    if (width <= 0 || height <= 0) {
      throw new Error('Could not read valid image dimensions.');
    }

    const analysis = await analyzeImageMetadata(file);

    return {
      info: {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        name: file.name,
        mimeType: validation.mimeType,
        sizeBytes: file.size,
        width,
        height,
        previewUrl,
        metadata: analysis.summary,
      },
      preserved: analysis.preserved,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err instanceof Error ? err : new Error('Failed to read image file.');
  }
}

export interface PreviewWorkingAssets {
  previewImageData: ImageData;
  thumbImageData: ImageData;
  width: number;
  height: number;
}

export async function createPreviewWorkingAssets(
  sourceBlob: Blob,
  sourceWidth: number,
  sourceHeight: number
): Promise<PreviewWorkingAssets> {
  const scale = Math.min(1, PREVIEW_MAX_EDGE / Math.max(sourceWidth, sourceHeight));
  const pW = Math.max(1, Math.round(sourceWidth * scale));
  const pH = Math.max(1, Math.round(sourceHeight * scale));

  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = pW;
  previewCanvas.height = pH;
  const pCtx = previewCanvas.getContext('2d', { willReadFrequently: true });
  if (!pCtx) throw new Error('Canvas unavailable.');

  const thumbSize = 96;
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = thumbSize;
  thumbCanvas.height = thumbSize;
  const tCtx = thumbCanvas.getContext('2d', { willReadFrequently: true });
  if (!tCtx) throw new Error('Canvas unavailable.');

  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
    pCtx.drawImage(bitmap, 0, 0, pW, pH);
    const minSide = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - minSide) / 2;
    const sy = (bitmap.height - minSide) / 2;
    tCtx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, thumbSize, thumbSize);
    bitmap.close();
  } else {
    const tempUrl = URL.createObjectURL(sourceBlob);
    try {
      const img = await loadHtmlImage(tempUrl);
      pCtx.drawImage(img, 0, 0, pW, pH);
      const minSide = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - minSide) / 2;
      const sy = (img.naturalHeight - minSide) / 2;
      tCtx.drawImage(img, sx, sy, minSide, minSide, 0, 0, thumbSize, thumbSize);
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  const previewImageData = pCtx.getImageData(0, 0, pW, pH);
  const thumbImageData = tCtx.getImageData(0, 0, thumbSize, thumbSize);

  previewCanvas.width = 0;
  previewCanvas.height = 0;
  thumbCanvas.width = 0;
  thumbCanvas.height = 0;

  return { previewImageData, thumbImageData, width: pW, height: pH };
}

export async function detectLocalAiCapabilities(): Promise<LocalAiCapabilities> {
  let webgpuSupported = false;
  let webgpuAdapterName: string | null = null;

  try {
    const nav = navigator as Navigator & {
      gpu?: {
        requestAdapter: () => Promise<{
          info?: { description?: string; vendor?: string; architecture?: string };
        } | null>;
      };
    };
    if (nav && nav.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const desc =
          adapter.info?.description ||
          [adapter.info?.vendor, adapter.info?.architecture].filter(Boolean).join(' ').trim();
        webgpuAdapterName = desc || 'WebGPU Hardware GPU';
      }
    }
  } catch {
    webgpuSupported = false;
  }

  const cachedModels = await listCachedModelIds();
  return {
    webgpuSupported,
    webgpuAdapterName,
    preferredBackend: webgpuSupported ? 'webgpu' : 'wasm',
    indexedDbAvailable: typeof indexedDB !== 'undefined',
    cachedModels,
  };
}

async function decodeBlobToRgba(
  sourceBlob: Blob
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const dims = await decodeBlobDimensions(sourceBlob);
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Browser 2D canvas unavailable.');

  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
    ctx.drawImage(bitmap, 0, 0, dims.width, dims.height);
    bitmap.close();
  } else {
    const tempUrl = URL.createObjectURL(sourceBlob);
    try {
      const img = await loadHtmlImage(tempUrl);
      ctx.drawImage(img, 0, 0, dims.width, dims.height);
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  const imgData = ctx.getImageData(0, 0, dims.width, dims.height);
  canvas.width = 0;
  canvas.height = 0;
  return { rgba: imgData.data, width: dims.width, height: dims.height };
}

async function encodeRgbaToPngBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser 2D canvas unavailable.');
  const safeBytes = new Uint8ClampedArray(rgba.length);
  safeBytes.set(rgba);
  ctx.putImageData(new ImageData(safeBytes, width, height), 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) reject(new Error('Failed to encode AI restored image.'));
        else resolve(b);
      },
      'image/png'
    );
  });

  canvas.width = 0;
  canvas.height = 0;
  return blob;
}

let persistentAiWorker: Worker | null = null;
let aiRequestCounter = 0;

function getOnnxAiWorker(): Worker {
  if (!persistentAiWorker) {
    persistentAiWorker = new Worker(
      new URL('../workers/onnxAi.worker.ts', import.meta.url),
      { type: 'module' }
    );
  }
  return persistentAiWorker;
}

export function cancelLocalOnnxRestoration() {
  if (persistentAiWorker && aiRequestCounter > 0) {
    persistentAiWorker.postMessage({ type: 'cancel', requestId: aiRequestCounter });
  }
}

export async function runLocalOnnxRestoration(params: {
  sourceBlob: Blob;
  tool: AiToolId;
  scale?: 2 | 4;
  onProgress: (p: ProcessingProgress) => void;
}): Promise<AiRestorationResult> {
  const { sourceBlob, tool, scale = 2, onProgress } = params;

  onProgress({ stage: 'Decoding photo pixels for local AI...', percent: 3 });
  const { rgba, width, height } = await decodeBlobToRgba(sourceBlob);

  const worker = getOnnxAiWorker();
  const requestId = ++aiRequestCounter;

  const result = await new Promise<{
    rgbaBuffer: ArrayBuffer;
    width: number;
    height: number;
    modelUsed: string;
    backend: AiExecutionBackend;
    facesRestored: number;
    fromCache: boolean;
    processingMs: number;
    note?: string;
  }>((resolve, reject) => {
    const onMessage = (
      e: MessageEvent<{
        type: string;
        requestId?: number;
        stage?: string;
        percent?: number;
        detail?: string;
        rgbaBuffer?: ArrayBuffer;
        width?: number;
        height?: number;
        modelUsed?: string;
        backend?: AiExecutionBackend;
        facesRestored?: number;
        fromCache?: boolean;
        processingMs?: number;
        note?: string;
        message?: string;
      }>
    ) => {
      if (e.data.requestId !== requestId) return;

      if (e.data.type === 'progress' && e.data.stage && typeof e.data.percent === 'number') {
        onProgress({
          stage: e.data.stage,
          percent: e.data.percent,
          detail: e.data.detail,
        });
      } else if (e.data.type === 'done' && e.data.rgbaBuffer && e.data.width && e.data.height) {
        cleanup();
        resolve({
          rgbaBuffer: e.data.rgbaBuffer,
          width: e.data.width,
          height: e.data.height,
          modelUsed: e.data.modelUsed || 'ONNX Neural Restoration',
          backend: e.data.backend || 'wasm',
          facesRestored: e.data.facesRestored || 0,
          fromCache: Boolean(e.data.fromCache),
          processingMs: e.data.processingMs || 0,
          note: e.data.note,
        });
      } else if (e.data.type === 'error') {
        cleanup();
        reject(
          new AiClientError(
            'ONNX_INFERENCE_FAILED',
            e.data.message || 'Local AI inference failed.'
          )
        );
      }
    };

    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(
        new AiClientError(
          'AI_WORKER_ERROR',
          err.message || 'Local ONNX Web Worker crashed or ran out of memory.'
        )
      );
    };

    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    const transferable = rgba.buffer.slice(0);
    worker.postMessage(
      {
        type: 'run',
        requestId,
        origin: window.location.origin,
        rgbaBuffer: transferable,
        width,
        height,
        tool,
        scale,
      },
      [transferable]
    );
  });

  onProgress({ stage: 'Encoding lossless AI result...', percent: 99 });
  const outBlob = await encodeRgbaToPngBlob(
    new Uint8ClampedArray(result.rgbaBuffer),
    result.width,
    result.height
  );
  const outUrl = URL.createObjectURL(outBlob);

  return {
    tool,
    blob: outBlob,
    url: outUrl,
    width: result.width,
    height: result.height,
    modelUsed: result.modelUsed,
    backend: result.backend,
    facesRestored: result.facesRestored,
    fromCache: result.fromCache,
    processingMs: result.processingMs,
    note: result.note,
  };
}

/**
 * Persistent preview worker for instant live preview while dragging sliders
 */
let persistentPreviewWorker: Worker | null = null;
let previewRequestCounter = 0;

function getPreviewWorker(): Worker {
  if (!persistentPreviewWorker) {
    persistentPreviewWorker = new Worker(
      new URL('../workers/imageEnhancer.worker.ts', import.meta.url),
      { type: 'module' }
    );
  }
  return persistentPreviewWorker;
}

export function terminatePreviewWorker() {
  if (persistentPreviewWorker) {
    persistentPreviewWorker.terminate();
    persistentPreviewWorker = null;
  }
  if (persistentAiWorker) {
    persistentAiWorker.terminate();
    persistentAiWorker = null;
  }
}

async function processImageDataInWorker(params: {
  worker: Worker;
  requestId: number;
  imageData: ImageData;
  adjustments: ManualAdjustments;
  filter: FilterId;
  filterIntensity: number;
  reportProgress: boolean;
  onProgress?: (p: ProcessingProgress) => void;
}): Promise<ImageData> {
  const {
    worker,
    requestId,
    imageData,
    adjustments,
    filter,
    filterIntensity,
    reportProgress,
    onProgress,
  } = params;

  const outBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const onMessage = (
      e: MessageEvent<{
        type: string;
        requestId?: number;
        stage?: string;
        percent?: number;
        buffer?: ArrayBuffer;
      }>
    ) => {
      if (e.data.type === 'progress' && onProgress && e.data.stage && typeof e.data.percent === 'number') {
        onProgress({ stage: e.data.stage, percent: e.data.percent });
      } else if (e.data.type === 'done' && e.data.requestId === requestId && e.data.buffer) {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        resolve(e.data.buffer);
      }
    };
    const onError = (err: ErrorEvent) => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      reject(new Error(err.message || 'Image processing worker error'));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    const copy = imageData.data.buffer.slice(0);
    worker.postMessage(
      {
        requestId,
        buffer: copy,
        width: imageData.width,
        height: imageData.height,
        adjustments,
        filter,
        filterIntensity,
        reportProgress,
      },
      [copy]
    );
  });

  return new ImageData(new Uint8ClampedArray(outBuffer), imageData.width, imageData.height);
}

/**
 * Applies rotate (0/90/180/270), flipH/flipV, straighten (-45..45 with auto corner zoom),
 * and normalized cropRect to any canvas source.
 */
export function applyTransformAndCropCanvas(
  sourceCanvas: HTMLCanvasElement,
  crop: CropTransform,
  applyCropRect: boolean
): HTMLCanvasElement {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  const swapDims = crop.rotateDeg === 90 || crop.rotateDeg === 270;
  const rotW = swapDims ? srcH : srcW;
  const rotH = swapDims ? srcW : srcH;

  // Step 1: Rotate + Flip + Straighten into full oriented canvas
  const orientedCanvas = document.createElement('canvas');
  orientedCanvas.width = rotW;
  orientedCanvas.height = rotH;
  const oCtx = orientedCanvas.getContext('2d');
  if (!oCtx) return sourceCanvas;

  oCtx.save();
  oCtx.translate(rotW / 2, rotH / 2);

  if (crop.flipH || crop.flipV) {
    oCtx.scale(crop.flipH ? -1 : 1, crop.flipV ? -1 : 1);
  }

  const totalAngleRad = ((crop.rotateDeg + crop.straightenDeg) * Math.PI) / 180;
  oCtx.rotate(totalAngleRad);

  // Auto zoom when straightening so rotated corners never expose empty borders
  if (Math.abs(crop.straightenDeg) > 0.05) {
    const absRad = (Math.abs(crop.straightenDeg) * Math.PI) / 180;
    const aspect = rotW / Math.max(1, rotH);
    const zoom = Math.cos(absRad) + Math.sin(absRad) * Math.max(aspect, 1 / aspect);
    oCtx.scale(zoom, zoom);
  }

  oCtx.drawImage(sourceCanvas, -srcW / 2, -srcH / 2, srcW, srcH);
  oCtx.restore();

  if (!applyCropRect) {
    return orientedCanvas;
  }

  // Step 2: Apply normalized crop rectangle
  const cx = Math.max(0, Math.min(0.95, crop.cropRect.x));
  const cy = Math.max(0, Math.min(0.95, crop.cropRect.y));
  const cw = Math.max(0.05, Math.min(1 - cx, crop.cropRect.width));
  const ch = Math.max(0.05, Math.min(1 - cy, crop.cropRect.height));

  if (cx === 0 && cy === 0 && cw === 1 && ch === 1) {
    return orientedCanvas;
  }

  const sx = Math.round(cx * rotW);
  const sy = Math.round(cy * rotH);
  const sw = Math.max(1, Math.round(cw * rotW));
  const sh = Math.max(1, Math.round(ch * rotH));

  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = sw;
  croppedCanvas.height = sh;
  const cCtx = croppedCanvas.getContext('2d');
  if (!cCtx) return orientedCanvas;

  cCtx.drawImage(orientedCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  orientedCanvas.width = 0;
  orientedCanvas.height = 0;
  return croppedCanvas;
}

export async function renderLivePreviewDataUrl(params: {
  previewImageData: ImageData;
  adjustments: ManualAdjustments;
  filter: FilterId;
  filterIntensity: number;
  crop: CropTransform;
  applyCropRect?: boolean;
}): Promise<{ url: string; width: number; height: number }> {
  const {
    previewImageData,
    adjustments,
    filter,
    filterIntensity,
    crop,
    applyCropRect = true,
  } = params;

  const worker = getPreviewWorker();
  const reqId = ++previewRequestCounter;

  const isAdjusted =
    filter !== 'none' ||
    Object.keys(ZERO_ADJUSTMENTS).some(
      (k) => adjustments[k as keyof ManualAdjustments] !== 0
    );

  const processedData = isAdjusted
    ? await processImageDataInWorker({
        worker,
        requestId: reqId,
        imageData: previewImageData,
        adjustments,
        filter,
        filterIntensity,
        reportProgress: false,
      })
    : previewImageData;

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = processedData.width;
  baseCanvas.height = processedData.height;
  const bCtx = baseCanvas.getContext('2d');
  if (!bCtx) return { url: '', width: processedData.width, height: processedData.height };
  bCtx.putImageData(processedData, 0, 0);

  const finalCanvas = applyTransformAndCropCanvas(baseCanvas, crop, applyCropRect);
  const outW = finalCanvas.width;
  const outH = finalCanvas.height;
  const url = finalCanvas.toDataURL('image/jpeg', 0.92);

  baseCanvas.width = 0;
  baseCanvas.height = 0;
  finalCanvas.width = 0;
  finalCanvas.height = 0;

  return { url, width: outW, height: outH };
}

export async function generateFilterThumbnails(params: {
  thumbImageData: ImageData;
  filterIds: FilterId[];
}): Promise<Record<FilterId, string>> {
  const { thumbImageData, filterIds } = params;
  const out: Partial<Record<FilterId, string>> = {};

  for (const filter of filterIds) {
    const res = await renderLivePreviewDataUrl({
      previewImageData: thumbImageData,
      adjustments: ZERO_ADJUSTMENTS,
      filter,
      filterIntensity: filter === 'none' ? 0 : 100,
      crop: DEFAULT_CROP_TRANSFORM,
      applyCropRect: false,
    });
    out[filter] = res.url;
  }

  return out as Record<FilterId, string>;
}

function buildOutputFilename(
  originalName: string,
  format: OutputFormat,
  usedAi: boolean,
  isEdited: boolean
): string {
  const base =
    originalName
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'photo';

  const suffix = usedAi && isEdited
    ? 'ai-restored-edited'
    : usedAi
      ? 'ai-restored'
      : isEdited
        ? 'edited-cleaned'
        : 'cleaned';
  const ext = format === 'image/png' ? 'png' : 'jpg';
  return `${base}-${suffix}.${ext}`;
}

export async function exportFinalHdPhoto(params: {
  sourceBlob: Blob;
  originalName: string;
  originalMimeType: SupportedMimeType;
  originalMetadata: UploadedPhotoInfo['metadata'];
  preserved: PreservedProvenance;
  adjustments: ManualAdjustments;
  filter: FilterId;
  filterIntensity: number;
  crop: CropTransform;
  outputFormat: OutputFormat;
  stripPersonalMetadata: boolean;
  preserveProvenance: boolean;
  usedAi: boolean;
  onProgress: (p: ProcessingProgress) => void;
}): Promise<ExportedPhotoResult> {
  const {
    sourceBlob,
    originalName,
    originalMimeType,
    originalMetadata,
    preserved,
    adjustments,
    filter,
    filterIntensity,
    crop,
    outputFormat,
    stripPersonalMetadata,
    preserveProvenance,
    usedAi,
    onProgress,
  } = params;

  const start = performance.now();
  onProgress({ stage: 'Decoding full-resolution source', percent: 12 });

  const dims = await decodeBlobDimensions(sourceBlob);
  let targetW = dims.width;
  let targetH = dims.height;
  let wasResizedForMemory = false;

  const totalPixels = targetW * targetH;
  if (totalPixels > MAX_MOBILE_CANVAS_PIXELS) {
    const scale = Math.sqrt(MAX_MOBILE_CANVAS_PIXELS / totalPixels);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
    wasResizedForMemory = true;
  }

  const isAdjusted =
    filter !== 'none' ||
    Object.keys(ZERO_ADJUSTMENTS).some(
      (k) => adjustments[k as keyof ManualAdjustments] !== 0
    );

  const isCroppedOrTransformed =
    crop.rotateDeg !== 0 ||
    crop.flipH ||
    crop.flipV ||
    Math.abs(crop.straightenDeg) > 0.05 ||
    crop.cropRect.x !== 0 ||
    crop.cropRect.y !== 0 ||
    crop.cropRect.width !== 1 ||
    crop.cropRect.height !== 1;

  // If user chose zero edits, zero crop, wants to keep metadata, and format matches original:
  if (
    !usedAi &&
    !isAdjusted &&
    !isCroppedOrTransformed &&
    !stripPersonalMetadata &&
    originalMimeType === outputFormat
  ) {
    const outputUrl = URL.createObjectURL(sourceBlob);
    onProgress({ stage: 'Complete', percent: 100 });
    return {
      id: `export-${Date.now()}`,
      outputUrl,
      outputBlob: sourceBlob,
      outputFormat,
      outputFilename: buildOutputFilename(originalName, outputFormat, false, false),
      outputSizeBytes: sourceBlob.size,
      width: dims.width,
      height: dims.height,
      processingTimeMs: Math.round(performance.now() - start),
      wasResizedForMemory: false,
      metadataAfterClean: originalMetadata,
    };
  }

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = targetW;
  baseCanvas.height = targetH;
  const ctx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Browser canvas unavailable.');

  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();
  } else {
    const tempUrl = URL.createObjectURL(sourceBlob);
    try {
      const img = await loadHtmlImage(tempUrl);
      ctx.drawImage(img, 0, 0, targetW, targetH);
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  if (isAdjusted) {
    onProgress({ stage: 'Applying live adjustments & filters at full resolution', percent: 35 });
    const rawImageData = ctx.getImageData(0, 0, targetW, targetH);
    const exportWorker = new Worker(
      new URL('../workers/imageEnhancer.worker.ts', import.meta.url),
      { type: 'module' }
    );
    try {
      const processed = await processImageDataInWorker({
        worker: exportWorker,
        requestId: 1,
        imageData: rawImageData,
        adjustments,
        filter,
        filterIntensity,
        reportProgress: true,
        onProgress,
      });
      ctx.putImageData(processed, 0, 0);
    } finally {
      exportWorker.terminate();
    }
  }

  onProgress({ stage: 'Applying crop & removing personal EXIF/GPS metadata', percent: 90 });

  const finalCanvas = applyTransformAndCropCanvas(baseCanvas, crop, true);
  const outW = finalCanvas.width;
  const outH = finalCanvas.height;

  const quality = outputFormat === 'image/jpeg' ? 0.96 : undefined;
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob(
      (b) => {
        if (!b) reject(new Error('Failed to encode high-resolution export image.'));
        else resolve(b);
      },
      outputFormat,
      quality
    );
  });

  baseCanvas.width = 0;
  baseCanvas.height = 0;
  finalCanvas.width = 0;
  finalCanvas.height = 0;

  const finalBlob = preserveProvenance
    ? await injectPreservedProvenance(rawBlob, preserved)
    : rawBlob;

  const outputUrl = URL.createObjectURL(finalBlob);
  onProgress({ stage: 'Export ready', percent: 100 });

  return {
    id: `export-${Date.now()}`,
    outputUrl,
    outputBlob: finalBlob,
    outputFormat,
    outputFilename: buildOutputFilename(originalName, outputFormat, usedAi, isAdjusted || isCroppedOrTransformed),
    outputSizeBytes: finalBlob.size,
    width: outW,
    height: outH,
    processingTimeMs: Math.round(performance.now() - start),
    wasResizedForMemory,
    metadataAfterClean: {
      ...originalMetadata,
      hasExif: false,
      hasGps: false,
      hasCameraInfo: false,
      hasDeviceOrSoftwareInfo: false,
      hasIptcOrComments: false,
      cameraMakeModel: null,
      softwareTag: null,
      dateTaken: null,
      gpsSummary: null,
    },
  };
}

import type {
  AutoAnalysisMetrics,
  EditPipelineConfig,
  FilterId,
  OutputFormat,
  ProcessedPhotoResult,
  ProcessingProgress,
  SupportedMimeType,
  UploadedPhotoInfo,
} from '../types/photo';
import {
  analyzeImageMetadata,
  injectPreservedProvenance,
  type PreservedProvenance,
} from './metadataCleaner';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap
const MAX_MOBILE_CANVAS_PIXELS = 4096 * 4096; // 16.7 MP safe upper bound for browser canvases
const PREVIEW_MAX_EDGE = 960;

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

export async function inspectUploadedPhoto(
  file: File
): Promise<{ info: UploadedPhotoInfo; preserved: PreservedProvenance }> {
  const validation = validateImageFile(file);
  if (!validation.valid || !validation.mimeType) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const previewUrl = URL.createObjectURL(file);

  try {
    let width = 0;
    let height = 0;

    if ('createImageBitmap' in window) {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      width = bitmap.width;
      height = bitmap.height;
      bitmap.close();
    } else {
      const img = await loadHtmlImage(previewUrl);
      width = img.naturalWidth;
      height = img.naturalHeight;
    }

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
}

export async function createPreviewWorkingAssets(
  photo: UploadedPhotoInfo
): Promise<PreviewWorkingAssets> {
  const scale = Math.min(1, PREVIEW_MAX_EDGE / Math.max(photo.width, photo.height));
  const pW = Math.max(1, Math.round(photo.width * scale));
  const pH = Math.max(1, Math.round(photo.height * scale));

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
    const bitmap = await createImageBitmap(photo.file, { imageOrientation: 'from-image' });
    pCtx.drawImage(bitmap, 0, 0, pW, pH);
    // Center-crop square thumbnail
    const minSide = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - minSide) / 2;
    const sy = (bitmap.height - minSide) / 2;
    tCtx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, thumbSize, thumbSize);
    bitmap.close();
  } else {
    const img = await loadHtmlImage(photo.previewUrl);
    pCtx.drawImage(img, 0, 0, pW, pH);
    const minSide = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - minSide) / 2;
    const sy = (img.naturalHeight - minSide) / 2;
    tCtx.drawImage(img, sx, sy, minSide, minSide, 0, 0, thumbSize, thumbSize);
  }

  const previewImageData = pCtx.getImageData(0, 0, pW, pH);
  const thumbImageData = tCtx.getImageData(0, 0, thumbSize, thumbSize);

  previewCanvas.width = 0;
  previewCanvas.height = 0;
  thumbCanvas.width = 0;
  thumbCanvas.height = 0;

  return { previewImageData, thumbImageData };
}

function buildOutputFilename(
  originalName: string,
  format: OutputFormat,
  config: EditPipelineConfig
): string {
  const base =
    originalName
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'photo';

  let suffix = 'edited';
  if (config.mode === 'clean-only') suffix = 'cleaned';
  else if (config.mode === 'auto') suffix = 'auto-enhanced';
  const ext = format === 'image/png' ? 'png' : 'jpg';
  return `${base}-${suffix}.${ext}`;
}

export async function processPhotoFullResolution(params: {
  photo: UploadedPhotoInfo;
  preserved: PreservedProvenance;
  config: EditPipelineConfig;
  outputFormat: OutputFormat;
  analyzeMode: 'analyze-and-process' | 'process-only';
  autoWb?: { r: number; g: number; b: number };
  onProgress: (progress: ProcessingProgress) => void;
}): Promise<ProcessedPhotoResult> {
  const { photo, preserved, config, outputFormat, analyzeMode, autoWb, onProgress } = params;
  const startTime = performance.now();

  onProgress({ stage: 'Decoding photo at full quality', percent: 10 });

  let targetWidth = photo.width;
  let targetHeight = photo.height;
  let wasResizedForMemory = false;

  const totalPixels = targetWidth * targetHeight;
  if (totalPixels > MAX_MOBILE_CANVAS_PIXELS) {
    const scale = Math.sqrt(MAX_MOBILE_CANVAS_PIXELS / totalPixels);
    targetWidth = Math.max(1, Math.round(targetWidth * scale));
    targetHeight = Math.max(1, Math.round(targetHeight * scale));
    wasResizedForMemory = true;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Browser canvas context is unavailable on this device.');
  }

  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(photo.file, { imageOrientation: 'from-image' });
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();
  } else {
    const img = await loadHtmlImage(photo.previewUrl);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
  }

  onProgress({
    stage: config.stripPersonalMetadata
      ? 'Removing EXIF, GPS & camera metadata'
      : 'Preparing image pixels',
    percent: 16,
  });

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);

  const workerResult = await new Promise<{
    buffer: ArrayBuffer;
    analysis: AutoAnalysisMetrics | null;
    effectiveConfig: EditPipelineConfig;
  }>((resolve, reject) => {
    const worker = new Worker(
      new URL('../workers/imageEnhancer.worker.ts', import.meta.url),
      { type: 'module' }
    );

    worker.onmessage = (
      e: MessageEvent<{
        type: string;
        stage?: string;
        percent?: number;
        buffer?: ArrayBuffer;
        analysis?: AutoAnalysisMetrics | null;
        effectiveConfig?: EditPipelineConfig;
      }>
    ) => {
      if (e.data.type === 'progress' && e.data.stage && typeof e.data.percent === 'number') {
        onProgress({ stage: e.data.stage, percent: e.data.percent });
      } else if (e.data.type === 'done' && e.data.buffer && e.data.effectiveConfig) {
        worker.terminate();
        resolve({
          buffer: e.data.buffer,
          analysis: e.data.analysis ?? null,
          effectiveConfig: e.data.effectiveConfig,
        });
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Image processing worker failed.'));
    };

    const bufferCopy = imageData.data.buffer.slice(0);
    worker.postMessage(
      {
        mode: analyzeMode,
        buffer: bufferCopy,
        width: targetWidth,
        height: targetHeight,
        config,
        autoWb,
        reportProgress: true,
      },
      [bufferCopy]
    );
  });

  const processedImageData = new ImageData(
    new Uint8ClampedArray(workerResult.buffer),
    targetWidth,
    targetHeight
  );
  ctx.putImageData(processedImageData, 0, 0);

  onProgress({ stage: 'Encoding high-quality output', percent: 96 });

  const quality = outputFormat === 'image/jpeg' ? 0.96 : undefined;
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) reject(new Error('Failed to encode output image.'));
        else resolve(b);
      },
      outputFormat,
      quality
    );
  });

  canvas.width = 0;
  canvas.height = 0;

  const finalBlob = config.preserveProvenance
    ? await injectPreservedProvenance(rawBlob, preserved)
    : rawBlob;

  const outputUrl = URL.createObjectURL(finalBlob);
  const processingTimeMs = Math.round(performance.now() - startTime);

  onProgress({ stage: 'Complete', percent: 100 });

  return {
    id: `${photo.id}-${Date.now()}`,
    outputUrl,
    outputBlob: finalBlob,
    outputFormat,
    outputFilename: buildOutputFilename(photo.name, outputFormat, workerResult.effectiveConfig),
    outputSizeBytes: finalBlob.size,
    width: targetWidth,
    height: targetHeight,
    processingTimeMs,
    wasResizedForMemory,
    metadataAfterClean: {
      ...photo.metadata,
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
    configUsed: workerResult.effectiveConfig,
    autoMetrics: workerResult.analysis,
  };
}

/**
 * Persistent preview worker for instant live preview while dragging manual sliders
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
}

export async function renderLivePreviewDataUrl(params: {
  previewImageData: ImageData;
  config: EditPipelineConfig;
  autoWb?: { r: number; g: number; b: number };
}): Promise<string> {
  const { previewImageData, config, autoWb } = params;
  const worker = getPreviewWorker();
  const reqId = ++previewRequestCounter;

  const outBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const onMessage = (
      e: MessageEvent<{ type: string; requestId?: number; buffer?: ArrayBuffer }>
    ) => {
      if (e.data.type === 'done' && e.data.requestId === reqId && e.data.buffer) {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        resolve(e.data.buffer);
      }
    };
    const onError = (err: ErrorEvent) => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      reject(new Error(err.message || 'Preview worker error'));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    const copy = previewImageData.data.buffer.slice(0);
    worker.postMessage(
      {
        requestId: reqId,
        mode: 'process-only',
        buffer: copy,
        width: previewImageData.width,
        height: previewImageData.height,
        config,
        autoWb,
        reportProgress: false,
      },
      [copy]
    );
  });

  const canvas = document.createElement('canvas');
  canvas.width = previewImageData.width;
  canvas.height = previewImageData.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(outBuffer), previewImageData.width, previewImageData.height),
    0,
    0
  );
  const url = canvas.toDataURL('image/jpeg', 0.9);
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

export async function generateFilterThumbnails(params: {
  thumbImageData: ImageData;
  baseConfig: EditPipelineConfig;
  autoWb?: { r: number; g: number; b: number };
  filterIds: FilterId[];
}): Promise<Record<FilterId, string>> {
  const { thumbImageData, baseConfig, autoWb, filterIds } = params;
  const out: Partial<Record<FilterId, string>> = {};

  for (const filter of filterIds) {
    const url = await renderLivePreviewDataUrl({
      previewImageData: thumbImageData,
      config: {
        ...baseConfig,
        filter,
        filterIntensity: filter === 'none' ? 0 : 100,
      },
      autoWb,
    });
    out[filter] = url;
  }

  return out as Record<FilterId, string>;
}

import type {
  EnhancementOptions,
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

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function validateImageFile(file: File): { valid: boolean; mimeType?: SupportedMimeType; error?: string } {
  const lowerName = file.name.toLowerCase();
  let mimeType: SupportedMimeType | undefined;

  if (file.type === 'image/jpeg' || file.type === 'image/jpg' || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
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

export async function inspectUploadedPhoto(
  file: File
): Promise<{ info: UploadedPhotoInfo; preserved: PreservedProvenance }> {
  const validation = validateImageFile(file);
  if (!validation.valid || !validation.mimeType) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const previewUrl = URL.createObjectURL(file);

  try {
    // Decode dimensions reliably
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

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this photo. The file may be corrupted.'));
    img.src = url;
  });
}

function buildCleanFilename(originalName: string, format: OutputFormat, isCleanOnly: boolean): string {
  const base = originalName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'photo';
  const suffix = isCleanOnly ? 'cleaned' : 'cleaned-enhanced';
  const ext = format === 'image/png' ? 'png' : 'jpg';
  return `${base}-${suffix}.${ext}`;
}

export async function processPhotoInBrowser(params: {
  photo: UploadedPhotoInfo;
  preserved: PreservedProvenance;
  options: EnhancementOptions;
  outputFormat: OutputFormat;
  onProgress: (progress: ProcessingProgress) => void;
}): Promise<ProcessedPhotoResult> {
  const { photo, preserved, options, outputFormat, onProgress } = params;
  const startTime = performance.now();

  onProgress({ stage: 'Decoding original pixels safely', percent: 10 });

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

  // Draw decoded image (automatically applies EXIF orientation and strips container metadata)
  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(photo.file, { imageOrientation: 'from-image' });
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();
  } else {
    const img = await loadHtmlImage(photo.previewUrl);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
  }

  onProgress({ stage: 'Stripping personal EXIF, GPS & device tags', percent: 18 });

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);

  // Process pixels inside dedicated Web Worker
  const enhancedBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/imageEnhancer.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (e: MessageEvent<{ type: string; stage?: string; percent?: number; buffer?: ArrayBuffer }>) => {
      if (e.data.type === 'progress' && e.data.stage && typeof e.data.percent === 'number') {
        onProgress({ stage: e.data.stage, percent: e.data.percent });
      } else if (e.data.type === 'done' && e.data.buffer) {
        worker.terminate();
        resolve(e.data.buffer);
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Image processing worker failed.'));
    };

    const bufferCopy = imageData.data.buffer.slice(0);
    worker.postMessage(
      {
        buffer: bufferCopy,
        width: targetWidth,
        height: targetHeight,
        options,
      },
      [bufferCopy]
    );
  });

  const processedImageData = new ImageData(new Uint8ClampedArray(enhancedBuffer), targetWidth, targetHeight);
  ctx.putImageData(processedImageData, 0, 0);

  onProgress({ stage: 'Generating clean high-quality image', percent: 94 });

  const quality = outputFormat === 'image/jpeg' ? 0.94 : undefined;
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

  // Immediately release canvas memory
  canvas.width = 0;
  canvas.height = 0;

  // Re-attach preserved C2PA Content Credentials / AI disclosure provenance if present
  const finalBlob = await injectPreservedProvenance(rawBlob, preserved);
  const outputUrl = URL.createObjectURL(finalBlob);
  const processingTimeMs = Math.round(performance.now() - startTime);

  onProgress({ stage: 'Complete', percent: 100 });

  return {
    id: `${photo.id}-${Date.now()}`,
    outputUrl,
    outputBlob: finalBlob,
    outputFormat,
    outputFilename: buildCleanFilename(photo.name, outputFormat, options.preset === 'clean-only'),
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
    optionsUsed: { ...options },
  };
}

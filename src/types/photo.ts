export type SupportedMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export type OutputFormat = 'image/jpeg' | 'image/png';

export type ToolCategory =
  | 'ai'
  | 'light'
  | 'color'
  | 'details'
  | 'portrait'
  | 'filters'
  | 'crop'
  | 'export';

export type AiToolId =
  | 'ai-enhance'
  | 'face-restore'
  | 'hd-upscale'
  | 'blur-removal'
  | 'old-photo-restore';

export type AiExecutionBackend = 'webgpu' | 'wasm';

export type AiModelId =
  | 'realesr-general-x4v3'
  | 'realesr-general-x4v3-dn50'
  | 'realesrgan-x4plus'
  | 'yunet-face-detector'
  | 'gfpgan-v1.4';

export type FilterId =
  | 'none'
  | 'natural'
  | 'vivid'
  | 'cinematic'
  | 'warm'
  | 'cool'
  | 'dramatic'
  | 'vintage'
  | 'bw';

export type AspectRatioPreset =
  | 'free'
  | 'original'
  | '1:1'
  | '4:5'
  | '4:3'
  | '16:9'
  | '9:16';

export interface CropRect {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

export interface CropTransform {
  aspectRatio: AspectRatioPreset;
  cropRect: CropRect;
  rotateDeg: 0 | 90 | 180 | 270;
  straightenDeg: number; // -45..45
  flipH: boolean;
  flipV: boolean;
}

export const DEFAULT_CROP_TRANSFORM: CropTransform = {
  aspectRatio: 'original',
  cropRect: { x: 0, y: 0, width: 1, height: 1 },
  rotateDeg: 0,
  straightenDeg: 0,
  flipH: false,
  flipV: false,
};

export interface ManualAdjustments {
  // Light
  exposure: number; // -100..100
  brightness: number; // -100..100
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  blackPoint: number; // -100..100
  // Color
  saturation: number; // -100..100
  vibrance: number; // -100..100
  temperature: number; // -100..100
  tint: number; // -100..100
  // Details
  sharpness: number; // 0..100
  clarity: number; // -100..100
  definition: number; // 0..100
  noiseReduction: number; // 0..100
  // Portrait
  skinEnhancement: number; // 0..100
  faceDetailRecovery: number; // 0..100
  portraitLighting: number; // -100..100
}

export const ZERO_ADJUSTMENTS: ManualAdjustments = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  blackPoint: 0,
  saturation: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  sharpness: 0,
  clarity: 0,
  definition: 0,
  noiseReduction: 0,
  skinEnhancement: 0,
  faceDetailRecovery: 0,
  portraitLighting: 0,
};

export interface EditorSnapshot {
  baseSource: 'original' | 'ai';
  adjustments: ManualAdjustments;
  filter: FilterId;
  filterIntensity: number; // 0..100
  crop: CropTransform;
}

export type ComparisonTarget =
  | 'original-vs-edited'
  | 'original-vs-ai'
  | 'ai-vs-edited';

export interface LocalAiCapabilities {
  webgpuSupported: boolean;
  webgpuAdapterName: string | null;
  preferredBackend: AiExecutionBackend;
  indexedDbAvailable: boolean;
  cachedModels: AiModelId[];
}

export interface AiRestorationResult {
  tool: AiToolId;
  blob: Blob;
  url: string;
  width: number;
  height: number;
  modelUsed: string;
  backend: AiExecutionBackend;
  facesRestored: number;
  fromCache: boolean;
  processingMs: number;
  note?: string;
}

export interface DetectedMetadataSummary {
  format: 'JPEG' | 'PNG' | 'WEBP' | 'UNKNOWN';
  hasExif: boolean;
  hasGps: boolean;
  hasCameraInfo: boolean;
  hasDeviceOrSoftwareInfo: boolean;
  hasIptcOrComments: boolean;
  cameraMakeModel: string | null;
  softwareTag: string | null;
  dateTaken: string | null;
  gpsSummary: string | null;
  strippedTagCount: number;
  removedFields: string[];
  hasC2paCredentials: boolean;
  hasAiDisclosureSignal: boolean;
  preservedSignals: string[];
}

export interface UploadedPhotoInfo {
  id: string;
  file: File;
  name: string;
  mimeType: SupportedMimeType;
  sizeBytes: number;
  width: number;
  height: number;
  previewUrl: string;
  metadata: DetectedMetadataSummary;
}

export interface ExportedPhotoResult {
  id: string;
  outputUrl: string;
  outputBlob: Blob;
  outputFormat: OutputFormat;
  outputFilename: string;
  outputSizeBytes: number;
  width: number;
  height: number;
  processingTimeMs: number;
  wasResizedForMemory: boolean;
  metadataAfterClean: DetectedMetadataSummary;
}

export interface ProcessingProgress {
  stage: string;
  percent: number;
  detail?: string;
}

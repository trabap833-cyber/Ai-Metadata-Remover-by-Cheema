export type SupportedMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export type EditorMode = 'auto' | 'manual' | 'clean-only';

export type OutputFormat = 'image/jpeg' | 'image/png';

export type FilterId =
  | 'none'
  | 'natural'
  | 'vivid'
  | 'cinematic'
  | 'dramatic'
  | 'portrait'
  | 'warm'
  | 'cool'
  | 'vintage'
  | 'bw';

export interface ManualAdjustments {
  exposure: number; // -100 to 100
  brilliance: number; // -100 to 100
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  saturation: number; // -100 to 100
  vibrance: number; // -100 to 100
  warmth: number; // -100 to 100
  tint: number; // -100 to 100
  sharpness: number; // 0 to 100
  definition: number; // 0 to 100
  clarity: number; // -100 to 100
  noiseReduction: number; // 0 to 100
  vignette: number; // -100 to 100
}

export const ZERO_ADJUSTMENTS: ManualAdjustments = {
  exposure: 0,
  brilliance: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  vibrance: 0,
  warmth: 0,
  tint: 0,
  sharpness: 0,
  definition: 0,
  clarity: 0,
  noiseReduction: 0,
  vignette: 0,
};

export interface AutoAnalysisMetrics {
  meanLuminance: number;
  p05: number;
  p50: number;
  p95: number;
  estimatedNoise: number;
  skinPixelRatio: number;
  isLowLight: boolean;
  isHighContrast: boolean;
  isPortraitLikely: boolean;
  wbGainR: number;
  wbGainG: number;
  wbGainB: number;
  recommendedAdjustments: ManualAdjustments;
}

export interface EditPipelineConfig {
  mode: EditorMode;
  adjustments: ManualAdjustments;
  filter: FilterId;
  filterIntensity: number; // 0 to 100
  stripPersonalMetadata: boolean;
  preserveProvenance: boolean;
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

export interface ProcessedPhotoResult {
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
  configUsed: EditPipelineConfig;
  autoMetrics: AutoAnalysisMetrics | null;
}

export interface ProcessingProgress {
  stage: string;
  percent: number;
}

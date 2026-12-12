export type SupportedMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export type EnhancementPreset = 'balanced' | 'natural' | 'crisp' | 'clean-only';

export type OutputFormat = 'image/jpeg' | 'image/png';

export interface EnhancementOptions {
  preset: EnhancementPreset;
  sharpness: boolean;
  noiseReduction: boolean;
  toneAndContrast: boolean;
  colorCorrection: boolean;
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
  optionsUsed: EnhancementOptions;
}

export interface ProcessingProgress {
  stage: string;
  percent: number;
}

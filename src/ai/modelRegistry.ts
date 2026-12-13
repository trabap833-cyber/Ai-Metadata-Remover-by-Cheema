import type { AiModelId } from '../types/photo';

export interface OnnxModelSpec {
  id: AiModelId;
  name: string;
  filename: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  license: string;
  attribution: string;
  purpose: string;
}

/**
 * Pinned commit of public open-source ONNX models from openpixels-app/browser-models
 * (zero paid APIs, CORS-enabled, SHA-256 verified, browser-tested on WebGPU & WASM).
 */
export const HF_MODEL_COMMIT = 'ec1d34d7c217d83d825ccaa653a17d6c0dd8339b';
const HF_BASE_URL = `https://huggingface.co/openpixels-app/browser-models/resolve/${HF_MODEL_COMMIT}`;

export const ONNX_MODELS: Record<AiModelId, OnnxModelSpec> = {
  'realesr-general-x4v3': {
    id: 'realesr-general-x4v3',
    name: 'Real-ESRGAN General x4v3',
    filename: 'realesr_general_x4v3.onnx',
    url: `${HF_BASE_URL}/realesr_general_x4v3.onnx`,
    sizeBytes: 4_866_422,
    sha256: '0e121299bf9b23a764d3f9e2120d0d0727d5ac5032e03a46cb78d28bcc7c6872',
    license: 'BSD-3-Clause',
    attribution: 'Xintao Wang et al. / Tencent ARC Lab (Real-ESRGAN)',
    purpose: 'Super-resolution upscaling (2x/4x) & strong noise reduction',
  },
  'realesr-general-x4v3-dn50': {
    id: 'realesr-general-x4v3-dn50',
    name: 'Real-ESRGAN General x4v3 (Balanced)',
    filename: 'realesr_general_x4v3_dn50.onnx',
    url: `${HF_BASE_URL}/realesr_general_x4v3_dn50.onnx`,
    sizeBytes: 4_866_422,
    sha256: 'b345bc59c38dbb78d871b5adf9519c475fe243c198f70cc9d0b97a464715d50b',
    license: 'BSD-3-Clause',
    attribution: 'Xintao Wang et al. / Tencent ARC Lab (Real-ESRGAN)',
    purpose: 'Natural detail recovery, deblurring & balanced artifact cleanup',
  },
  'realesrgan-x4plus': {
    id: 'realesrgan-x4plus',
    name: 'Real-ESRGAN x4plus (RRDBNet)',
    filename: 'realesrgan_x4plus_w16.onnx',
    url: `${HF_BASE_URL}/realesrgan_x4plus_w16.onnx`,
    sizeBytes: 33_724_311,
    sha256: '29fbb9bc95708f9f63966804a389be77fe060dbdda882402bd1592a10908d364',
    license: 'BSD-3-Clause',
    attribution: 'Xintao Wang et al. / Tencent ARC Lab (Real-ESRGAN)',
    purpose: 'High-fidelity texture restoration for old or heavily degraded photos',
  },
  'yunet-face-detector': {
    id: 'yunet-face-detector',
    name: 'YuNet Face Detector',
    filename: 'face_detection_yunet_2023mar.onnx',
    url: `${HF_BASE_URL}/face_detection_yunet_2023mar.onnx`,
    sizeBytes: 232_589,
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    license: 'MIT',
    attribution: 'Shiqi Yu et al. / OpenCV Zoo',
    purpose: 'On-device 5-landmark face detection & alignment for GFPGAN',
  },
  'gfpgan-v1.4': {
    id: 'gfpgan-v1.4',
    name: 'GFPGAN v1.4 Face Restorer',
    filename: 'gfpgan_1.4_w16.onnx',
    url: `${HF_BASE_URL}/gfpgan_1.4_w16.onnx`,
    sizeBytes: 170_305_678,
    sha256: '008e67bccdcbdb611273f106dca6f88703cd02884b3ac35dbb8b3785c99a2831',
    license: 'Apache-2.0 (with upstream StyleGAN2/DFDNet non-commercial code notices)',
    attribution: 'Tencent ARC (GFPGAN v1.4)',
    purpose: 'Generative facial restoration preserving identity & natural eyes/skin',
  },
};

export function formatModelMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

import type { EnhancementOptions } from '../types/photo';

interface WorkerInput {
  buffer: ArrayBuffer;
  width: number;
  height: number;
  options: EnhancementOptions;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

interface WorkerGlobal {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerGlobal;

function postProgress(stage: string, percent: number) {
  workerSelf.postMessage({ type: 'progress', stage, percent });
}

function getPresetStrength(options: EnhancementOptions) {
  switch (options.preset) {
    case 'natural':
      return { denoise: 0.35, contrast: 0.14, vibrance: 0.12, sharpen: 0.32, wb: 0.35 };
    case 'crisp':
      return { denoise: 0.45, contrast: 0.24, vibrance: 0.18, sharpen: 0.58, wb: 0.45 };
    case 'clean-only':
      return { denoise: 0, contrast: 0, vibrance: 0, sharpen: 0, wb: 0 };
    case 'balanced':
    default:
      return { denoise: 0.4, contrast: 0.19, vibrance: 0.15, sharpen: 0.44, wb: 0.4 };
  }
}

self.onmessage = (event: MessageEvent<WorkerInput>) => {
  const { buffer, width, height, options } = event.data;
  const data = new Uint8ClampedArray(buffer);
  const pixelCount = width * height;

  if (options.preset === 'clean-only') {
    postProgress('Finalizing metadata-free pixels', 92);
    workerSelf.postMessage({ type: 'done', buffer: data.buffer }, [data.buffer]);
    return;
  }

  const strength = getPresetStrength(options);

  // 1. Analyze histogram & color balance via fast strided sampling
  postProgress('Analyzing exposure, color balance & noise', 25);

  const stride = Math.max(1, Math.floor(pixelCount / 65000));
  const lumHist = new Uint32Array(256);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sampleCount = 0;

  for (let p = 0; p < pixelCount; p += stride) {
    const idx = p * 4;
    if (data[idx + 3] < 16) continue;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) | 0;
    lumHist[lum]++;
    sumR += r;
    sumG += g;
    sumB += b;
    sampleCount++;
  }

  // Compute percentiles
  let p05 = 0;
  let p50 = 128;
  let p95 = 255;
  if (sampleCount > 0) {
    const t05 = sampleCount * 0.04;
    const t50 = sampleCount * 0.5;
    const t95 = sampleCount * 0.96;
    let acc = 0;
    let f05 = false;
    let f50 = false;
    for (let i = 0; i < 256; i++) {
      acc += lumHist[i];
      if (!f05 && acc >= t05) {
        p05 = i;
        f05 = true;
      }
      if (!f50 && acc >= t50) {
        p50 = i;
        f50 = true;
      }
      if (acc >= t95) {
        p95 = i;
        break;
      }
    }
  }

  // Gentle auto white balance gains (tightly clamped so natural lighting/skin stay faithful)
  let gainR = 1;
  let gainG = 1;
  let gainB = 1;
  if (options.colorCorrection && sampleCount > 0) {
    const avgR = sumR / sampleCount;
    const avgG = sumG / sampleCount;
    const avgB = sumB / sampleCount;
    const avgGray = (avgR + avgG + avgB) / 3;
    if (avgGray > 18 && avgR > 8 && avgG > 8 && avgB > 8) {
      const rawR = avgGray / avgR;
      const rawG = avgGray / avgG;
      const rawB = avgGray / avgB;
      gainR = Math.min(1.07, Math.max(0.93, 1 + (rawR - 1) * strength.wb));
      gainG = Math.min(1.04, Math.max(0.96, 1 + (rawG - 1) * strength.wb));
      gainB = Math.min(1.07, Math.max(0.93, 1 + (rawB - 1) * strength.wb));
    }
  }

  // Adaptive exposure & S-curve LUT
  const lutR = new Uint8Array(256);
  const lutG = new Uint8Array(256);
  const lutB = new Uint8Array(256);

  // Subtle black/white point stretch (capped so shadows/highlights aren't clipped)
  const blackLift = options.toneAndContrast ? Math.min(14, Math.max(0, p05 * 0.45)) : 0;
  const whiteScale =
    options.toneAndContrast && p95 < 245 ? Math.min(1.09, 250 / Math.max(195, p95)) : 1.0;

  // Shadow lift if median is dark
  const shadowLift =
    options.toneAndContrast && p50 < 115 ? Math.min(0.18, ((115 - p50) / 115) * 0.18) : 0;

  const sCurveAmount = options.toneAndContrast ? strength.contrast : 0;

  for (let i = 0; i < 256; i++) {
    const buildChannel = (gain: number) => {
      let n = ((i - blackLift) * whiteScale * gain) / 255;
      n = Math.min(1, Math.max(0, n));

      // Gentle shadow recovery without blowing highlights
      if (shadowLift > 0) {
        n = n + shadowLift * Math.sin(Math.PI * Math.pow(n, 0.75)) * (1 - n);
      }

      // Smooth S-curve contrast
      if (sCurveAmount > 0) {
        const s = n * n * (3 - 2 * n);
        n = n + (s - n) * sCurveAmount;
      }

      return clampByte(n * 255 + 0.5);
    };

    lutR[i] = buildChannel(gainR);
    lutG[i] = buildChannel(gainG);
    lutB[i] = buildChannel(gainB);
  }

  // 2. Apply tone, white-balance & skin-safe natural vibrance
  postProgress('Applying natural color & tone correction', 45);
  const vibranceAmt = options.colorCorrection ? strength.vibrance : 0;

  for (let i = 0; i < data.length; i += 4) {
    let r = lutR[data[i]];
    let g = lutG[data[i + 1]];
    let b = lutB[data[i + 2]];

    if (vibranceAmt > 0) {
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      const avg = (r + g + b) / 3;
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

      // Protect warm skin-tone region (R > G > B) from over-saturation
      const isSkinLike = r > g && g > b && r - b > 12 && r - g < 85;
      const skinDamping = isSkinLike ? 0.42 : 1.0;
      const boost = vibranceAmt * skinDamping * (1 - sat);

      r = clampByte(r + (r - avg) * boost);
      g = clampByte(g + (g - avg) * boost);
      b = clampByte(b + (b - avg) * boost);
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }

  // 3. Edge-preserving noise reduction (luminance & chroma range-gated 3x3 smoothing)
  if (options.noiseReduction && strength.denoise > 0) {
    postProgress('Reducing image noise while preserving detail', 65);
    const copy = new Uint8ClampedArray(data);
    const rangeThreshold = 18 + strength.denoise * 16; // ~24-26 intensity diff
    const blend = 0.42 * strength.denoise;

    for (let y = 1; y < height - 1; y++) {
      const rowOffset = y * width;
      for (let x = 1; x < width - 1; x++) {
        const cIdx = (rowOffset + x) * 4;
        const cr = copy[cIdx];
        const cg = copy[cIdx + 1];
        const cb = copy[cIdx + 2];
        const cLum = 0.299 * cr + 0.587 * cg + 0.114 * cb;

        let accR = cr;
        let accG = cg;
        let accB = cb;
        let wSum = 1;

        // 4-connected + 4-diagonal compact check
        const neighbors = [
          cIdx - 4,
          cIdx + 4,
          cIdx - width * 4,
          cIdx + width * 4,
        ];

        for (let n = 0; n < 4; n++) {
          const nIdx = neighbors[n];
          const nr = copy[nIdx];
          const ng = copy[nIdx + 1];
          const nb = copy[nIdx + 2];
          const nLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          const diff = Math.abs(cLum - nLum);
          if (diff < rangeThreshold) {
            const w = 1 - diff / rangeThreshold;
            accR += nr * w;
            accG += ng * w;
            accB += nb * w;
            wSum += w;
          }
        }

        if (wSum > 1.2) {
          const avgR = accR / wSum;
          const avgG = accG / wSum;
          const avgB = accB / wSum;
          data[cIdx] = clampByte(cr + (avgR - cr) * blend);
          data[cIdx + 1] = clampByte(cg + (avgG - cg) * blend);
          data[cIdx + 2] = clampByte(cb + (avgB - cb) * blend);
        }
      }
    }
  }

  // 4. Luminance-only adaptive unsharp masking (crispness without color halos or noise spikes)
  if (options.sharpness && strength.sharpen > 0) {
    postProgress('Enhancing clarity & natural sharpness', 84);
    const lum = new Float32Array(pixelCount);
    for (let p = 0; p < pixelCount; p++) {
      const idx = p * 4;
      lum[p] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    const amount = strength.sharpen;
    const coringThreshold = 2.6; // Suppresses micro-noise amplification in smooth areas

    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        const centerL = lum[p];

        // 3x3 Gaussian-weighted blur of luminance
        const blurL =
          (lum[p - width - 1] +
            2 * lum[p - width] +
            lum[p - width + 1] +
            2 * lum[p - 1] +
            4 * centerL +
            2 * lum[p + 1] +
            lum[p + width - 1] +
            2 * lum[p + width] +
            lum[p + width + 1]) *
          0.0625;

        const detail = centerL - blurL;
        const absDetail = Math.abs(detail);

        if (absDetail > coringThreshold) {
          // Soft-clamped detail boost prevents harsh ringing halos
          const clampedDetail = Math.max(-22, Math.min(22, detail));
          const delta = clampedDetail * amount;
          const idx = p * 4;
          data[idx] = clampByte(data[idx] + delta);
          data[idx + 1] = clampByte(data[idx + 1] + delta);
          data[idx + 2] = clampByte(data[idx + 2] + delta);
        }
      }
    }
  }

  postProgress('Encoding cleaned photo', 96);
  workerSelf.postMessage({ type: 'done', buffer: data.buffer }, [data.buffer]);
};

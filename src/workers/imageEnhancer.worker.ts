import type { FilterId, ManualAdjustments } from '../types/photo';

interface WorkerInput {
  requestId?: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  adjustments: ManualAdjustments;
  filter: FilterId;
  filterIntensity: number;
  reportProgress?: boolean;
}

interface WorkerGlobal {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerGlobal;

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function postProgress(stage: string, percent: number, enabled: boolean) {
  if (enabled) {
    workerSelf.postMessage({ type: 'progress', stage, percent });
  }
}

function computeSkinProbability(r: number, g: number, b: number): number {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  if (y < 38) return 0;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  if (cb >= 76 && cb <= 128 && cr >= 132 && cr <= 174 && r > g && g > b - 6) {
    const dCb = Math.abs(cb - 102) / 26;
    const dCr = Math.abs(cr - 151) / 22;
    return clamp01(1 - Math.max(dCb, dCr) * 0.72);
  }
  return 0;
}

function applyFilterLook(
  r: number,
  g: number,
  b: number,
  lum: number,
  filter: FilterId,
  intensity: number,
  skinProb: number
): [number, number, number] {
  if (filter === 'none' || intensity <= 0) return [r, g, b];

  const t = clamp01(intensity / 100);
  let fr = r;
  let fg = g;
  let fb = b;

  switch (filter) {
    case 'natural': {
      const lift = Math.sin(Math.PI * (lum / 255)) * 7;
      const avg = (r + g + b) / 3;
      const boost = 0.09 * (1 - skinProb * 0.5);
      fr = r + lift + (r - avg) * boost;
      fg = g + lift + (g - avg) * boost;
      fb = b + lift + (b - avg) * boost;
      break;
    }
    case 'vivid': {
      const nL = lum / 255;
      const cDelta = (nL * nL * (3 - 2 * nL) - nL) * 44;
      const avg = (r + g + b) / 3;
      const boost = 0.3 * (1 - skinProb * 0.48);
      fr = r + cDelta + (r - avg) * boost;
      fg = g + cDelta + (g - avg) * boost;
      fb = b + cDelta + (b - avg) * boost;
      break;
    }
    case 'cinematic': {
      const nL = lum / 255;
      const shadowW = Math.pow(1 - nL, 1.5);
      const highW = Math.pow(nL, 1.4);
      const cDelta = (nL * nL * (3 - 2 * nL) - nL) * 48;
      fr = r + cDelta - shadowW * 12 + highW * 16;
      fg = g + cDelta + shadowW * 4 + highW * 4;
      fb = b + cDelta + shadowW * 18 - highW * 14;
      break;
    }
    case 'warm': {
      fr = r + 18;
      fg = g + 6;
      fb = b - 16;
      break;
    }
    case 'cool': {
      fr = r - 14;
      fg = g + 2;
      fb = b + 18;
      break;
    }
    case 'dramatic': {
      const nL = lum / 255;
      const sCurve = nL * nL * (3 - 2 * nL);
      const cDelta = (sCurve - nL) * 86;
      const avg = (r + g + b) / 3;
      const mute = -0.18;
      fr = r + cDelta + (r - avg) * mute;
      fg = g + cDelta + (g - avg) * mute;
      fb = b + cDelta + (b - avg) * mute;
      break;
    }
    case 'vintage': {
      const nL = lum / 255;
      const fade = (1 - nL) * 18;
      const avg = (r + g + b) / 3;
      fr = r * 0.94 + fade + 12 + (r - avg) * -0.12;
      fg = g * 0.93 + fade + 4 + (g - avg) * -0.12;
      fb = b * 0.86 + fade - 10 + (b - avg) * -0.12;
      break;
    }
    case 'bw': {
      const mono = 0.299 * r + 0.587 * g + 0.114 * b;
      const nL = mono / 255;
      const s = nL * nL * (3 - 2 * nL);
      const contrasted = mono + (s - nL) * 46;
      fr = contrasted;
      fg = contrasted;
      fb = contrasted;
      break;
    }
    default:
      break;
  }

  return [r + (fr - r) * t, g + (fg - g) * t, b + (fb - b) * t];
}

function runAdjustmentsAndFilters(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  adj: ManualAdjustments,
  filter: FilterId,
  filterIntensity: number,
  reportProgress: boolean
) {
  const pixelCount = width * height;

  // Stage 1: Noise Reduction + Natural Skin Smoothing (preserves facial edges & pore texture)
  if (adj.noiseReduction > 0 || adj.skinEnhancement > 0) {
    postProgress('Smoothing noise & balancing natural skin texture', 28, reportProgress);
    const copy = new Uint8ClampedArray(data);
    const nrStrength = clamp01(adj.noiseReduction / 100);
    const skinStrength = clamp01(adj.skinEnhancement / 100);
    const rangeThreshold = 14 + Math.max(nrStrength, skinStrength) * 24;

    for (let y = 1; y < height - 1; y++) {
      const rowOffset = y * width;
      for (let x = 1; x < width - 1; x++) {
        const cIdx = (rowOffset + x) * 4;
        const cr = copy[cIdx];
        const cg = copy[cIdx + 1];
        const cb = copy[cIdx + 2];
        const cLum = 0.299 * cr + 0.587 * cg + 0.114 * cb;

        const skinProb = skinStrength > 0 ? computeSkinProbability(cr, cg, cb) : 0;
        const localBlend = Math.min(
          0.62,
          nrStrength * 0.45 + skinStrength * skinProb * 0.48
        );
        if (localBlend <= 0.01) continue;

        let accR = cr;
        let accG = cg;
        let accB = cb;
        let wSum = 1;

        const neighbors = [cIdx - 4, cIdx + 4, cIdx - width * 4, cIdx + width * 4];
        for (let k = 0; k < 4; k++) {
          const nIdx = neighbors[k];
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

        if (wSum > 1.15) {
          data[cIdx] = clampByte(cr + (accR / wSum - cr) * localBlend);
          data[cIdx + 1] = clampByte(cg + (accG / wSum - cg) * localBlend);
          data[cIdx + 2] = clampByte(cb + (accB / wSum - cb) * localBlend);
        }
      }
    }
  }

  // Stage 2: Light (Exposure, Brightness, Contrast, Highlights, Shadows, Black Point)
  // + Color (Saturation, Vibrance, Temperature, Tint) + Portrait Lighting + Filters
  postProgress('Applying light, color, portrait lighting & filters', 58, reportProgress);

  const expGain = Math.pow(2, (adj.exposure / 100) * 1.15);
  const brightOffset = (adj.brightness / 100) * 58;
  const contrastAmt = adj.contrast / 100;
  const highlightsAmt = adj.highlights / 100;
  const shadowsAmt = adj.shadows / 100;
  const blackPointAmt = adj.blackPoint / 100;
  const satAmt = adj.saturation / 100;
  const vibAmt = adj.vibrance / 100;
  const tempShift = (adj.temperature / 100) * 26;
  const tintShift = (adj.tint / 100) * 22;
  const portraitLightAmt = adj.portraitLighting / 100;

  for (let p = 0; p < pixelCount; p++) {
    const idx = p * 4;
    if (data[idx + 3] === 0) continue;

    let r = data[idx] * expGain + tempShift + brightOffset;
    let g = data[idx + 1] * expGain - tintShift + brightOffset;
    let b = data[idx + 2] * expGain - tempShift + brightOffset;

    r = r < 0 ? 0 : r > 255 ? 255 : r;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    b = b < 0 ? 0 : b > 255 ? 255 : b;

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const nL = lum / 255;
    let targetNL = nL;

    // Shadows
    if (shadowsAmt !== 0) {
      const shadowMask = Math.pow(1 - nL, 2.1);
      targetNL += shadowsAmt * 0.32 * shadowMask;
    }

    // Highlights
    if (highlightsAmt !== 0) {
      const highMask = Math.pow(nL, 2.0);
      targetNL += highlightsAmt * 0.28 * highMask;
    }

    // Black Point (positive deepens darkest shadows cleanly; negative lifts faded matte blacks)
    if (blackPointAmt !== 0) {
      const blackMask = Math.pow(1 - nL, 3.2);
      targetNL -= blackPointAmt * 0.22 * blackMask;
    }

    // Contrast
    if (contrastAmt !== 0) {
      const sCurve = targetNL * targetNL * (3 - 2 * targetNL);
      if (contrastAmt > 0) {
        targetNL = targetNL + (sCurve - targetNL) * contrastAmt * 0.85;
      } else {
        targetNL = targetNL + (0.5 - targetNL) * (-contrastAmt * 0.45);
      }
    }

    // Skin detection for portrait lighting & skin-safe vibrance
    const skinProb = computeSkinProbability(r, g, b);

    // Portrait Lighting (soft warm studio key fill weighted on midtone skin)
    if (portraitLightAmt !== 0 && skinProb > 0.05) {
      const midWeight = Math.sin(Math.PI * clamp01(targetNL));
      targetNL += portraitLightAmt * 0.14 * skinProb * (0.4 + 0.6 * midWeight);
    }

    targetNL = clamp01(targetNL);

    if (lum > 1) {
      const scale = (targetNL * 255) / lum;
      r *= scale;
      g *= scale;
      b *= scale;
    } else if (targetNL > 0) {
      const add = targetNL * 255;
      r += add;
      g += add;
      b += add;
    }

    // Saturation & Vibrance
    if (satAmt !== 0 || vibAmt !== 0) {
      const curLum = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      const curSat = maxC > 1 ? (maxC - minC) / maxC : 0;

      const skinDamp = 1 - skinProb * 0.58;
      const vibFactor = vibAmt * (1 - curSat) * (vibAmt > 0 ? skinDamp : 1) * 0.85;
      const totalChromaScale = Math.max(0, 1 + satAmt + vibFactor);

      r = curLum + (r - curLum) * totalChromaScale;
      g = curLum + (g - curLum) * totalChromaScale;
      b = curLum + (b - curLum) * totalChromaScale;
    }

    // Professional Filter
    if (filter !== 'none' && filterIntensity > 0) {
      const curLum = 0.299 * r + 0.587 * g + 0.114 * b;
      [r, g, b] = applyFilterLook(r, g, b, curLum, filter, filterIntensity, skinProb);
    }

    data[idx] = clampByte(r);
    data[idx + 1] = clampByte(g);
    data[idx + 2] = clampByte(b);
  }

  // Stage 3: Details (Sharpness, Clarity, Definition) & Face Detail Recovery
  const hasClarity = Math.abs(adj.clarity) > 0.5;
  const hasDefinition = adj.definition > 0.5;
  const hasSharpness = adj.sharpness > 0.5;
  const hasFaceDetail = adj.faceDetailRecovery > 0.5;

  if (hasClarity || hasDefinition || hasSharpness || hasFaceDetail) {
    postProgress('Recovering fine detail, clarity & facial sharpness', 85, reportProgress);
    const lum = new Float32Array(pixelCount);
    for (let p = 0; p < pixelCount; p++) {
      const idx = p * 4;
      lum[p] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    const sharpAmt = (adj.sharpness / 100) * 0.85;
    const defAmt = (adj.definition / 100) * 0.65;
    const clarityAmt = (adj.clarity / 100) * 0.55;
    const faceDetailAmt = (adj.faceDetailRecovery / 100) * 0.72;

    let wideBlur: Float32Array | null = null;
    if (hasClarity || hasDefinition) {
      const horiz = new Float32Array(pixelCount);
      wideBlur = new Float32Array(pixelCount);
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          const x2 = x - 2 < 0 ? 0 : x - 2;
          const x1 = x - 1 < 0 ? 0 : x - 1;
          const x3 = x + 1 >= width ? width - 1 : x + 1;
          const x4 = x + 2 >= width ? width - 1 : x + 2;
          horiz[row + x] =
            (lum[row + x2] +
              2 * lum[row + x1] +
              3 * lum[row + x] +
              2 * lum[row + x3] +
              lum[row + x4]) /
            9;
        }
      }
      for (let y = 0; y < height; y++) {
        const y2 = (y - 2 < 0 ? 0 : y - 2) * width;
        const y1 = (y - 1 < 0 ? 0 : y - 1) * width;
        const y0 = y * width;
        const y3 = (y + 1 >= height ? height - 1 : y + 1) * width;
        const y4 = (y + 2 >= height ? height - 1 : y + 2) * width;
        for (let x = 0; x < width; x++) {
          wideBlur[y0 + x] =
            (horiz[y2 + x] +
              2 * horiz[y1 + x] +
              3 * horiz[y0 + x] +
              2 * horiz[y3 + x] +
              horiz[y4 + x]) /
            9;
        }
      }
    }

    const coring = 2.2;
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        const cL = lum[p];
        let totalDelta = 0;

        if (hasSharpness || hasFaceDetail) {
          const blur3 =
            (lum[p - width - 1] +
              2 * lum[p - width] +
              lum[p - width + 1] +
              2 * lum[p - 1] +
              4 * cL +
              2 * lum[p + 1] +
              lum[p + width - 1] +
              2 * lum[p + width] +
              lum[p + width + 1]) *
            0.0625;
          const detail = cL - blur3;
          const absDetail = Math.abs(detail);

          if (hasSharpness && absDetail > coring) {
            totalDelta += Math.max(-24, Math.min(24, detail)) * sharpAmt;
          }

          // Targeted structural detail recovery (eyes, eyebrows, lashes, hair) ignoring flat skin noise
          if (hasFaceDetail && absDetail > 4.0) {
            totalDelta += Math.max(-22, Math.min(22, detail)) * faceDetailAmt;
          }
        }

        if (wideBlur && (hasDefinition || hasClarity)) {
          const wideDetail = cL - wideBlur[p];
          const midWeight = Math.sin(Math.PI * clamp01(cL / 255));
          if (hasDefinition) {
            totalDelta += Math.max(-22, Math.min(22, wideDetail)) * defAmt;
          }
          if (hasClarity) {
            totalDelta +=
              Math.max(-28, Math.min(28, wideDetail)) * clarityAmt * (0.45 + 0.55 * midWeight);
          }
        }

        if (totalDelta !== 0) {
          const idx = p * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          data[idx] = clampByte(r + totalDelta);
          data[idx + 1] = clampByte(g + totalDelta);
          data[idx + 2] = clampByte(b + totalDelta);
        }
      }
    }
  }
}

self.onmessage = (event: MessageEvent<WorkerInput>) => {
  const {
    requestId,
    buffer,
    width,
    height,
    adjustments,
    filter,
    filterIntensity,
    reportProgress = false,
  } = event.data;

  const data = new Uint8ClampedArray(buffer);
  runAdjustmentsAndFilters(
    data,
    width,
    height,
    adjustments,
    filter,
    filterIntensity,
    reportProgress
  );

  postProgress('Preparing output image', 95, reportProgress);
  workerSelf.postMessage(
    {
      type: 'done',
      requestId,
      buffer: data.buffer,
    },
    [data.buffer]
  );
};

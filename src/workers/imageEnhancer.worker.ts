import type {
  AutoAnalysisMetrics,
  EditPipelineConfig,
  FilterId,
  ManualAdjustments,
} from '../types/photo';
import { ZERO_ADJUSTMENTS } from '../types/photo';

interface WorkerInput {
  requestId?: number;
  mode: 'analyze-and-process' | 'process-only';
  buffer: ArrayBuffer;
  width: number;
  height: number;
  config: EditPipelineConfig;
  autoWb?: { r: number; g: number; b: number };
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
  if (y < 42) return 0;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > g && g > b - 6) {
    // Smooth falloff from locus center (cb ~ 102, cr ~ 151)
    const dCb = Math.abs(cb - 102) / 26;
    const dCr = Math.abs(cr - 151) / 22;
    return clamp01(1 - Math.max(dCb, dCr) * 0.75);
  }
  return 0;
}

function analyzePhotoPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number
): AutoAnalysisMetrics {
  const pixelCount = width * height;
  const stride = Math.max(1, Math.floor(pixelCount / 55000));
  const lumHist = new Uint32Array(256);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLum = 0;
  let sampleCount = 0;
  let skinCount = 0;

  for (let p = 0; p < pixelCount; p += stride) {
    const idx = p * 4;
    if (data[idx + 3] < 16) continue;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    lumHist[clampByte(lum)]++;
    sumR += r;
    sumG += g;
    sumB += b;
    sumLum += lum;
    if (computeSkinProbability(r, g, b) > 0.45) {
      skinCount++;
    }
    sampleCount++;
  }

  let p05 = 8;
  let p50 = 128;
  let p95 = 242;
  if (sampleCount > 0) {
    const t05 = sampleCount * 0.05;
    const t50 = sampleCount * 0.5;
    const t95 = sampleCount * 0.95;
    let acc = 0;
    let got05 = false;
    let got50 = false;
    for (let i = 0; i < 256; i++) {
      acc += lumHist[i];
      if (!got05 && acc >= t05) {
        p05 = i;
        got05 = true;
      }
      if (!got50 && acc >= t50) {
        p50 = i;
        got50 = true;
      }
      if (acc >= t95) {
        p95 = i;
        break;
      }
    }
  }

  // Estimate image noise from local flat-region luminance differences
  let noiseAccum = 0;
  let noiseSamples = 0;
  const rowStep = Math.max(2, Math.floor(height / 140));
  const colStep = Math.max(2, Math.floor(width / 140));
  for (let y = 1; y < height - 1; y += rowStep) {
    for (let x = 1; x < width - 1; x += colStep) {
      const idx = (y * width + x) * 4;
      const idxR = idx + 4;
      const idxD = idx + width * 4;
      const l0 = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const l1 = 0.299 * data[idxR] + 0.587 * data[idxR + 1] + 0.114 * data[idxR + 2];
      const l2 = 0.299 * data[idxD] + 0.587 * data[idxD + 1] + 0.114 * data[idxD + 2];
      const diff = Math.abs(l0 - l1) + Math.abs(l0 - l2);
      if (diff < 18) {
        noiseAccum += diff;
        noiseSamples++;
      }
    }
  }

  const estimatedNoise = noiseSamples > 0 ? noiseAccum / (noiseSamples * 2) : 2.0;
  const meanLuminance = sampleCount > 0 ? sumLum / sampleCount : 128;
  const skinPixelRatio = sampleCount > 0 ? skinCount / sampleCount : 0;
  const isLowLight = p50 < 98 || meanLuminance < 95;
  const dynamicSpread = p95 - p05;
  const isHighContrast = dynamicSpread > 205;
  const isPortraitLikely = skinPixelRatio > 0.08;

  // Gentle auto white-balance gains (heavily restrained on portraits to preserve natural skin)
  let wbGainR = 1;
  let wbGainG = 1;
  let wbGainB = 1;
  if (sampleCount > 0) {
    const avgR = sumR / sampleCount;
    const avgG = sumG / sampleCount;
    const avgB = sumB / sampleCount;
    const avgGray = (avgR + avgG + avgB) / 3;
    if (avgGray > 20 && avgR > 10 && avgG > 10 && avgB > 10) {
      const damping = isPortraitLikely ? 0.26 : 0.42;
      wbGainR = Math.min(1.06, Math.max(0.94, 1 + (avgGray / avgR - 1) * damping));
      wbGainG = Math.min(1.03, Math.max(0.97, 1 + (avgGray / avgG - 1) * damping));
      wbGainB = Math.min(1.06, Math.max(0.94, 1 + (avgGray / avgB - 1) * damping));
    }
  }

  // Adaptive iPhone-inspired baseline adjustments tailored to this photo
  const exposure =
    p50 < 108
      ? Math.round(Math.min(26, ((108 - p50) / 108) * 30))
      : p50 > 172
        ? Math.round(Math.max(-14, ((172 - p50) / 80) * 16))
        : 3;

  const brilliance = isLowLight ? 24 : isHighContrast ? 18 : 14;
  const highlights = p95 > 224 ? Math.round(Math.max(-34, -((p95 - 224) / 31) * 28 - 8)) : -8;
  const shadows = p05 < 24 || isHighContrast ? Math.round(Math.min(30, 14 + (24 - Math.min(24, p05)) * 0.7)) : 10;
  const contrast = dynamicSpread < 165 ? 14 : isHighContrast ? 4 : 9;
  const vibrance = isPortraitLikely ? 14 : 18;
  const clarity = isPortraitLikely ? 6 : 11;
  const sharpness = isLowLight ? 16 : isPortraitLikely ? 20 : 26;
  const definition = isPortraitLikely ? 10 : 16;
  const noiseReduction =
    estimatedNoise > 3.2 ? 36 : estimatedNoise > 2.2 ? 22 : isLowLight ? 26 : 10;

  return {
    meanLuminance,
    p05,
    p50,
    p95,
    estimatedNoise,
    skinPixelRatio,
    isLowLight,
    isHighContrast,
    isPortraitLikely,
    wbGainR,
    wbGainG,
    wbGainB,
    recommendedAdjustments: {
      ...ZERO_ADJUSTMENTS,
      exposure,
      brilliance,
      brightness: 0,
      contrast,
      highlights,
      shadows,
      saturation: 2,
      vibrance,
      warmth: isPortraitLikely ? 4 : 0,
      tint: 0,
      sharpness,
      definition,
      clarity,
      noiseReduction,
      vignette: 0,
    },
  };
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
      // Clean balanced midtone lift & mild vibrance
      const lift = Math.sin(Math.PI * (lum / 255)) * 6;
      const avg = (r + g + b) / 3;
      const boost = 0.08 * (1 - skinProb * 0.5);
      fr = r + lift + (r - avg) * boost;
      fg = g + lift + (g - avg) * boost;
      fb = b + lift + (b - avg) * boost;
      break;
    }
    case 'vivid': {
      // Rich luminous punch with gentle contrast
      const nL = lum / 255;
      const cDelta = (nL * nL * (3 - 2 * nL) - nL) * 42;
      const avg = (r + g + b) / 3;
      const boost = 0.28 * (1 - skinProb * 0.45);
      fr = r + cDelta + (r - avg) * boost;
      fg = g + cDelta + (g - avg) * boost;
      fb = b + cDelta + (b - avg) * boost;
      break;
    }
    case 'cinematic': {
      // Filmic teal shadows + warm amber highlights + rich S-curve
      const nL = lum / 255;
      const shadowW = Math.pow(1 - nL, 1.5);
      const highW = Math.pow(nL, 1.4);
      const cDelta = (nL * nL * (3 - 2 * nL) - nL) * 48;
      fr = r + cDelta - shadowW * 12 + highW * 16;
      fg = g + cDelta + shadowW * 4 + highW * 4;
      fb = b + cDelta + shadowW * 18 - highW * 14;
      break;
    }
    case 'dramatic': {
      // Deep contrast, slightly muted chroma, rich blacks
      const nL = lum / 255;
      const sCurve = nL * nL * (3 - 2 * nL);
      const cDelta = (sCurve - nL) * 84;
      const avg = (r + g + b) / 3;
      const mute = -0.18;
      fr = r + cDelta + (r - avg) * mute;
      fg = g + cDelta + (g - avg) * mute;
      fb = b + cDelta + (b - avg) * mute;
      break;
    }
    case 'portrait': {
      // Soft skin-flattering luminance & warm gentle highlight roll-off
      const nL = lum / 255;
      const softGlow = Math.sin(Math.PI * nL) * 11;
      const skinWarm = skinProb * 7;
      fr = r + softGlow + skinWarm;
      fg = g + softGlow + skinWarm * 0.45;
      fb = b + softGlow - skinWarm * 0.3;
      break;
    }
    case 'warm': {
      // Golden hour amber warmth
      fr = r + 18;
      fg = g + 6;
      fb = b - 16;
      break;
    }
    case 'cool': {
      // Crisp arctic blue tone
      fr = r - 14;
      fg = g + 2;
      fb = b + 18;
      break;
    }
    case 'vintage': {
      // Matte lifted blacks + warm faded midtones
      const nL = lum / 255;
      const fade = (1 - nL) * 18;
      const avg = (r + g + b) / 3;
      fr = r * 0.94 + fade + 12 + (r - avg) * -0.12;
      fg = g * 0.93 + fade + 4 + (g - avg) * -0.12;
      fb = b * 0.86 + fade - 10 + (b - avg) * -0.12;
      break;
    }
    case 'bw': {
      // Classic silver-gelatin monochrome with balanced contrast
      const mono = 0.299 * r + 0.587 * g + 0.114 * b;
      const nL = mono / 255;
      const s = nL * nL * (3 - 2 * nL);
      const contrasted = mono + (s - nL) * 44;
      fr = contrasted;
      fg = contrasted;
      fb = contrasted;
      break;
    }
    default:
      break;
  }

  return [
    r + (fr - r) * t,
    g + (fg - g) * t,
    b + (fb - b) * t,
  ];
}

function runPipeline(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  config: EditPipelineConfig,
  wb: { r: number; g: number; b: number },
  reportProgress: boolean
) {
  const pixelCount = width * height;
  const adj = config.adjustments;

  if (config.mode === 'clean-only') {
    postProgress('Finalizing metadata-free pixels', 92, reportProgress);
    return;
  }

  // Stage 1: Edge-preserving noise reduction first so sharpening never amplifies noise
  if (adj.noiseReduction > 0) {
    postProgress('Reducing image noise while preserving detail', 34, reportProgress);
    const copy = new Uint8ClampedArray(data);
    const strength = clamp01(adj.noiseReduction / 100);
    const rangeThreshold = 14 + strength * 24;
    const blend = 0.22 + strength * 0.42;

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

        const n0 = cIdx - 4;
        const n1 = cIdx + 4;
        const n2 = cIdx - width * 4;
        const n3 = cIdx + width * 4;

        const neighbors = [n0, n1, n2, n3];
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
          data[cIdx] = clampByte(cr + (accR / wSum - cr) * blend);
          data[cIdx + 1] = clampByte(cg + (accG / wSum - cg) * blend);
          data[cIdx + 2] = clampByte(cb + (accB / wSum - cb) * blend);
        }
      }
    }
  }

  // Stage 2: Tone, Exposure, Brilliance, Highlights, Shadows, Contrast, Warmth, Tint, Color & Filter
  postProgress('Optimizing exposure, tone, color & portrait lighting', 58, reportProgress);

  const expGain = Math.pow(2, (adj.exposure / 100) * 1.15);
  const brightOffset = (adj.brightness / 100) * 58;
  const contrastAmt = adj.contrast / 100; // -1 to +1
  const brillianceAmt = adj.brilliance / 100;
  const highlightsAmt = adj.highlights / 100;
  const shadowsAmt = adj.shadows / 100;
  const satAmt = adj.saturation / 100;
  const vibAmt = adj.vibrance / 100;

  // Warmth & Tint multipliers
  const warmthShift = (adj.warmth / 100) * 26;
  const tintShift = (adj.tint / 100) * 22;

  const useWb = config.mode === 'auto';
  const gainR = useWb ? wb.r : 1;
  const gainG = useWb ? wb.g : 1;
  const gainB = useWb ? wb.b : 1;

  // Vignette precomputed geometry
  const hasVignette = Math.abs(adj.vignette) > 0.5;
  const vignetteStrength = (adj.vignette / 100) * 0.68;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const invHalfW = halfW > 0 ? 1 / halfW : 0;
  const invHalfH = halfH > 0 ? 1 / halfH : 0;

  for (let p = 0; p < pixelCount; p++) {
    const idx = p * 4;
    if (data[idx + 3] === 0) continue;

    let r = data[idx] * gainR * expGain + warmthShift;
    let g = data[idx + 1] * gainG * expGain - tintShift;
    let b = data[idx + 2] * gainB * expGain - warmthShift;

    // Brightness
    if (brightOffset !== 0) {
      r += brightOffset;
      g += brightOffset;
      b += brightOffset;
    }

    r = r < 0 ? 0 : r > 255 ? 255 : r;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    b = b < 0 ? 0 : b > 255 ? 255 : b;

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const nL = lum / 255;

    // Tone curve delta (Brilliance + Shadows + Highlights + Contrast) applied smoothly via luminance ratio
    let targetNL = nL;

    if (brillianceAmt !== 0) {
      // iPhone-style brilliance: lifts shadows/midtones while protecting peak highlights
      const curveWeight = Math.sin(Math.PI * Math.pow(nL, 0.72)) * (1 - nL * 0.35);
      targetNL += brillianceAmt * 0.24 * curveWeight;
    }

    if (shadowsAmt !== 0) {
      const shadowMask = Math.pow(1 - nL, 2.1);
      targetNL += shadowsAmt * 0.32 * shadowMask;
    }

    if (highlightsAmt !== 0) {
      const highMask = Math.pow(nL, 2.0);
      targetNL += highlightsAmt * 0.28 * highMask;
    }

    if (contrastAmt !== 0) {
      const sCurve = targetNL * targetNL * (3 - 2 * targetNL);
      if (contrastAmt > 0) {
        targetNL = targetNL + (sCurve - targetNL) * contrastAmt * 0.85;
      } else {
        targetNL = targetNL + (0.5 - targetNL) * (-contrastAmt * 0.45);
      }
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

    // Detect skin probability once on toned pixel to protect natural skin tones
    const skinProb = computeSkinProbability(r, g, b);

    // Global Saturation & Skin-Safe Vibrance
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

    // Apply Selected Professional Filter
    if (config.filter !== 'none' && config.filterIntensity > 0) {
      const curLum = 0.299 * r + 0.587 * g + 0.114 * b;
      [r, g, b] = applyFilterLook(
        r,
        g,
        b,
        curLum,
        config.filter,
        config.filterIntensity,
        skinProb
      );
    }

    // Vignette
    if (hasVignette) {
      const y = (p / width) | 0;
      const x = p - y * width;
      const dx = (x - halfW) * invHalfW;
      const dy = (y - halfH) * invHalfH;
      const distSq = dx * dx + dy * dy; // 0 at center, ~2 at corners
      const vigFactor = Math.max(0.25, Math.min(1.45, 1 - vignetteStrength * Math.max(0, distSq - 0.22) * 0.55));
      r *= vigFactor;
      g *= vigFactor;
      b *= vigFactor;
    }

    data[idx] = clampByte(r);
    data[idx + 1] = clampByte(g);
    data[idx + 2] = clampByte(b);
  }

  // Stage 3: Clarity (wide local midtone contrast), Definition (medium detail) & Sharpness (fine detail)
  const hasClarity = Math.abs(adj.clarity) > 0.5;
  const hasDefinition = adj.definition > 0.5;
  const hasSharpness = adj.sharpness > 0.5;

  if (hasClarity || hasDefinition || hasSharpness) {
    postProgress('Refining sharpness, definition & micro-contrast', 82, reportProgress);
    const lum = new Float32Array(pixelCount);
    for (let p = 0; p < pixelCount; p++) {
      const idx = p * 4;
      lum[p] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    // Fine 3x3 Gaussian blur for Sharpness & Definition
    const sharpAmt = (adj.sharpness / 100) * 0.85;
    const defAmt = (adj.definition / 100) * 0.65;
    const clarityAmt = (adj.clarity / 100) * 0.55;

    // Precompute separable 5-tap blur if clarity or definition is active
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

        if (hasSharpness) {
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
          if (Math.abs(detail) > coring) {
            totalDelta += Math.max(-24, Math.min(24, detail)) * sharpAmt;
          }
        }

        if (wideBlur && (hasDefinition || hasClarity)) {
          const wideDetail = cL - wideBlur[p];
          const midWeight = Math.sin(Math.PI * clamp01(cL / 255));
          if (hasDefinition) {
            totalDelta += Math.max(-22, Math.min(22, wideDetail)) * defAmt;
          }
          if (hasClarity) {
            totalDelta += Math.max(-28, Math.min(28, wideDetail)) * clarityAmt * (0.45 + 0.55 * midWeight);
          }
        }

        if (totalDelta !== 0) {
          const idx = p * 4;
          // Slightly soften micro-sharpening on smooth skin so portraits stay natural
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const skinDamp = r > g && g > b && r - g < 85 ? 0.72 : 1.0;
          const d = totalDelta * skinDamp;
          data[idx] = clampByte(r + d);
          data[idx + 1] = clampByte(g + d);
          data[idx + 2] = clampByte(b + d);
        }
      }
    }
  }
}

self.onmessage = (event: MessageEvent<WorkerInput>) => {
  const { requestId, mode, buffer, width, height, config, autoWb, reportProgress = true } = event.data;
  const data = new Uint8ClampedArray(buffer);

  let analysis: AutoAnalysisMetrics | null = null;
  let effectiveConfig = config;
  let wb = autoWb ?? { r: 1, g: 1, b: 1 };

  if (mode === 'analyze-and-process') {
    postProgress('Analyzing exposure, dynamic range & skin tones', 24, reportProgress);
    analysis = analyzePhotoPixels(data, width, height);
    wb = { r: analysis.wbGainR, g: analysis.wbGainG, b: analysis.wbGainB };

    if (config.mode === 'auto') {
      effectiveConfig = {
        ...config,
        adjustments: analysis.recommendedAdjustments,
      };
    }
  }

  runPipeline(data, width, height, effectiveConfig, wb, reportProgress);

  postProgress('Preparing final photo', 95, reportProgress);
  workerSelf.postMessage(
    {
      type: 'done',
      requestId,
      buffer: data.buffer,
      analysis,
      effectiveConfig,
    },
    [data.buffer]
  );
};

import {
  Aperture,
  Cpu,
  Crop,
  Database,
  Droplets,
  FlipHorizontal,
  FlipVertical,
  Palette,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanFace,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  Wand2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { ONNX_MODELS, formatModelMb } from '../ai/modelRegistry';
import {
  DEFAULT_CROP_TRANSFORM,
  type AiRestorationResult,
  type AiToolId,
  type AspectRatioPreset,
  type CropTransform,
  type FilterId,
  type LocalAiCapabilities,
  type ManualAdjustments,
  type ToolCategory,
} from '../types/photo';
import {
  CircularDialStudio,
  TickRulerDial,
  type DialToolSpec,
} from './CircularDialControls';

export const PROFESSIONAL_FILTERS: { id: FilterId; label: string }[] = [
  { id: 'none', label: 'Original' },
  { id: 'natural', label: 'Natural' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'dramatic', label: 'Dramatic' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'bw', label: 'B & W' },
];

const CATEGORY_TABS: {
  id: ToolCategory;
  label: string;
  mobileOnly?: boolean;
  Icon: typeof Sparkles;
}[] = [
  { id: 'ai', label: 'AI Tools', Icon: Wand2 },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'color', label: 'Color', Icon: Palette },
  { id: 'details', label: 'Details', Icon: Aperture },
  { id: 'portrait', label: 'Portrait', Icon: UserCheck },
  { id: 'filters', label: 'Filters', Icon: Droplets },
  { id: 'crop', label: 'Crop', Icon: Crop },
  { id: 'export', label: 'Save', mobileOnly: true, Icon: ShieldCheck },
];

const AI_TOOLS: {
  id: AiToolId;
  label: string;
  model: string;
  sizeNote: string;
  desc: string;
  Icon: typeof Sparkles;
}[] = [
  {
    id: 'ai-enhance',
    label: 'AI Enhance',
    model: 'Real-ESRGAN x4v3',
    sizeNote: formatModelMb(ONNX_MODELS['realesr-general-x4v3-dn50'].sizeBytes),
    desc: 'Neural denoise & natural detail recovery in-browser (BSD-3-Clause).',
    Icon: Sparkles,
  },
  {
    id: 'hd-upscale',
    label: 'HD Upscale',
    model: 'Real-ESRGAN 2× / 4×',
    sizeNote: formatModelMb(ONNX_MODELS['realesr-general-x4v3'].sizeBytes),
    desc: 'True neural super-resolution upscaling with tiled WebGPU/WASM execution.',
    Icon: SlidersHorizontal,
  },
  {
    id: 'blur-removal',
    label: 'Blur & Noise Reduction',
    model: 'Real-ESRGAN Deblur',
    sizeNote: formatModelMb(ONNX_MODELS['realesr-general-x4v3-dn50'].sizeBytes),
    desc: 'Neural edge reconstruction for soft-focus or noisy photos.',
    Icon: Aperture,
  },
  {
    id: 'face-restore',
    label: 'Face Restore',
    model: 'GFPGAN v1.4 + YuNet',
    sizeNote: formatModelMb(ONNX_MODELS['gfpgan-v1.4'].sizeBytes),
    desc: 'Detects faces & restores eyes/skin locally via GFPGAN v1.4 (Apache-2.0).',
    Icon: ScanFace,
  },
  {
    id: 'old-photo-restore',
    label: 'Old Photo Restore',
    model: 'RRDBNet x4plus + GFPGAN',
    sizeNote: formatModelMb(
      ONNX_MODELS['realesrgan-x4plus'].sizeBytes + ONNX_MODELS['gfpgan-v1.4'].sizeBytes
    ),
    desc: 'Full 23-block RRDBNet + GFPGAN face restoration for damaged vintage photos.',
    Icon: RefreshCw,
  },
];

const LIGHT_DIALS: DialToolSpec[] = [
  { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
  { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
  { key: 'blackPoint', label: 'Black Point', shortLabel: 'Black Pt', min: -100, max: 100 },
];

const COLOR_DIALS: DialToolSpec[] = [
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
  { key: 'temperature', label: 'Temperature', shortLabel: 'Warmth', min: -100, max: 100 },
  { key: 'tint', label: 'Tint', min: -100, max: 100 },
];

const DETAIL_DIALS: DialToolSpec[] = [
  { key: 'sharpness', label: 'Sharpness', min: 0, max: 100 },
  { key: 'clarity', label: 'Clarity', min: -100, max: 100 },
  { key: 'definition', label: 'Definition', min: 0, max: 100 },
  { key: 'noiseReduction', label: 'Noise Reduction', shortLabel: 'Denoise', min: 0, max: 100 },
];

const PORTRAIT_DIALS: DialToolSpec[] = [
  { key: 'skinEnhancement', label: 'Natural Skin Enhancement', shortLabel: 'Skin', min: 0, max: 100 },
  { key: 'faceDetailRecovery', label: 'Face Detail Recovery', shortLabel: 'Face Detail', min: 0, max: 100 },
  { key: 'portraitLighting', label: 'Portrait Lighting', shortLabel: 'Lighting', min: -100, max: 100 },
];

const ASPECT_PRESETS: { id: AspectRatioPreset; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'free', label: 'Free' },
  { id: '1:1', label: '1:1' },
  { id: '4:5', label: '4:5' },
  { id: '4:3', label: '4:3' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
];

interface StudioPanelProps {
  activeCategory: ToolCategory;
  onSelectCategory: (cat: ToolCategory) => void;
  localCapabilities: LocalAiCapabilities | null;
  onClearModelCache: () => void;
  activeAiTool: AiToolId;
  upscaleFactor: 2 | 4;
  onChangeUpscaleFactor: (scale: 2 | 4) => void;
  onRunAiTool: (tool: AiToolId) => void;
  isAiRunning: boolean;
  aiResult: AiRestorationResult | null;
  baseSource: 'original' | 'ai';
  onChangeBaseSource: (source: 'original' | 'ai') => void;
  adjustments: ManualAdjustments;
  onChangeAdjustment: (key: keyof ManualAdjustments, value: number) => void;
  onResetSingleAdjustment: (key: keyof ManualAdjustments) => void;
  onCommitSnapshot: () => void;
  activeFilter: FilterId;
  filterIntensity: number;
  filterThumbnails: Partial<Record<FilterId, string>>;
  onSelectFilter: (filter: FilterId) => void;
  onChangeFilterIntensity: (intensity: number) => void;
  crop: CropTransform;
  onUpdateCrop: (updater: (prev: CropTransform) => CropTransform, commit?: boolean) => void;
  onSelectAspectRatio: (preset: AspectRatioPreset) => void;
  onResetAll: () => void;
  mobileExportContent?: ReactNode;
}

export function StudioPanel({
  activeCategory,
  onSelectCategory,
  localCapabilities,
  onClearModelCache,
  activeAiTool,
  upscaleFactor,
  onChangeUpscaleFactor,
  onRunAiTool,
  isAiRunning,
  aiResult,
  baseSource,
  onChangeBaseSource,
  adjustments,
  onChangeAdjustment,
  onResetSingleAdjustment,
  onCommitSnapshot,
  activeFilter,
  filterIntensity,
  filterThumbnails,
  onSelectFilter,
  onChangeFilterIntensity,
  crop,
  onUpdateCrop,
  onSelectAspectRatio,
  onResetAll,
  mobileExportContent,
}: StudioPanelProps) {
  const cachedCount = localCapabilities?.cachedModels.length ?? 0;

  return (
    <section
      aria-label="Photo Editing Studio"
      className="glass-panel flex flex-col-reverse rounded-2xl p-2.5 sm:p-3 lg:flex-col lg:rounded-3xl lg:p-5"
    >
      {/* Category Navigation Dock: Bottom Thumb Bar on Mobile, Top Tabs on Desktop */}
      <div className="mt-2 border-t border-slate-200/80 pt-2 lg:mt-0 lg:border-t-0 lg:border-b lg:pt-0 lg:pb-3 dark:border-white/10">
        {/* Desktop Header */}
        <div className="mb-3 hidden items-center justify-between gap-2 lg:flex">
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Studio Controls
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              iPhone-style circular dials & on-device ONNX AI
            </p>
          </div>

          <button
            type="button"
            onClick={onResetAll}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white/80 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-400 hover:text-purple-700 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset All</span>
          </button>
        </div>

        {/* Horizontal Scrollable Category Bar */}
        <div className="flex items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Editing categories"
            className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
          >
            {CATEGORY_TABS.map(({ id, label, mobileOnly, Icon }) => {
              const active = activeCategory === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectCategory(id)}
                  className={`${
                    mobileOnly ? 'inline-flex lg:hidden' : 'inline-flex'
                  } min-h-[40px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-all lg:min-h-[42px] lg:flex-row lg:gap-1.5 lg:px-3.5 lg:text-xs ${
                    active
                      ? 'border-purple-500/60 bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-[0_0_14px_rgba(139,92,246,0.3)]'
                      : 'border-slate-200 bg-white/75 text-slate-700 hover:border-purple-400/50 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onResetAll}
            title="Reset all adjustments"
            aria-label="Reset all adjustments"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white/80 px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-purple-400 hover:text-purple-700 lg:hidden dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Active Tool Workspace directly under the photo */}
      <div className="max-h-[34dvh] overflow-y-auto px-0.5 lg:mt-3.5 lg:max-h-none lg:overflow-visible">
        {activeCategory === 'ai' && (
          <div className="space-y-2.5 lg:space-y-3.5">
            {/* Compact Hardware & Cache Status */}
            <div className="rounded-xl border border-purple-500/25 bg-purple-500/8 px-3 py-2 text-xs text-slate-800 dark:border-purple-400/25 dark:bg-purple-950/30 dark:text-slate-200">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 font-semibold">
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-300" aria-hidden="true" />
                  <span className="truncate">
                    {localCapabilities?.webgpuSupported
                      ? 'WebGPU Acceleration'
                      : 'WASM CPU Mode (On-Device)'}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 opacity-85">
                    <Database className="h-3 w-3 text-blue-600 dark:text-blue-300" aria-hidden="true" />
                    {cachedCount} cached
                  </span>
                  {cachedCount > 0 && (
                    <button
                      type="button"
                      disabled={isAiRunning}
                      onClick={onClearModelCache}
                      className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-0.5 hidden text-[11px] opacity-80 lg:block">
                {localCapabilities?.webgpuSupported
                  ? `Running on ${localCapabilities.webgpuAdapterName || 'browser GPU'} with automatic WASM fallback. Photos never leave your device.`
                  : 'WebGPU unavailable on this browser/device — running locally via ONNX WASM. Photos never leave your device.'}
              </p>
            </div>

            {/* Base Source + Upscale Multiplier Compact Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {aiResult && (
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-white/10 dark:bg-black/30">
                  <button
                    type="button"
                    onClick={() => onChangeBaseSource('ai')}
                    className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                      baseSource === 'ai'
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    AI Base
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeBaseSource('original')}
                    className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                      baseSource === 'original'
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    Original
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/60 px-2.5 py-1 text-[11px] dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Upscale
                </span>
                <div className="inline-flex gap-1">
                  {([2, 4] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onChangeUpscaleFactor(s)}
                      className={`min-h-[28px] rounded-lg px-2 text-[11px] font-semibold ${
                        upscaleFactor === s
                          ? 'bg-purple-600 text-white'
                          : 'bg-slate-200/70 text-slate-700 dark:bg-white/10 dark:text-slate-300'
                      }`}
                    >
                      {s}×
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 5 Local ONNX AI Tool Buttons: Horizontal cards on mobile, full stack on desktop */}
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-1 lg:overflow-visible lg:pb-0">
              {AI_TOOLS.map(({ id, label, model, sizeNote, desc, Icon }) => {
                const isSelected = activeAiTool === id;
                const isRan = aiResult?.tool === id;

                return (
                  <button
                    key={id}
                    type="button"
                    disabled={isAiRunning}
                    onClick={() => onRunAiTool(id)}
                    className={`flex min-w-[168px] shrink-0 items-start gap-2.5 rounded-2xl border p-2.5 text-left transition-all disabled:cursor-wait disabled:opacity-60 lg:min-w-0 lg:p-3 ${
                      isSelected && isRan
                        ? 'border-purple-500 bg-purple-500/12 shadow-[0_0_16px_rgba(139,92,246,0.2)]'
                        : 'border-slate-200 bg-white/75 hover:border-purple-400/60 dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-white/[0.07]'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl lg:h-9 lg:w-9 ${
                        isSelected && isRan
                          ? 'bg-gradient-to-br from-purple-600 to-blue-600 text-white'
                          : 'bg-purple-500/12 text-purple-600 dark:text-purple-300'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-col gap-0.5 lg:flex-row lg:items-center lg:justify-between lg:gap-2">
                        <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {label}
                        </span>
                        <span className="font-mono-tabular text-[10px] text-purple-700 dark:text-purple-300">
                          {sizeNote}
                        </span>
                      </div>
                      <p className="mt-0.5 hidden text-[11px] leading-snug text-slate-600 lg:block dark:text-slate-400">
                        {model} · {desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="hidden text-[10px] leading-relaxed text-slate-500 lg:block dark:text-slate-400">
              Open-source weights download directly to your browser on first run and cache locally in IndexedDB. Models: Real-ESRGAN (BSD-3-Clause), YuNet (MIT), GFPGAN v1.4 (Apache-2.0 with upstream StyleGAN2/DFDNet notices).
            </p>
          </div>
        )}

        {activeCategory === 'light' && (
          <CircularDialStudio
            specs={LIGHT_DIALS}
            adjustments={adjustments}
            onChangeAdjustment={onChangeAdjustment}
            onResetSingleAdjustment={onResetSingleAdjustment}
            onCommitSnapshot={onCommitSnapshot}
          />
        )}

        {activeCategory === 'color' && (
          <CircularDialStudio
            specs={COLOR_DIALS}
            adjustments={adjustments}
            onChangeAdjustment={onChangeAdjustment}
            onResetSingleAdjustment={onResetSingleAdjustment}
            onCommitSnapshot={onCommitSnapshot}
          />
        )}

        {activeCategory === 'details' && (
          <CircularDialStudio
            specs={DETAIL_DIALS}
            adjustments={adjustments}
            onChangeAdjustment={onChangeAdjustment}
            onResetSingleAdjustment={onResetSingleAdjustment}
            onCommitSnapshot={onCommitSnapshot}
          />
        )}

        {activeCategory === 'portrait' && (
          <CircularDialStudio
            specs={PORTRAIT_DIALS}
            adjustments={adjustments}
            onChangeAdjustment={onChangeAdjustment}
            onResetSingleAdjustment={onResetSingleAdjustment}
            onCommitSnapshot={onCommitSnapshot}
          />
        )}

        {activeCategory === 'filters' && (
          <div className="space-y-3">
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {PROFESSIONAL_FILTERS.map((flt) => {
                const isActive = activeFilter === flt.id;
                const thumbUrl = filterThumbnails[flt.id];

                return (
                  <button
                    key={flt.id}
                    type="button"
                    onClick={() => onSelectFilter(flt.id)}
                    className={`group flex w-[68px] shrink-0 flex-col items-center gap-1 rounded-2xl border p-1 transition-all lg:w-[76px] lg:gap-1.5 lg:p-1.5 ${
                      isActive
                        ? 'border-purple-500 bg-purple-500/15 shadow-[0_0_16px_rgba(139,92,246,0.25)]'
                        : 'border-slate-200 bg-white/70 hover:border-purple-400/50 dark:border-white/10 dark:bg-white/[0.03]'
                    }`}
                  >
                    <div className="h-12 w-full overflow-hidden rounded-xl bg-slate-900 lg:h-14">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={`${flt.label} filter`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">
                          {flt.label}
                        </div>
                      )}
                    </div>
                    <span
                      className={`w-full truncate text-center text-[10px] font-semibold lg:text-[11px] ${
                        isActive
                          ? 'text-purple-700 dark:text-purple-200'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {flt.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeFilter !== 'none' && (
              <TickRulerDial
                label="Filter Strength"
                value={filterIntensity}
                min={0}
                max={100}
                unit="%"
                onChange={onChangeFilterIntensity}
                onCommit={onCommitSnapshot}
                onReset={() => {
                  onChangeFilterIntensity(100);
                  onCommitSnapshot();
                }}
              />
            )}
          </div>
        )}

        {activeCategory === 'crop' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="no-scrollbar flex flex-1 gap-1.5 overflow-x-auto">
                {ASPECT_PRESETS.map((preset) => {
                  const active = crop.aspectRatio === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectAspectRatio(preset.id)}
                      className={`min-h-[34px] shrink-0 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-purple-500 bg-purple-600 text-white'
                          : 'border-slate-200 bg-white/75 text-slate-700 hover:border-purple-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onUpdateCrop(() => DEFAULT_CROP_TRANSFORM, true)}
                className="shrink-0 text-xs font-semibold text-purple-600 hover:underline dark:text-purple-300"
              >
                Reset
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateCrop(
                    (prev) => ({
                      ...prev,
                      rotateDeg: (((prev.rotateDeg + 270) % 360) as 0 | 90 | 180 | 270),
                    }),
                    true
                  )
                }
                className="flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white/75 px-2 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-purple-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>-90°</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateCrop(
                    (prev) => ({
                      ...prev,
                      rotateDeg: (((prev.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270),
                    }),
                    true
                  )
                }
                className="flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white/75 px-2 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-purple-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>+90°</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateCrop((prev) => ({ ...prev, flipH: !prev.flipH }), true)
                }
                className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-medium transition-colors ${
                  crop.flipH
                    ? 'border-purple-500 bg-purple-600 text-white'
                    : 'border-slate-200 bg-white/75 text-slate-800 hover:border-purple-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-200'
                }`}
              >
                <FlipHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Flip H</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateCrop((prev) => ({ ...prev, flipV: !prev.flipV }), true)
                }
                className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-medium transition-colors ${
                  crop.flipV
                    ? 'border-purple-500 bg-purple-600 text-white'
                    : 'border-slate-200 bg-white/75 text-slate-800 hover:border-purple-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-200'
                }`}
              >
                <FlipVertical className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Flip V</span>
              </button>
            </div>

            <TickRulerDial
              label="Straighten"
              value={crop.straightenDeg}
              min={-45}
              max={45}
              step={0.5}
              unit="°"
              onChange={(deg) =>
                onUpdateCrop((prev) => ({ ...prev, straightenDeg: deg }), false)
              }
              onCommit={onCommitSnapshot}
              onReset={() =>
                onUpdateCrop((prev) => ({ ...prev, straightenDeg: 0 }), true)
              }
            />
          </div>
        )}

        {activeCategory === 'export' && mobileExportContent && (
          <div className="space-y-3 pb-1 lg:hidden">{mobileExportContent}</div>
        )}
      </div>
    </section>
  );
}

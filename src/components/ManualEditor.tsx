import { RotateCcw, Sliders, Sparkles, Palette } from 'lucide-react';
import { useState } from 'react';
import type {
  AutoAnalysisMetrics,
  FilterId,
  ManualAdjustments,
} from '../types/photo';
import { ZERO_ADJUSTMENTS } from '../types/photo';

export const PROFESSIONAL_FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: 'none', label: 'Original' },
  { id: 'natural', label: 'Natural' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'dramatic', label: 'Dramatic' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'bw', label: 'Black & White' },
];

interface SliderDef {
  key: keyof ManualAdjustments;
  label: string;
  min: number;
  max: number;
  group: 'Light' | 'Color' | 'Detail';
}

const SLIDER_DEFINITIONS: SliderDef[] = [
  { key: 'exposure', label: 'Exposure', min: -100, max: 100, group: 'Light' },
  { key: 'brilliance', label: 'Brilliance', min: -100, max: 100, group: 'Light' },
  { key: 'brightness', label: 'Brightness', min: -100, max: 100, group: 'Light' },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, group: 'Light' },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100, group: 'Light' },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100, group: 'Light' },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, group: 'Color' },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, group: 'Color' },
  { key: 'warmth', label: 'Warmth', min: -100, max: 100, group: 'Color' },
  { key: 'tint', label: 'Tint', min: -100, max: 100, group: 'Color' },
  { key: 'sharpness', label: 'Sharpness', min: 0, max: 100, group: 'Detail' },
  { key: 'definition', label: 'Definition', min: 0, max: 100, group: 'Detail' },
  { key: 'clarity', label: 'Clarity', min: -100, max: 100, group: 'Detail' },
  { key: 'noiseReduction', label: 'Noise Reduction', min: 0, max: 100, group: 'Detail' },
  { key: 'vignette', label: 'Vignette', min: -100, max: 100, group: 'Detail' },
];

interface ManualEditorProps {
  adjustments: ManualAdjustments;
  activeFilter: FilterId;
  filterIntensity: number;
  filterThumbnails: Partial<Record<FilterId, string>>;
  autoMetrics: AutoAnalysisMetrics | null;
  isRenderingFullRes: boolean;
  onChangeAdjustment: (key: keyof ManualAdjustments, value: number) => void;
  onResetSingleAdjustment: (key: keyof ManualAdjustments) => void;
  onResetAll: () => void;
  onRestoreAuto: () => void;
  onSelectFilter: (filter: FilterId) => void;
  onChangeFilterIntensity: (intensity: number) => void;
  onApplyFullRes: () => void;
}

export function ManualEditor({
  adjustments,
  activeFilter,
  filterIntensity,
  filterThumbnails,
  autoMetrics,
  isRenderingFullRes,
  onChangeAdjustment,
  onResetSingleAdjustment,
  onResetAll,
  onRestoreAuto,
  onSelectFilter,
  onChangeFilterIntensity,
  onApplyFullRes,
}: ManualEditorProps) {
  const [studioTab, setStudioTab] = useState<'adjust' | 'filters'>('adjust');

  const isAnyModified =
    activeFilter !== 'none' ||
    Object.keys(ZERO_ADJUSTMENTS).some(
      (k) => adjustments[k as keyof ManualAdjustments] !== 0
    );

  return (
    <section
      aria-label="Manual Photo Studio"
      className="glass-panel rounded-3xl p-5 sm:p-6"
    >
      {/* Studio Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center dark:border-white/10">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
            Manual Studio & Filters
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Fine-tune light, color, detail & filters with live preview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {autoMetrics && (
            <button
              type="button"
              onClick={onRestoreAuto}
              disabled={isRenderingFullRes}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-purple-500/25 bg-purple-500/10 px-3 py-1.5 text-xs font-semibold text-purple-700 transition-colors hover:bg-purple-500/20 disabled:opacity-50 dark:border-purple-400/30 dark:text-purple-200"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Auto Baseline</span>
            </button>
          )}

          <button
            type="button"
            onClick={onResetAll}
            disabled={!isAnyModified || isRenderingFullRes}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">Reset All</span>
          </button>
        </div>
      </div>

      {/* Studio Tabs: Adjust vs Filters */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Manual editor tools"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-black/40"
        >
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'adjust'}
            onClick={() => setStudioTab('adjust')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              studioTab === 'adjust'
                ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Adjust (15)</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'filters'}
            onClick={() => setStudioTab('filters')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              studioTab === 'filters'
                ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Filters (9)</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onApplyFullRes}
          disabled={isRenderingFullRes}
          className="inline-flex min-h-[38px] items-center justify-center rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-white/15 dark:hover:bg-white/25"
        >
          {isRenderingFullRes ? 'Rendering Full Resolution...' : 'Render Full Quality'}
        </button>
      </div>

      {/* Adjust Sliders Panel */}
      {studioTab === 'adjust' ? (
        <div className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {SLIDER_DEFINITIONS.map((slider) => {
            const val = adjustments[slider.key];
            const isModified = val !== 0;
            const displayVal = val > 0 ? `+${val}` : `${val}`;

            return (
              <div
                key={slider.key}
                className="rounded-2xl border border-slate-200/80 bg-white/60 px-3.5 py-3 dark:border-white/8 dark:bg-white/[0.03]"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor={`slider-${slider.key}`}
                    className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {slider.label}
                  </label>

                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono-tabular text-xs font-semibold ${
                        isModified
                          ? 'text-purple-600 dark:text-purple-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {displayVal}
                    </span>
                    {isModified && (
                      <button
                        type="button"
                        onClick={() => onResetSingleAdjustment(slider.key)}
                        aria-label={`Reset ${slider.label}`}
                        title={`Reset ${slider.label}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <input
                  id={`slider-${slider.key}`}
                  type="range"
                  min={slider.min}
                  max={slider.max}
                  step={1}
                  value={val}
                  onChange={(e) => onChangeAdjustment(slider.key, Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </div>
            );
          })}
        </div>
      ) : (
        /* Filters Panel */
        <div className="mt-5 space-y-5">
          <div className="flex gap-3 overflow-x-auto pb-2">
            {PROFESSIONAL_FILTERS.map((f) => {
              const selected = activeFilter === f.id;
              const thumbUrl = filterThumbnails[f.id];

              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFilter(f.id)}
                  className={`group flex shrink-0 flex-col items-center gap-2 rounded-2xl border p-2 transition-all ${
                    selected
                      ? 'border-purple-500 bg-purple-500/10 shadow-[0_0_16px_rgba(139,92,246,0.22)] dark:border-purple-400'
                      : 'border-slate-200 bg-white/60 hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-white/25'
                  }`}
                >
                  <div className="h-16 w-16 overflow-hidden rounded-xl bg-slate-900 sm:h-20 sm:w-20">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={`${f.label} filter preview`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                      />
                    ) : (
                      <div className="h-full w-full animate-pulse bg-slate-200 dark:bg-white/10" />
                    )}
                  </div>
                  <span
                    className={`whitespace-nowrap text-xs font-semibold ${
                      selected
                        ? 'text-purple-700 dark:text-purple-200'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </span>
                </button>
              );
            })}
          </div>

          {activeFilter !== 'none' && (
            <div className="rounded-2xl border border-slate-200 bg-white/60 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="mb-2 flex items-center justify-between gap-3">
                <label
                  htmlFor="filter-intensity-slider"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  Filter Strength
                </label>
                <span className="font-mono-tabular text-xs font-semibold text-purple-600 dark:text-purple-300">
                  {filterIntensity}%
                </span>
              </div>
              <input
                id="filter-intensity-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={filterIntensity}
                onChange={(e) => onChangeFilterIntensity(Number(e.target.value))}
                className="studio-slider w-full"
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

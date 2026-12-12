import { SlidersHorizontal, Sparkles, Wand2 } from 'lucide-react';
import type { EnhancementOptions, EnhancementPreset, ProcessingProgress } from '../types/photo';

interface EnhancementControlsProps {
  options: EnhancementOptions;
  isProcessing: boolean;
  hasResult: boolean;
  isDirty: boolean;
  progress: ProcessingProgress | null;
  onChangeOptions: (next: EnhancementOptions) => void;
  onProcess: () => void;
}

const PRESETS: Array<{ id: EnhancementPreset; label: string; hint: string }> = [
  { id: 'balanced', label: 'Balanced', hint: 'Natural clarity, denoise & balanced light' },
  { id: 'natural', label: 'Natural Light', hint: 'Gentle tone & subtle sharpness' },
  { id: 'crisp', label: 'Crisp Detail', hint: 'Higher definition & clean contrast' },
  { id: 'clean-only', label: 'Clean Only', hint: 'Strip metadata only, zero pixel edits' },
];

export function EnhancementControls({
  options,
  isProcessing,
  hasResult,
  isDirty,
  progress,
  onChangeOptions,
  onProcess,
}: EnhancementControlsProps) {
  const selectPreset = (preset: EnhancementPreset) => {
    if (preset === 'clean-only') {
      onChangeOptions({
        preset,
        sharpness: false,
        noiseReduction: false,
        toneAndContrast: false,
        colorCorrection: false,
      });
    } else {
      onChangeOptions({
        preset,
        sharpness: true,
        noiseReduction: true,
        toneAndContrast: true,
        colorCorrection: true,
      });
    }
  };

  const toggleOption = (key: keyof Omit<EnhancementOptions, 'preset'>) => {
    const nextVal = !options[key];
    const nextPreset = options.preset === 'clean-only' && nextVal ? 'balanced' : options.preset;
    onChangeOptions({
      ...options,
      preset: nextPreset,
      [key]: nextVal,
    });
  };

  const isCleanOnly = options.preset === 'clean-only';

  return (
    <section
      aria-label="Photo Enhancement Settings"
      className="glass-panel rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/15 text-blue-300">
            <Wand2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-white sm:text-lg">
              AI Photo Quality Enhancer
            </h3>
            <p className="text-xs text-slate-400">
              Face-faithful clarity, denoise, exposure & color balance
            </p>
          </div>
        </div>
      </div>

      {/* Preset Selector */}
      <div className="mt-4">
        <p className="mb-2.5 text-xs font-medium text-slate-300">Enhancement Mode</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PRESETS.map((p) => {
            const active = options.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                disabled={isProcessing}
                onClick={() => selectPreset(p.id)}
                className={`min-h-[44px] rounded-xl border px-3 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 disabled:opacity-50 ${
                  active
                    ? 'border-purple-400/60 bg-gradient-to-br from-purple-600/30 to-blue-600/25 text-white shadow-[0_0_18px_rgba(139,92,246,0.22)]'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/20 hover:bg-white/[0.06]'
                }`}
              >
                <span className="block whitespace-nowrap text-sm font-semibold">{p.label}</span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-400">{p.hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fine-tune Switches */}
      <div className="mt-5">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-slate-300">
          <SlidersHorizontal className="h-3.5 w-3.5 text-purple-300" aria-hidden="true" />
          <span>Enhancement Modules</span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {[
            {
              key: 'sharpness' as const,
              title: 'Sharpness & Clarity',
              desc: 'Crisp luminance detail without artificial halos',
            },
            {
              key: 'noiseReduction' as const,
              title: 'Noise Reduction',
              desc: 'Edge-preserving smoothing that protects facial features',
            },
            {
              key: 'toneAndContrast' as const,
              title: 'Brightness & Contrast',
              desc: 'Adaptive shadow recovery & balanced dynamic range',
            },
            {
              key: 'colorCorrection' as const,
              title: 'Natural Color Correction',
              desc: 'True-tone white balance & skin-safe vibrance',
            },
          ].map((item) => {
            const enabled = !isCleanOnly && options[item.key];
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={enabled}
                disabled={isProcessing}
                onClick={() => toggleOption(item.key)}
                className={`flex min-h-[54px] items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 disabled:opacity-50 ${
                  enabled
                    ? 'border-purple-400/30 bg-purple-500/[0.08]'
                    : 'border-white/8 bg-white/[0.02] hover:bg-white/[0.04]'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-100">{item.title}</p>
                  <p className="truncate text-xs text-slate-400">{item.desc}</p>
                </div>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    enabled ? 'bg-gradient-to-r from-purple-500 to-blue-500' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Action & Real Progress */}
      <div className="mt-6">
        {isProcessing && progress ? (
          <div className="rounded-2xl border border-purple-400/25 bg-purple-950/30 p-4">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-purple-100">{progress.stage}</span>
              <span className="font-mono-tabular text-xs font-semibold text-purple-300">
                {progress.percent}%
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-purple-500 via-indigo-400 to-blue-500 transition-all duration-150"
                style={{ width: `${Math.max(6, progress.percent)}%` }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onProcess}
            disabled={isProcessing}
            className="inline-flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-[0_0_26px_rgba(139,92,246,0.35)] transition-all duration-150 hover:brightness-110 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">
              {hasResult
                ? isDirty
                  ? 'Apply Updated Settings'
                  : isCleanOnly
                    ? 'Re-Clean Metadata'
                    : 'Re-Enhance Photo'
                : isCleanOnly
                  ? 'Clean Photo Metadata'
                  : 'Clean & Enhance Photo'}
            </span>
          </button>
        )}
      </div>
    </section>
  );
}

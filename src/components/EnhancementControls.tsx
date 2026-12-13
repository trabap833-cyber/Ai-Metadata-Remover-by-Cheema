import { ShieldCheck, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { AutoAnalysisMetrics, EditorMode, ProcessingProgress } from '../types/photo';

interface EnhancementControlsProps {
  mode: EditorMode;
  isProcessing: boolean;
  progress: ProcessingProgress | null;
  autoMetrics: AutoAnalysisMetrics | null;
  onSelectMode: (mode: EditorMode) => void;
}

export function EnhancementControls({
  mode,
  isProcessing,
  progress,
  autoMetrics,
  onSelectMode,
}: EnhancementControlsProps) {
  const modes: Array<{
    id: EditorMode;
    label: string;
    desc: string;
    icon: typeof Sparkles;
  }> = [
    {
      id: 'auto',
      label: 'Auto Enhance',
      desc: 'Adaptive iPhone-style balance',
      icon: Sparkles,
    },
    {
      id: 'manual',
      label: 'Edit Manually',
      desc: '15 precision sliders & 9 filters',
      icon: SlidersHorizontal,
    },
    {
      id: 'clean-only',
      label: 'Clean Metadata Only',
      desc: 'Zero pixel edits, EXIF stripped',
      icon: ShieldCheck,
    },
  ];

  return (
    <section
      aria-label="Photo Editing Mode"
      className="glass-panel rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-white/10">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
            Adaptive Local Enhancement Engine
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Deterministic pixel analysis & tone pipeline running on-device — preserves natural skin tones & facial identity
          </p>
        </div>

        {autoMetrics && (
          <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span>
              {autoMetrics.isPortraitLikely ? 'Portrait detected' : 'Scene balanced'}
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span>{autoMetrics.isLowLight ? 'Low-light recovery' : 'Daylight dynamic range'}</span>
          </div>
        )}
      </div>

      {/* Mode Switcher */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {modes.map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={isProcessing}
              onClick={() => onSelectMode(item.id)}
              className={`flex min-h-[54px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:opacity-55 ${
                active
                  ? 'border-purple-500 bg-gradient-to-br from-purple-600/15 to-blue-600/15 text-slate-900 shadow-[0_0_20px_rgba(139,92,246,0.18)] dark:border-purple-400/60 dark:from-purple-600/30 dark:to-blue-600/25 dark:text-white'
                  : 'border-slate-200 bg-white/60 text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-white/20 dark:hover:bg-white/[0.06]'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  active
                    ? 'bg-gradient-to-br from-purple-600 to-blue-600 text-white'
                    : 'bg-slate-200/80 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="block whitespace-nowrap text-sm font-semibold">{item.label}</span>
                <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {item.desc}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Live Progress */}
      {isProcessing && progress && (
        <div className="mt-4 rounded-2xl border border-purple-400/30 bg-purple-50 p-4 dark:bg-purple-950/30">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium text-purple-900 dark:text-purple-100">
              {progress.stage}
            </span>
            <span className="font-mono-tabular text-xs font-semibold text-purple-700 dark:text-purple-300">
              {progress.percent}%
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-purple-200 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-purple-500 via-indigo-400 to-blue-500 transition-all duration-150"
              style={{ width: `${Math.max(6, progress.percent)}%` }}
            />
          </div>
        </div>
      )}
    </section>
  );
}

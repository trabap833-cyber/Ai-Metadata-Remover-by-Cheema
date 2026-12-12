import { CheckCircle2, Columns2, MoveHorizontal, Sliders } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ProcessedPhotoResult, UploadedPhotoInfo } from '../types/photo';
import { formatBytes } from '../utils/imageProcessor';

interface ComparisonViewerProps {
  original: UploadedPhotoInfo;
  result: ProcessedPhotoResult;
}

type ViewMode = 'slider' | 'side-by-side';

export function ComparisonViewer({ original, result }: ComparisonViewerProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('slider');
  const [sliderPos, setSliderPos] = useState<number>(50);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  const updateSliderFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPos(Math.min(100, Math.max(0, pct)));
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSliderFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    updateSliderFromClientX(e.clientX);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer already released
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSliderPos((p) => Math.max(0, p - 4));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSliderPos((p) => Math.min(100, p + 4));
    }
  };

  const secondsText = (result.processingTimeMs / 1000).toFixed(2);

  return (
    <section aria-label="Before and After Preview" className="glass-panel rounded-3xl p-5 sm:p-6">
      {/* Success Animation Banner & Mode Switcher */}
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-4 sm:flex-row sm:items-center">
        <div key={result.id} className="animate-success-pop flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.22)]">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-white sm:text-lg">
              {result.optionsUsed.preset === 'clean-only'
                ? 'Photo Metadata Cleaned'
                : 'Photo Cleaned & Enhanced'}
            </h3>
            <p className="font-mono-tabular text-xs text-slate-300">
              Processed in {secondsText}s · {result.width} × {result.height} px ·{' '}
              {formatBytes(result.outputSizeBytes)}
            </p>
          </div>
        </div>

        {/* Interactive View Switcher */}
        <div
          role="tablist"
          aria-label="Preview layout"
          className="inline-flex self-start rounded-xl border border-white/10 bg-black/40 p-1 sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'slider'}
            onClick={() => setViewMode('slider')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              viewMode === 'slider'
                ? 'bg-gradient-to-r from-purple-600/80 to-blue-600/80 text-white shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Comparison Slider</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'side-by-side'}
            onClick={() => setViewMode('side-by-side')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              viewMode === 'side-by-side'
                ? 'bg-gradient-to-r from-purple-600/80 to-blue-600/80 text-white shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Side by Side</span>
          </button>
        </div>
      </div>

      {result.wasResizedForMemory && (
        <p className="mt-3 text-xs text-amber-200/90">
          Note: Extremely large dimensions were safely scaled to {result.width} × {result.height} px to prevent mobile browser memory limits.
        </p>
      )}

      {/* Preview Canvas */}
      <div className="mt-5">
        {viewMode === 'slider' ? (
          <div className="flex flex-col items-center">
            <div
              ref={containerRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onKeyDown={handleKeyDown}
              tabIndex={0}
              role="slider"
              aria-label="Before and after comparison slider"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(sliderPos)}
              style={{ aspectRatio: `${result.width} / ${result.height}`, touchAction: 'none' }}
              className="relative max-h-[540px] w-full max-w-full cursor-ew-resize overflow-hidden rounded-2xl border border-white/10 bg-black/60 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
            >
              {/* Enhanced Image (Base Layer) */}
              <img
                src={result.outputUrl}
                alt="Enhanced photo"
                referrerPolicy="no-referrer"
                draggable={false}
                className="pointer-events-none block h-full w-full object-contain"
              />

              {/* Original Image (Clipped Left Layer) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
              >
                <img
                  src={original.previewUrl}
                  alt="Original photo"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="block h-full w-full object-contain"
                />
              </div>

              {/* Corner Labels with Contrast Scrim */}
              <span className="pointer-events-none absolute top-3 left-3 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-medium text-slate-100 backdrop-blur-sm">
                Before
              </span>
              <span className="pointer-events-none absolute top-3 right-3 rounded-lg bg-purple-950/80 px-2.5 py-1 text-xs font-medium text-purple-100 backdrop-blur-sm">
                After
              </span>

              {/* Vertical Divider Line & Drag Handle */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white/90 shadow-[0_0_12px_rgba(168,85,247,0.85)]"
                style={{ left: `${sliderPos}%` }}
              >
                <div className="absolute top-1/2 left-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-purple-300/60 bg-[#120b24]/95 text-white shadow-[0_0_20px_rgba(139,92,246,0.65)]">
                  <MoveHorizontal className="h-4 w-4" />
                </div>
              </div>
            </div>

            <p className="mt-2.5 text-xs text-slate-400">
              Drag left or right to compare original vs enhanced pixels
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/50">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5 text-xs">
                <span className="font-semibold text-slate-200">Original</span>
                <span className="font-mono-tabular text-slate-400">
                  {original.width} × {original.height} · {formatBytes(original.sizeBytes)}
                </span>
              </div>
              <div className="flex max-h-[440px] items-center justify-center bg-black/40 p-2">
                <img
                  src={original.previewUrl}
                  alt="Original uploaded photo"
                  referrerPolicy="no-referrer"
                  className="max-h-[420px] w-full rounded-lg object-contain"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-purple-400/30 bg-black/50">
              <div className="flex items-center justify-between border-b border-purple-400/20 bg-purple-950/25 px-4 py-2.5 text-xs">
                <span className="font-semibold text-purple-200">Cleaned & Enhanced</span>
                <span className="font-mono-tabular text-purple-200/80">
                  {result.width} × {result.height} · {formatBytes(result.outputSizeBytes)}
                </span>
              </div>
              <div className="flex max-h-[440px] items-center justify-center bg-black/40 p-2">
                <img
                  src={result.outputUrl}
                  alt="Cleaned and enhanced photo"
                  referrerPolicy="no-referrer"
                  className="max-h-[420px] w-full rounded-lg object-contain"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

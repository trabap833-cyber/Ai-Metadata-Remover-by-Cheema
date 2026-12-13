import {
  AlertTriangle,
  CheckCircle2,
  Columns2,
  Cpu,
  Eye,
  Loader2,
  MoveHorizontal,
  Redo2,
  RefreshCw,
  Sliders,
  Sparkles,
  Undo2,
  XCircle,
} from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type {
  AiRestorationResult,
  ComparisonTarget,
  CropRect,
  CropTransform,
  ProcessingProgress,
  ToolCategory,
  UploadedPhotoInfo,
} from '../types/photo';
import { formatBytes } from '../utils/imageProcessor';

interface ComparisonViewerProps {
  original: UploadedPhotoInfo;
  aiResult: AiRestorationResult | null;
  livePreviewUrl: string | null;
  liveWidth: number;
  liveHeight: number;
  baseSource: 'original' | 'ai';
  activeCategory: ToolCategory;
  crop: CropTransform;
  comparisonTarget: ComparisonTarget;
  onChangeComparisonTarget: (target: ComparisonTarget) => void;
  onChangeCropRect: (rect: CropRect, commit?: boolean) => void;
  isAiRunning: boolean;
  aiProgress: ProcessingProgress | null;
  aiError: string | null;
  onRetryAi: () => void;
  onCancelAi: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

type ViewMode = 'slider' | 'side-by-side';
type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

function getAspectRatioNumeric(
  preset: CropTransform['aspectRatio'],
  naturalWidth: number,
  naturalHeight: number
): number | null {
  if (preset === 'free') return null;
  if (preset === 'original') return naturalWidth / Math.max(1, naturalHeight);
  if (preset === '1:1') return 1;
  if (preset === '4:5') return 4 / 5;
  if (preset === '4:3') return 4 / 3;
  if (preset === '16:9') return 16 / 9;
  if (preset === '9:16') return 9 / 16;
  return null;
}

export function ComparisonViewer({
  original,
  aiResult,
  livePreviewUrl,
  liveWidth,
  liveHeight,
  baseSource,
  activeCategory,
  crop,
  comparisonTarget,
  onChangeComparisonTarget,
  onChangeCropRect,
  isAiRunning,
  aiProgress,
  aiError,
  onRetryAi,
  onCancelAi,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: ComparisonViewerProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('slider');
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [isPeekingOriginal, setIsPeekingOriginal] = useState(false);

  const sliderBoxRef = useRef<HTMLDivElement | null>(null);
  const isSlidingRef = useRef(false);

  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const cropDragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startRect: CropRect;
  } | null>(null);

  const editedUrl =
    livePreviewUrl ||
    (baseSource === 'ai' && aiResult ? aiResult.url : original.previewUrl);

  const isShowingCropOverlay = activeCategory === 'crop' && viewMode === 'slider';

  const activeTarget: ComparisonTarget =
    aiResult && (comparisonTarget === 'original-vs-ai' || comparisonTarget === 'ai-vs-edited')
      ? comparisonTarget
      : 'original-vs-edited';

  const beforeUrl =
    activeTarget === 'ai-vs-edited' && aiResult ? aiResult.url : original.previewUrl;
  const afterUrl =
    activeTarget === 'original-vs-ai' && aiResult ? aiResult.url : editedUrl;

  const beforeLabel =
    activeTarget === 'ai-vs-edited' ? 'AI Restored' : 'Original';
  const afterLabel =
    activeTarget === 'original-vs-ai' ? 'AI Restored' : 'Edited';

  const updateSliderFromClientX = (clientX: number) => {
    const el = sliderBoxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPos(Math.min(100, Math.max(0, pct)));
  };

  const handleSliderPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (isShowingCropOverlay) return;
    isSlidingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isSlidingRef.current) return;
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (isSlidingRef.current) {
      isSlidingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isShowingCropOverlay) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSliderPos((p) => Math.max(0, p - 4));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSliderPos((p) => Math.min(100, p + 4));
    }
  };

  const startCropDrag = (handle: DragHandle, e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    cropDragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...crop.cropRect },
    };
  };

  const moveCropDrag = (e: PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    const stage = cropStageRef.current;
    if (!drag || !stage) return;

    const bounds = stage.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    const dx = (e.clientX - drag.startX) / bounds.width;
    const dy = (e.clientY - drag.startY) / bounds.height;
    const s = drag.startRect;
    const minSize = 0.12;

    if (drag.handle === 'move') {
      const nx = Math.max(0, Math.min(1 - s.width, s.x + dx));
      const ny = Math.max(0, Math.min(1 - s.height, s.y + dy));
      onChangeCropRect({ x: nx, y: ny, width: s.width, height: s.height }, false);
      return;
    }

    let left = s.x;
    let top = s.y;
    let right = s.x + s.width;
    let bottom = s.y + s.height;

    if (drag.handle === 'nw') {
      left = Math.max(0, Math.min(right - minSize, s.x + dx));
      top = Math.max(0, Math.min(bottom - minSize, s.y + dy));
    } else if (drag.handle === 'ne') {
      right = Math.min(1, Math.max(left + minSize, s.x + s.width + dx));
      top = Math.max(0, Math.min(bottom - minSize, s.y + dy));
    } else if (drag.handle === 'sw') {
      left = Math.max(0, Math.min(right - minSize, s.x + dx));
      bottom = Math.min(1, Math.max(top + minSize, s.y + s.height + dy));
    } else if (drag.handle === 'se') {
      right = Math.min(1, Math.max(left + minSize, s.x + s.width + dx));
      bottom = Math.min(1, Math.max(top + minSize, s.y + s.height + dy));
    }

    let w = right - left;
    let h = bottom - top;

    const targetRatio = getAspectRatioNumeric(crop.aspectRatio, liveWidth, liveHeight);
    if (targetRatio !== null) {
      const stageAspect = bounds.width / bounds.height;
      const normRatio = targetRatio / stageAspect;
      h = w / normRatio;
      if (top + h > 1) {
        h = 1 - top;
        w = h * normRatio;
      }
      if (left + w > 1) {
        w = 1 - left;
        h = w / normRatio;
      }
      if (w < minSize || h < minSize) {
        return;
      }
      if (drag.handle === 'nw' || drag.handle === 'sw') {
        left = Math.max(0, right - w);
      }
      if (drag.handle === 'nw' || drag.handle === 'ne') {
        top = Math.max(0, bottom - h);
      }
    }

    onChangeCropRect({ x: left, y: top, width: w, height: h }, false);
  };

  const endCropDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!cropDragRef.current) return;
    cropDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    onChangeCropRect(crop.cropRect, true);
  };

  const previewAspect = `${Math.max(1, liveWidth)} / ${Math.max(1, liveHeight)}`;

  return (
    <section
      aria-label="Live Studio Preview"
      className="glass-panel flex h-full flex-col rounded-2xl p-2 sm:rounded-3xl sm:p-3.5 lg:h-auto lg:p-4"
    >
      {/* Compact Studio Top Controls */}
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1.5 sm:mb-2.5 sm:gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo edit"
            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-xl border border-slate-200 bg-white/80 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[38px] sm:min-w-[38px] dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo edit"
            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-xl border border-slate-200 bg-white/80 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[38px] sm:min-w-[38px] dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onPointerDown={() => setIsPeekingOriginal(true)}
            onPointerUp={() => setIsPeekingOriginal(false)}
            onPointerLeave={() => setIsPeekingOriginal(false)}
            onPointerCancel={() => setIsPeekingOriginal(false)}
            title="Hold to view original photo"
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium select-none transition-colors sm:min-h-[38px] ${
              isPeekingOriginal
                ? 'border-purple-500 bg-purple-600 text-white'
                : 'border-slate-200 bg-white/80 text-slate-700 hover:bg-slate-100 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden whitespace-nowrap sm:inline">Hold Original</span>
          </button>

          <span className="font-mono-tabular hidden text-[11px] text-slate-500 md:inline dark:text-slate-400">
            {liveWidth} × {liveHeight} px
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {aiResult && (
            <div
              role="group"
              aria-label="3-way comparison target"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/10 dark:bg-black/40"
            >
              <button
                type="button"
                onClick={() => onChangeComparisonTarget('original-vs-edited')}
                className={`min-h-[30px] rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  activeTarget === 'original-vs-edited'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Orig / Edit
              </button>
              <button
                type="button"
                onClick={() => onChangeComparisonTarget('original-vs-ai')}
                className={`min-h-[30px] rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  activeTarget === 'original-vs-ai'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Orig / AI
              </button>
              <button
                type="button"
                onClick={() => onChangeComparisonTarget('ai-vs-edited')}
                className={`min-h-[30px] rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  activeTarget === 'ai-vs-edited'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                AI / Edit
              </button>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Comparison view mode"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/10 dark:bg-black/40"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'slider'}
              onClick={() => setViewMode('slider')}
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                viewMode === 'slider'
                  ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Sliders className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Slider</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'side-by-side'}
              onClick={() => setViewMode('side-by-side')}
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                viewMode === 'side-by-side'
                  ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Columns2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Split</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Viewport Canvas */}
      {viewMode === 'slider' ? (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-slate-950 p-1 sm:p-2">
          <div
            ref={(el) => {
              sliderBoxRef.current = el;
              cropStageRef.current = el;
            }}
            onPointerDown={handleSliderPointerDown}
            onPointerMove={handleSliderPointerMove}
            onPointerUp={handleSliderPointerUp}
            onPointerCancel={handleSliderPointerUp}
            onKeyDown={handleKeyDown}
            tabIndex={0}
            role={isShowingCropOverlay ? 'region' : 'slider'}
            aria-label={
              isShowingCropOverlay
                ? 'Interactive crop frame'
                : 'Before and after comparison slider'
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(sliderPos)}
            style={{ aspectRatio: previewAspect, touchAction: 'none' }}
            className={`relative h-full max-h-full w-auto max-w-full overflow-hidden rounded-xl select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 lg:h-auto lg:w-full lg:max-h-[64vh] ${
              isShowingCropOverlay ? 'cursor-default' : 'cursor-ew-resize'
            }`}
          >
            {isPeekingOriginal ? (
              <>
                <img
                  src={original.previewUrl}
                  alt="Original photo preview"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="pointer-events-none block h-full w-full object-contain"
                />
                <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg bg-black/80 px-2.5 py-1 text-[11px] font-semibold text-white">
                  Original Photo
                </span>
              </>
            ) : isShowingCropOverlay ? (
              <>
                <img
                  src={editedUrl}
                  alt="Photo crop workspace"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="pointer-events-none block h-full w-full object-contain"
                />

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-black/55"
                  style={{
                    clipPath: `polygon(
                      0% 0%, 100% 0%, 100% 100%, 0% 100%,
                      0% ${crop.cropRect.y * 100}%,
                      ${crop.cropRect.x * 100}% ${crop.cropRect.y * 100}%,
                      ${crop.cropRect.x * 100}% ${(crop.cropRect.y + crop.cropRect.height) * 100}%,
                      ${(crop.cropRect.x + crop.cropRect.width) * 100}% ${(crop.cropRect.y + crop.cropRect.height) * 100}%,
                      ${(crop.cropRect.x + crop.cropRect.width) * 100}% ${crop.cropRect.y * 100}%,
                      0% ${crop.cropRect.y * 100}%
                    )`,
                  }}
                />

                <div
                  onPointerDown={(e) => startCropDrag('move', e)}
                  onPointerMove={moveCropDrag}
                  onPointerUp={endCropDrag}
                  onPointerCancel={endCropDrag}
                  style={{
                    left: `${crop.cropRect.x * 100}%`,
                    top: `${crop.cropRect.y * 100}%`,
                    width: `${crop.cropRect.width * 100}%`,
                    height: `${crop.cropRect.height * 100}%`,
                    touchAction: 'none',
                  }}
                  className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                >
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }).map((_, idx) => (
                      <div key={idx} className="border border-white/25" />
                    ))}
                  </div>

                  {(
                    [
                      ['nw', '-top-2 -left-2 cursor-nwse-resize'],
                      ['ne', '-top-2 -right-2 cursor-nesw-resize'],
                      ['sw', '-bottom-2 -left-2 cursor-nesw-resize'],
                      ['se', '-bottom-2 -right-2 cursor-nwse-resize'],
                    ] as const
                  ).map(([handle, posClass]) => (
                    <div
                      key={handle}
                      onPointerDown={(e) => startCropDrag(handle, e)}
                      onPointerMove={moveCropDrag}
                      onPointerUp={endCropDrag}
                      onPointerCancel={endCropDrag}
                      className={`absolute h-5 w-5 rounded-full border-2 border-purple-600 bg-white shadow ${posClass}`}
                    />
                  ))}
                </div>
              </>
            ) : (
              <>
                <img
                  src={afterUrl}
                  alt={afterLabel}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="pointer-events-none block h-full w-full object-contain"
                />

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                >
                  <img
                    src={beforeUrl}
                    alt={beforeLabel}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="block h-full w-full object-contain"
                  />
                </div>

                <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg bg-black/75 px-2.5 py-1 text-[11px] font-medium text-slate-100 backdrop-blur-sm">
                  {beforeLabel}
                </span>
                <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-lg bg-purple-950/85 px-2.5 py-1 text-[11px] font-medium text-purple-100 backdrop-blur-sm">
                  {afterLabel}
                </span>

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white/95 shadow-[0_0_12px_rgba(168,85,247,0.85)]"
                  style={{ left: `${sliderPos}%` }}
                >
                  <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-purple-300/75 bg-[#120b24]/95 text-white shadow-[0_0_18px_rgba(139,92,246,0.7)]">
                    <MoveHorizontal className="h-4 w-4" />
                  </div>
                </div>
              </>
            )}

          </div>
        </div>
      ) : (
        <div
          className={`grid min-h-0 flex-1 gap-2 overflow-y-auto ${
            aiResult && activeTarget === 'original-vs-edited'
              ? 'grid-cols-2 sm:grid-cols-3'
              : 'grid-cols-2'
          }`}
        >
          <div className="flex flex-col overflow-hidden rounded-xl border border-white/10 bg-slate-950">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-slate-900 px-2.5 py-1 text-[11px]">
              <span className="font-semibold text-slate-100">Original</span>
              <span className="font-mono-tabular hidden text-slate-400 sm:inline">
                {original.width} × {original.height} · {formatBytes(original.sizeBytes)}
              </span>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center p-1 lg:max-h-[54vh]">
              <img
                src={original.previewUrl}
                alt="Original photo"
                referrerPolicy="no-referrer"
                className="max-h-full w-full object-contain lg:max-h-[50vh]"
              />
            </div>
          </div>

          {aiResult && (
            <div className="flex flex-col overflow-hidden rounded-xl border border-indigo-400/35 bg-slate-950">
              <div className="flex shrink-0 items-center justify-between border-b border-indigo-400/20 bg-indigo-950/60 px-2.5 py-1 text-[11px]">
                <span className="font-semibold text-indigo-100">AI Restored</span>
                <span className="font-mono-tabular hidden text-indigo-200 sm:inline">
                  {aiResult.width} × {aiResult.height}
                </span>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center p-1 lg:max-h-[54vh]">
                <img
                  src={aiResult.url}
                  alt="AI restored photo"
                  referrerPolicy="no-referrer"
                  className="max-h-full w-full object-contain lg:max-h-[50vh]"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col overflow-hidden rounded-xl border border-purple-400/40 bg-slate-950">
            <div className="flex shrink-0 items-center justify-between border-b border-purple-400/25 bg-purple-950/70 px-2.5 py-1 text-[11px]">
              <span className="font-semibold text-purple-100">Edited</span>
              <span className="font-mono-tabular hidden text-purple-200 sm:inline">
                {liveWidth} × {liveHeight} px
              </span>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center p-1 lg:max-h-[54vh]">
              <img
                src={editedUrl}
                alt="Manually edited photo"
                referrerPolicy="no-referrer"
                className="max-h-full w-full object-contain lg:max-h-[50vh]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Non-blocking Local ONNX AI Progress Bar */}
      {isAiRunning && (
        <div
          role="status"
          className="mt-2 shrink-0 rounded-xl border border-purple-500/35 bg-purple-50 px-2.5 py-2 text-xs text-purple-950 sm:px-3 dark:border-purple-400/35 dark:bg-purple-950/45 dark:text-purple-100"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-purple-600 dark:text-purple-300" aria-hidden="true" />
              <span className="truncate text-[11px] font-semibold sm:text-xs">
                {aiProgress?.stage || 'Running On-Device ONNX AI...'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {typeof aiProgress?.percent === 'number' && (
                <span className="font-mono-tabular text-[11px] font-semibold text-purple-700 sm:text-xs dark:text-purple-200">
                  {aiProgress.percent}%
                </span>
              )}
              <button
                type="button"
                onClick={onCancelAi}
                className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-purple-400/40 bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-purple-900 transition-colors hover:bg-white dark:bg-black/30 dark:text-purple-100 dark:hover:bg-black/50"
              >
                <XCircle className="h-3 w-3" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
          {aiProgress?.detail && (
            <p className="mt-0.5 hidden truncate text-[11px] opacity-85 sm:block">{aiProgress.detail}</p>
          )}
          {typeof aiProgress?.percent === 'number' && (
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-purple-200 dark:bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-purple-600 to-blue-600 transition-all duration-150"
                style={{ width: `${aiProgress.percent}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Honest On-Device AI Status / Error Notice Bar */}
      {!isAiRunning && aiResult && !aiError && (
        <div className="mt-2 flex shrink-0 flex-col gap-0.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-800 sm:px-3 sm:py-2 sm:text-xs dark:text-emerald-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
              <span className="truncate">
                <strong>{aiResult.modelUsed}</strong> · {(aiResult.processingMs / 1000).toFixed(1)}s
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-[11px] opacity-90">
              <span className="inline-flex items-center gap-1 font-mono-tabular">
                <Cpu className="h-3 w-3" aria-hidden="true" />
                {aiResult.backend === 'webgpu' ? 'WebGPU' : 'WASM'}
              </span>
              <span className="hidden items-center gap-1 sm:inline-flex">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {baseSource === 'ai' ? 'AI Base' : 'Original'}
              </span>
            </div>
          </div>
          {aiResult.note && (
            <p className="hidden text-[11px] opacity-85 lg:block">{aiResult.note}</p>
          )}
        </div>
      )}

      {aiError && (
        <div
          role="alert"
          className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 sm:px-3 sm:py-2 sm:text-xs dark:border-amber-400/35 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate font-semibold">AI Operation Did Not Complete — Manual Studio Active</p>
              <p className="truncate text-[11px] opacity-90">{aiError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetryAi}
            disabled={isAiRunning}
            className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-white disabled:opacity-50 dark:bg-black/30 dark:text-amber-100 dark:hover:bg-black/50"
          >
            <RefreshCw className={`h-3 w-3 ${isAiRunning ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}
    </section>
  );
}

import {
  Aperture,
  Contrast,
  Droplet,
  Eclipse,
  Flame,
  Focus,
  RotateCcw,
  ScanFace,
  SlidersHorizontal,
  Sparkles,
  Sun,
  SunDim,
  Thermometer,
  Wand2,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { ManualAdjustments } from '../types/photo';

export interface DialToolSpec {
  key: keyof ManualAdjustments;
  label: string;
  shortLabel?: string;
  min: number;
  max: number;
}

const TOOL_ICONS: Record<keyof ManualAdjustments, typeof Sun> = {
  exposure: Sun,
  brightness: SunDim,
  contrast: Contrast,
  highlights: Sparkles,
  shadows: Eclipse,
  blackPoint: Aperture,
  saturation: Droplet,
  vibrance: Wand2,
  temperature: Thermometer,
  tint: Flame,
  sharpness: Focus,
  clarity: SlidersHorizontal,
  definition: Sparkles,
  noiseReduction: Aperture,
  skinEnhancement: ScanFace,
  faceDetailRecovery: Focus,
  portraitLighting: Sun,
};

interface TickRulerDialProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (nextVal: number) => void;
  onCommit: () => void;
  onReset?: () => void;
}

/**
 * Tactile iPhone Photos-inspired horizontal rotating tick-mark dial ruler.
 * Dragging left/right spins the tick scale beneath a fixed glowing center needle.
 */
export function TickRulerDial({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  onCommit,
  onReset,
}: TickRulerDialProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startValue: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const pxPerStep = step < 1 ? 8 : 2.6;
  const clampedValue = Math.min(max, Math.max(min, value));
  const isModified = Math.abs(clampedValue) > 0.001;

  const snapValue = (raw: number) => {
    const snapped = Math.round(raw / step) * step;
    const rounded = step < 1 ? Math.round(snapped * 10) / 10 : Math.round(snapped);
    return Math.min(max, Math.max(min, rounded));
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startValue: clampedValue,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    // Dragging left increases value (like spinning an iPhone dial wheel), dragging right decreases
    const deltaPx = drag.startX - e.clientX;
    const deltaUnits = (deltaPx / pxPerStep) * step;
    const next = snapValue(drag.startValue + deltaUnits);
    if (next !== clampedValue) {
      onChange(next);
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
    onCommit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const coarse = e.shiftKey ? step * 5 : step;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(snapValue(clampedValue + coarse));
      onCommit();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(snapValue(clampedValue - coarse));
      onCommit();
    } else if (e.key === '0' || e.key === 'Home') {
      e.preventDefault();
      onChange(0);
      onCommit();
    }
  };

  // Generate tick marks relative to current value (centered around needle)
  const tickSpacingPx = 9;
  const unitsPerTick = step < 1 ? 1.5 : 5;
  const totalTicksHalf = 22;
  const centerTickOffset = (clampedValue / unitsPerTick) * tickSpacingPx;

  const formattedVal =
    clampedValue > 0 ? `+${clampedValue}${unit}` : `${clampedValue}${unit}`;

  const accentColor =
    clampedValue > 0
      ? 'text-amber-500 dark:text-amber-300'
      : clampedValue < 0
        ? 'text-sky-600 dark:text-sky-300'
        : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="select-none">
      {/* Active Tool Header + Reset */}
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {label}
          </span>
          <span className={`font-mono-tabular text-xs font-bold ${accentColor}`}>
            {formattedVal}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isModified && onReset && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-slate-200 bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-purple-400 hover:text-purple-700 dark:border-white/12 dark:bg-white/8 dark:text-slate-200 dark:hover:bg-white/15"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>0</span>
            </button>
          )}
          <span className="hidden text-[10px] text-slate-400 sm:inline dark:text-slate-500">
            Swipe dial left / right
          </span>
        </div>
      </div>

      {/* Curved iPhone-style Tick Wheel Container */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label} dial`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clampedValue}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => {
          onChange(0);
          onCommit();
        }}
        onKeyDown={handleKeyDown}
        style={{ touchAction: 'none' }}
        className={`relative h-11 w-full overflow-hidden rounded-2xl border bg-slate-100/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:bg-black/45 ${
          isDragging
            ? 'cursor-grabbing border-purple-500/70'
            : 'cursor-grab border-slate-200/90 hover:border-purple-400/50 dark:border-white/10'
        }`}
      >
        {/* Subtle 3D cylindrical edge fade */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-slate-100 via-transparent to-slate-100 dark:from-[#0b0714] dark:via-transparent dark:to-[#0b0714]"
          style={{ opacity: 0.92 }}
        />

        {/* Fixed Center Indicator Needle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1.5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center justify-between"
        >
          <span
            className={`h-1.5 w-1.5 rotate-45 ${
              clampedValue > 0
                ? 'bg-amber-400'
                : clampedValue < 0
                  ? 'bg-sky-400'
                  : 'bg-purple-500 dark:bg-white'
            }`}
          />
          <span
            className={`h-6 w-[2.5px] rounded-full shadow-sm ${
              clampedValue > 0
                ? 'bg-amber-400 shadow-amber-400/50'
                : clampedValue < 0
                  ? 'bg-sky-400 shadow-sky-400/50'
                  : 'bg-purple-600 dark:bg-white'
            }`}
          />
        </div>

        {/* Scrolling Tick Marks */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div
            className="relative flex h-full items-center"
            style={{
              transform: `translate3d(${-centerTickOffset}px, 0, 0)`,
              willChange: 'transform',
            }}
          >
            {Array.from({ length: totalTicksHalf * 2 + 1 }).map((_, idx) => {
              const tickNum = idx - totalTicksHalf;
              const tickValue = tickNum * unitsPerTick;
              const outOfRange = tickValue < min || tickValue > max;
              const isZero = tickNum === 0;
              const isMajor = tickNum % 4 === 0;
              const isActiveSide =
                (clampedValue > 0 && tickValue >= 0 && tickValue <= clampedValue) ||
                (clampedValue < 0 && tickValue <= 0 && tickValue >= clampedValue);

              return (
                <div
                  key={tickNum}
                  style={{ left: `${tickNum * tickSpacingPx}px` }}
                  className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                >
                  <div
                    className={`rounded-full transition-colors ${
                      outOfRange
                        ? 'h-2 w-[1px] bg-slate-300/35 dark:bg-white/10'
                        : isZero
                          ? 'h-5 w-[2px] bg-purple-600 dark:bg-purple-300'
                          : isMajor
                            ? isActiveSide
                              ? clampedValue > 0
                                ? 'h-4 w-[2px] bg-amber-400'
                                : 'h-4 w-[2px] bg-sky-400'
                              : 'h-4 w-[1.5px] bg-slate-500/80 dark:bg-slate-300/75'
                            : isActiveSide
                              ? clampedValue > 0
                                ? 'h-2.5 w-[1.5px] bg-amber-400/80'
                                : 'h-2.5 w-[1.5px] bg-sky-400/80'
                              : 'h-2.5 w-[1px] bg-slate-400/70 dark:bg-slate-500/70'
                    }`}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface CircularDialStudioProps {
  specs: DialToolSpec[];
  adjustments: ManualAdjustments;
  onChangeAdjustment: (key: keyof ManualAdjustments, value: number) => void;
  onResetSingleAdjustment: (key: keyof ManualAdjustments) => void;
  onCommitSnapshot: () => void;
}

/**
 * iPhone Photos-style Circular Ring Tools + Active Tick-Ruler Dial.
 * Keeps all tools in one compact horizontal row right under the photo so the image stays in view.
 */
export function CircularDialStudio({
  specs,
  adjustments,
  onChangeAdjustment,
  onResetSingleAdjustment,
  onCommitSnapshot,
}: CircularDialStudioProps) {
  const [selectedKey, setSelectedKey] = useState<keyof ManualAdjustments>(specs[0].key);

  useEffect(() => {
    if (!specs.some((s) => s.key === selectedKey)) {
      setSelectedKey(specs[0].key);
    }
  }, [selectedKey, specs]);

  const activeSpec = specs.find((s) => s.key === selectedKey) ?? specs[0];
  const activeValue = adjustments[activeSpec.key];

  // SVG Ring geometry
  const size = 50;
  const strokeWidth = 2.75;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="space-y-2.5">
      {/* Circular Ring Tools Strip */}
      <div
        role="listbox"
        aria-label="Circular adjustment dials"
        className="no-scrollbar -mx-1 flex items-start gap-2.5 overflow-x-auto px-1 pt-0.5 pb-1"
      >
        {specs.map((item) => {
          const val = adjustments[item.key];
          const isSelected = item.key === activeSpec.key;
          const isPositive = val > 0;
          const isNegative = val < 0;
          const isModified = val !== 0;

          const rangeSpan = item.min < 0 ? Math.max(Math.abs(item.min), item.max) : item.max;
          const fraction = Math.min(1, Math.abs(val) / Math.max(1, rangeSpan));
          const arcLength = fraction * circumference;

          const Icon = TOOL_ICONS[item.key] ?? Sparkles;

          const strokeColor = isPositive
            ? '#f59e0b'
            : isNegative
              ? '#38bdf8'
              : isSelected
                ? '#a855f7'
                : 'transparent';

          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => {
                if (isSelected && isModified) {
                  // Tap an already-selected modified ring to quickly toggle/reset if desired? Better: double-tap resets, single tap keeps active
                  setSelectedKey(item.key);
                } else {
                  setSelectedKey(item.key);
                }
              }}
              onDoubleClick={() => onResetSingleAdjustment(item.key)}
              title={`${item.label} (${val > 0 ? `+${val}` : val}) · Double-tap to reset`}
              className="group flex min-w-[58px] shrink-0 flex-col items-center gap-1 focus-visible:outline-none"
            >
              <div
                className={`relative flex h-[50px] w-[50px] items-center justify-center rounded-full transition-transform duration-150 active:scale-95 ${
                  isSelected
                    ? 'bg-purple-600/15 shadow-[0_0_16px_rgba(168,85,247,0.35)] dark:bg-white/12'
                    : 'bg-slate-200/70 group-hover:bg-slate-200 dark:bg-white/[0.06] dark:group-hover:bg-white/12'
                }`}
              >
                <svg
                  width={size}
                  height={size}
                  viewBox={`0 0 ${size} ${size}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                >
                  {/* Background Ring Track */}
                  <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={isSelected ? 2 : 1.5}
                    className={
                      isSelected
                        ? 'text-purple-500/45 dark:text-white/30'
                        : 'text-slate-300 dark:text-white/15'
                    }
                  />

                  {/* Value Progress Arc (Clockwise for +, Counter-Clockwise for -) */}
                  {isModified && (
                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={radius}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                      strokeDasharray={`${arcLength} ${circumference}`}
                      transform={
                        isNegative
                          ? `rotate(-90 ${size / 2} ${size / 2}) scale(-1 1) translate(${-size} 0)`
                          : `rotate(-90 ${size / 2} ${size / 2})`
                      }
                    />
                  )}
                </svg>

                {/* Center Readout: Signed number when adjusted or active, crisp icon otherwise */}
                {isModified ? (
                  <span
                    className={`font-mono-tabular relative z-10 text-xs font-bold ${
                      isPositive
                        ? 'text-amber-600 dark:text-amber-300'
                        : 'text-sky-600 dark:text-sky-300'
                    }`}
                  >
                    {val > 0 ? `+${val}` : val}
                  </span>
                ) : (
                  <Icon
                    className={`relative z-10 h-4 w-4 transition-colors ${
                      isSelected
                        ? 'text-purple-700 dark:text-white'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </div>

              <span
                className={`max-w-[66px] truncate text-[10px] font-semibold tracking-tight ${
                  isSelected
                    ? 'text-purple-700 dark:text-white'
                    : isModified
                      ? isPositive
                        ? 'text-amber-600 dark:text-amber-300'
                        : 'text-sky-600 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.shortLabel || item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Rotating Tick-Mark Dial Ruler directly below the Circular Tools */}
      <TickRulerDial
        label={activeSpec.label}
        value={activeValue}
        min={activeSpec.min}
        max={activeSpec.max}
        onChange={(nextVal) => onChangeAdjustment(activeSpec.key, nextVal)}
        onCommit={onCommitSnapshot}
        onReset={() => onResetSingleAdjustment(activeSpec.key)}
      />
    </div>
  );
}

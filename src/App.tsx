import { Cpu, Moon, ShieldCheck, Sparkles, Sun, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ComparisonViewer } from './components/ComparisonViewer';
import { DownloadPanel } from './components/DownloadPanel';
import { EnhancementControls } from './components/EnhancementControls';
import { IntroScreen } from './components/IntroScreen';
import { ManualEditor, PROFESSIONAL_FILTERS } from './components/ManualEditor';
import { MetadataReport } from './components/MetadataReport';
import { UploadZone } from './components/UploadZone';
import {
  ZERO_ADJUSTMENTS,
  type AutoAnalysisMetrics,
  type EditPipelineConfig,
  type EditorMode,
  type FilterId,
  type ManualAdjustments,
  type OutputFormat,
  type ProcessedPhotoResult,
  type ProcessingProgress,
  type UploadedPhotoInfo,
} from './types/photo';
import {
  createPreviewWorkingAssets,
  generateFilterThumbnails,
  inspectUploadedPhoto,
  processPhotoFullResolution,
  renderLivePreviewDataUrl,
  terminatePreviewWorker,
  type PreviewWorkingAssets,
} from './utils/imageProcessor';
import type { PreservedProvenance } from './utils/metadataCleaner';

type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'ai_photo_cleaner_theme';

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'dark';
}

export default function App() {
  const [showIntro, setShowIntro] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  const [photo, setPhoto] = useState<UploadedPhotoInfo | null>(null);
  const [preservedProvenance, setPreservedProvenance] = useState<PreservedProvenance | null>(null);
  const [workingAssets, setWorkingAssets] = useState<PreviewWorkingAssets | null>(null);

  const [mode, setMode] = useState<EditorMode>('auto');
  const [adjustments, setAdjustments] = useState<ManualAdjustments>(ZERO_ADJUSTMENTS);
  const [activeFilter, setActiveFilter] = useState<FilterId>('none');
  const [filterIntensity, setFilterIntensity] = useState<number>(100);
  const [stripPersonalMetadata, setStripPersonalMetadata] = useState<boolean>(true);
  const [preserveProvenance, setPreserveProvenance] = useState<boolean>(true);

  const [autoMetrics, setAutoMetrics] = useState<AutoAnalysisMetrics | null>(null);
  const [filterThumbnails, setFilterThumbnails] = useState<Partial<Record<FilterId, string>>>({});
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [needsFullResSync, setNeedsFullResSync] = useState<boolean>(false);

  const [outputFormat, setOutputFormat] = useState<OutputFormat>('image/jpeg');
  const [isInspecting, setIsInspecting] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<ProcessingProgress | null>(null);
  const [result, setResult] = useState<ProcessedPhotoResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const photoUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<number>(0);

  // Coalesced live preview worker queue refs
  const previewBusyRef = useRef(false);
  const pendingPreviewConfigRef = useRef<{
    config: EditPipelineConfig;
    wb: { r: number; g: number; b: number };
  } | null>(null);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const revokePhotoUrl = useCallback(() => {
    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current);
      photoUrlRef.current = null;
    }
  }, []);

  const revokeResultUrl = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokePhotoUrl();
      revokeResultUrl();
      terminatePreviewWorker();
    };
  }, [revokePhotoUrl, revokeResultUrl]);

  const handleIntroComplete = useCallback(() => {
    setShowIntro(false);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const getAutoWb = useCallback(
    (metrics: AutoAnalysisMetrics | null) =>
      metrics
        ? { r: metrics.wbGainR, g: metrics.wbGainG, b: metrics.wbGainB }
        : { r: 1, g: 1, b: 1 },
    []
  );

  const runFullResolution = useCallback(
    async (params: {
      targetPhoto: UploadedPhotoInfo;
      targetProvenance: PreservedProvenance;
      config: EditPipelineConfig;
      targetFormat: OutputFormat;
      analyzeMode: 'analyze-and-process' | 'process-only';
      metricsSnapshot: AutoAnalysisMetrics | null;
      assetsSnapshot: PreviewWorkingAssets | null;
    }): Promise<ProcessedPhotoResult | null> => {
      const {
        targetPhoto,
        targetProvenance,
        config,
        targetFormat,
        analyzeMode,
        metricsSnapshot,
        assetsSnapshot,
      } = params;

      const runId = ++activeRunIdRef.current;
      setIsProcessing(true);
      setError(null);
      setProgress({ stage: 'Preparing browser enhancement engine', percent: 5 });

      try {
        const processed = await processPhotoFullResolution({
          photo: targetPhoto,
          preserved: targetProvenance,
          config,
          outputFormat: targetFormat,
          analyzeMode,
          autoWb: getAutoWb(metricsSnapshot),
          onProgress: (p) => {
            if (activeRunIdRef.current === runId) {
              setProgress(p);
            }
          },
        });

        if (activeRunIdRef.current !== runId) {
          URL.revokeObjectURL(processed.outputUrl);
          return null;
        }

        revokeResultUrl();
        resultUrlRef.current = processed.outputUrl;
        setResult(processed);
        setLivePreviewUrl(null);
        setNeedsFullResSync(false);

        if (processed.autoMetrics) {
          setAutoMetrics(processed.autoMetrics);
          setAdjustments(processed.autoMetrics.recommendedAdjustments);

          // Generate real filter thumbnails from the uploaded photo
          if (assetsSnapshot) {
            const thumbWb = {
              r: processed.autoMetrics.wbGainR,
              g: processed.autoMetrics.wbGainG,
              b: processed.autoMetrics.wbGainB,
            };
            void generateFilterThumbnails({
              thumbImageData: assetsSnapshot.thumbImageData,
              baseConfig: {
                ...config,
                mode: 'manual',
                adjustments: processed.autoMetrics.recommendedAdjustments,
              },
              autoWb: thumbWb,
              filterIds: PROFESSIONAL_FILTERS.map((f) => f.id),
            }).then((thumbs) => {
              if (activeRunIdRef.current === runId) {
                setFilterThumbnails(thumbs);
              }
            });
          }
        }

        return processed;
      } catch (err) {
        if (activeRunIdRef.current === runId) {
          setError(err instanceof Error ? err.message : 'Unable to process this photo.');
        }
        return null;
      } finally {
        if (activeRunIdRef.current === runId) {
          setIsProcessing(false);
          setProgress(null);
        }
      }
    },
    [getAutoWb, revokeResultUrl]
  );

  const scheduleLivePreview = useCallback(
    (nextConfig: EditPipelineConfig, metricsSnapshot: AutoAnalysisMetrics | null, assets: PreviewWorkingAssets | null) => {
      if (!assets) return;

      const wb = getAutoWb(metricsSnapshot);
      pendingPreviewConfigRef.current = { config: nextConfig, wb };

      if (previewBusyRef.current) return;

      const flush = async () => {
        if (!pendingPreviewConfigRef.current || !assets) {
          previewBusyRef.current = false;
          return;
        }
        previewBusyRef.current = true;
        const job = pendingPreviewConfigRef.current;
        pendingPreviewConfigRef.current = null;

        try {
          const url = await renderLivePreviewDataUrl({
            previewImageData: assets.previewImageData,
            config: job.config,
            autoWb: job.wb,
          });
          if (url) {
            setLivePreviewUrl(url);
          }
        } catch {
          // Ignore transient preview error
        }

        if (pendingPreviewConfigRef.current) {
          void flush();
        } else {
          previewBusyRef.current = false;
        }
      };

      void flush();
    },
    [getAutoWb]
  );

  const handleSelectFile = useCallback(
    async (file: File) => {
      activeRunIdRef.current++;
      setError(null);
      setIsInspecting(true);

      try {
        const { info, preserved } = await inspectUploadedPhoto(file);
        const assets = await createPreviewWorkingAssets(info);

        revokePhotoUrl();
        revokeResultUrl();

        photoUrlRef.current = info.previewUrl;
        setPhoto(info);
        setPreservedProvenance(preserved);
        setWorkingAssets(assets);
        setResult(null);
        setLivePreviewUrl(null);
        setFilterThumbnails({});
        setAutoMetrics(null);
        setMode('auto');
        setAdjustments(ZERO_ADJUSTMENTS);
        setActiveFilter('none');
        setFilterIntensity(100);
        setNeedsFullResSync(false);

        const preferredFormat: OutputFormat =
          info.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
        setOutputFormat(preferredFormat);
        setIsInspecting(false);

        // Automatic professional enhancement runs immediately by default
        await runFullResolution({
          targetPhoto: info,
          targetProvenance: preserved,
          config: {
            mode: 'auto',
            adjustments: ZERO_ADJUSTMENTS,
            filter: 'none',
            filterIntensity: 100,
            stripPersonalMetadata,
            preserveProvenance,
          },
          targetFormat: preferredFormat,
          analyzeMode: 'analyze-and-process',
          metricsSnapshot: null,
          assetsSnapshot: assets,
        });
      } catch (err) {
        setIsInspecting(false);
        setError(err instanceof Error ? err.message : 'Failed to load photo.');
      }
    },
    [
      preserveProvenance,
      revokePhotoUrl,
      revokeResultUrl,
      runFullResolution,
      stripPersonalMetadata,
    ]
  );

  const handleRemovePhoto = useCallback(() => {
    activeRunIdRef.current++;
    pendingPreviewConfigRef.current = null;
    revokePhotoUrl();
    revokeResultUrl();
    setPhoto(null);
    setPreservedProvenance(null);
    setWorkingAssets(null);
    setResult(null);
    setLivePreviewUrl(null);
    setFilterThumbnails({});
    setAutoMetrics(null);
    setMode('auto');
    setAdjustments(ZERO_ADJUSTMENTS);
    setActiveFilter('none');
    setFilterIntensity(100);
    setNeedsFullResSync(false);
    setProgress(null);
    setIsProcessing(false);
    setError(null);
  }, [revokePhotoUrl, revokeResultUrl]);

  const handleSelectMode = useCallback(
    (nextMode: EditorMode) => {
      if (!photo || !preservedProvenance || isProcessing) return;
      setMode(nextMode);

      if (nextMode === 'auto') {
        const autoAdj = autoMetrics?.recommendedAdjustments ?? ZERO_ADJUSTMENTS;
        setAdjustments(autoAdj);
        setActiveFilter('none');
        setFilterIntensity(100);
        setLivePreviewUrl(null);
        void runFullResolution({
          targetPhoto: photo,
          targetProvenance: preservedProvenance,
          config: {
            mode: 'auto',
            adjustments: autoAdj,
            filter: 'none',
            filterIntensity: 100,
            stripPersonalMetadata,
            preserveProvenance,
          },
          targetFormat: outputFormat,
          analyzeMode: autoMetrics ? 'process-only' : 'analyze-and-process',
          metricsSnapshot: autoMetrics,
          assetsSnapshot: workingAssets,
        });
      } else if (nextMode === 'clean-only') {
        setLivePreviewUrl(null);
        void runFullResolution({
          targetPhoto: photo,
          targetProvenance: preservedProvenance,
          config: {
            mode: 'clean-only',
            adjustments: ZERO_ADJUSTMENTS,
            filter: 'none',
            filterIntensity: 0,
            stripPersonalMetadata,
            preserveProvenance,
          },
          targetFormat: outputFormat,
          analyzeMode: 'process-only',
          metricsSnapshot: autoMetrics,
          assetsSnapshot: workingAssets,
        });
      } else if (nextMode === 'manual') {
        // Enter Manual mode keeping current adjustments as starting point
        const nextConfig: EditPipelineConfig = {
          mode: 'manual',
          adjustments,
          filter: activeFilter,
          filterIntensity,
          stripPersonalMetadata,
          preserveProvenance,
        };
        scheduleLivePreview(nextConfig, autoMetrics, workingAssets);
      }
    },
    [
      activeFilter,
      adjustments,
      autoMetrics,
      filterIntensity,
      isProcessing,
      outputFormat,
      photo,
      preserveProvenance,
      preservedProvenance,
      runFullResolution,
      scheduleLivePreview,
      stripPersonalMetadata,
      workingAssets,
    ]
  );

  const triggerManualPreviewUpdate = useCallback(
    (nextAdj: ManualAdjustments, nextFilter: FilterId, nextIntensity: number) => {
      setNeedsFullResSync(true);
      const nextConfig: EditPipelineConfig = {
        mode: 'manual',
        adjustments: nextAdj,
        filter: nextFilter,
        filterIntensity: nextIntensity,
        stripPersonalMetadata,
        preserveProvenance,
      };
      scheduleLivePreview(nextConfig, autoMetrics, workingAssets);
    },
    [autoMetrics, preserveProvenance, scheduleLivePreview, stripPersonalMetadata, workingAssets]
  );

  const handleChangeAdjustment = useCallback(
    (key: keyof ManualAdjustments, value: number) => {
      setMode('manual');
      setAdjustments((prev) => {
        const next = { ...prev, [key]: value };
        triggerManualPreviewUpdate(next, activeFilter, filterIntensity);
        return next;
      });
    },
    [activeFilter, filterIntensity, triggerManualPreviewUpdate]
  );

  const handleResetSingleAdjustment = useCallback(
    (key: keyof ManualAdjustments) => {
      setMode('manual');
      setAdjustments((prev) => {
        const next = { ...prev, [key]: 0 };
        triggerManualPreviewUpdate(next, activeFilter, filterIntensity);
        return next;
      });
    },
    [activeFilter, filterIntensity, triggerManualPreviewUpdate]
  );

  const handleResetAll = useCallback(() => {
    setMode('manual');
    setAdjustments(ZERO_ADJUSTMENTS);
    setActiveFilter('none');
    setFilterIntensity(100);
    triggerManualPreviewUpdate(ZERO_ADJUSTMENTS, 'none', 100);
  }, [triggerManualPreviewUpdate]);

  const handleRestoreAuto = useCallback(() => {
    if (!autoMetrics) return;
    setMode('manual');
    setAdjustments(autoMetrics.recommendedAdjustments);
    setActiveFilter('none');
    setFilterIntensity(100);
    triggerManualPreviewUpdate(autoMetrics.recommendedAdjustments, 'none', 100);
  }, [autoMetrics, triggerManualPreviewUpdate]);

  const handleSelectFilter = useCallback(
    (filter: FilterId) => {
      setMode('manual');
      setActiveFilter(filter);
      const nextIntensity = filter === 'none' ? 0 : filterIntensity === 0 ? 100 : filterIntensity;
      setFilterIntensity(nextIntensity);
      triggerManualPreviewUpdate(adjustments, filter, nextIntensity);
    },
    [adjustments, filterIntensity, triggerManualPreviewUpdate]
  );

  const handleChangeFilterIntensity = useCallback(
    (intensity: number) => {
      setMode('manual');
      setFilterIntensity(intensity);
      triggerManualPreviewUpdate(adjustments, activeFilter, intensity);
    },
    [activeFilter, adjustments, triggerManualPreviewUpdate]
  );

  const handleApplyFullRes = useCallback(async () => {
    if (!photo || !preservedProvenance || isProcessing) return null;
    return runFullResolution({
      targetPhoto: photo,
      targetProvenance: preservedProvenance,
      config: {
        mode,
        adjustments,
        filter: activeFilter,
        filterIntensity,
        stripPersonalMetadata,
        preserveProvenance,
      },
      targetFormat: outputFormat,
      analyzeMode: 'process-only',
      metricsSnapshot: autoMetrics,
      assetsSnapshot: workingAssets,
    });
  }, [
    activeFilter,
    adjustments,
    autoMetrics,
    filterIntensity,
    isProcessing,
    mode,
    outputFormat,
    photo,
    preserveProvenance,
    preservedProvenance,
    runFullResolution,
    stripPersonalMetadata,
    workingAssets,
  ]);

  const handleFormatChange = useCallback(
    (nextFormat: OutputFormat) => {
      if (nextFormat === outputFormat || !photo || !preservedProvenance || isProcessing) return;
      setOutputFormat(nextFormat);
      void runFullResolution({
        targetPhoto: photo,
        targetProvenance: preservedProvenance,
        config: {
          mode,
          adjustments,
          filter: activeFilter,
          filterIntensity,
          stripPersonalMetadata,
          preserveProvenance,
        },
        targetFormat: nextFormat,
        analyzeMode: 'process-only',
        metricsSnapshot: autoMetrics,
        assetsSnapshot: workingAssets,
      });
    },
    [
      activeFilter,
      adjustments,
      autoMetrics,
      filterIntensity,
      isProcessing,
      mode,
      outputFormat,
      photo,
      preserveProvenance,
      preservedProvenance,
      runFullResolution,
      stripPersonalMetadata,
      workingAssets,
    ]
  );

  const handleDownloadPhoto = useCallback(async (): Promise<ProcessedPhotoResult | null> => {
    if (!result) return null;
    if (needsFullResSync) {
      return await handleApplyFullRes();
    }
    return result;
  }, [handleApplyFullRes, needsFullResSync, result]);

  const handleToggleStripMetadata = useCallback(() => {
    setStripPersonalMetadata((prev) => !prev);
    setNeedsFullResSync(true);
  }, []);

  const handleTogglePreserveProvenance = useCallback(() => {
    setPreserveProvenance((prev) => !prev);
    setNeedsFullResSync(true);
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-gradient-to-b from-[#f8f7ff] via-[#f1edff] to-[#f8fafc] text-slate-900 transition-colors duration-200 dark:from-[#040208] dark:via-[#0c0618] dark:to-[#05030b] dark:text-slate-100">
      {showIntro && <IntroScreen onComplete={handleIntroComplete} />}

      {/* Ambient Atmospheric Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 left-1/2 h-[520px] w-[760px] -translate-x-1/2 rounded-full bg-purple-400/20 blur-[140px] dark:bg-purple-700/18"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 h-[420px] w-[480px] rounded-full bg-blue-400/15 blur-[140px] dark:bg-blue-700/12"
      />

      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-md transition-colors dark:border-white/8 dark:bg-[#06030d]/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:gap-8 sm:px-6">
          <a
            href="#top"
            className="font-display shrink-0 whitespace-nowrap text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white"
          >
            AI PHOTO CLEANER
          </a>

          <nav
            aria-label="Primary sections"
            className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-300"
          >
            <a
              href="#upload"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-950 dark:hover:text-white"
            >
              Upload
            </a>
            <a
              href="#privacy"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-950 dark:hover:text-white"
            >
              Privacy Cleaner
            </a>
            <a
              href="#features"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-950 dark:hover:text-white"
            >
              Capabilities
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            {/* Light / Dark Mode Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:border-white/12 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  <span className="hidden whitespace-nowrap sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-purple-600" aria-hidden="true" />
                  <span className="hidden whitespace-nowrap sm:inline">Dark</span>
                </>
              )}
            </button>

            {photo ? (
              <button
                type="button"
                onClick={handleRemovePhoto}
                className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-purple-500/30 bg-purple-50 px-4 py-2 text-xs font-semibold text-purple-800 transition-colors hover:bg-purple-100 dark:border-purple-400/30 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
              >
                New Photo
              </button>
            ) : (
              <a
                href="#upload"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_0_18px_rgba(139,92,246,0.3)] transition-all hover:brightness-110"
              >
                Clean a Photo
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="relative z-10 mx-auto max-w-5xl px-4 pt-10 pb-16 sm:px-6 sm:pt-14">
        {/* Hero Header */}
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="font-display text-balance bg-gradient-to-r from-slate-900 via-purple-800 to-blue-700 bg-clip-text text-4xl font-extrabold tracking-tight text-transparent sm:text-5xl md:text-6xl dark:from-white dark:via-purple-100 dark:to-blue-200">
            AI PHOTO CLEANER
          </h1>
          <p className="mt-4 text-balance text-base font-medium text-slate-700 sm:text-lg dark:text-slate-300">
            Clean Your Photos. Enhance Their Quality. Download Instantly.
          </p>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            AI Metadata Remover by Cheema is a free online photo metadata remover and automatic photo editor. Upload any photo for instant adaptive enhancement, optional manual studio adjustments and filters, and private EXIF, GPS, and camera metadata removal right in your browser.
          </p>
        </div>

        {/* Core Workflow: Upload -> Automatic Enhancement -> Preview -> Optional Manual Editing -> Download */}
        <div id="upload" className="mt-10 space-y-6">
          <UploadZone
            photo={photo}
            isInspecting={isInspecting}
            isProcessing={isProcessing}
            error={error}
            onSelectFile={handleSelectFile}
            onRemovePhoto={handleRemovePhoto}
          />

          {photo && (
            <>
              <EnhancementControls
                mode={mode}
                isProcessing={isProcessing}
                progress={progress}
                autoMetrics={autoMetrics}
                onSelectMode={handleSelectMode}
              />

              {result && (
                <ComparisonViewer
                  original={photo}
                  result={result}
                  livePreviewUrl={livePreviewUrl}
                  isLivePreviewDirty={needsFullResSync}
                />
              )}

              {mode === 'manual' && result && (
                <ManualEditor
                  adjustments={adjustments}
                  activeFilter={activeFilter}
                  filterIntensity={filterIntensity}
                  filterThumbnails={filterThumbnails}
                  autoMetrics={autoMetrics}
                  isRenderingFullRes={isProcessing}
                  onChangeAdjustment={handleChangeAdjustment}
                  onResetSingleAdjustment={handleResetSingleAdjustment}
                  onResetAll={handleResetAll}
                  onRestoreAuto={handleRestoreAuto}
                  onSelectFilter={handleSelectFilter}
                  onChangeFilterIntensity={handleChangeFilterIntensity}
                  onApplyFullRes={() => {
                    void handleApplyFullRes();
                  }}
                />
              )}

              <div id="privacy">
                <MetadataReport
                  originalMetadata={photo.metadata}
                  isCleaned={Boolean(result)}
                  stripPersonalMetadata={stripPersonalMetadata}
                  preserveProvenance={preserveProvenance}
                  onToggleStripMetadata={handleToggleStripMetadata}
                  onTogglePreserveProvenance={handleTogglePreserveProvenance}
                />
              </div>

              {result && (
                <DownloadPanel
                  result={result}
                  selectedFormat={outputFormat}
                  isBusy={isProcessing}
                  needsFullResSync={needsFullResSync}
                  onChangeFormat={handleFormatChange}
                  onDownloadPhoto={handleDownloadPhoto}
                />
              )}
            </>
          )}
        </div>

        {/* Minimal Capability Cards */}
        <section
          id="features"
          aria-label="Core Capabilities"
          className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-3"
        >
          <div className="glass-panel-subtle rounded-2xl p-5 transition-colors hover:border-purple-400/40">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-purple-500/25 bg-purple-500/15 text-purple-600 dark:border-purple-400/25 dark:text-purple-300">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Automatic + Manual Studio
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Automatically balances exposure, highlights, shadows, portrait lighting, and sharpness—then lets you fine-tune 15 sliders and 9 filters live.
            </p>
          </div>

          <div className="glass-panel-subtle rounded-2xl p-5 transition-colors hover:border-blue-400/40">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-blue-500/25 bg-blue-500/15 text-blue-600 dark:border-blue-400/25 dark:text-blue-300">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Privacy Metadata Stripper
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Removes GPS coordinates, camera serials, and personal EXIF tags while preserving C2PA Content Credentials and AI disclosure signals.
            </p>
          </div>

          <div className="glass-panel-subtle rounded-2xl p-5 transition-colors hover:border-indigo-400/40">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/15 text-indigo-600 dark:border-indigo-400/25 dark:text-indigo-300">
              <Zap className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Instant On-Device Speed
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Runs entirely inside your phone or desktop browser with zero uploads, no accounts, and high-quality JPG or lossless PNG export.
            </p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-200 bg-white/80 px-4 py-8 text-center transition-colors dark:border-white/8 dark:bg-[#040209]/90">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-center gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <Cpu className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" aria-hidden="true" />
            <span>100% Client-Side Browser Processing</span>
          </div>
          <p className="font-display animate-footer-glow text-sm font-semibold tracking-wide text-purple-700 sm:text-base dark:text-purple-200">
            Developed by Abdullah Cheema
          </p>
        </div>
      </footer>
    </div>
  );
}

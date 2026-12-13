import { Cpu, Download, Moon, RefreshCw, ShieldCheck, Sparkles, Sun, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { clearAllCachedModels } from './ai/modelCache';
import { ComparisonViewer } from './components/ComparisonViewer';
import { DownloadPanel } from './components/DownloadPanel';
import { IntroScreen } from './components/IntroScreen';
import { MetadataReport } from './components/MetadataReport';
import { PROFESSIONAL_FILTERS, StudioPanel } from './components/StudioPanel';
import { UploadZone } from './components/UploadZone';
import {
  DEFAULT_CROP_TRANSFORM,
  ZERO_ADJUSTMENTS,
  type AiRestorationResult,
  type AiToolId,
  type AspectRatioPreset,
  type ComparisonTarget,
  type CropRect,
  type CropTransform,
  type EditorSnapshot,
  type ExportedPhotoResult,
  type FilterId,
  type LocalAiCapabilities,
  type ManualAdjustments,
  type OutputFormat,
  type ProcessingProgress,
  type ToolCategory,
  type UploadedPhotoInfo,
} from './types/photo';
import {
  AiClientError,
  cancelLocalOnnxRestoration,
  createPreviewWorkingAssets,
  detectLocalAiCapabilities,
  exportFinalHdPhoto,
  generateFilterThumbnails,
  inspectUploadedPhoto,
  renderLivePreviewDataUrl,
  runLocalOnnxRestoration,
  terminatePreviewWorker,
  type PreviewWorkingAssets,
} from './utils/imageProcessor';
import type { PreservedProvenance } from './utils/metadataCleaner';

type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'ai_photo_cleaner_theme';
const MAX_HISTORY_STEPS = 40;

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'dark';
}

function snapshotsEqual(a: EditorSnapshot, b: EditorSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function computeCenteredCropForAspect(
  preset: AspectRatioPreset,
  baseWidth: number,
  baseHeight: number,
  rotateDeg: CropTransform['rotateDeg']
): CropRect {
  if (preset === 'free' || preset === 'original') {
    return { x: 0, y: 0, width: 1, height: 1 };
  }

  const swap = rotateDeg === 90 || rotateDeg === 270;
  const effW = swap ? baseHeight : baseWidth;
  const effH = swap ? baseWidth : baseHeight;
  const stageAspect = effW / Math.max(1, effH);

  let targetAspect = stageAspect;
  if (preset === '1:1') targetAspect = 1;
  else if (preset === '4:5') targetAspect = 4 / 5;
  else if (preset === '4:3') targetAspect = 4 / 3;
  else if (preset === '16:9') targetAspect = 16 / 9;
  else if (preset === '9:16') targetAspect = 9 / 16;

  const normRatio = targetAspect / stageAspect;
  let w = 1;
  let h = 1;
  if (normRatio > 1) {
    w = 1;
    h = Math.min(1, 1 / normRatio);
  } else {
    h = 1;
    w = Math.min(1, normRatio);
  }

  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    width: w,
    height: h,
  };
}

export default function App() {
  const [showIntro, setShowIntro] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  const [photo, setPhoto] = useState<UploadedPhotoInfo | null>(null);
  const [preservedProvenance, setPreservedProvenance] = useState<PreservedProvenance | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);

  // Local ONNX WebGPU / WASM capabilities & results
  const [localCapabilities, setLocalCapabilities] = useState<LocalAiCapabilities | null>(null);
  const [activeAiTool, setActiveAiTool] = useState<AiToolId>('ai-enhance');
  const [upscaleFactor, setUpscaleFactor] = useState<2 | 4>(2);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState<ProcessingProgress | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiRestorationResult | null>(null);

  // Studio Editing State
  const [activeCategory, setActiveCategory] = useState<ToolCategory>('ai');
  const [comparisonTarget, setComparisonTarget] = useState<ComparisonTarget>('original-vs-edited');
  const [baseSource, setBaseSource] = useState<'original' | 'ai'>('original');
  const [adjustments, setAdjustments] = useState<ManualAdjustments>(ZERO_ADJUSTMENTS);
  const [activeFilter, setActiveFilter] = useState<FilterId>('none');
  const [filterIntensity, setFilterIntensity] = useState<number>(100);
  const [crop, setCrop] = useState<CropTransform>(DEFAULT_CROP_TRANSFORM);

  // Undo / Redo snapshot history
  const [historyPast, setHistoryPast] = useState<EditorSnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<EditorSnapshot[]>([]);
  const committedSnapshotRef = useRef<EditorSnapshot>({
    baseSource: 'original',
    adjustments: ZERO_ADJUSTMENTS,
    filter: 'none',
    filterIntensity: 100,
    crop: DEFAULT_CROP_TRANSFORM,
  });

  // Preview assets & live rendered URL
  const [origAssets, setOrigAssets] = useState<PreviewWorkingAssets | null>(null);
  const [aiAssets, setAiAssets] = useState<PreviewWorkingAssets | null>(null);
  const [filterThumbnails, setFilterThumbnails] = useState<Partial<Record<FilterId, string>>>({});
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [livePreviewDims, setLivePreviewDims] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Privacy Metadata & Export State
  const [stripPersonalMetadata, setStripPersonalMetadata] = useState<boolean>(true);
  const [preserveProvenance, setPreserveProvenance] = useState<boolean>(true);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('image/jpeg');
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ProcessingProgress | null>(null);
  const [lastExport, setLastExport] = useState<ExportedPhotoResult | null>(null);

  const photoUrlRef = useRef<string | null>(null);
  const aiUrlRef = useRef<string | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  const activeUploadRunRef = useRef<number>(0);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  // Coalesced preview queue
  const previewBusyRef = useRef(false);
  const pendingPreviewJobRef = useRef<{
    assets: PreviewWorkingAssets;
    adjustments: ManualAdjustments;
    filter: FilterId;
    filterIntensity: number;
    crop: CropTransform;
    applyCropRect: boolean;
  } | null>(null);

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
      // Ignore storage errors
    }
  }, [theme]);

  const refreshCapabilities = useCallback(() => {
    void detectLocalAiCapabilities().then((caps) => setLocalCapabilities(caps));
  }, []);

  useEffect(() => {
    refreshCapabilities();
  }, [refreshCapabilities]);

  const revokePhotoUrl = useCallback(() => {
    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current);
      photoUrlRef.current = null;
    }
  }, []);

  const revokeAiUrl = useCallback(() => {
    if (aiUrlRef.current) {
      URL.revokeObjectURL(aiUrlRef.current);
      aiUrlRef.current = null;
    }
  }, []);

  const revokeExportUrl = useCallback(() => {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokePhotoUrl();
      revokeAiUrl();
      revokeExportUrl();
      terminatePreviewWorker();
    };
  }, [revokeAiUrl, revokeExportUrl, revokePhotoUrl]);

  const activeAssets = useMemo(() => {
    if (baseSource === 'ai' && aiAssets) return aiAssets;
    return origAssets;
  }, [aiAssets, baseSource, origAssets]);

  const activeBaseDimensions = useMemo(() => {
    if (baseSource === 'ai' && aiResult) {
      return { width: aiResult.width, height: aiResult.height };
    }
    if (photo) {
      return { width: photo.width, height: photo.height };
    }
    return { width: 0, height: 0 };
  }, [aiResult, baseSource, photo]);

  const estimatedOutputDims = useMemo(() => {
    const swap = crop.rotateDeg === 90 || crop.rotateDeg === 270;
    const rotW = swap ? activeBaseDimensions.height : activeBaseDimensions.width;
    const rotH = swap ? activeBaseDimensions.width : activeBaseDimensions.height;
    return {
      width: Math.max(1, Math.round(rotW * crop.cropRect.width)),
      height: Math.max(1, Math.round(rotH * crop.cropRect.height)),
    };
  }, [activeBaseDimensions.height, activeBaseDimensions.width, crop.cropRect.height, crop.cropRect.width, crop.rotateDeg]);

  // Trigger coalesced live preview whenever edit parameters or base assets change
  useEffect(() => {
    if (!activeAssets) return;

    pendingPreviewJobRef.current = {
      assets: activeAssets,
      adjustments,
      filter: activeFilter,
      filterIntensity,
      crop,
      applyCropRect: activeCategory !== 'crop',
    };

    if (previewBusyRef.current) return;

    const flush = async () => {
      if (!pendingPreviewJobRef.current) {
        previewBusyRef.current = false;
        return;
      }
      previewBusyRef.current = true;
      const job = pendingPreviewJobRef.current;
      pendingPreviewJobRef.current = null;

      try {
        const res = await renderLivePreviewDataUrl({
          previewImageData: job.assets.previewImageData,
          adjustments: job.adjustments,
          filter: job.filter,
          filterIntensity: job.filterIntensity,
          crop: job.crop,
          applyCropRect: job.applyCropRect,
        });
        if (res.url) {
          setLivePreviewUrl(res.url);
          setLivePreviewDims({ width: res.width, height: res.height });
        }
      } catch {
        // Ignore transient worker cancel/error
      }

      if (pendingPreviewJobRef.current) {
        void flush();
      } else {
        previewBusyRef.current = false;
      }
    };

    void flush();
  }, [activeAssets, activeCategory, activeFilter, adjustments, crop, filterIntensity]);

  // Regenerate filter thumbnails whenever base thumbImageData changes
  useEffect(() => {
    if (!activeAssets) {
      setFilterThumbnails({});
      return;
    }
    let cancelled = false;
    void generateFilterThumbnails({
      thumbImageData: activeAssets.thumbImageData,
      filterIds: PROFESSIONAL_FILTERS.map((f) => f.id),
    }).then((thumbs) => {
      if (!cancelled) {
        setFilterThumbnails(thumbs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAssets]);

  const currentSnapshot = useCallback(
    (): EditorSnapshot => ({
      baseSource,
      adjustments,
      filter: activeFilter,
      filterIntensity,
      crop,
    }),
    [activeFilter, adjustments, baseSource, crop, filterIntensity]
  );

  const commitSnapshot = useCallback((explicitSnapshot?: EditorSnapshot) => {
    const snap = explicitSnapshot ?? committedSnapshotRef.current;
    const prevCommitted = committedSnapshotRef.current;
    if (snapshotsEqual(snap, prevCommitted)) return;
    setHistoryPast((past) => [...past.slice(-(MAX_HISTORY_STEPS - 1)), prevCommitted]);
    setHistoryFuture([]);
    committedSnapshotRef.current = snap;
  }, []);

  const applySnapshot = useCallback((snap: EditorSnapshot) => {
    setBaseSource(snap.baseSource);
    setAdjustments(snap.adjustments);
    setActiveFilter(snap.filter);
    setFilterIntensity(snap.filterIntensity);
    setCrop(snap.crop);
    committedSnapshotRef.current = snap;
  }, []);

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      const current = currentSnapshot();
      setHistoryFuture((future) => [current, ...future]);
      applySnapshot(previous);
      return past.slice(0, -1);
    });
  }, [applySnapshot, currentSnapshot]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const [next, ...rest] = future;
      const current = currentSnapshot();
      setHistoryPast((past) => [...past.slice(-(MAX_HISTORY_STEPS - 1)), current]);
      applySnapshot(next);
      return rest;
    });
  }, [applySnapshot, currentSnapshot]);

  useEffect(() => {
    if (!photo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, photo]);

  const executeAiTool = useCallback(
    async (
      targetPhoto: UploadedPhotoInfo,
      tool: AiToolId,
      scale: 2 | 4,
      runToken: number
    ) => {
      setActiveAiTool(tool);
      setIsAiRunning(true);
      setAiError(null);
      setAiProgress({ stage: 'Preparing on-device ONNX Runtime...', percent: 2 });

      try {
        const res = await runLocalOnnxRestoration({
          sourceBlob: targetPhoto.file,
          tool,
          scale,
          onProgress: (p) => {
            if (activeUploadRunRef.current === runToken) {
              setAiProgress(p);
              if (p.stage.startsWith('Initializing ')) {
                refreshCapabilities();
              }
            }
          },
        });

        const nextAiAssets = await createPreviewWorkingAssets(
          res.blob,
          res.width,
          res.height
        );

        if (activeUploadRunRef.current !== runToken) {
          URL.revokeObjectURL(res.url);
          return;
        }

        revokeAiUrl();
        aiUrlRef.current = res.url;
        setAiResult(res);
        setAiAssets(nextAiAssets);
        setBaseSource('ai');

        const snap: EditorSnapshot = {
          baseSource: 'ai',
          adjustments,
          filter: activeFilter,
          filterIntensity,
          crop,
        };
        commitSnapshot(snap);
        refreshCapabilities();
      } catch (err) {
        if (activeUploadRunRef.current !== runToken) return;
        const msg =
          err instanceof AiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'On-device AI restoration failed.';
        setAiError(msg);
      } finally {
        if (activeUploadRunRef.current === runToken) {
          setIsAiRunning(false);
          setAiProgress(null);
        }
      }
    },
    [activeFilter, adjustments, commitSnapshot, crop, filterIntensity, refreshCapabilities, revokeAiUrl]
  );

  const handleCancelAi = useCallback(() => {
    cancelLocalOnnxRestoration();
    setIsAiRunning(false);
    setAiProgress(null);
    setAiError('AI enhancement was cancelled. You can re-run an AI tool or edit manually below.');
  }, []);

  const handleClearModelCache = useCallback(async () => {
    await clearAllCachedModels();
    refreshCapabilities();
  }, [refreshCapabilities]);

  const handleSelectFile = useCallback(
    async (file: File) => {
      const runToken = ++activeUploadRunRef.current;
      cancelLocalOnnxRestoration();
      setUploadError(null);
      setAiError(null);
      setIsInspecting(true);

      try {
        const { info, preserved } = await inspectUploadedPhoto(file);
        const assets = await createPreviewWorkingAssets(info.file, info.width, info.height);

        if (activeUploadRunRef.current !== runToken) {
          URL.revokeObjectURL(info.previewUrl);
          return;
        }

        revokePhotoUrl();
        revokeAiUrl();
        revokeExportUrl();

        photoUrlRef.current = info.previewUrl;
        setPhoto(info);
        setPreservedProvenance(preserved);
        setOrigAssets(assets);
        setAiResult(null);
        setAiAssets(null);
        setLastExport(null);

        const initialSnap: EditorSnapshot = {
          baseSource: 'original',
          adjustments: ZERO_ADJUSTMENTS,
          filter: 'none',
          filterIntensity: 100,
          crop: DEFAULT_CROP_TRANSFORM,
        };
        committedSnapshotRef.current = initialSnap;
        setHistoryPast([]);
        setHistoryFuture([]);
        setBaseSource('original');
        setAdjustments(ZERO_ADJUSTMENTS);
        setActiveFilter('none');
        setFilterIntensity(100);
        setCrop(DEFAULT_CROP_TRANSFORM);
        setActiveCategory('ai');
        setComparisonTarget('original-vs-edited');
        setLivePreviewDims({ width: assets.width, height: assets.height });

        const preferredFormat: OutputFormat =
          info.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
        setOutputFormat(preferredFormat);
        setIsInspecting(false);

        // Automatically run local Real-ESRGAN AI Enhancement on upload (4.6 MB cached in IndexedDB)
        await executeAiTool(info, 'ai-enhance', upscaleFactor, runToken);
      } catch (err) {
        if (activeUploadRunRef.current === runToken) {
          setIsInspecting(false);
          setUploadError(err instanceof Error ? err.message : 'Failed to load photo.');
        }
      }
    },
    [executeAiTool, revokeAiUrl, revokeExportUrl, revokePhotoUrl, upscaleFactor]
  );

  const handleRemovePhoto = useCallback(() => {
    activeUploadRunRef.current++;
    cancelLocalOnnxRestoration();
    pendingPreviewJobRef.current = null;
    revokePhotoUrl();
    revokeAiUrl();
    revokeExportUrl();
    setPhoto(null);
    setPreservedProvenance(null);
    setOrigAssets(null);
    setAiAssets(null);
    setAiResult(null);
    setLastExport(null);
    setLivePreviewUrl(null);
    setFilterThumbnails({});
    setHistoryPast([]);
    setHistoryFuture([]);
    setAdjustments(ZERO_ADJUSTMENTS);
    setActiveFilter('none');
    setFilterIntensity(100);
    setCrop(DEFAULT_CROP_TRANSFORM);
    setAiError(null);
    setAiProgress(null);
    setIsAiRunning(false);
    setUploadError(null);
  }, [revokeAiUrl, revokeExportUrl, revokePhotoUrl]);

  const handleMobileReplaceChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        void handleSelectFile(file);
      }
      e.target.value = '';
    },
    [handleSelectFile]
  );

  // If viewport switches to desktop (>= 1024px) while mobile-only 'export' tab is active, restore 'light'
  useEffect(() => {
    if (typeof window === 'undefined' || activeCategory !== 'export') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => {
      if (mq.matches) {
        setActiveCategory('light');
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [activeCategory]);

  const handleChangeAdjustment = useCallback(
    (key: keyof ManualAdjustments, value: number) => {
      setAdjustments((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const handleResetSingleAdjustment = useCallback(
    (key: keyof ManualAdjustments) => {
      setAdjustments((prev) => {
        const next = { ...prev, [key]: 0 };
        commitSnapshot({
          baseSource,
          adjustments: next,
          filter: activeFilter,
          filterIntensity,
          crop,
        });
        return next;
      });
    },
    [activeFilter, baseSource, commitSnapshot, crop, filterIntensity]
  );

  const handleCommitCurrentSnapshot = useCallback(() => {
    commitSnapshot({
      baseSource,
      adjustments,
      filter: activeFilter,
      filterIntensity,
      crop,
    });
  }, [activeFilter, adjustments, baseSource, commitSnapshot, crop, filterIntensity]);

  const handleSelectFilter = useCallback(
    (filter: FilterId) => {
      const nextIntensity = filter === 'none' ? 0 : filterIntensity === 0 ? 100 : filterIntensity;
      setActiveFilter(filter);
      setFilterIntensity(nextIntensity);
      commitSnapshot({
        baseSource,
        adjustments,
        filter,
        filterIntensity: nextIntensity,
        crop,
      });
    },
    [adjustments, baseSource, commitSnapshot, crop, filterIntensity]
  );

  const handleChangeFilterIntensity = useCallback((intensity: number) => {
    setFilterIntensity(intensity);
  }, []);

  const handleUpdateCrop = useCallback(
    (updater: (prev: CropTransform) => CropTransform, commit = false) => {
      setCrop((prev) => {
        const next = updater(prev);
        if (commit) {
          commitSnapshot({
            baseSource,
            adjustments,
            filter: activeFilter,
            filterIntensity,
            crop: next,
          });
        }
        return next;
      });
    },
    [activeFilter, adjustments, baseSource, commitSnapshot, filterIntensity]
  );

  const handleChangeCropRect = useCallback(
    (rect: CropRect, commit = false) => {
      handleUpdateCrop((prev) => ({ ...prev, cropRect: rect }), commit);
    },
    [handleUpdateCrop]
  );

  const handleSelectAspectRatio = useCallback(
    (preset: AspectRatioPreset) => {
      handleUpdateCrop(
        (prev) => ({
          ...prev,
          aspectRatio: preset,
          cropRect: computeCenteredCropForAspect(
            preset,
            activeBaseDimensions.width,
            activeBaseDimensions.height,
            prev.rotateDeg
          ),
        }),
        true
      );
    },
    [activeBaseDimensions.height, activeBaseDimensions.width, handleUpdateCrop]
  );

  const handleChangeBaseSource = useCallback(
    (nextSource: 'original' | 'ai') => {
      if (nextSource === 'ai' && !aiResult) return;
      setBaseSource(nextSource);
      commitSnapshot({
        baseSource: nextSource,
        adjustments,
        filter: activeFilter,
        filterIntensity,
        crop,
      });
    },
    [activeFilter, adjustments, aiResult, commitSnapshot, crop, filterIntensity]
  );

  const handleResetAll = useCallback(() => {
    const nextBase: 'original' | 'ai' = aiResult ? 'ai' : 'original';
    setBaseSource(nextBase);
    setAdjustments(ZERO_ADJUSTMENTS);
    setActiveFilter('none');
    setFilterIntensity(100);
    setCrop(DEFAULT_CROP_TRANSFORM);
    commitSnapshot({
      baseSource: nextBase,
      adjustments: ZERO_ADJUSTMENTS,
      filter: 'none',
      filterIntensity: 100,
      crop: DEFAULT_CROP_TRANSFORM,
    });
  }, [aiResult, commitSnapshot]);

  const handleExportPhoto = useCallback(async (): Promise<ExportedPhotoResult | null> => {
    if (!photo || !preservedProvenance || isExporting) return null;
    setIsExporting(true);
    setExportProgress({ stage: 'Preparing high-resolution export', percent: 8 });

    try {
      const sourceBlob = baseSource === 'ai' && aiResult ? aiResult.blob : photo.file;
      const exported = await exportFinalHdPhoto({
        sourceBlob,
        originalName: photo.name,
        originalMimeType: photo.mimeType,
        originalMetadata: photo.metadata,
        preserved: preservedProvenance,
        adjustments,
        filter: activeFilter,
        filterIntensity,
        crop,
        outputFormat,
        stripPersonalMetadata,
        preserveProvenance,
        usedAi: baseSource === 'ai' && Boolean(aiResult),
        onProgress: setExportProgress,
      });

      revokeExportUrl();
      exportUrlRef.current = exported.outputUrl;
      setLastExport(exported);
      return exported;
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Export failed.');
      return null;
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  }, [
    activeFilter,
    adjustments,
    aiResult,
    baseSource,
    crop,
    isExporting,
    outputFormat,
    photo,
    preserveProvenance,
    preservedProvenance,
    revokeExportUrl,
    stripPersonalMetadata,
  ]);

  const previewWidth =
    activeCategory === 'crop'
      ? crop.rotateDeg === 90 || crop.rotateDeg === 270
        ? activeBaseDimensions.height
        : activeBaseDimensions.width
      : estimatedOutputDims.width;

  const previewHeight =
    activeCategory === 'crop'
      ? crop.rotateDeg === 90 || crop.rotateDeg === 270
        ? activeBaseDimensions.width
        : activeBaseDimensions.height
      : estimatedOutputDims.height;

  const isMobileStudioActive = Boolean(photo);

  return (
    <div
      className={`relative bg-gradient-to-b from-[#f8f7ff] via-[#f1edff] to-[#f8fafc] text-slate-900 transition-colors duration-200 dark:from-[#040208] dark:via-[#0c0618] dark:to-[#05030b] dark:text-slate-100 ${
        isMobileStudioActive
          ? 'flex h-[100dvh] flex-col overflow-hidden lg:block lg:h-auto lg:min-h-screen lg:overflow-x-clip'
          : 'min-h-screen overflow-x-clip'
      }`}
    >
      {showIntro && <IntroScreen onComplete={() => setShowIntro(false)} />}

      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={handleMobileReplaceChange}
        className="sr-only"
        aria-label="Replace current photo"
      />

      {/* Ambient Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 left-1/2 h-[520px] w-[760px] -translate-x-1/2 rounded-full bg-purple-400/20 blur-[140px] dark:bg-purple-700/18"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 h-[420px] w-[480px] rounded-full bg-blue-400/15 blur-[140px] dark:bg-blue-700/12"
      />

      {/* Top Navigation Bar */}
      <header
        className={`${
          photo ? 'shrink-0 lg:sticky lg:top-0' : 'sticky top-0'
        } z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-md transition-colors dark:border-white/8 dark:bg-[#06030d]/85`}
      >
        <div
          className={`mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 ${
            photo ? 'py-2 lg:py-3' : 'py-3'
          }`}
        >
          <a
            href="#top"
            className="font-display shrink-0 whitespace-nowrap text-sm font-bold tracking-tight text-slate-900 sm:text-base lg:text-lg dark:text-white"
          >
            AI PHOTO CLEANER
          </a>

          {!photo && (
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
                href="#features"
                className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-950 dark:hover:text-white"
              >
                Capabilities
              </a>
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 sm:min-h-[40px] sm:px-3 dark:border-white/12 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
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
              <>
                <button
                  type="button"
                  disabled={isAiRunning || isExporting || isInspecting}
                  onClick={() => replaceInputRef.current?.click()}
                  title="Replace photo"
                  className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 lg:hidden dark:border-white/12 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-purple-600 dark:text-purple-300" aria-hidden="true" />
                  <span className="hidden whitespace-nowrap sm:inline">Replace</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setActiveCategory((prev) => (prev === 'export' ? 'light' : 'export'))
                  }
                  className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-[0_0_16px_rgba(139,92,246,0.3)] transition-all hover:brightness-110 lg:hidden"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">Save</span>
                </button>

                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="min-h-[36px] shrink-0 whitespace-nowrap rounded-xl border border-purple-500/30 bg-purple-50 px-2.5 py-1.5 text-xs font-semibold text-purple-800 transition-colors hover:bg-purple-100 sm:min-h-[40px] sm:px-4 dark:border-purple-400/30 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
                >
                  <span className="sm:hidden">New</span>
                  <span className="hidden sm:inline">New Photo</span>
                </button>
              </>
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
      <main
        id="top"
        className={`relative z-10 mx-auto w-full ${
          photo
            ? 'flex min-h-0 flex-1 flex-col px-2 pt-1.5 pb-2 lg:block lg:max-w-7xl lg:px-6 lg:pt-6 lg:pb-16'
            : 'max-w-5xl px-3 pt-10 pb-16 sm:px-6 sm:pt-14'
        }`}
      >
        {!photo ? (
          <>
            {/* Landing Hero + SEO Copy */}
            <div className="mx-auto max-w-3xl text-center">
              <h1 className="font-display text-balance bg-gradient-to-r from-slate-900 via-purple-800 to-blue-700 bg-clip-text text-4xl font-extrabold tracking-tight text-transparent sm:text-5xl md:text-6xl dark:from-white dark:via-purple-100 dark:to-blue-200">
                AI PHOTO CLEANER
              </h1>
              <p className="mt-4 text-balance text-base font-medium text-slate-700 sm:text-lg dark:text-slate-300">
                Clean Your Photos. Enhance Their Quality. Download Instantly.
              </p>
              <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                AI Metadata Remover by Cheema is a 100% free, browser-based photo metadata remover and on-device ONNX AI photo enhancer. Enhance resolution with Real-ESRGAN and restore portraits with GFPGAN v1.4 directly via WebGPU or WebAssembly—while stripping EXIF, GPS, and camera metadata privately without uploading your photos.
              </p>
            </div>

            <div id="upload" className="mt-10">
              <UploadZone
                photo={null}
                isInspecting={isInspecting}
                isProcessing={isAiRunning || isExporting}
                error={uploadError}
                onSelectFile={handleSelectFile}
                onRemovePhoto={handleRemovePhoto}
              />
            </div>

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
                  On-Device ONNX AI Engine
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Runs Real-ESRGAN super-resolution (2×/4×), YuNet face detection, and GFPGAN v1.4 directly inside your browser via WebGPU or WASM, cached in IndexedDB.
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
                  Live Non-Destructive Studio
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Adjust Light, Color, Details, Portrait, Filters, and Crop with instant preview, Undo/Redo, 3-way Before/After slider, and HD JPG/PNG download.
                </p>
              </div>
            </section>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2 lg:block lg:space-y-4">
            <h1 className="sr-only">AI PHOTO CLEANER Studio</h1>

            <div className="hidden lg:block">
              <UploadZone
                photo={photo}
                isInspecting={isInspecting}
                isProcessing={isAiRunning || isExporting}
                error={uploadError}
                onSelectFile={handleSelectFile}
                onRemovePhoto={handleRemovePhoto}
              />
            </div>

            {uploadError && (
              <div
                role="alert"
                className="shrink-0 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 lg:hidden dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-200"
              >
                {uploadError}
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col gap-2 lg:grid lg:grid-cols-[minmax(0,1fr)_410px] lg:items-start lg:gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
              {/* Pinned Photo Preview Column (always visible in upper viewport on mobile, sticky on desktop) */}
              <div className="flex min-h-[36dvh] flex-1 flex-col lg:sticky lg:top-[72px] lg:block lg:min-h-0">
                <ComparisonViewer
                  original={photo}
                  aiResult={aiResult}
                  livePreviewUrl={livePreviewUrl}
                  liveWidth={previewWidth || livePreviewDims.width || photo.width}
                  liveHeight={previewHeight || livePreviewDims.height || photo.height}
                  baseSource={baseSource}
                  activeCategory={activeCategory}
                  crop={crop}
                  comparisonTarget={comparisonTarget}
                  onChangeComparisonTarget={setComparisonTarget}
                  onChangeCropRect={handleChangeCropRect}
                  isAiRunning={isAiRunning}
                  aiProgress={aiProgress}
                  aiError={aiError}
                  onRetryAi={() => {
                    void executeAiTool(
                      photo,
                      activeAiTool,
                      upscaleFactor,
                      activeUploadRunRef.current
                    );
                  }}
                  onCancelAi={handleCancelAi}
                  canUndo={historyPast.length > 0}
                  canRedo={historyFuture.length > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                />
              </div>

              {/* Studio Circular Dials Dock + Privacy Cleaner + Export */}
              <div className="shrink-0 lg:space-y-4">
                <StudioPanel
                  activeCategory={activeCategory}
                  onSelectCategory={setActiveCategory}
                  localCapabilities={localCapabilities}
                  onClearModelCache={() => {
                    void handleClearModelCache();
                  }}
                  activeAiTool={activeAiTool}
                  upscaleFactor={upscaleFactor}
                  onChangeUpscaleFactor={setUpscaleFactor}
                  onRunAiTool={(tool) => {
                    void executeAiTool(
                      photo,
                      tool,
                      upscaleFactor,
                      activeUploadRunRef.current
                    );
                  }}
                  isAiRunning={isAiRunning}
                  aiResult={aiResult}
                  baseSource={baseSource}
                  onChangeBaseSource={handleChangeBaseSource}
                  adjustments={adjustments}
                  onChangeAdjustment={handleChangeAdjustment}
                  onResetSingleAdjustment={handleResetSingleAdjustment}
                  onCommitSnapshot={handleCommitCurrentSnapshot}
                  activeFilter={activeFilter}
                  filterIntensity={filterIntensity}
                  filterThumbnails={filterThumbnails}
                  onSelectFilter={handleSelectFilter}
                  onChangeFilterIntensity={handleChangeFilterIntensity}
                  crop={crop}
                  onUpdateCrop={handleUpdateCrop}
                  onSelectAspectRatio={handleSelectAspectRatio}
                  onResetAll={handleResetAll}
                  mobileExportContent={
                    <>
                      <DownloadPanel
                        selectedFormat={outputFormat}
                        outputWidth={estimatedOutputDims.width}
                        outputHeight={estimatedOutputDims.height}
                        isExporting={isExporting}
                        exportProgress={exportProgress}
                        lastExport={lastExport}
                        onChangeFormat={setOutputFormat}
                        onExportPhoto={handleExportPhoto}
                      />
                      <MetadataReport
                        originalMetadata={photo.metadata}
                        isCleaned={Boolean(lastExport)}
                        stripPersonalMetadata={stripPersonalMetadata}
                        preserveProvenance={preserveProvenance}
                        onToggleStripMetadata={() => setStripPersonalMetadata((p) => !p)}
                        onTogglePreserveProvenance={() => setPreserveProvenance((p) => !p)}
                      />
                    </>
                  }
                />

                <div id="privacy" className="hidden lg:block">
                  <MetadataReport
                    originalMetadata={photo.metadata}
                    isCleaned={Boolean(lastExport)}
                    stripPersonalMetadata={stripPersonalMetadata}
                    preserveProvenance={preserveProvenance}
                    onToggleStripMetadata={() => setStripPersonalMetadata((p) => !p)}
                    onTogglePreserveProvenance={() => setPreserveProvenance((p) => !p)}
                  />
                </div>

                <div className="hidden lg:block">
                  <DownloadPanel
                    selectedFormat={outputFormat}
                    outputWidth={estimatedOutputDims.width}
                    outputHeight={estimatedOutputDims.height}
                    isExporting={isExporting}
                    exportProgress={exportProgress}
                    lastExport={lastExport}
                    onChangeFormat={setOutputFormat}
                    onExportPhoto={handleExportPhoto}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer (hidden inside full-height mobile editor, shown on landing and desktop) */}
      <footer
        className={`relative z-10 border-t border-slate-200 bg-white/80 px-4 py-8 text-center transition-colors dark:border-white/8 dark:bg-[#040209]/90 ${
          photo ? 'hidden lg:block' : ''
        }`}
      >
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-center gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <Cpu className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" aria-hidden="true" />
            <span>100% Client-Side Browser ONNX AI & Privacy Processing</span>
          </div>
          <p className="font-display animate-footer-glow text-sm font-semibold tracking-wide text-purple-700 sm:text-base dark:text-purple-200">
            Developed by Abdullah Cheema
          </p>
        </div>
      </footer>
    </div>
  );
}

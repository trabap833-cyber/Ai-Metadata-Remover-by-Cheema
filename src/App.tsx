import { Cpu, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ComparisonViewer } from './components/ComparisonViewer';
import { DownloadPanel } from './components/DownloadPanel';
import { EnhancementControls } from './components/EnhancementControls';
import { IntroScreen } from './components/IntroScreen';
import { MetadataReport } from './components/MetadataReport';
import { UploadZone } from './components/UploadZone';
import type {
  EnhancementOptions,
  OutputFormat,
  ProcessedPhotoResult,
  ProcessingProgress,
  UploadedPhotoInfo,
} from './types/photo';
import { inspectUploadedPhoto, processPhotoInBrowser } from './utils/imageProcessor';
import type { PreservedProvenance } from './utils/metadataCleaner';

const DEFAULT_OPTIONS: EnhancementOptions = {
  preset: 'balanced',
  sharpness: true,
  noiseReduction: true,
  toneAndContrast: true,
  colorCorrection: true,
};

export default function App() {
  const [showIntro, setShowIntro] = useState(true);

  const [photo, setPhoto] = useState<UploadedPhotoInfo | null>(null);
  const [preservedProvenance, setPreservedProvenance] = useState<PreservedProvenance | null>(null);

  const [options, setOptions] = useState<EnhancementOptions>(DEFAULT_OPTIONS);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('image/jpeg');

  const [isInspecting, setIsInspecting] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<ProcessingProgress | null>(null);
  const [result, setResult] = useState<ProcessedPhotoResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const photoUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<number>(0);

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

  // Release temporary object URLs on unmount
  useEffect(() => {
    return () => {
      revokePhotoUrl();
      revokeResultUrl();
    };
  }, [revokePhotoUrl, revokeResultUrl]);

  const handleIntroComplete = useCallback(() => {
    setShowIntro(false);
  }, []);

  const runProcessing = useCallback(
    async (
      targetPhoto: UploadedPhotoInfo,
      targetProvenance: PreservedProvenance,
      targetOptions: EnhancementOptions,
      targetFormat: OutputFormat
    ) => {
      const runId = ++activeRunIdRef.current;
      setIsProcessing(true);
      setError(null);
      setProgress({ stage: 'Preparing browser engine', percent: 5 });

      try {
        const processed = await processPhotoInBrowser({
          photo: targetPhoto,
          preserved: targetProvenance,
          options: targetOptions,
          outputFormat: targetFormat,
          onProgress: (p) => {
            if (activeRunIdRef.current === runId) {
              setProgress(p);
            }
          },
        });

        if (activeRunIdRef.current !== runId) {
          URL.revokeObjectURL(processed.outputUrl);
          return;
        }

        revokeResultUrl();
        resultUrlRef.current = processed.outputUrl;
        setResult(processed);
      } catch (err) {
        if (activeRunIdRef.current === runId) {
          setError(err instanceof Error ? err.message : 'Unable to process this photo.');
        }
      } finally {
        if (activeRunIdRef.current === runId) {
          setIsProcessing(false);
          setProgress(null);
        }
      }
    },
    [revokeResultUrl]
  );

  const handleSelectFile = useCallback(
    async (file: File) => {
      activeRunIdRef.current++;
      setError(null);
      setIsInspecting(true);

      try {
        const { info, preserved } = await inspectUploadedPhoto(file);

        revokePhotoUrl();
        revokeResultUrl();

        photoUrlRef.current = info.previewUrl;
        setPhoto(info);
        setPreservedProvenance(preserved);
        setResult(null);

        const preferredFormat: OutputFormat =
          info.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
        setOutputFormat(preferredFormat);
        setIsInspecting(false);

        // Immediately start fast browser-side metadata cleaning & enhancement
        await runProcessing(info, preserved, options, preferredFormat);
      } catch (err) {
        setIsInspecting(false);
        setError(err instanceof Error ? err.message : 'Failed to load photo.');
      }
    },
    [options, revokePhotoUrl, revokeResultUrl, runProcessing]
  );

  const handleRemovePhoto = useCallback(() => {
    activeRunIdRef.current++;
    revokePhotoUrl();
    revokeResultUrl();
    setPhoto(null);
    setPreservedProvenance(null);
    setResult(null);
    setProgress(null);
    setIsProcessing(false);
    setError(null);
  }, [revokePhotoUrl, revokeResultUrl]);

  const handleProcessClick = useCallback(() => {
    if (!photo || !preservedProvenance || isProcessing) return;
    void runProcessing(photo, preservedProvenance, options, outputFormat);
  }, [photo, preservedProvenance, isProcessing, options, outputFormat, runProcessing]);

  const handleFormatChange = useCallback(
    (nextFormat: OutputFormat) => {
      if (nextFormat === outputFormat || !photo || !preservedProvenance || isProcessing) return;
      setOutputFormat(nextFormat);
      void runProcessing(photo, preservedProvenance, options, nextFormat);
    },
    [outputFormat, photo, preservedProvenance, isProcessing, options, runProcessing]
  );

  const isDirty = Boolean(
    result &&
      (result.optionsUsed.preset !== options.preset ||
        result.optionsUsed.sharpness !== options.sharpness ||
        result.optionsUsed.noiseReduction !== options.noiseReduction ||
        result.optionsUsed.toneAndContrast !== options.toneAndContrast ||
        result.optionsUsed.colorCorrection !== options.colorCorrection)
  );

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-gradient-to-b from-[#040208] via-[#0c0618] to-[#05030b] text-slate-100">
      {showIntro && <IntroScreen onComplete={handleIntroComplete} />}

      {/* Ambient Atmospheric Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 left-1/2 h-[520px] w-[760px] -translate-x-1/2 rounded-full bg-purple-700/18 blur-[140px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 h-[420px] w-[480px] rounded-full bg-blue-700/12 blur-[140px]"
      />

      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#06030d]/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <a
            href="#top"
            className="font-display shrink-0 whitespace-nowrap text-base font-bold tracking-tight text-white sm:text-lg"
          >
            AI PHOTO CLEANER
          </a>

          <nav
            aria-label="Primary sections"
            className="hidden items-center gap-6 text-sm font-medium text-slate-300 md:flex"
          >
            <a
              href="#upload"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Upload
            </a>
            <a
              href="#privacy"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Privacy Cleaner
            </a>
            <a
              href="#features"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Capabilities
            </a>
          </nav>

          <div className="shrink-0">
            {photo ? (
              <button
                type="button"
                onClick={handleRemovePhoto}
                className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-purple-400/30 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-purple-400/60 hover:bg-white/10"
              >
                New Photo
              </button>
            ) : (
              <a
                href="#upload"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_0_18px_rgba(139,92,246,0.35)] transition-all hover:brightness-110"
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
          <h1 className="font-display text-balance bg-gradient-to-r from-white via-purple-100 to-blue-200 bg-clip-text text-4xl font-extrabold tracking-tight text-transparent sm:text-5xl md:text-6xl">
            AI PHOTO CLEANER
          </h1>
          <p className="mt-4 text-balance text-base font-medium text-slate-300 sm:text-lg">
            Clean Your Photos. Enhance Their Quality. Download Instantly.
          </p>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
            AI Metadata Remover by Cheema is a free online photo metadata remover and image enhancer. Remove photo metadata online—including GPS coordinates, camera details, and personal EXIF tags—while preserving C2PA Content Credentials and naturally refining image clarity right in your browser.
          </p>
        </div>

        {/* Core Workspace */}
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
              <div id="privacy">
                <MetadataReport
                  originalMetadata={photo.metadata}
                  isCleaned={Boolean(result)}
                />
              </div>

              <EnhancementControls
                options={options}
                isProcessing={isProcessing}
                hasResult={Boolean(result)}
                isDirty={isDirty}
                progress={progress}
                onChangeOptions={setOptions}
                onProcess={handleProcessClick}
              />

              {result && (
                <>
                  <ComparisonViewer original={photo} result={result} />

                  <DownloadPanel
                    result={result}
                    selectedFormat={outputFormat}
                    isConvertingFormat={isProcessing}
                    onChangeFormat={handleFormatChange}
                  />
                </>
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
          <div className="glass-panel-subtle rounded-2xl p-5 transition-colors hover:border-purple-400/30">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-purple-400/25 bg-purple-500/15 text-purple-300">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-white">
              Privacy Metadata Stripper
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              Removes GPS coordinates, camera serials, and personal EXIF tags while preserving C2PA Content Credentials and AI disclosure signals.
            </p>
          </div>

          <div className="glass-panel-subtle rounded-2xl p-5 transition-colors hover:border-blue-400/30">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/15 text-blue-300">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-white">
              Natural Quality Enhancer
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              Refines sharpness, noise, exposure, and color balance naturally without altering facial features or creating artificial artifacts.
            </p>
          </div>

          <div className="glass-panel-subtle rounded-2xl p-5 transition-colors hover:border-purple-400/30">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
              <Zap className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-white">
              Instant On-Device Speed
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              Runs entirely inside your phone or desktop browser with zero uploads, no accounts, and automatic memory cleanup.
            </p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/8 bg-[#040209]/90 px-4 py-8 text-center">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-center gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Cpu className="h-3.5 w-3.5 text-purple-400" aria-hidden="true" />
            <span>100% Client-Side Browser Processing</span>
          </div>
          <p className="font-display animate-footer-glow text-sm font-semibold tracking-wide text-purple-200 sm:text-base">
            Developed by Abdullah Cheema
          </p>
        </div>
      </footer>
    </div>
  );
}

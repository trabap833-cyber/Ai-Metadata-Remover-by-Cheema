import { CheckCircle2, Download, Loader2, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  ExportedPhotoResult,
  OutputFormat,
  ProcessingProgress,
} from '../types/photo';
import { formatBytes } from '../utils/imageProcessor';

interface DownloadPanelProps {
  selectedFormat: OutputFormat;
  outputWidth: number;
  outputHeight: number;
  isExporting: boolean;
  exportProgress: ProcessingProgress | null;
  lastExport: ExportedPhotoResult | null;
  onChangeFormat: (format: OutputFormat) => void;
  onExportPhoto: () => Promise<ExportedPhotoResult | null>;
}

export function DownloadPanel({
  selectedFormat,
  outputWidth,
  outputHeight,
  isExporting,
  exportProgress,
  lastExport,
  onChangeFormat,
  onExportPhoto,
}: DownloadPanelProps) {
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [canNativeShareFiles, setCanNativeShareFiles] = useState(false);

  useEffect(() => {
    setDownloadSuccess(null);
  }, [outputWidth, outputHeight, selectedFormat]);

  useEffect(() => {
    try {
      if (typeof navigator !== 'undefined' && 'share' in navigator && 'canShare' in navigator) {
        const testFile = new File([new Uint8Array([1])], 'test.jpg', { type: 'image/jpeg' });
        setCanNativeShareFiles(navigator.canShare({ files: [testFile] }));
      }
    } catch {
      setCanNativeShareFiles(false);
    }
  }, []);

  const triggerSave = (finalResult: ExportedPhotoResult) => {
    const link = document.createElement('a');
    link.href = finalResult.outputUrl;
    link.download = finalResult.outputFilename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setDownloadSuccess(
      `Saved "${finalResult.outputFilename}" (${finalResult.width} × ${finalResult.height} px · ${formatBytes(finalResult.outputSizeBytes)}).`
    );
  };

  const handleDownload = async () => {
    if (isExporting) return;
    const exported = await onExportPhoto();
    if (exported) {
      triggerSave(exported);
    }
  };

  const handleNativeShare = async () => {
    if (isExporting) return;
    const exported = await onExportPhoto();
    if (!exported) return;

    try {
      const file = new File([exported.outputBlob], exported.outputFilename, {
        type: exported.outputFormat,
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: exported.outputFilename,
        });
        setDownloadSuccess(`Shared "${exported.outputFilename}" via device sheet.`);
      } else {
        triggerSave(exported);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      triggerSave(exported);
    }
  };

  return (
    <section
      aria-label="Export HD Photo"
      className="glass-panel rounded-2xl p-4 sm:rounded-3xl sm:p-5"
    >
      <div className="flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              HD Photo Export
            </h3>
            <p className="font-mono-tabular mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              {outputWidth} × {outputHeight} px ·{' '}
              {selectedFormat === 'image/jpeg' ? 'JPG 96% Quality' : 'PNG Lossless'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Output format"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/10 dark:bg-black/40"
          >
            <button
              type="button"
              disabled={isExporting}
              onClick={() => onChangeFormat('image/jpeg')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                selectedFormat === 'image/jpeg'
                  ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              JPG
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => onChangeFormat('image/png')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                selectedFormat === 'image/png'
                  ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              PNG
            </button>
          </div>
        </div>

        {isExporting && exportProgress && (
          <div className="rounded-xl border border-purple-400/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-800 dark:text-purple-200">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {exportProgress.stage}
              </span>
              <span className="font-mono-tabular font-semibold">{exportProgress.percent}%</span>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={handleDownload}
            disabled={isExporting}
            className="animate-cta-glow inline-flex min-h-[50px] flex-1 items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 px-5 py-3 text-sm font-bold tracking-wide text-white transition-all duration-150 hover:brightness-110 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 disabled:cursor-wait disabled:opacity-60"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">
              {isExporting ? 'EXPORTING HD...' : 'DOWNLOAD HD PHOTO'}
            </span>
          </button>

          {canNativeShareFiles && (
            <button
              type="button"
              onClick={handleNativeShare}
              disabled={isExporting}
              className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-3 text-xs font-semibold text-slate-800 transition-colors hover:border-purple-400 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:opacity-50 dark:border-purple-400/30 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
            >
              <Share2 className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-300" aria-hidden="true" />
              <span className="whitespace-nowrap">Save / Share</span>
            </button>
          )}
        </div>

        {lastExport?.wasResizedForMemory && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            Scaled to {lastExport.width} × {lastExport.height} px to fit mobile browser canvas memory limits safely.
          </p>
        )}

        {downloadSuccess && (
          <div
            role="status"
            className="animate-success-pop flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-950/35 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
            <span>{downloadSuccess}</span>
          </div>
        )}
      </div>
    </section>
  );
}

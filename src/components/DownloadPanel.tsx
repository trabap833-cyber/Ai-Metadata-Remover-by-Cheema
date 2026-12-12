import { CheckCircle2, Download, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { OutputFormat, ProcessedPhotoResult } from '../types/photo';
import { formatBytes } from '../utils/imageProcessor';

interface DownloadPanelProps {
  result: ProcessedPhotoResult;
  selectedFormat: OutputFormat;
  isConvertingFormat: boolean;
  onChangeFormat: (format: OutputFormat) => void;
}

export function DownloadPanel({
  result,
  selectedFormat,
  isConvertingFormat,
  onChangeFormat,
}: DownloadPanelProps) {
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [canNativeShareFiles, setCanNativeShareFiles] = useState(false);

  useEffect(() => {
    setDownloadSuccess(null);
  }, [result.id]);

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

  const handleDownload = () => {
    if (isConvertingFormat) return;
    const link = document.createElement('a');
    link.href = result.outputUrl;
    link.download = result.outputFilename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setDownloadSuccess(`Saved "${result.outputFilename}" to your device Downloads.`);
  };

  const handleNativeShare = async () => {
    if (isConvertingFormat) return;
    try {
      const file = new File([result.outputBlob], result.outputFilename, {
        type: result.outputFormat,
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: result.outputFilename,
        });
        setDownloadSuccess(`Shared "${result.outputFilename}" via device sheet.`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      handleDownload();
    }
  };

  return (
    <section
      aria-label="Download Cleaned Photo"
      className="glass-panel rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h3 className="font-display text-lg font-semibold text-white">
            Ready to Download
          </h3>
          <p className="font-mono-tabular mt-1 text-xs text-slate-300">
            {result.outputFilename} · {formatBytes(result.outputSizeBytes)}
          </p>
        </div>

        {/* High-Quality JPG vs Lossless PNG Selector */}
        <div
          role="group"
          aria-label="Output format"
          className="inline-flex self-start rounded-xl border border-white/10 bg-black/40 p-1 sm:self-auto"
        >
          <button
            type="button"
            disabled={isConvertingFormat}
            onClick={() => onChangeFormat('image/jpeg')}
            className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              selectedFormat === 'image/jpeg'
                ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            JPG (High Quality)
          </button>
          <button
            type="button"
            disabled={isConvertingFormat}
            onClick={() => onChangeFormat('image/png')}
            className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              selectedFormat === 'image/png'
                ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            PNG (Lossless)
          </button>
        </div>
      </div>

      {/* Primary Glowing Download CTA */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={handleDownload}
          disabled={isConvertingFormat}
          className="animate-cta-glow inline-flex min-h-[54px] flex-1 items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 px-6 py-3.5 text-base font-bold tracking-wide text-white transition-all duration-150 hover:brightness-110 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300 disabled:cursor-wait disabled:opacity-60"
        >
          <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">
            {isConvertingFormat ? 'PREPARING FORMAT...' : 'DOWNLOAD PHOTO'}
          </span>
        </button>

        {canNativeShareFiles && (
          <button
            type="button"
            onClick={handleNativeShare}
            disabled={isConvertingFormat}
            className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border border-purple-400/30 bg-white/5 px-5 py-3.5 text-sm font-semibold text-slate-100 transition-colors hover:border-purple-400/55 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 disabled:opacity-50"
          >
            <Share2 className="h-4 w-4 shrink-0 text-purple-300" aria-hidden="true" />
            <span className="whitespace-nowrap">Save / Share</span>
          </button>
        )}
      </div>

      {downloadSuccess && (
        <div
          role="status"
          className="animate-success-pop mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-400/30 bg-emerald-950/35 px-4 py-3 text-sm text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
          <span>{downloadSuccess}</span>
        </div>
      )}
    </section>
  );
}

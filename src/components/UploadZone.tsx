import { ImagePlus, RefreshCw, Trash2, UploadCloud } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { UploadedPhotoInfo } from '../types/photo';
import { formatBytes } from '../utils/imageProcessor';

interface UploadZoneProps {
  photo: UploadedPhotoInfo | null;
  isInspecting: boolean;
  isProcessing: boolean;
  error: string | null;
  onSelectFile: (file: File) => void;
  onRemovePhoto: () => void;
}

export function UploadZone({
  photo,
  isInspecting,
  isProcessing,
  error,
  onSelectFile,
  onRemovePhoto,
}: UploadZoneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openGalleryPicker = () => {
    if (isProcessing || isInspecting) return;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isProcessing && !isInspecting) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isProcessing || isInspecting) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  return (
    <section aria-label="Photo Upload">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Choose photo from gallery or device"
      />

      {!photo ? (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={openGalleryPicker}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openGalleryPicker();
            }
          }}
          className={`glass-panel group relative flex min-h-[260px] cursor-pointer flex-col items-center justify-center rounded-3xl p-6 text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 sm:min-h-[300px] sm:p-10 ${
            isDragging
              ? 'border-purple-500 bg-purple-50 shadow-[0_0_40px_rgba(147,51,234,0.2)] dark:border-purple-400/70 dark:bg-purple-950/35'
              : 'hover:border-purple-400/50 hover:shadow-[0_0_32px_rgba(139,92,246,0.16)]'
          }`}
        >
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-purple-500/25 bg-gradient-to-br from-purple-500/15 to-blue-500/15 text-purple-600 shadow-[0_0_20px_rgba(139,92,246,0.18)] transition-transform duration-200 group-hover:scale-105 dark:border-purple-400/25 dark:text-purple-300">
            {isInspecting ? (
              <RefreshCw className="h-7 w-7 animate-spin" aria-hidden="true" />
            ) : (
              <UploadCloud className="h-8 w-8" aria-hidden="true" />
            )}
          </div>

          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            {isInspecting
              ? 'Reading photo & inspecting metadata...'
              : 'Drop your photo here or choose from Gallery'}
          </h2>

          <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-slate-300/80">
            Supports JPG, JPEG, PNG, and WEBP. Automatic enhancement & metadata cleaning run privately in your browser.
          </p>

          <div className="mt-6">
            <span className="inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-[0_0_24px_rgba(139,92,246,0.3)] transition-all duration-150 group-hover:brightness-110">
              <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Select Photo</span>
            </span>
          </div>
        </div>
      ) : (
        <div className="glass-panel rounded-3xl p-4 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            {/* Immediate Photo Preview */}
            <div className="relative h-44 w-full shrink-0 overflow-hidden rounded-2xl bg-slate-900 sm:h-28 sm:w-36">
              <img
                src={photo.previewUrl}
                alt={`Preview of ${photo.name}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>

            {/* File Details & Actions */}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
              <div>
                <p
                  className="truncate text-base font-semibold text-slate-900 dark:text-white"
                  title={photo.name}
                >
                  {photo.name}
                </p>
                <div className="font-mono-tabular mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <span>{photo.metadata.format}</span>
                  <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                    ·
                  </span>
                  <span>
                    {photo.width} × {photo.height} px
                  </span>
                  <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                    ·
                  </span>
                  <span>{formatBytes(photo.sizeBytes)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={openGalleryPicker}
                  disabled={isProcessing || isInspecting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:border-purple-500/50 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-purple-400/25 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
                >
                  <RefreshCw className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-300" aria-hidden="true" />
                  <span className="whitespace-nowrap">Replace Photo</span>
                </button>

                <button
                  type="button"
                  onClick={onRemovePhoto}
                  disabled={isProcessing || isInspecting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 transition-colors hover:border-rose-400 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20"
                >
                  <Trash2 className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" aria-hidden="true" />
                  <span className="whitespace-nowrap">Remove Photo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {error}
        </div>
      )}
    </section>
  );
}

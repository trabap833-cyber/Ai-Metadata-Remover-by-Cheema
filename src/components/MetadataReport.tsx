import { CheckCircle2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { DetectedMetadataSummary } from '../types/photo';

interface MetadataReportProps {
  originalMetadata: DetectedMetadataSummary;
  isCleaned: boolean;
  stripPersonalMetadata: boolean;
  preserveProvenance: boolean;
  onToggleStripMetadata: () => void;
  onTogglePreserveProvenance: () => void;
}

export function MetadataReport({
  originalMetadata,
  isCleaned,
  stripPersonalMetadata,
  preserveProvenance,
  onToggleStripMetadata,
  onTogglePreserveProvenance,
}: MetadataReportProps) {
  const hasPersonalData =
    originalMetadata.hasExif ||
    originalMetadata.hasGps ||
    originalMetadata.hasCameraInfo ||
    originalMetadata.hasDeviceOrSoftwareInfo ||
    originalMetadata.hasIptcOrComments;

  const hasPreservedProvenance =
    originalMetadata.hasC2paCredentials || originalMetadata.hasAiDisclosureSignal;

  return (
    <section
      aria-label="Privacy Metadata Report"
      className="glass-panel rounded-3xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-white/10">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-purple-500/25 bg-purple-500/15 text-purple-600 dark:border-purple-400/25 dark:text-purple-300">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
              Privacy Metadata Cleaner
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Strips personal EXIF, GPS & camera metadata from your final edited photos
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
            isCleaned && stripPersonalMetadata
              ? 'text-emerald-700 dark:text-emerald-300'
              : 'text-purple-700 dark:text-purple-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {stripPersonalMetadata
              ? isCleaned
                ? 'Personal Metadata Cleaned'
                : 'Ready to Clean'
              : 'Metadata Stripping Paused'}
          </span>
        </span>
      </div>

      {/* Metadata Protection Controls */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          role="switch"
          aria-checked={stripPersonalMetadata}
          onClick={onToggleStripMetadata}
          className={`flex min-h-[52px] items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-left transition-colors ${
            stripPersonalMetadata
              ? 'border-emerald-500/35 bg-emerald-500/10'
              : 'border-slate-200 bg-white/60 dark:border-white/10 dark:bg-white/[0.03]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
              Remove EXIF, GPS & Camera Data
            </p>
            <p className="truncate text-[11px] text-slate-600 dark:text-slate-400">
              Strip location, device IDs & camera tags on export
            </p>
          </div>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              stripPersonalMetadata ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                stripPersonalMetadata ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={preserveProvenance}
          onClick={onTogglePreserveProvenance}
          className={`flex min-h-[52px] items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-left transition-colors ${
            preserveProvenance
              ? 'border-blue-500/35 bg-blue-500/10'
              : 'border-slate-200 bg-white/60 dark:border-white/10 dark:bg-white/[0.03]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
              Preserve C2PA & AI Provenance
            </p>
            <p className="truncate text-[11px] text-slate-600 dark:text-slate-400">
              Keep authenticity & AI disclosure signals intact
            </p>
          </div>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              preserveProvenance ? 'bg-blue-500' : 'bg-slate-300 dark:bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                preserveProvenance ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Personal Metadata Column */}
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-300">
            Personal & Device Data
          </p>

          {hasPersonalData ? (
            <ul className="mt-2.5 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              {originalMetadata.hasGps && (
                <li className="flex items-start justify-between gap-3">
                  <span>GPS Location</span>
                  <span className="font-mono-tabular text-right text-xs text-emerald-700 dark:text-emerald-300">
                    {isCleaned ? 'Stripped' : 'Detected · Will strip'}
                  </span>
                </li>
              )}
              {originalMetadata.hasCameraInfo && (
                <li className="flex items-start justify-between gap-3">
                  <span className="truncate">
                    Camera{originalMetadata.cameraMakeModel ? ` (${originalMetadata.cameraMakeModel})` : ''}
                  </span>
                  <span className="font-mono-tabular shrink-0 text-xs text-emerald-700 dark:text-emerald-300">
                    {isCleaned ? 'Stripped' : 'Detected · Will strip'}
                  </span>
                </li>
              )}
              {originalMetadata.hasDeviceOrSoftwareInfo && (
                <li className="flex items-start justify-between gap-3">
                  <span className="truncate">
                    Device / Software{originalMetadata.softwareTag ? ` (${originalMetadata.softwareTag})` : ''}
                  </span>
                  <span className="font-mono-tabular shrink-0 text-xs text-emerald-700 dark:text-emerald-300">
                    {isCleaned ? 'Stripped' : 'Detected · Will strip'}
                  </span>
                </li>
              )}
              {originalMetadata.dateTaken && (
                <li className="flex items-start justify-between gap-3">
                  <span>Capture Timestamp</span>
                  <span className="font-mono-tabular shrink-0 text-xs text-emerald-700 dark:text-emerald-300">
                    {isCleaned ? 'Stripped' : 'Detected · Will strip'}
                  </span>
                </li>
              )}
              {originalMetadata.hasExif && (
                <li className="flex items-start justify-between gap-3">
                  <span>EXIF & Sensor Telemetry</span>
                  <span className="font-mono-tabular shrink-0 text-xs text-emerald-700 dark:text-emerald-300">
                    {originalMetadata.strippedTagCount > 0
                      ? `${originalMetadata.strippedTagCount} tags ${isCleaned ? 'removed' : 'queued'}`
                      : isCleaned
                        ? 'Removed'
                        : 'Queued'}
                  </span>
                </li>
              )}
              {originalMetadata.hasIptcOrComments && (
                <li className="flex items-start justify-between gap-3">
                  <span>IPTC / Embedded Comments</span>
                  <span className="font-mono-tabular shrink-0 text-xs text-emerald-700 dark:text-emerald-300">
                    {isCleaned ? 'Stripped' : 'Detected · Will strip'}
                  </span>
                </li>
              )}
            </ul>
          ) : (
            <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400">
              No personal GPS, camera, or EXIF tags detected in this file. Output container is verified clean.
            </p>
          )}
        </div>

        {/* C2PA & Provenance Column */}
        <div className="border-t border-slate-200 pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-blue-600 dark:text-blue-300" aria-hidden="true" />
            <p className="text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-300">
              C2PA & AI Content Provenance
            </p>
          </div>

          {hasPreservedProvenance ? (
            <div className="mt-2.5 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              {originalMetadata.preservedSignals.map((signal) => (
                <div key={signal} className="flex items-center justify-between gap-3">
                  <span>{signal}</span>
                  <span className="font-mono-tabular shrink-0 text-xs text-blue-700 dark:text-blue-300">
                    {preserveProvenance ? (isCleaned ? 'Preserved' : 'Will preserve') : 'Excluded'}
                  </span>
                </div>
              ))}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Authenticity credentials and AI disclosure signals remain intact while personal location and device data are removed.
              </p>
            </div>
          ) : (
            <div className="mt-2.5 flex items-start gap-2.5 text-sm text-slate-600 dark:text-slate-400">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              <p>
                No C2PA Content Credentials or AI provenance signals found in the uploaded photo. If present, they are automatically preserved.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

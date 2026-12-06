import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-4 w-4" />
        <span>Install Android App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="h-4 w-4 text-slate-600" />
        <span>{isAndroid ? 'Install on Android' : 'Mobile App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-6 sm:rounded-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="pwa-guide-title" className="text-base font-semibold text-slate-900">
                  Install Defect Note Database on Phone
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Cloud-synced standalone Android &amp; mobile app with offline cache
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm text-slate-700">
              {isIOS ? (
                <ol className="list-decimal space-y-2 pl-5">
                  <li>Open this page in Safari on your iPhone or iPad.</li>
                  <li>
                    Tap the <strong>Share</strong> icon in the browser toolbar.
                  </li>
                  <li>
                    Select <strong>Add to Home Screen</strong> and tap <strong>Add</strong>.
                  </li>
                </ol>
              ) : (
                <ol className="list-decimal space-y-2 pl-5">
                  <li>Open this app URL in Chrome on your Android phone or tablet.</li>
                  <li>
                    Tap the Chrome menu (<strong>⋮</strong>) in the top right corner.
                  </li>
                  <li>
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </li>
                </ol>
              )}
              <p className="text-xs text-slate-500">
                All QC defect notes, Model/Part validation rules, and saved summaries are cached locally for offline shop-floor inspection.
              </p>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[44px] rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface OfflineIndicatorProps {
  pendingSyncCount?: number;
  isSyncing?: boolean;
  onSyncNow?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  pendingSyncCount = 0,
  isSyncing = false,
  onSyncNow,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingSyncCount === 0) return null;

  if (!isOnline) {
    return (
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900">
        <div className="flex items-center gap-2">
          <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Offline mode active — All entries &amp; data are saved locally on this device
            {pendingSyncCount > 0 ? ` (${pendingSyncCount} waiting to sync)` : ''}.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-xs font-medium text-blue-900">
      <span>
        {isSyncing
          ? `Syncing ${pendingSyncCount} offline change(s) to cloud...`
          : `${pendingSyncCount} offline change(s) saved locally and waiting to sync.`}
      </span>
      {onSyncNow && !isSyncing && (
        <button
          type="button"
          onClick={onSyncNow}
          className="rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800 cursor-pointer"
        >
          Sync Now
        </button>
      )}
    </div>
  );
};


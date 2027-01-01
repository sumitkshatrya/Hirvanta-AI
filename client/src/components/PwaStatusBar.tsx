import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, Download } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export const PwaStatusBar: React.FC<{
  initialOffline?: boolean;
  initialUpdateReady?: boolean;
}> = ({ initialOffline = false, initialUpdateReady = false }) => {
  const online = useOnlineStatus();
  const isOffline = initialOffline || !online;
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateReady, setUpdateReady] = useState(initialUpdateReady);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onSwUpdate = (e: any) => {
      setWaitingWorker(e?.detail?.worker || null);
      setUpdateReady(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('hirvanta:sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('hirvanta:sw-update', onSwUpdate);
    };
  }, []);

  const handleApplyUpdate = () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }
    window.location.reload();
  };

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  if (!isOffline && !updateReady && !installPrompt) return null;

  return (
    <div className="space-y-1.5 px-4 pt-3">
      {isOffline && (
        <div
          role="status"
          className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Offline mode — viewing cached shell only. Submissions, approvals, and sending are disabled until you reconnect.
          </span>
        </div>
      )}

      {updateReady && (
        <div
          role="status"
          className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-200 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span>New version of Hirvanta AI is ready. Save any unsaved drafts before reloading.</span>
          <button
            type="button"
            onClick={handleApplyUpdate}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reload to Update</span>
          </button>
        </div>
      )}

      {installPrompt && (
        <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs flex items-center justify-between gap-2">
          <span>Install Hirvanta AI for quick mobile access.</span>
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold"
          >
            <Download className="w-3 h-3" />
            <span>Install App</span>
          </button>
        </div>
      )}
    </div>
  );
};

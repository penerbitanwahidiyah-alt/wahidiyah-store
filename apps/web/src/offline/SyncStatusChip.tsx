import { CheckCircle2, Clock, RefreshCw, TriangleAlert, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '../lib/cn';
import { getSyncEngineState, subscribeSyncEngine } from './syncEngine';
import type { SyncEngineState } from './syncEngine';
import { SyncStatusDialog } from './SyncStatusDialog';

/** Indikator status koneksi & sinkronisasi non-intrusif pada topbar aplikasi. */
export function SyncStatusChip() {
  const [state, setState] = useState<SyncEngineState>(() => getSyncEngineState());
  const [open, setOpen] = useState(false);

  useEffect(() => subscribeSyncEngine(setState), []);

  let toneClass = 'bg-success-soft text-success border-success/20';
  let Icon = CheckCircle2;
  let label = 'Online · Tersinkron';

  if (!state.isOnline) {
    toneClass = 'bg-warning-soft text-warning border-warning/30';
    Icon = WifiOff;
    label = state.totalUnsynced > 0 ? `Offline · ${state.totalUnsynced} tertunda` : 'Offline';
  } else if (state.phase === 'syncing') {
    toneClass = 'bg-info-soft text-info border-info/30';
    Icon = RefreshCw;
    label = 'Menyinkronkan';
  } else if (state.conflictCount > 0) {
    toneClass = 'bg-danger-soft text-danger border-danger/30';
    Icon = TriangleAlert;
    label = `Konflik data (${state.conflictCount})`;
  } else if (state.failedCount > 0 || state.authRequiredCount > 0) {
    toneClass = 'bg-danger-soft text-danger border-danger/30';
    Icon = TriangleAlert;
    label = `Gagal sinkron (${state.failedCount + state.authRequiredCount})`;
  } else if (state.pendingCount > 0) {
    toneClass = 'bg-warning-soft text-warning border-warning/30';
    Icon = Clock;
    label = `Menunggu (${state.pendingCount})`;
  } else if (state.storageHealth.isLowSpace) {
    toneClass = 'bg-warning-soft text-warning border-warning/30';
    Icon = TriangleAlert;
    label = 'Memori hampir penuh';
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Status sinkronisasi: ${label}`}
        className={cn(
          'inline-flex h-8 !min-h-0 !min-w-0 items-center gap-1.5 rounded-full border px-3 text-caption font-medium transition hover:opacity-90',
          toneClass,
        )}
      >
        <Icon
          className={cn('h-3.5 w-3.5 shrink-0', state.phase === 'syncing' && 'animate-spin')}
          aria-hidden="true"
        />
        <span className="whitespace-nowrap">{label}</span>
      </button>
      {open ? <SyncStatusDialog open={open} state={state} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

import React, { useState, useEffect, useCallback } from 'react';
import {
  Gauge,
  CloudOff,
  FileSpreadsheet,
  Wifi,
  WifiOff,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Building2,
} from 'lucide-react';
import { PendingKvaApproval, Substation, UserSession } from '../../types/gardu';
import {
  getUserSession,
  saveUserSession,
  getSubstations,
  fetchLiveSubstationsFromSpreadsheet,
  getPendingSyncRecords,
} from '../../services/garduStorageService';
import { setExternalGoogleAccessToken } from '../../services/garduWorkspaceService';
import {
  subscribePendingKvaApprovals,
  approvePendingKvaApproval,
  rejectPendingKvaApproval,
} from '../../services/garduFirestoreService';
import { ULP_SHEET_DEFINITIONS } from '../../utils/spreadsheetSchema';
import { PengukuranForm } from './PengukuranForm';
import { OfflineQueueView } from './OfflineQueueView';
import { MasterGarduModal } from './MasterGarduModal';

interface PengukuranGarduSectionProps {
  accessToken: string | null;
  onTriggerSound?: (kind: 'scan' | 'error' | 'commit') => void;
}

export const PengukuranGarduSection: React.FC<PengukuranGarduSectionProps> = ({
  accessToken,
  onTriggerSound,
}) => {
  const [user, setUser] = useState<UserSession>(() => getUserSession());
  const [subTab, setSubTab] = useState<'input' | 'queue'>('input');
  const [substations, setSubstations] = useState<Substation[]>(() => getSubstations());
  const [isLoadingSubs, setIsLoadingSubs] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState<number>(
    () => getPendingSyncRecords(user.usid).total
  );
  const [isMasterModalOpen, setIsMasterModalOpen] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState<PendingKvaApproval[]>([]);
  const [processingApprovalId, setProcessingApprovalId] = useState<string | null>(null);
  const [approvalBanner, setApprovalBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setExternalGoogleAccessToken(accessToken);
  }, [accessToken]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (substations.length === 0) {
      setIsLoadingSubs(true);
      fetchLiveSubstationsFromSpreadsheet()
        .then((res) => {
          if (res.substations.length > 0) {
            setSubstations(res.substations);
          }
        })
        .finally(() => setIsLoadingSubs(false));
    }
  }, [substations.length]);

  const refreshPendingCount = useCallback(() => {
    setPendingCount(getPendingSyncRecords(user.usid).total);
  }, [user.usid]);

  useEffect(() => {
    refreshPendingCount();
    const unsub = subscribePendingKvaApprovals(user.usid, (items) => {
      setPendingApprovals(items);
    });
    return unsub;
  }, [user.usid, refreshPendingCount]);

  const handleChangeUlp = (newUsid: string) => {
    const def = ULP_SHEET_DEFINITIONS.find((d) => d.usids.includes(newUsid));
    const nextUnit = def ? def.label.toUpperCase() : `ULP ${newUsid}`;
    const nextUser: UserSession = {
      ...user,
      usid: newUsid,
      username: newUsid,
      unit: nextUnit,
      nama: `Inspektor ${def?.label || nextUnit}`,
    };
    setUser(nextUser);
    saveUserSession(nextUser);
  };

  const openPendingApprovals = pendingApprovals.filter((a) => a.status === 'PENDING');

  const handleApproveKva = async (approval: PendingKvaApproval) => {
    setProcessingApprovalId(approval.id);
    setApprovalBanner(null);
    try {
      const res = await approvePendingKvaApproval(approval, user);
      if (res.updatedSubstations.length > 0) {
        setSubstations(res.updatedSubstations);
      }
      onTriggerSound?.('commit');
      setApprovalBanner({
        type: 'success',
        text: `Perubahan kVA gardu ${approval.garduId} (${approval.originalKva} ➜ ${approval.proposedKva} kVA) disetujui & diterapkan.`,
      });
    } catch (err: any) {
      onTriggerSound?.('error');
      setApprovalBanner({
        type: 'error',
        text: err?.message || 'Gagal menyetujui perubahan kVA.',
      });
    } finally {
      setProcessingApprovalId(null);
    }
  };

  const handleRejectKva = async (approval: PendingKvaApproval) => {
    setProcessingApprovalId(approval.id);
    setApprovalBanner(null);
    try {
      await rejectPendingKvaApproval(approval, user);
      onTriggerSound?.('commit');
      setApprovalBanner({
        type: 'success',
        text: `Permohonan perubahan kVA gardu ${approval.garduId} telah ditolak.`,
      });
    } catch (err: any) {
      onTriggerSound?.('error');
      setApprovalBanner({
        type: 'error',
        text: err?.message || 'Gagal menolak permohonan perubahan kVA.',
      });
    } finally {
      setProcessingApprovalId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-200">
              <Building2 className="w-4 h-4 text-sky-600" />
              <span>Unit ULP:</span>
            </div>
            <select
              value={user.usid}
              onChange={(e) => handleChangeUlp(e.target.value)}
              className="h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
            >
              {ULP_SHEET_DEFINITIONS.map((def) => (
                <option key={def.sheetName} value={def.usids[0]}>
                  {def.label} ({def.sheetName})
                </option>
              ))}
            </select>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border ${
                isOnline
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}
            >
              {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </span>

            {isLoadingSubs && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Memuat MASTER_GARDU...</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('input')}
              className={`h-9 px-3.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer ${
                subTab === 'input'
                  ? 'bg-sky-700 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <Gauge className="w-3.5 h-3.5 text-amber-300" />
              <span>Input Pengukuran</span>
            </button>

            <button
              type="button"
              onClick={() => {
                refreshPendingCount();
                setSubTab('queue');
              }}
              className={`h-9 px-3.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer ${
                subTab === 'queue'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <CloudOff className="w-3.5 h-3.5" />
              <span>Upload Data</span>
              {pendingCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-mono">
                  {pendingCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsMasterModalOpen(true)}
              className="h-9 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Kelola Sheet &amp; MASTER_GARDU</span>
            </button>
          </div>
        </div>
      </div>

      {approvalBanner && (
        <div
          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            approvalBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{approvalBanner.text}</span>
          <button
            type="button"
            onClick={() => setApprovalBanner(null)}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}

      {openPendingApprovals.length > 0 && (
        <div className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black text-amber-950 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Persetujuan Perubahan Daya kVA Trafo ({openPendingApprovals.length} Menunggu)
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {openPendingApprovals.map((app) => {
              const isBusy = processingApprovalId === app.id;
              return (
                <div
                  key={app.id}
                  className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      Gardu {app.garduId} ({app.namaGardu}) —{' '}
                      <span className="font-mono text-amber-700 dark:text-amber-300">
                        {app.originalKva} kVA ({app.originalFasa}) ➜ {app.proposedKva} kVA (
                        {app.proposedFasa || app.originalFasa})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Petugas: {app.petugas} · {app.ulp}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRejectKva(app)}
                      className="h-8 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Tolak</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleApproveKva(app)}
                      className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Setujui</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'input' ? (
        <PengukuranForm
          substations={substations}
          user={user}
          isOnline={isOnline}
          onRecordSaved={() => {
            refreshPendingCount();
            onTriggerSound?.('commit');
          }}
          onSubstationsUpdated={(updated) => setSubstations(updated)}
          onNavigateToQueue={() => {
            refreshPendingCount();
            setSubTab('queue');
          }}
        />
      ) : (
        <OfflineQueueView
          user={user}
          isOnline={isOnline}
          onNavigateToInput={() => setSubTab('input')}
          onPendingCountChange={(cnt) => setPendingCount(cnt)}
        />
      )}

      <MasterGarduModal
        isOpen={isMasterModalOpen}
        onClose={() => setIsMasterModalOpen(false)}
        user={user}
        substations={substations}
        onSubstationsUpdated={(updated) => setSubstations(updated)}
      />
    </div>
  );
};

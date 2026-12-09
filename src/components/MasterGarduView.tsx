import React, { useState } from 'react';
import { Zap, PlusCircle, History, Database, Gauge } from 'lucide-react';
import { TrafoManagementSection } from './TrafoManagementSection';
import { DataGarduSection } from './DataGarduSection';
import { PengukuranGarduSection } from './gardu/PengukuranGarduSection';
import {
  YANTEK_PELAKSANA_UNITS,
  HVB_PELAKSANA_UNITS,
  YantekDatabaseSegment,
} from '../types/warehouse';

interface MasterGarduViewProps {
  segments: YantekDatabaseSegment[];
  accessToken: string | null;
  onTriggerSound?: (kind: 'scan' | 'error' | 'commit') => void;
}

const MASTER_GARDU_UNIT_OPTIONS = [
  'ULP SINJAI',
  ...YANTEK_PELAKSANA_UNITS,
  ...HVB_PELAKSANA_UNITS,
] as const;

export const MasterGarduView: React.FC<MasterGarduViewProps> = ({
  segments,
  accessToken,
  onTriggerSound,
}) => {
  const [activeSubMenu, setActiveSubMenu] = useState<
    'mutasi' | 'sisip' | 'riwayat' | 'data_gardu' | 'pengukuran'
  >('data_gardu');

  return (
    <div className="space-y-4">
      {/* Sub-Menu Master Gardu: Data Gardu, Pengukuran Gardu, Manajemen Trafo, Sisip Trafo, Riwayat Trafo */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-1.5 sm:p-2 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveSubMenu('data_gardu')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'data_gardu'
              ? 'bg-[#1e3a8a] text-[#facc15] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Data Gardu</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('pengukuran')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'pengukuran'
              ? 'bg-sky-700 text-white shadow-sm'
              : 'text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40'
          }`}
        >
          <Gauge className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">Pengukuran Gardu</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('mutasi')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'mutasi'
              ? 'bg-[#0b4f6c] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Zap className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
          <span className="truncate">Manajemen Trafo</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('sisip')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'sisip'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/40'
          }`}
        >
          <PlusCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Sisip Trafo</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('riwayat')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'riwayat'
              ? 'bg-[#126b82] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <History className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Riwayat Trafo</span>
        </button>
      </div>

      {activeSubMenu === 'data_gardu' ? (
        <DataGarduSection
          accessToken={accessToken}
          onTriggerSound={onTriggerSound}
        />
      ) : activeSubMenu === 'pengukuran' ? (
        <PengukuranGarduSection
          accessToken={accessToken}
          onTriggerSound={onTriggerSound}
        />
      ) : (
        <TrafoManagementSection
          mode={activeSubMenu}
          onChangeMode={(nextMode) => setActiveSubMenu(nextMode)}
          sourceMenu="MASTER GARDU"
          segments={segments}
          unitOptions={MASTER_GARDU_UNIT_OPTIONS}
          defaultUnit={MASTER_GARDU_UNIT_OPTIONS[0]}
          accessToken={accessToken}
          onTriggerSound={onTriggerSound}
        />
      )}
    </div>
  );
};

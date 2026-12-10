import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useAdvancedMarkerRef,
  MapMouseEvent,
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Navigation,
  ExternalLink,
  Search,
  RefreshCw,
  Loader2,
  Camera,
  FolderOpen,
  User as UserIcon,
  Calendar,
  Compass,
  Maximize2,
  AlertTriangle,
  Trash2,
  Crosshair,
  CheckCircle2,
  MessageCircle,
} from 'lucide-react';
import {
  UsulanUlpKategori,
  UsulanUlpReport,
} from '../types/warehouse';
import {
  extractLatLngFromText,
  buildGoogleMapsOpenUrl,
  buildGoogleMapsDirectionsUrl,
  ParsedLatLng,
} from '../utils/routeDistance';
import { buildUsulanWhatsAppShareUrl } from '../utils/usulanWhatsApp';
import { useGoogleMapsConfig } from '../utils/mapsConfig';

const DEFAULT_SINJAI_CENTER: google.maps.LatLngLiteral = {
  lat: -5.1245,
  lng: 120.2536,
};

interface UsulanAdvancedMarkerProps {
  reportId: string;
  position: google.maps.LatLngLiteral;
  title: string;
  kategori: UsulanUlpKategori;
  isSelected: boolean;
  onRegisterMarker: (
    reportId: string,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
  onMarkerSelect: (
    reportId: string,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
}

const UsulanAdvancedMarker: React.FC<UsulanAdvancedMarkerProps> = ({
  reportId,
  position,
  title,
  kategori,
  isSelected,
  onRegisterMarker,
  onMarkerSelect,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  const onRegisterRef = useRef(onRegisterMarker);
  useEffect(() => {
    onRegisterRef.current = onRegisterMarker;
  });

  useEffect(() => {
    onRegisterRef.current(reportId, marker);
    return () => {
      onRegisterRef.current(reportId, null);
    };
  }, [reportId, marker]);

  const isPerbaikan = kategori === 'USULAN PERBAIKAN';
  const isPangkas = kategori === 'PANGKAS/TEBANG BUTUH PADAM';
  const pinBackground = isSelected
    ? '#dc2626'
    : isPangkas
    ? '#7c3aed'
    : isPerbaikan
    ? '#ea580c'
    : '#0284c7';
  const pinBorder = isSelected
    ? '#991b1b'
    : isPangkas
    ? '#5b21b6'
    : isPerbaikan
    ? '#9a3412'
    : '#075985';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={position}
      title={title}
      zIndex={isSelected ? 1000 : isPerbaikan ? 20 : 10}
      onClick={() => onMarkerSelect(reportId, marker)}
    >
      <Pin
        background={pinBackground}
        borderColor={pinBorder}
        glyphColor="#ffffff"
        scale={isSelected ? 1.28 : 1.05}
      />
    </AdvancedMarker>
  );
};

interface MapViewportControllerProps {
  plottedPointsKey: string;
  plottedPoints: Array<{ id: string; position: ParsedLatLng }>;
  focusRequest: { id: string; position: ParsedLatLng; token: number } | null;
  fitAllToken: number;
}

const MapViewportController: React.FC<MapViewportControllerProps> = ({
  plottedPointsKey,
  plottedPoints,
  focusRequest,
  fitAllToken,
}) => {
  const map = useMap();
  const pointsRef = useRef(plottedPoints);
  useEffect(() => {
    pointsRef.current = plottedPoints;
  });

  useEffect(() => {
    if (!map) return;
    const pts = pointsRef.current;
    if (pts.length === 0) return;

    if (pts.length === 1) {
      map.setCenter(pts[0].position);
      map.setZoom(15);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    pts.forEach((pt) => bounds.extend(pt.position));
    map.fitBounds(bounds, 48);
  }, [map, plottedPointsKey, fitAllToken]);

  useEffect(() => {
    if (!map || !focusRequest) return;
    map.panTo(focusRequest.position);
    map.setZoom(16);
  }, [map, focusRequest]);

  return null;
};

interface UsulanMapsSectionProps {
  reports: UsulanUlpReport[];
  isSyncingFromSheet: boolean;
  sheetUrl?: string | null;
  lastSyncedLabel?: string | null;
  syncError?: string | null;
  onSyncFromSheet: () => void;
  onCompleteReport?: (report: UsulanUlpReport) => Promise<void>;
  onDeleteReport?: (report: UsulanUlpReport) => Promise<void>;
  onTriggerSound?: (kind: 'scan' | 'error' | 'commit') => void;
}

export const UsulanMapsSection: React.FC<UsulanMapsSectionProps> = ({
  reports,
  isSyncingFromSheet,
  sheetUrl,
  lastSyncedLabel,
  syncError,
  onSyncFromSheet,
  onCompleteReport,
  onDeleteReport,
  onTriggerSound,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | UsulanUlpKategori>('ALL');
  const [segmentFilter, setSegmentFilter] = useState<string>('ALL');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [selectedMarker, setSelectedMarker] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [focusRequest, setFocusRequest] = useState<{
    id: string;
    position: ParsedLatLng;
    token: number;
  } | null>(null);
  const [fitAllToken, setFitAllToken] = useState<number>(0);
  const [completeConfirmReport, setCompleteConfirmReport] = useState<UsulanUlpReport | null>(null);
  const [isCompletingId, setIsCompletingId] = useState<string | null>(null);
  const [deleteConfirmReport, setDeleteConfirmReport] = useState<UsulanUlpReport | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);

  const {
    apiKey: mapsApiKey,
    isResolving: isResolvingMapsKey,
    refreshConfig: refreshMapsConfig,
  } = useGoogleMapsConfig();
  const markerRegistryRef = useRef<Record<string, google.maps.marker.AdvancedMarkerElement>>({});
  const mapCardRef = useRef<HTMLDivElement>(null);

  const availableSegments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const report of reports) {
      const seg = String(report.segment || '').trim();
      if (!seg || seg === '-') continue;
      counts.set(seg, (counts.get(seg) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([segment, count]) => ({ segment, count }))
      .sort((a, b) => a.segment.localeCompare(b.segment, 'id'));
  }, [reports]);

  useEffect(() => {
    if (segmentFilter !== 'ALL' && !availableSegments.some((s) => s.segment === segmentFilter)) {
      setSegmentFilter('ALL');
    }
  }, [availableSegments, segmentFilter]);

  const enrichedReports = useMemo(() => {
    return reports.map((report) => {
      const parsedCoord = extractLatLngFromText(report.koordinatUsulan);
      const fallbackQuery = [report.judulUsulan, report.segment, report.penyulang, 'Sinjai']
        .filter(Boolean)
        .join(' ');
      const googleMapsOpenUrl = buildGoogleMapsOpenUrl(report.koordinatUsulan, fallbackQuery);
      const googleMapsDirUrl = buildGoogleMapsDirectionsUrl(report.koordinatUsulan, fallbackQuery);
      return {
        report,
        parsedCoord,
        googleMapsOpenUrl,
        googleMapsDirUrl,
      };
    });
  }, [reports]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedReports.filter(({ report }) => {
      if (categoryFilter !== 'ALL' && report.kategoriUsulan !== categoryFilter) {
        return false;
      }
      if (segmentFilter !== 'ALL') {
        const seg = String(report.segment || '').trim();
        if (seg !== segmentFilter) {
          return false;
        }
      }
      if (!q) return true;
      const haystack = [
        report.judulUsulan,
        report.kategoriUsulan,
        report.segment,
        report.penyulang,
        report.keypoint,
        report.namaPenginput,
        report.koordinatUsulan,
        report.tanggalUsulan,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedReports, searchQuery, categoryFilter, segmentFilter]);

  const plottedPoints = useMemo(() => {
    return filteredItems
      .filter((item): item is typeof item & { parsedCoord: ParsedLatLng } => item.parsedCoord !== null)
      .map((item) => ({
        id: item.report.id,
        position: item.parsedCoord,
        item,
      }));
  }, [filteredItems]);

  const plottedPointsKey = useMemo(
    () =>
      plottedPoints
        .map((p) => `${p.id}:${p.position.lat.toFixed(5)},${p.position.lng.toFixed(5)}`)
        .join('|'),
    [plottedPoints]
  );

  const selectedItem = useMemo(
    () =>
      selectedReportId
        ? enrichedReports.find((entry) => entry.report.id === selectedReportId) || null
        : null,
    [enrichedReports, selectedReportId]
  );

  const handleRegisterMarker = useCallback(
    (reportId: string, marker: google.maps.marker.AdvancedMarkerElement | null) => {
      if (marker) {
        markerRegistryRef.current[reportId] = marker;
      } else {
        delete markerRegistryRef.current[reportId];
      }
    },
    []
  );

  const handleMarkerSelect = useCallback(
    (reportId: string, marker: google.maps.marker.AdvancedMarkerElement | null) => {
      setSelectedReportId(reportId);
      setSelectedMarker(marker || markerRegistryRef.current[reportId] || null);
      onTriggerSound?.('scan');
    },
    [onTriggerSound]
  );

  const handleFocusOnMap = (reportId: string, coord: ParsedLatLng) => {
    setSelectedReportId(reportId);
    setSelectedMarker(markerRegistryRef.current[reportId] || null);
    setFocusRequest({
      id: reportId,
      position: coord,
      token: Date.now(),
    });
    mapCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    onTriggerSound?.('scan');
  };

  const countPerluasan = useMemo(
    () => reports.filter((r) => r.kategoriUsulan === 'USULAN PERLUASAN').length,
    [reports]
  );
  const countPerbaikan = useMemo(
    () => reports.filter((r) => r.kategoriUsulan === 'USULAN PERBAIKAN').length,
    [reports]
  );
  const countPangkas = useMemo(
    () => reports.filter((r) => r.kategoriUsulan === 'PANGKAS/TEBANG BUTUH PADAM').length,
    [reports]
  );
  const countWithCoords = useMemo(
    () => enrichedReports.filter((e) => e.parsedCoord !== null).length,
    [enrichedReports]
  );

  return (
    <div className="space-y-4">
      {/* Ringkasan & Filter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 px-3 py-2.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Total Usulan Masuk
            </div>
            <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
              {reports.length}
            </div>
          </div>
          <div className="rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 px-3 py-2.5">
            <div className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
              Usulan Perluasan
            </div>
            <div className="text-lg font-extrabold font-mono text-sky-800 dark:text-sky-200 tabular-nums mt-0.5">
              {countPerluasan}
            </div>
          </div>
          <div className="rounded-xl bg-orange-50/80 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800/70 px-3 py-2.5">
            <div className="text-[11px] font-medium text-orange-700 dark:text-orange-300">
              Usulan Perbaikan
            </div>
            <div className="text-lg font-extrabold font-mono text-orange-800 dark:text-orange-200 tabular-nums mt-0.5">
              {countPerbaikan}
            </div>
          </div>
          <div className="rounded-xl bg-violet-50/80 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800/70 px-3 py-2.5">
            <div className="text-[11px] font-medium text-violet-700 dark:text-violet-300 leading-tight">
              Pangkas/Tebang Butuh Padam
            </div>
            <div className="text-lg font-extrabold font-mono text-violet-800 dark:text-violet-200 tabular-nums mt-0.5">
              {countPangkas}
            </div>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 px-3 py-2.5">
            <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              Pin Koordinat Aktif
            </div>
            <div className="text-lg font-extrabold font-mono text-emerald-800 dark:text-emerald-200 tabular-nums mt-0.5">
              {countWithCoords}
            </div>
          </div>
        </div>

        {lastSyncedLabel && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Terakhir disinkronkan dari Sheet USULAN: <span className="font-mono font-semibold">{lastSyncedLabel}</span>
          </div>
        )}

        {syncError && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{syncError}</span>
          </div>
        )}

        {/* Filter & Pencarian */}
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul usulan, segment, penyulang, penginput, atau koordinat..."
              className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs sm:text-sm text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c]"
            />
          </div>
          <div className="min-w-[200px] lg:w-64">
            <select
              aria-label="Filter Segment Usulan Masuk"
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c]"
            >
              <option value="ALL">
                Semua Segment ({reports.length})
              </option>
              {availableSegments.map((item) => (
                <option key={item.segment} value={item.segment}>
                  {item.segment} ({item.count})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'ALL', label: 'Semua' },
                { key: 'USULAN PERLUASAN', label: 'Perluasan' },
                { key: 'USULAN PERBAIKAN', label: 'Perbaikan' },
                {
                  key: 'PANGKAS/TEBANG BUTUH PADAM',
                  label: 'Pangkas/Tebang Butuh Padam',
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setCategoryFilter(tab.key)}
                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                  categoryFilter === tab.key
                    ? 'bg-[#083d54] text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Google Map Card */}
      <div
        ref={mapCardRef}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-slate-900 dark:text-white">
              Peta Sebaran Titik Usulan ({plottedPoints.length})
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0284c7] inline-block" />
              Perluasan
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ea580c] inline-block" />
              Perbaikan
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-full bg-[#7c3aed] inline-block" />
              Pangkas/Tebang Butuh Padam
            </span>
          </div>

          {plottedPoints.length > 0 && mapsApiKey && (
            <button
              type="button"
              onClick={() => {
                setSelectedReportId(null);
                setSelectedMarker(null);
                setFitAllToken((t) => t + 1);
              }}
              className="min-h-[32px] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Tampilkan Semua Titik</span>
            </button>
          )}
        </div>

        {!mapsApiKey && isResolvingMapsKey ? (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
            <Loader2 className="w-4 h-4 animate-spin text-[#0b4f6c] shrink-0" />
            <span>Memuat konfigurasi Google Maps...</span>
          </div>
        ) : !mapsApiKey ? (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-800 dark:text-amber-200 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">
                  Google Maps API key belum terkonfigurasi untuk peta interaktif.
                </div>
                <p className="text-[11px] leading-relaxed text-amber-900/90 dark:text-amber-200/90">
                  Tombol <strong>&quot;Buka di Google Maps&quot;</strong> dan <strong>&quot;Rute&quot;</strong> pada setiap kartu usulan di bawah tetap dapat digunakan langsung. Jika dibuka dari perangkat lain melalui Shared App atau hosting statis (Netlify), pastikan aplikasi telah di-publish ulang atau variabel <code className="font-mono font-semibold">VITE_GOOGLE_MAPS_API_KEY</code> sudah aktif di pengaturan environment deploy.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void refreshMapsConfig();
              }}
              className="min-h-[34px] px-3 py-1.5 text-[11px] font-semibold text-amber-950 dark:text-amber-100 bg-amber-100/80 dark:bg-amber-900/50 hover:bg-amber-200/80 border border-amber-300 dark:border-amber-700 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Muat Ulang Konfigurasi Peta</span>
            </button>
          </div>
        ) : (
          <div className="relative w-full h-[340px] sm:h-[420px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
            <GoogleMap
              defaultCenter={plottedPoints[0]?.position || DEFAULT_SINJAI_CENTER}
              defaultZoom={plottedPoints.length === 1 ? 15 : 12}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              fullscreenControl={true}
              streetViewControl={true}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onClick={() => {
                setSelectedReportId(null);
                setSelectedMarker(null);
              }}
              className="w-full h-full"
            >
              <MapViewportController
                plottedPointsKey={plottedPointsKey}
                plottedPoints={plottedPoints.map((p) => ({ id: p.id, position: p.position }))}
                focusRequest={focusRequest}
                fitAllToken={fitAllToken}
              />

              {plottedPoints.map(({ id, position, item }) => (
                <UsulanAdvancedMarker
                  key={id}
                  reportId={id}
                  position={position}
                  title={`${item.report.kategoriUsulan}: ${item.report.judulUsulan}`}
                  kategori={item.report.kategoriUsulan}
                  isSelected={selectedReportId === id}
                  onRegisterMarker={handleRegisterMarker}
                  onMarkerSelect={handleMarkerSelect}
                />
              ))}

              {selectedItem && selectedItem.parsedCoord && (
                <InfoWindow
                  anchor={selectedMarker || undefined}
                  position={selectedMarker ? undefined : selectedItem.parsedCoord}
                  maxWidth={300}
                  onCloseClick={() => {
                    setSelectedReportId(null);
                    setSelectedMarker(null);
                  }}
                >
                  <div className="p-1 space-y-2 text-slate-900 max-w-[270px]">
                    <div className="space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          selectedItem.report.kategoriUsulan === 'PANGKAS/TEBANG BUTUH PADAM'
                            ? 'bg-violet-100 text-violet-800'
                            : selectedItem.report.kategoriUsulan === 'USULAN PERBAIKAN'
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {selectedItem.report.kategoriUsulan}
                      </span>
                      <div className="font-bold text-xs leading-snug text-slate-900">
                        {selectedItem.report.judulUsulan}
                      </div>
                    </div>

                    <div className="space-y-0.5 text-[11px] text-slate-600 border-t border-slate-200 pt-1.5">
                      {selectedItem.report.segment && (
                        <div>
                          <span className="font-semibold text-slate-800">Segment:</span>{' '}
                          {selectedItem.report.segment}
                          {selectedItem.report.penyulang
                            ? ` (${selectedItem.report.penyulang})`
                            : ''}
                        </div>
                      )}
                      <div>
                        <span className="font-semibold text-slate-800">Penginput:</span>{' '}
                        {selectedItem.report.namaPenginput || '-'}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800">Tanggal:</span>{' '}
                        {selectedItem.report.tanggalUsulan || '-'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {selectedItem.report.koordinatUsulan}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedItem.googleMapsOpenUrl && (
                        <a
                          href={selectedItem.googleMapsOpenUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b4f6c] text-white text-[11px] font-bold hover:bg-[#083d54] transition-colors"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>Buka Maps</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                      <a
                        href={buildUsulanWhatsAppShareUrl(selectedItem.report)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 transition-colors"
                        title="Kirim detail usulan ini ke WhatsApp"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>Kirim WA</span>
                      </a>
                      {selectedItem.googleMapsDirUrl && (
                        <a
                          href={selectedItem.googleMapsDirUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-bold hover:bg-sky-700 transition-colors"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Rute</span>
                        </a>
                      )}
                      {(selectedItem.report.fotoLinks?.[0]?.webViewLink ||
                        selectedItem.report.driveFolderUrl) && (
                        <a
                          href={
                            selectedItem.report.fotoLinks?.[0]?.webViewLink ||
                            selectedItem.report.driveFolderUrl
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-800 text-[11px] font-semibold hover:bg-slate-200 transition-colors"
                        >
                          <Camera className="w-3 h-3" />
                          <span>Foto</span>
                        </a>
                      )}
                      {onCompleteReport && (
                        <button
                          type="button"
                          onClick={() => setCompleteConfirmReport(selectedItem.report)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-bold hover:bg-emerald-800 transition-colors"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Selesai</span>
                        </button>
                      )}
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>

            {plottedPoints.length === 0 && (
              <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center">
                <div className="bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 shadow-lg text-xs text-slate-700 dark:text-slate-200">
                  Belum ada usulan dengan koordinat valid yang cocok dengan filter saat ini.
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Daftar Setiap Usulan yang Masuk */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h4 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
            Daftar Usulan Masuk ({filteredItems.length})
          </h4>
          <button
            type="button"
            disabled={isSyncingFromSheet}
            onClick={onSyncFromSheet}
            className="min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            title="Muat ulang usulan yang masuk sebelumnya dari Sheet USULAN"
          >
            {isSyncingFromSheet ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isSyncingFromSheet ? 'Memuat...' : 'Muat Ulang Usulan'}</span>
          </button>
        </div>

        {filteredItems.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center space-y-2">
            <MapPin className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {reports.length === 0
                ? 'Belum ada data Usulan ULP yang masuk'
                : 'Tidak ada usulan yang cocok dengan pencarian'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {reports.length === 0
                ? 'Input usulan baru atau login Google Workspace untuk menyinkronkan data dari Sheet USULAN secara otomatis.'
                : 'Coba ubah kata kunci pencarian, filter segment, atau pilih kategori "Semua".'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredItems.map(({ report, parsedCoord, googleMapsOpenUrl, googleMapsDirUrl }) => {
              const isSelected = selectedReportId === report.id;
              const isPerbaikan = report.kategoriUsulan === 'USULAN PERBAIKAN';
              const isPangkas = report.kategoriUsulan === 'PANGKAS/TEBANG BUTUH PADAM';

              return (
                <div
                  key={report.id}
                  className={`rounded-2xl border p-4 space-y-3 transition-all bg-white dark:bg-slate-900 shadow-xs ${
                    isSelected
                      ? 'border-[#0b4f6c] ring-2 ring-[#0b4f6c]/20 dark:border-cyan-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide ${
                            isPangkas
                              ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300'
                              : isPerbaikan
                              ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          {report.kategoriUsulan}
                        </span>
                        {report.statusUsulan && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {report.statusUsulan}
                          </span>
                        )}
                      </div>
                      <h5 className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                        {report.judulUsulan}
                      </h5>
                    </div>

                    {onDeleteReport && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmReport(report)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 transition-colors"
                        title="Hapus usulan ini dari daftar lokal"
                        aria-label={`Hapus usulan ${report.judulUsulan}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Detail Grid */}
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-1.5 text-xs">
                    {(report.segment || report.penyulang || report.keypoint) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                        {report.segment && (
                          <span>
                            <span className="text-slate-500 dark:text-slate-400">Segment:</span>{' '}
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              {report.segment}
                            </span>
                          </span>
                        )}
                        {report.penyulang && (
                          <span>
                            <span className="text-slate-500 dark:text-slate-400">Penyulang:</span>{' '}
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {report.penyulang}
                            </span>
                          </span>
                        )}
                        {report.keypoint && (
                          <span>
                            <span className="text-slate-500 dark:text-slate-400">Keypoint:</span>{' '}
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {report.keypoint}
                            </span>
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                        <span>{report.namaPenginput || '-'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>{report.timestampInput || report.tanggalUsulan || '-'}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                      <MapPin className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                      <span className="truncate">
                        {report.koordinatUsulan || 'Koordinat belum diisi'}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {googleMapsOpenUrl && (
                      <a
                        href={googleMapsOpenUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-w-[150px] min-h-[40px] px-3 py-2 bg-[#0b4f6c] hover:bg-[#083d54] text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors shadow-xs"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                        <span>Buka di Google Maps</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}

                    <a
                      href={buildUsulanWhatsAppShareUrl(report)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors shadow-xs"
                      title="Kirim detail usulan ini ke WhatsApp"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Kirim ke WA</span>
                    </a>

                    {googleMapsDirUrl && (
                      <a
                        href={googleMapsDirUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Navigation className="w-3.5 h-3.5 shrink-0" />
                        <span>Rute</span>
                      </a>
                    )}

                    {parsedCoord && mapsApiKey && (
                      <button
                        type="button"
                        onClick={() => handleFocusOnMap(report.id, parsedCoord)}
                        className="min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Compass className="w-3.5 h-3.5 shrink-0" />
                        <span>Lihat di Peta</span>
                      </button>
                    )}

                    {report.fotoLinks.length > 0 ? (
                      <a
                        href={report.fotoLinks[0].webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] px-3 py-2 bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-950/40 dark:hover:bg-cyan-900/50 text-[#083d54] dark:text-cyan-200 border border-cyan-200 dark:border-cyan-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5 shrink-0" />
                        <span>Foto ({report.fotoLinks.length})</span>
                      </a>
                    ) : (
                      report.driveFolderUrl && (
                        <a
                          href={report.driveFolderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[40px] px-3 py-2 bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-950/40 dark:hover:bg-cyan-900/50 text-[#083d54] dark:text-cyan-200 border border-cyan-200 dark:border-cyan-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>Folder Foto</span>
                        </a>
                      )
                    )}

                    {onCompleteReport && (
                      <button
                        type="button"
                        disabled={isCompletingId === report.id}
                        onClick={() => setCompleteConfirmReport(report)}
                        className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors shadow-xs disabled:opacity-60"
                      >
                        {isCompletingId === report.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isCompletingId === report.id ? 'Menyimpan...' : 'Selesai'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Konfirmasi Tandai Usulan Selesai */}
      {completeConfirmReport && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] sm:pb-4"
          onClick={() => {
            if (!isCompletingId) setCompleteConfirmReport(null);
          }}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                  Tandai Usulan Selesai?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Usulan{' '}
                  <span className="font-bold text-slate-900 dark:text-white">
                    &quot;{completeConfirmReport.judulUsulan}&quot;
                  </span>
                  {completeConfirmReport.segment && completeConfirmReport.segment !== '-'
                    ? ` (Segment ${completeConfirmReport.segment})`
                    : ''}{' '}
                  akan diubah keterangannya pada kolom <strong>STATUS USULAN</strong> di Spreadsheet menjadi{' '}
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">SELESAI</span> dan dihilangkan dari daftar aplikasi.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isCompletingId === completeConfirmReport.id}
                onClick={() => setCompleteConfirmReport(null)}
                className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isCompletingId === completeConfirmReport.id}
                onClick={async () => {
                  if (!onCompleteReport) return;
                  const target = completeConfirmReport;
                  setIsCompletingId(target.id);
                  try {
                    await onCompleteReport(target);
                    if (selectedReportId === target.id) {
                      setSelectedReportId(null);
                      setSelectedMarker(null);
                    }
                    setCompleteConfirmReport(null);
                  } finally {
                    setIsCompletingId(null);
                  }
                }}
                className="min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {isCompletingId === completeConfirmReport.id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Ya, Tandai Selesai</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Usulan */}
      {deleteConfirmReport && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] sm:pb-4"
          onClick={() => setDeleteConfirmReport(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                Hapus Data Usulan?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Usulan <span className="font-bold text-slate-800 dark:text-slate-200">"{deleteConfirmReport.judulUsulan}"</span> akan dihapus dari aplikasi dan disinkronkan langsung untuk dihapus dari Sheet <span className="font-semibold text-slate-700 dark:text-slate-300">USULAN</span> di Google Spreadsheet.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteConfirmReport(null)}
                className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingId === deleteConfirmReport.id}
                onClick={async () => {
                  if (!onDeleteReport) return;
                  const target = deleteConfirmReport;
                  setIsDeletingId(target.id);
                  try {
                    await onDeleteReport(target);
                    if (selectedReportId === target.id) {
                      setSelectedReportId(null);
                      setSelectedMarker(null);
                    }
                    setDeleteConfirmReport(null);
                  } finally {
                    setIsDeletingId(null);
                  }
                }}
                className="min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                {isDeletingId === deleteConfirmReport.id ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    <span>Menghapus dari Sheet...</span>
                  </>
                ) : (
                  'Hapus dari Sheet'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface PickerPanControllerProps {
  lat: number | null;
  lng: number | null;
}

const PickerPanController: React.FC<PickerPanControllerProps> = ({ lat, lng }) => {
  const map = useMap();
  useEffect(() => {
    if (!map || lat === null || lng === null) return;
    map.panTo({ lat, lng });
  }, [map, lat, lng]);
  return null;
};

interface UsulanCoordinatePickerMapProps {
  koordinatValue: string;
  onPickCoordinate: (formattedCoord: string) => void;
}

export const UsulanCoordinatePickerMap: React.FC<UsulanCoordinatePickerMapProps> = ({
  koordinatValue,
  onPickCoordinate,
}) => {
  const {
    apiKey: mapsApiKey,
    isResolving: isResolvingMapsKey,
    refreshConfig: refreshMapsConfig,
  } = useGoogleMapsConfig();
  const parsed = useMemo(() => extractLatLngFromText(koordinatValue), [koordinatValue]);

  const handleMapClick = (event: MapMouseEvent) => {
    const latLng = event.detail.latLng;
    if (!latLng) return;
    onPickCoordinate(`${latLng.lat.toFixed(6)}, ${latLng.lng.toFixed(6)}`);
  };

  if (!mapsApiKey && isResolvingMapsKey) {
    return (
      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#0b4f6c] shrink-0" />
        <span>Memuat konfigurasi pemilih titik Google Maps...</span>
      </div>
    );
  }

  if (!mapsApiKey) {
    return (
      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
        <span>
          Google Maps API key belum terkonfigurasi untuk pemilih titik peta interaktif. Koordinat tetap dapat diambil lewat tombol GPS atau diketik manual.
        </span>
        <button
          type="button"
          onClick={() => {
            void refreshMapsConfig();
          }}
          className="min-h-[30px] px-2.5 py-1 text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/50 hover:bg-amber-200 border border-amber-300 dark:border-amber-700 rounded-lg inline-flex items-center gap-1"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Muat Ulang</span>
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Crosshair className="w-3.5 h-3.5 text-[#ea580c]" />
          Klik pada Google Maps untuk menentukan titik koordinat Usulan
        </span>
        {parsed && (
          <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400 font-bold">
            {parsed.lat.toFixed(6)}, {parsed.lng.toFixed(6)}
          </span>
        )}
      </div>
      <div className="relative w-full h-56 sm:h-64 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
        <GoogleMap
          defaultCenter={parsed || DEFAULT_SINJAI_CENTER}
          defaultZoom={parsed ? 16 : 13}
          mapId="DEMO_MAP_ID"
          gestureHandling="greedy"
          streetViewControl={false}
          fullscreenControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={handleMapClick}
          className="w-full h-full"
        >
          <PickerPanController
            lat={parsed ? parsed.lat : null}
            lng={parsed ? parsed.lng : null}
          />
          {parsed && (
            <AdvancedMarker position={parsed} title="Titik Koordinat Usulan">
              <Pin background="#ea580c" borderColor="#9a3412" glyphColor="#ffffff" />
            </AdvancedMarker>
          )}
        </GoogleMap>
      </div>
    </div>
  );
};

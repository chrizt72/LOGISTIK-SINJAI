import React, { useEffect, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Route as RouteIcon,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  MapPin,
} from 'lucide-react';
import {
  parseLatLngCoordinate,
  evaluateSegmentCompletion,
  formatKmsDistance,
  SegmentRouteComparison,
} from '../utils/routeDistance';
import { useGoogleMapsConfig } from '../utils/mapsConfig';

export interface SegmentRouteMeasurementResult extends SegmentRouteComparison {
  distanceMeters: number;
  originKey: string;
  destinationKey: string;
}

interface SegmentRouteMeasureCardProps {
  koordinatAwal: string;
  koordinatAkhir: string;
  panjangSegmentKms: string;
  segmentName?: string;
  accentColor?: 'sky' | 'emerald';
  onMeasured: (result: SegmentRouteMeasurementResult | null) => void;
}

type ComputeRoutesPromise = ReturnType<
  typeof google.maps.routes.Route.computeRoutes
>;

const DEFAULT_SINJAI_CENTER: google.maps.LatLngLiteral = {
  lat: -5.1245,
  lng: 120.2536,
};

function isQuotaOrRateLimitError(err: unknown): boolean {
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object' && err !== null
      ? JSON.stringify(err)
      : String(err || '');
  const upper = text.toUpperCase();
  return (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('OVERQUOTAMAPERROR') ||
    upper.includes('QUOTAEXCEEDEDERROR') ||
    upper.includes('429')
  );
}

interface RouteOverlayControllerProps {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  retryToken: number;
  strokeColor: string;
  onDistanceComputed: (distanceMeters: number, originKey: string, destinationKey: string) => void;
  onRouteLoadingChange: (loading: boolean) => void;
  onRouteErrorChange: (message: string | null) => void;
}

/**
 * Computes road-following route distance using the modern Google Maps JS SDK
 * Route.computeRoutes() method (Routes API) and renders the road polyline & markers.
 * Docs: https://developers.google.com/maps/documentation/javascript/routes/get-a-route?utm_campaign=gmp_mcp_codeassist_v1_aistudio
 */
const RouteOverlayController: React.FC<RouteOverlayControllerProps> = ({
  originLat,
  originLng,
  destLat,
  destLng,
  retryToken,
  strokeColor,
  onDistanceComputed,
  onRouteLoadingChange,
  onRouteErrorChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const markersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);

  const onDistanceComputedRef = useRef(onDistanceComputed);
  const onRouteLoadingChangeRef = useRef(onRouteLoadingChange);
  const onRouteErrorChangeRef = useRef(onRouteErrorChange);

  useEffect(() => {
    onDistanceComputedRef.current = onDistanceComputed;
    onRouteLoadingChangeRef.current = onRouteLoadingChange;
    onRouteErrorChangeRef.current = onRouteErrorChange;
  });

  const clearOverlays = () => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    markersRef.current.forEach((m) => {
      m.map = null;
    });
    markersRef.current = [];
  };

  useEffect(() => {
    if (!routesLib || !map) {
      return;
    }

    const originKey = `${originLat},${originLng}`;
    const destinationKey = `${destLat},${destLng}`;
    const requestKey = `${originKey}->${destinationKey}:DRIVING:${retryToken}`;

    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      markersRef.current.forEach((m) => {
        if (m.map !== map) m.map = map;
      });
      return;
    }

    // Handle identical start and end coordinates cleanly without wasting a route request
    if (
      Math.abs(originLat - destLat) < 0.000001 &&
      Math.abs(originLng - destLng) < 0.000001
    ) {
      clearOverlays();
      lastFetchedKeyRef.current = requestKey;
      onRouteLoadingChangeRef.current(false);
      onRouteErrorChangeRef.current(null);
      onDistanceComputedRef.current(0, originKey, destinationKey);
      map.setCenter({ lat: originLat, lng: originLng });
      map.setZoom(16);
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      clearOverlays();
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onRouteErrorChangeRef.current(null);
    onRouteLoadingChangeRef.current(true);

    activePromise
      .then(async (response) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onRouteLoadingChangeRef.current(false);

        const routes = response?.routes;
        if (!routes || routes.length === 0) {
          onRouteErrorChangeRef.current(
            'Jalur jalan pada peta tidak ditemukan antara titik awal dan akhir tersebut.'
          );
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor,
            strokeOpacity: 0.95,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        try {
          const waypointMarkers = await primaryRoute.createWaypointAdvancedMarkers();
          if (!cancelled && Array.isArray(waypointMarkers)) {
            waypointMarkers.forEach((marker) => {
              marker.map = map;
            });
            markersRef.current = waypointMarkers;
          }
        } catch {
          // Non-fatal if waypoint markers fail to initialize
        }

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 36);
        }

        const distanceMeters =
          typeof primaryRoute.distanceMeters === 'number' &&
          Number.isFinite(primaryRoute.distanceMeters)
            ? primaryRoute.distanceMeters
            : 0;

        onDistanceComputedRef.current(distanceMeters, originKey, destinationKey);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        // Latch requestKey so failed/rate-limited requests never auto-retry in a loop
        lastFetchedKeyRef.current = requestKey;
        onRouteLoadingChangeRef.current(false);

        if (isQuotaOrRateLimitError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onRouteErrorChangeRef.current(
            'Batas kuota Google Maps Routes tercapai sementara. Coba lagi nanti.'
          );
          return;
        }

        onRouteErrorChangeRef.current(
          'Gagal menghitung rute jalan pada peta. Periksa format koordinat atau koneksi internet Anda.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng, retryToken, strokeColor]);

  useEffect(() => {
    return () => {
      clearOverlays();
    };
  }, []);

  return null;
};

export const SegmentRouteMeasureCard: React.FC<SegmentRouteMeasureCardProps> = ({
  koordinatAwal,
  koordinatAkhir,
  panjangSegmentKms,
  segmentName,
  accentColor = 'sky',
  onMeasured,
}) => {
  const {
    apiKey: mapsApiKey,
    isResolving: isResolvingMapsKey,
    refreshConfig: refreshMapsConfig,
  } = useGoogleMapsConfig();
  const [debouncedAwal, setDebouncedAwal] = useState(koordinatAwal);
  const [debouncedAkhir, setDebouncedAkhir] = useState(koordinatAkhir);
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [rawRouteResult, setRawRouteResult] = useState<{
    distanceMeters: number;
    originKey: string;
    destinationKey: string;
  } | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const onMeasuredRef = useRef(onMeasured);
  useEffect(() => {
    onMeasuredRef.current = onMeasured;
  });

  // Debounce manual typing by 500ms before calling Google Maps Routes API
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAwal(koordinatAwal);
      setDebouncedAkhir(koordinatAkhir);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [koordinatAwal, koordinatAkhir]);

  const parsedOrigin = parseLatLngCoordinate(debouncedAwal);
  const parsedDest = parseLatLngCoordinate(debouncedAkhir);
  const hasBothValidCoords = Boolean(parsedOrigin && parsedDest);

  const currentOriginKey = parsedOrigin ? `${parsedOrigin.lat},${parsedOrigin.lng}` : '';
  const currentDestKey = parsedDest ? `${parsedDest.lat},${parsedDest.lng}` : '';

  const isMatchedResult =
    rawRouteResult !== null &&
    rawRouteResult.originKey === currentOriginKey &&
    rawRouteResult.destinationKey === currentDestKey;

  // Notify parent whenever computed distance or target segment length changes
  useEffect(() => {
    if (!hasBothValidCoords || !isMatchedResult || !rawRouteResult) {
      onMeasuredRef.current(null);
      return;
    }

    const realisasiKms = Number((rawRouteResult.distanceMeters / 1000).toFixed(3));
    const comparison = evaluateSegmentCompletion(realisasiKms, panjangSegmentKms);
    onMeasuredRef.current({
      ...comparison,
      distanceMeters: rawRouteResult.distanceMeters,
      originKey: rawRouteResult.originKey,
      destinationKey: rawRouteResult.destinationKey,
    });
  }, [hasBothValidCoords, isMatchedResult, rawRouteResult, panjangSegmentKms]);

  const activeComparison =
    hasBothValidCoords && isMatchedResult && rawRouteResult
      ? evaluateSegmentCompletion(
          Number((rawRouteResult.distanceMeters / 1000).toFixed(3)),
          panjangSegmentKms
        )
      : null;

  const hasPartialInvalidInput =
    (koordinatAwal.trim().length > 0 || koordinatAkhir.trim().length > 0) &&
    !hasBothValidCoords;

  const strokeColor = accentColor === 'emerald' ? '#059669' : '#0284c7';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70 p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              accentColor === 'emerald'
                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                : 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300'
            }`}
          >
            <RouteIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
              Pengukuran Panjang Rute Jalan Peta (KMS)
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Mengikuti jalur jalan dari Koordinat Awal ke Koordinat Akhir
            </div>
          </div>
        </div>

        {hasBothValidCoords && mapsApiKey && (
          <button
            type="button"
            disabled={isLoadingRoute}
            onClick={() => setRetryToken((t) => t + 1)}
            className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {isLoadingRoute ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Hitung Ulang Rute</span>
          </button>
        )}
      </div>

      {!mapsApiKey && isResolvingMapsKey ? (
        <div className="rounded-xl bg-white/80 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#0b4f6c] shrink-0" />
          <span>Memuat konfigurasi Google Maps...</span>
        </div>
      ) : !mapsApiKey ? (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Google Maps API key belum terkonfigurasi. Aktifkan kunci API untuk menghitung jarak rute jalan peta otomatis.
            </span>
          </div>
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
      ) : !hasBothValidCoords ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-950/50 px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <MapPin className="w-4 h-4 shrink-0 text-slate-400" />
          <span>
            {hasPartialInvalidInput
              ? 'Pastikan Koordinat Awal dan Koordinat Akhir terisi dengan format angka "lat, lng" (contoh: -5.124512, 120.253610) agar panjang jalur jalan dapat diukur otomatis.'
              : 'Isi Titik Koordinat Awal dan Titik Koordinat Akhir untuk mengukur panjang realisasi mengikuti jalan pada peta dan membandingkannya dengan Panjang KMS Segment.'}
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Interactive Google Map showing road-following polyline */}
          <div className="relative w-full h-52 sm:h-64 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-800">
            <GoogleMap
              defaultCenter={parsedOrigin || DEFAULT_SINJAI_CENTER}
              defaultZoom={14}
              mapId="DEMO_MAP_ID"
              gestureHandling="cooperative"
              streetViewControl={false}
              fullscreenControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              {parsedOrigin && parsedDest && (
                <RouteOverlayController
                  originLat={parsedOrigin.lat}
                  originLng={parsedOrigin.lng}
                  destLat={parsedDest.lat}
                  destLng={parsedDest.lng}
                  retryToken={retryToken}
                  strokeColor={strokeColor}
                  onDistanceComputed={(distanceMeters, originKey, destinationKey) => {
                    setRawRouteResult({ distanceMeters, originKey, destinationKey });
                  }}
                  onRouteLoadingChange={setIsLoadingRoute}
                  onRouteErrorChange={setRouteError}
                />
              )}
            </GoogleMap>

            {isLoadingRoute && (
              <div className="absolute inset-0 bg-slate-950/35 backdrop-blur-[1px] flex items-center justify-center">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 shadow-lg flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                  <span>Mengukur jalur rute jalan...</span>
                </div>
              </div>
            )}
          </div>

          {routeError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{routeError}</span>
            </div>
          )}

          {activeComparison && (
            <div
              className={`rounded-xl border p-3 sm:p-3.5 space-y-2.5 ${
                activeComparison.statusSegment === 'SEGMENT BELUM SELESAI'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {activeComparison.statusSegment === 'SEGMENT BELUM SELESAI' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                  <span
                    className={`text-xs sm:text-sm font-extrabold uppercase tracking-wide ${
                      activeComparison.statusSegment === 'SEGMENT BELUM SELESAI'
                        ? 'text-amber-800 dark:text-amber-200'
                        : 'text-emerald-800 dark:text-emerald-200'
                    }`}
                  >
                    {activeComparison.statusLabel}
                  </span>
                </div>
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700">
                  {activeComparison.progressPercent}% dari Segment
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="rounded-lg bg-white/85 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-700/80 p-2.5">
                  <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                    Realisasi Rute Jalan
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatKmsDistance(activeComparison.realisasiRuteKms)} KMS
                  </div>
                </div>
                <div className="rounded-lg bg-white/85 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-700/80 p-2.5">
                  <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                    Panjang Segment{segmentName ? ` (${segmentName})` : ''}
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {activeComparison.targetSegmentKms !== null
                      ? `${formatKmsDistance(activeComparison.targetSegmentKms)} KMS`
                      : panjangSegmentKms || '-'}
                  </div>
                </div>
              </div>

              {activeComparison.statusSegment === 'SEGMENT BELUM SELESAI' &&
                activeComparison.targetSegmentKms !== null && (
                  <div className="text-[11px] font-medium text-amber-800 dark:text-amber-200">
                    Hasil rute jalan ({formatKmsDistance(activeComparison.realisasiRuteKms)} KMS) lebih
                    kecil dari panjang segment ({formatKmsDistance(activeComparison.targetSegmentKms)}{' '}
                    KMS) — kurang{' '}
                    <span className="font-mono font-bold">
                      {formatKmsDistance(activeComparison.selisihKms)} KMS
                    </span>
                    .
                  </div>
                )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

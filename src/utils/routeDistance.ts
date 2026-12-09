import type { SegmentCompletionStatus } from '../types/warehouse';

export interface ParsedLatLng {
  lat: number;
  lng: number;
}

export interface SegmentRouteComparison {
  realisasiRuteKms: number;
  targetSegmentKms: number | null;
  statusSegment: SegmentCompletionStatus;
  statusLabel: string;
  selisihKms: number;
  progressPercent: number;
}

/**
 * Parses coordinate strings such as "-5.124512, 120.253610" or "-5.124512 120.253610"
 * into validated latitude/longitude literals.
 */
export function parseLatLngCoordinate(raw: string | null | undefined): ParsedLatLng | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;

  const match = cleaned.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/
  );
  if (!match) return null;

  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return { lat, lng };
}

/**
 * Extracts latitude/longitude either from direct coordinate strings
 * or from embedded Google Maps URLs (?q=lat,lng, @lat,lng, query=lat,lng, etc.).
 */
export function extractLatLngFromText(raw: string | null | undefined): ParsedLatLng | null {
  const direct = parseLatLngCoordinate(raw);
  if (direct) return direct;

  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;

  const urlCoordMatch = cleaned.match(
    /(?:[?&](?:q|query|ll|destination|center)=|@)(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i
  );
  if (!urlCoordMatch) return null;

  const lat = Number(urlCoordMatch[1]);
  const lng = Number(urlCoordMatch[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return { lat, lng };
}

/**
 * Builds a Google Maps URL that opens a specific location or search query.
 */
export function buildGoogleMapsOpenUrl(
  koordinat: string | null | undefined,
  fallbackQuery?: string | null
): string | null {
  const cleaned = String(koordinat || '').trim();
  const parsed = extractLatLngFromText(cleaned);
  if (parsed) {
    return `https://www.google.com/maps/search/?api=1&query=${parsed.lat},${parsed.lng}`;
  }

  if (/^https?:\/\/(www\.)?(google\.com\/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(cleaned)) {
    return cleaned;
  }

  const queryText =
    (cleaned && cleaned !== '-' ? cleaned : '') ||
    String(fallbackQuery || '').trim();
  if (!queryText) return null;

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`;
}

/**
 * Builds a Google Maps Directions URL to navigate to the location.
 */
export function buildGoogleMapsDirectionsUrl(
  koordinat: string | null | undefined,
  fallbackQuery?: string | null
): string | null {
  const cleaned = String(koordinat || '').trim();
  const parsed = extractLatLngFromText(cleaned);
  if (parsed) {
    return `https://www.google.com/maps/dir/?api=1&destination=${parsed.lat},${parsed.lng}`;
  }

  const queryText =
    (cleaned && cleaned !== '-' ? cleaned : '') ||
    String(fallbackQuery || '').trim();
  if (!queryText) return null;

  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(queryText)}`;
}

/**
 * Parses segment target length from DATA_BASE (e.g., "2,45", "2.45", "2,45 KMS")
 * into a positive number in KMS.
 */
export function parsePanjangSegmentKms(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  const cleaned = String(raw || '')
    .trim()
    .replace(/kms?/gi, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Compares road-following route distance (KMS) against target segment length (KMS).
 * If realisasiRuteKms < targetSegmentKms, returns "SEGMENT BELUM SELESAI".
 */
export function evaluateSegmentCompletion(
  realisasiRuteKms: number,
  targetSegmentRaw: string | number | null | undefined
): SegmentRouteComparison {
  const safeRealisasi = Number.isFinite(realisasiRuteKms) && realisasiRuteKms >= 0
    ? Number(realisasiRuteKms.toFixed(3))
    : 0;
  const targetSegmentKms = parsePanjangSegmentKms(targetSegmentRaw);

  if (targetSegmentKms !== null && targetSegmentKms > 0) {
    const isBelumSelesai = safeRealisasi < targetSegmentKms;
    const selisihKms = isBelumSelesai
      ? Number(Math.max(0, targetSegmentKms - safeRealisasi).toFixed(3))
      : 0;
    const progressPercent = Math.min(
      100,
      Math.max(0, Math.round((safeRealisasi / targetSegmentKms) * 100))
    );

    return {
      realisasiRuteKms: safeRealisasi,
      targetSegmentKms,
      statusSegment: isBelumSelesai ? 'SEGMENT BELUM SELESAI' : 'SEGMENT SELESAI',
      statusLabel: isBelumSelesai ? 'Segment Belum Selesai' : 'Segment Selesai',
      selisihKms,
      progressPercent,
    };
  }

  return {
    realisasiRuteKms: safeRealisasi,
    targetSegmentKms: null,
    statusSegment: 'SEGMENT SELESAI',
    statusLabel: 'Segment Selesai',
    selisihKms: 0,
    progressPercent: 100,
  };
}

export function formatKmsDistance(value: number | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '0';
  return String(Number(num.toFixed(3)));
}

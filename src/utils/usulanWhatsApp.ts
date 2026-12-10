import type { UsulanUlpReport } from '../types/warehouse';
import { buildGoogleMapsOpenUrl } from './routeDistance';

/**
 * Builds standard plain text for sharing an Usulan ULP report via WhatsApp.
 * Uses the exact same format and fields as generated when submitting a new usulan.
 */
export function buildUsulanWhatsAppText(report: UsulanUlpReport): string {
  const mapsUrl = buildGoogleMapsOpenUrl(report.koordinatUsulan, report.judulUsulan);
  const fotoLinks = Array.isArray(report.fotoLinks)
    ? report.fotoLinks.map((f) => String(f?.webViewLink || '').trim()).filter(Boolean)
    : [];

  return [
    `*USULAN TEKNIK — PLN ULP SINJAI*`,
    `----------------------------------------`,
    `• *Waktu Input:* ${report.timestampInput || '-'}`,
    `• *Tanggal Usulan:* ${report.tanggalUsulan || '-'}`,
    `• *Jenis / Kategori:* ${report.kategoriUsulan}`,
    `• *Judul Usulan:* ${report.judulUsulan}`,
    `• *Penyulang:* ${report.penyulang || '-'}`,
    `• *Keypoint:* ${report.keypoint || '-'}`,
    `• *Segment:* ${report.segment || '-'}`,
    `• *Koordinat:* ${report.koordinatUsulan || '-'}`,
    ...(mapsUrl ? [`• *Google Maps:* ${mapsUrl}`] : []),
    `• *Nama Penginput:* ${report.namaPenginput || '-'}`,
    ...(fotoLinks.length > 0
      ? [
          `• *Foto Dokumentasi (${fotoLinks.length}):*\n${fotoLinks
            .map((u, idx) => `  ${idx + 1}. ${u}`)
            .join('\n')}`,
        ]
      : report.driveFolderUrl
      ? [`• *Folder Foto:* ${report.driveFolderUrl}`]
      : [`• *Foto Dokumentasi:* ${report.fotoLinks?.length || 0} foto`]),
  ].join('\n');
}

/**
 * Generates direct WhatsApp share link for the given report.
 */
export function buildUsulanWhatsAppShareUrl(report: UsulanUlpReport): string {
  const text = buildUsulanWhatsAppText(report);
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

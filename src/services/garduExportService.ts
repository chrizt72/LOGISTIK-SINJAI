import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { PengukuranRecord, Substation, TrafoManagementRecord } from '../types/gardu';
import {
  MANAJEMEN_TRAFO_SHEET_NAME,
  buildMasterGarduWorkbookWithUlpSheets,
  createManajemenTrafoWorksheet,
  createUlpPengukuranWorksheet,
  resolveUlpSheetName,
} from '../utils/spreadsheetSchema';
import {
  fetchCombinedPengukuranRecords,
  fetchCombinedTrafoManagementRecords,
  parseCsvString,
} from './garduStorageService';
import { DANANTARA_LOGO_DATA_URL, PLN_LOGO_DATA_URL } from '../assets/logoAssets';

/**
 * Mengunduh Spreadsheet MASTER_GARDU terlampir yang telah dilengkapi
 * Sheet Baru untuk SETIAP ULP + Sheet MANAJEMEN TRAFO.
 */
export async function downloadMasterWorkbookWithAllUlpSheets(
  extraRecords: PengukuranRecord[] = [],
  fileName = 'MASTER_GARDU_Pengukuran_UP3_Bulukumba.xlsx'
): Promise<void> {
  const [combined, trafoCombined] = await Promise.all([
    fetchCombinedPengukuranRecords(),
    fetchCombinedTrafoManagementRecords(),
  ]);
  const byId = new Map<string, PengukuranRecord>();
  for (const r of combined) {
    if (r?.id) byId.set(r.id, r);
  }
  for (const r of extraRecords) {
    if (r?.id) byId.set(r.id, r);
  }
  const allRecords = Array.from(byId.values());

  let masterRows: any[][] = [];
  try {
    let resp = await fetch('/api/master-gardu-csv');
    if (!resp.ok) {
      resp = await fetch('/assets/aistudio/MASTER_GARDU_5636f093');
    }
    if (resp.ok) {
      const csvText = await resp.text();
      if (csvText && !csvText.trim().startsWith('<!DOCTYPE')) {
        masterRows = parseCsvString(csvText);
      }
    }
  } catch (e) {
    console.warn('Fallback master rows:', e);
  }

  const workbook = buildMasterGarduWorkbookWithUlpSheets(masterRows, allRecords, trafoCombined);
  XLSX.writeFile(workbook, fileName);
}

export async function exportPengukuranToExcel(
  records: PengukuranRecord[],
  customUnitName?: string,
  fileName?: string
) {
  try {
    await downloadMasterWorkbookWithAllUlpSheets(
      records,
      fileName || 'MASTER_GARDU_Pengukuran_UP3_Bulukumba.xlsx'
    );
  } catch {
    const targetSheetName = resolveUlpSheetName(customUnitName || records[0]?.usid).slice(0, 31);
    const targetFileName = fileName || `MASTER_GARDU_${targetSheetName}.xlsx`;
    const worksheet = createUlpPengukuranWorksheet(records);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, targetSheetName);
    XLSX.writeFile(workbook, targetFileName);
  }
}

export function exportSubstationsToExcel(
  substations: Substation[],
  fileName = 'Master_Gardu_PLN_UP3_Bulukumba.xlsx'
) {
  const flatData = substations.map((g, idx) => ({
    No: idx + 1,
    'ID Gardu': g.id,
    'Nama Gardu': g.nama,
    'ULP Unit': g.ulp,
    Penyulang: g.penyulang,
    'Kapasitas (kVA)': g.kapasitasKva,
    Fasa: g.fasa,
    Konstruksi: g.konstruksi,
    'No. Tiang': g.nomorTiang || '-',
    Alamat: g.alamat,
    'Latitude (GPS)': g.koordinatLat,
    'Longitude (GPS)': g.koordinatLng,
    'Merk Trafo': g.trafoEksisting?.merk || '-',
    'No Seri Trafo': g.trafoEksisting?.nomorSeri || '-',
    'Tegangan Nominal': g.trafoEksisting?.teganganNominal || '-',
    'Jenis Minyak': g.trafoEksisting?.jenisMinyak || '-',
    'Arus Nominal (A)': g.trafoEksisting?.arusNominalA || '-',
    'Berat Trafo (kg)': g.trafoEksisting?.beratKg || '-',
  }));

  const worksheet = XLSX.utils.json_to_sheet(flatData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'MASTER _GARDU');
  XLSX.writeFile(workbook, fileName);
}

export function exportTrafoManagementToExcel(
  records: TrafoManagementRecord[],
  fileName = 'Laporan_Manajemen_Trafo_UP3_Bulukumba.xlsx'
) {
  const worksheet = createManajemenTrafoWorksheet(records);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, MANAJEMEN_TRAFO_SHEET_NAME);
  XLSX.writeFile(workbook, fileName);
}

export function buildTrafoManagementPdfDoc(record: TrafoManagementRecord): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const unitLabel = (record.ulp || `ULP ${record.usid || ''}`).trim() || 'UP3 BULUKUMBA';

  try {
    doc.addImage(DANANTARA_LOGO_DATA_URL, 'PNG', 15, 6, 38, 10.1);
  } catch (err) {
    console.warn('Failed to render Danantara logo:', err);
  }

  try {
    doc.addImage(PLN_LOGO_DATA_URL, 'PNG', 182, 5, 13, 17.8);
  } catch (err) {
    console.warn('Failed to render PLN logo:', err);
  }

  doc.setTextColor(0, 79, 152);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('PT PLN (PERSERO)', 114, 9, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('UID SULSELRABAR · UP3 BULUKUMBA', 114, 14, { align: 'center' });

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`${unitLabel} | SISTEM MASTER GARDU — MANAJEMEN TRAFO`, 114, 18.5, { align: 'center' });

  doc.setFillColor(0, 79, 152);
  doc.rect(15, 24, 180, 0.8, 'F');
  doc.setFillColor(255, 203, 5);
  doc.rect(15, 25.2, 180, 0.4, 'F');

  const isSisip = record.jenisPekerjaan === 'SISIP';

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(
    isSisip
      ? 'BERITA ACARA PEMASANGAN TRAFO SISIP (SISIPAN)'
      : 'BERITA ACARA MANAJEMEN / MUTASI TRAFO DISTRIBUSI',
    105,
    32,
    { align: 'center' }
  );
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Nomor Dokumen: ${record.nomorLaporan}`, 105, 37, { align: 'center' });
  doc.text(
    `Tanggal: ${record.tanggal} | Waktu Input: ${record.createdAt}${
      record.approvedAt ? ` | Disahkan: ${record.approvedAt}` : ''
    }`,
    105,
    42,
    { align: 'center' }
  );

  let y = 47;
  doc.setFillColor(241, 245, 249);
  doc.rect(15, y, 180, 24, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(15, y, 180, 24, 'S');

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text(
    isSisip ? 'I. INFORMASI GARDU / LOKASI TIANG SISIP' : 'I. INFORMASI GARDU DISTRIBUSI',
    20,
    y + 6
  );

  doc.setFont('helvetica', 'normal');
  doc.text(`ID Gardu/Sisip : ${record.garduId}`, 20, y + 12);
  doc.text(`Nama Gardu    : ${record.namaGardu}`, 20, y + 17);
  doc.text(`Penyulang       : ${record.penyulang}`, 20, y + 21);

  doc.text(`Unit Layanan : ${unitLabel}`, 110, y + 12);
  doc.text(
    `Koordinat     : ${Number(record.koordinat?.lat ?? 0).toFixed(5)}, ${Number(
      record.koordinat?.lng ?? 0
    ).toFixed(5)}`,
    110,
    y + 17
  );
  doc.text(
    `${isSisip ? 'Alasan Sisip  ' : 'Alasan Mutasi'}: ${(record.alasanPenggantian || '-').slice(0, 32)}`,
    110,
    y + 21
  );

  y = 80;
  doc.setFont('helvetica', 'bold');
  doc.text(
    isSisip ? 'II. DATA TEKNIS TRAFO SISIP (UNIT BARU)' : 'II. PERBANDINGAN DATA TEKNIS TRAFO',
    15,
    y
  );

  y += 4;
  doc.setFillColor(226, 232, 240);
  doc.rect(15, y, 180, 7, 'F');
  doc.setDrawColor(148, 163, 184);
  doc.rect(15, y, 180, 7, 'S');

  doc.setFontSize(8.5);
  if (isSisip) {
    doc.text('PARAMETER TEKNIK', 20, y + 5);
    doc.text('SPESIFIKASI TRAFO SISIP (UNIT BARU)', 100, y + 5);
  } else {
    doc.text('PARAMETER TEKNIK', 20, y + 5);
    doc.text('TRAFO LAMA (EKSISTING)', 80, y + 5);
    doc.text('TRAFO BARU (PENGGANTI)', 140, y + 5);
  }

  const oldT = record.trafoLama || ({} as any);
  const newT = record.trafoBaru || ({} as any);

  const specs = [
    { label: '1. Merk Trafo', lama: oldT.merk || '-', baru: newT.merk || '-' },
    {
      label: '2. Daya Trafo',
      lama: `${oldT.daya ?? oldT.kapasitasKva ?? 0} kVA`,
      baru: `${newT.daya ?? newT.kapasitasKva ?? 0} kVA`,
    },
    {
      label: '3. Type Trafo',
      lama: oldT.type || oldT.tipe || oldT.konstruksi || '-',
      baru: newT.type || newT.tipe || newT.konstruksi || '-',
    },
    { label: '4. Jenis Minyak', lama: oldT.jenisMinyak || '-', baru: newT.jenisMinyak || '-' },
    { label: '5. No Seri', lama: oldT.nomorSeri || '-', baru: newT.nomorSeri || '-' },
    {
      label: '6. Tahun Buat',
      lama: oldT.tahunBuat || oldT.tahunPembuatan || '-',
      baru: newT.tahunBuat || newT.tahunPembuatan || '-',
    },
    { label: '7. Impedansi (%)', lama: oldT.impedansi || '-', baru: newT.impedansi || '-' },
    {
      label: '8. Tegangan Operasi Sisi Primer',
      lama: oldT.teganganPrimer || oldT.teganganNominal || '-',
      baru: newT.teganganPrimer || newT.teganganNominal || '-',
    },
    {
      label: '9. Tegangan Operasi Sisi Sekunder',
      lama: oldT.teganganSekunder || '-',
      baru: newT.teganganSekunder || '-',
    },
    {
      label: '10. Arus Operasi Sisi Primer',
      lama: oldT.arusPrimer != null ? `${oldT.arusPrimer} A` : '-',
      baru: newT.arusPrimer != null ? `${newT.arusPrimer} A` : '-',
    },
    {
      label: '11. Arus Operasi Sisi Sekunder',
      lama:
        oldT.arusSekunder != null
          ? `${oldT.arusSekunder} A`
          : oldT.arusNominalA
          ? `${oldT.arusNominalA} A`
          : '-',
      baru:
        newT.arusSekunder != null
          ? `${newT.arusSekunder} A`
          : newT.arusNominalA
          ? `${newT.arusNominalA} A`
          : '-',
    },
    {
      label: '12. Volume Minyak',
      lama: oldT.volumeMinyak ? `${oldT.volumeMinyak} L` : '-',
      baru: newT.volumeMinyak ? `${newT.volumeMinyak} L` : '-',
    },
    {
      label: '13. Berat Total',
      lama: `${oldT.beratTotal ?? oldT.beratKg ?? 0} kg`,
      baru: `${newT.beratTotal ?? newT.beratKg ?? 0} kg`,
    },
  ];

  y += 6;
  specs.forEach((item, idx) => {
    const isEven = idx % 2 === 0;
    if (isEven) {
      doc.setFillColor(248, 250, 252);
      doc.rect(15, y, 180, 5.2, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(15, y, 180, 5.2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(item.label, 18, y + 3.8);
    doc.setFont('helvetica', 'normal');
    if (isSisip) {
      doc.text(String(item.baru || '-'), 100, y + 3.8);
    } else {
      doc.text(String(item.lama || '-'), 80, y + 3.8);
      doc.text(String(item.baru || '-'), 140, y + 3.8);
    }

    y += 5.2;
  });

  y += 5;
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'italic');
  doc.text(
    record.approvalNotes
      ? `Catatan Persetujuan: ${record.approvalNotes}`
      : isSisip
      ? 'Catatan: Pemasangan trafo sisip dilaksanakan sesuai SOP Keselamatan K3 dan standar konstruksi distribusi.'
      : 'Catatan: Pekerjaan telah dilaksanakan sesuai SOP Keselamatan K3 dan standar konstruksi distribusi tenaga listrik.',
    15,
    y
  );

  y += 8;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('III. PENGESAHAN & TANDA TANGAN', 15, y);

  y += 6;
  const col1X = 15;
  const col2X = 78;
  const col3X = 141;
  const boxW = 54;
  const boxH = 22;

  const ulpCleanName = String(record.ulp || `ULP ${record.usid || ''}`)
    .replace(/^ULP\s+/i, '')
    .trim();

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('Pengawas Pekerjaan:', col1X, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`PT PLN (Persero) ${unitLabel}`, col1X, y + 4);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('Menyetujui, TL Teknik:', col2X, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`PT PLN (Persero) ${unitLabel}`, col2X, y + 4);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('Mengetahui,', col3X, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`Manager ULP ${ulpCleanName}`, col3X, y + 4);

  const sigBoxY = y + 6;

  if (record.tandaTanganPengawasUrl) {
    try {
      doc.addImage(record.tandaTanganPengawasUrl, 'PNG', col1X, sigBoxY, boxW, boxH);
    } catch {
      doc.rect(col1X, sigBoxY, boxW, boxH);
    }
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.rect(col1X, sigBoxY, boxW, boxH, 'S');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text('(Tanda Tangan Digital)', col1X + 12, sigBoxY + 11);
    doc.setTextColor(15, 23, 42);
  }

  if (record.tandaTanganTlTeknikUrl) {
    try {
      doc.addImage(record.tandaTanganTlTeknikUrl, 'PNG', col2X, sigBoxY, boxW, boxH);
    } catch {
      doc.rect(col2X, sigBoxY, boxW, boxH);
    }
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.rect(col2X, sigBoxY, boxW, boxH, 'S');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text('(Tanda Tangan Digital)', col2X + 12, sigBoxY + 11);
    doc.setTextColor(15, 23, 42);
  }

  const nameY = sigBoxY + boxH + 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(record.namaPengawas || 'Pengawas Pekerjaan', col1X, nameY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`NIP: ${record.nipPengawas || '-'}`, col1X, nameY + 3.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(record.namaTlTeknik || 'TL Teknik', col2X, nameY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`NIP: ${record.nipTlTeknik || '-'}`, col2X, nameY + 3.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(record.namaManagerUlp || '( ............................................... )', col3X, nameY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`NIP: ${record.nipManagerUlp || '........................'}`, col3X, nameY + 3.8);

  const hasAnyPhoto = Boolean(
    record.fotoNameplateLamaUrl ||
      record.fotoNameplateBaruUrl ||
      record.fotoSebelumUrl ||
      record.fotoSesudahUrl
  );
  const totalPages = hasAnyPhoto ? 2 : 1;

  doc.setFillColor(241, 245, 249);
  doc.rect(0, 287, 210, 10, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dokumen Resmi Berita Acara ${isSisip ? 'Pemasangan Trafo Sisip' : 'Mutasi Trafo'} Distribusi - PT PLN (Persero) ${unitLabel}`,
    15,
    293
  );
  doc.text(`Halaman 1 dari ${totalPages}`, 170, 293);

  if (hasAnyPhoto) {
    doc.addPage();

    try {
      doc.addImage(DANANTARA_LOGO_DATA_URL, 'PNG', 15, 6, 34, 9);
    } catch {}

    try {
      doc.addImage(PLN_LOGO_DATA_URL, 'PNG', 183, 5, 12, 16.4);
    } catch {}

    doc.setTextColor(0, 79, 152);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text('PT PLN (PERSERO) UP3 BULUKUMBA', 114, 9, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text('LAMPIRAN DOKUMENTASI FOTO BERITA ACARA', 114, 14, { align: 'center' });

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(
      `BA: ${record.nomorLaporan} · Gardu: ${record.garduId} (${record.namaGardu})`,
      114,
      18.5,
      { align: 'center' }
    );

    doc.setFillColor(0, 79, 152);
    doc.rect(15, 23, 180, 0.8, 'F');
    doc.setFillColor(255, 203, 5);
    doc.rect(15, 24.2, 180, 0.4, 'F');

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text(
      isSisip
        ? 'IV. DOKUMENTASI FOTO PEKERJAAN TRAFO SISIP DISTRIBUSI'
        : 'IV. DOKUMENTASI FOTO PEKERJAAN MUTASI TRAFO DISTRIBUSI',
      15,
      29
    );

    const pw = 84;
    const ph = 64;

    let px = 15;
    let py = 35;
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(isSisip ? '1. Foto Nametag Trafo Sisip' : '1. Foto Nametag Trafo Lama', px, py);
    if (record.fotoNameplateLamaUrl && record.fotoNameplateLamaUrl.startsWith('data:')) {
      try {
        doc.addImage(record.fotoNameplateLamaUrl, 'JPEG', px, py + 2, pw, ph);
      } catch {
        doc.rect(px, py + 2, pw, ph);
      }
    } else {
      doc.setDrawColor(203, 213, 225);
      doc.rect(px, py + 2, pw, ph, 'S');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.text('(Foto Tidak Dilampirkan)', px + 22, py + 32);
    }

    px = 111;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      isSisip ? '2. Foto Dudukan / Tiang Trafo Sisip' : '2. Foto Nametag Trafo Baru',
      px,
      py
    );
    if (record.fotoNameplateBaruUrl && record.fotoNameplateBaruUrl.startsWith('data:')) {
      try {
        doc.addImage(record.fotoNameplateBaruUrl, 'JPEG', px, py + 2, pw, ph);
      } catch {
        doc.rect(px, py + 2, pw, ph);
      }
    } else {
      doc.setDrawColor(203, 213, 225);
      doc.rect(px, py + 2, pw, ph, 'S');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.text('(Foto Tidak Dilampirkan)', px + 22, py + 32);
    }

    px = 15;
    py = 110;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      isSisip
        ? '3. Foto Sebelum Pekerjaan (Kondisi Lokasi Tiang)'
        : '3. Foto Sebelum Pekerjaan (Kondisi Awal)',
      px,
      py
    );
    if (record.fotoSebelumUrl && record.fotoSebelumUrl.startsWith('data:')) {
      try {
        doc.addImage(record.fotoSebelumUrl, 'JPEG', px, py + 2, pw, ph);
      } catch {
        doc.rect(px, py + 2, pw, ph);
      }
    } else {
      doc.setDrawColor(203, 213, 225);
      doc.rect(px, py + 2, pw, ph, 'S');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.text('(Foto Tidak Dilampirkan)', px + 22, py + 32);
    }

    px = 111;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      isSisip
        ? '4. Foto Sesudah Pekerjaan (Kondisi Bertegangan)'
        : '4. Foto Sesudah Pekerjaan (Kondisi Akhir)',
      px,
      py
    );
    if (record.fotoSesudahUrl && record.fotoSesudahUrl.startsWith('data:')) {
      try {
        doc.addImage(record.fotoSesudahUrl, 'JPEG', px, py + 2, pw, ph);
      } catch {
        doc.rect(px, py + 2, pw, ph);
      }
    } else {
      doc.setDrawColor(203, 213, 225);
      doc.rect(px, py + 2, pw, ph, 'S');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.text('(Foto Tidak Dilampirkan)', px + 22, py + 32);
    }

    doc.setFillColor(241, 245, 249);
    doc.rect(0, 287, 210, 10, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Lampiran Dokumentasi Foto ${isSisip ? 'Pemasangan Trafo Sisip' : 'Mutasi Trafo'} - PT PLN (Persero) ${unitLabel}`,
      15,
      293
    );
    doc.text('Halaman 2 dari 2', 170, 293);
  }

  return doc;
}

export function generateTrafoManagementPdfBlob(record: TrafoManagementRecord): {
  blob: Blob;
  fileName: string;
} {
  const doc = buildTrafoManagementPdfDoc(record);
  const safeGardu = String(record.garduId || 'GARDU').replace(/[^0-9A-Za-z_-]/g, '_');
  const safeDate = String(record.tanggal || '2026').replace(/[^0-9A-Za-z_-]/g, '_');
  const prefix =
    record.jenisPekerjaan === 'SISIP' ? 'BA_Pemasangan_Trafo_Sisip' : 'BA_Mutasi_Trafo';
  const fileName = `${prefix}_${safeGardu}_${safeDate}.pdf`;
  const blob = doc.output('blob');
  return { blob, fileName };
}

export function exportTrafoManagementToPDF(record: TrafoManagementRecord) {
  const doc = buildTrafoManagementPdfDoc(record);
  const safeGardu = String(record.garduId || 'GARDU').replace(/[^0-9A-Za-z_-]/g, '_');
  const safeDate = String(record.tanggal || '2026').replace(/[^0-9A-Za-z_-]/g, '_');
  const prefix =
    record.jenisPekerjaan === 'SISIP' ? 'BA_Pemasangan_Trafo_Sisip' : 'BA_Mutasi_Trafo';
  doc.save(`${prefix}_${safeGardu}_${safeDate}.pdf`);
}

export function exportPengukuranToPDF(record: PengukuranRecord) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  try {
    doc.addImage(DANANTARA_LOGO_DATA_URL, 'PNG', 15, 6, 38, 10.1);
  } catch {}

  try {
    doc.addImage(PLN_LOGO_DATA_URL, 'PNG', 182, 5, 13, 17.8);
  } catch {}

  doc.setTextColor(0, 79, 152);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('PT PLN (PERSERO)', 114, 9, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('UID SULSELRABAR · UP3 BULUKUMBA', 114, 14, { align: 'center' });

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`${record.ulp || 'ULP UNIT'} | SISTEM MASTER GARDU`, 114, 18.5, { align: 'center' });

  doc.setFillColor(0, 79, 152);
  doc.rect(15, 24, 180, 0.8, 'F');
  doc.setFillColor(255, 203, 5);
  doc.rect(15, 25.2, 180, 0.4, 'F');

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('LEMBAR HASIL PENGUKURAN BEBAN GARDU DISTRIBUSI', 105, 32, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Waktu Pengukuran: ${record.tanggalWaktu} | Petugas: ${record.petugas}`, 105, 38, {
    align: 'center',
  });

  let y = 46;
  doc.setFillColor(241, 245, 249);
  doc.rect(15, y, 180, 20, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(15, y, 180, 20, 'S');

  doc.setFont('helvetica', 'bold');
  doc.text(`ID GARDU : ${record.garduId} - ${record.namaGardu}`, 20, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`Penyulang : ${record.penyulang}`, 20, y + 12);
  doc.text(`Alamat      : ${record.koordinat.alamatDisplay || '-'}`, 20, y + 17);

  doc.text(`Unit Layanan : ${record.ulp}`, 120, y + 12);
  doc.text(
    `Koordinat GPS: ${record.koordinat.lat.toFixed(6)}, ${record.koordinat.lng.toFixed(6)}`,
    120,
    y + 17
  );

  y = 72;
  doc.setFont('helvetica', 'bold');
  doc.text('I. DATA HASIL PENGUKURAN LISTRIK', 15, y);

  y += 4;
  doc.setFillColor(248, 250, 252);
  doc.rect(15, y, 88, 38, 'F');
  doc.rect(107, y, 88, 38, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(15, y, 88, 38, 'S');
  doc.rect(107, y, 88, 38, 'S');

  doc.setFontSize(8.5);
  doc.text('HASIL UKUR ARUS (AMPERE)', 20, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`Fasa R : ${record.arusR} A`, 20, y + 14);
  doc.text(`Fasa S : ${record.arusS} A`, 20, y + 21);
  doc.text(`Fasa T : ${record.arusT} A`, 20, y + 28);
  doc.text(`Netral N : ${record.arusN} A`, 20, y + 35);

  doc.setFont('helvetica', 'bold');
  doc.text('HASIL UKUR TEGANGAN (VOLT)', 112, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`V_R-N : ${record.teganganRN} V   |   V_R-S : ${record.teganganRS} V`, 112, y + 14);
  doc.text(`V_S-N : ${record.teganganSN} V   |   V_S-T : ${record.teganganST} V`, 112, y + 21);
  doc.text(`V_T-N : ${record.teganganTN} V   |   V_T-R : ${record.teganganTR} V`, 112, y + 28);

  y = 116;
  doc.setFillColor(239, 246, 255);
  doc.rect(15, y, 180, 18, 'F');
  doc.setDrawColor(191, 219, 254);
  doc.rect(15, y, 180, 18, 'S');

  doc.setFont('helvetica', 'bold');
  doc.text('ANALISIS PEMBEBANAN & KESEIMBANGAN BEBAN:', 20, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`• Total Beban Trafo: ${record.totalBebanKva} kVA`, 20, y + 12);
  doc.text(`• Persentase Pembebanan: ${record.persenBeban}% (${record.statusBeban})`, 80, y + 12);
  doc.text(`• Ketidakseimbangan Fasa: ${record.persenUnbalance}%`, 145, y + 12);

  y = 140;
  doc.setFont('helvetica', 'bold');
  doc.text('II. BUKTI FOTO DILENGKAPI WATERMARK GPS & WAKTU OTOMATIS', 15, y);

  y += 5;
  const photoW = 56;
  const photoH = 50;

  doc.setFontSize(7.5);
  doc.text('1. Foto Pengukuran Arus/Tegangan', 15, y + 4);
  if (record.fotoPengukuranUrl) {
    try {
      doc.addImage(record.fotoPengukuranUrl, 'JPEG', 15, y + 6, photoW, photoH);
    } catch {
      doc.rect(15, y + 6, photoW, photoH);
    }
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.rect(15, y + 6, photoW, photoH, 'S');
    doc.text('Foto Belum Tersedia', 25, y + 30);
  }

  doc.text('2. Foto Panel PHB-TR', 77, y + 4);
  if (record.fotoPanelUrl) {
    try {
      doc.addImage(record.fotoPanelUrl, 'JPEG', 77, y + 6, photoW, photoH);
    } catch {
      doc.rect(77, y + 6, photoW, photoH);
    }
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.rect(77, y + 6, photoW, photoH, 'S');
    doc.text('Foto Belum Tersedia', 87, y + 30);
  }

  doc.text('3. Foto Keseluruhan Gardu', 139, y + 4);
  if (record.fotoKeseluruhanUrl) {
    try {
      doc.addImage(record.fotoKeseluruhanUrl, 'JPEG', 139, y + 6, photoW, photoH);
    } catch {
      doc.rect(139, y + 6, photoW, photoH);
    }
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.rect(139, y + 6, photoW, photoH, 'S');
    doc.text('Foto Belum Tersedia', 149, y + 30);
  }

  y = 205;
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(`Catatan Lapangan: ${record.catatan || 'Tidak ada catatan khusus.'}`, 15, y);
  doc.text(
    `Sinkronisasi Google Spreadsheet: ${record.syncedToSpreadsheet ? 'TERKIRIM OTOMATIS' : 'PENDING'}`,
    15,
    y + 6
  );
  doc.text(
    `Penyimpanan Google Drive: ${record.syncedToDrive ? 'TERUNGGAH KE FOLDER ' + (record.driveFolderId || 'SINJAI') : 'PENDING'}`,
    15,
    y + 11
  );

  doc.setFillColor(241, 245, 249);
  doc.rect(0, 287, 210, 10, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Laporan Resmi Pengukuran Gardu - PT PLN (Persero) ${record.ulp || 'ULP'}`, 15, 293);
  doc.text('Master Gardu Mobile App', 170, 293);

  doc.save(`Pengukuran_${record.garduId}_${record.tanggalWaktu.replace(/[: ]/g, '_')}.pdf`);
}

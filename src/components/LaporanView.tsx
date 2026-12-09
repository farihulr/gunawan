import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  Activity,
  AlertCircle,
  Banknote,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import {
  DEFAULT_CLINIC_PROFILE,
  formatQueueNumber,
  formatRupiah,
  formatSessionDateShort,
} from '../constants/panceng';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ClinicProfile,
  PatientEmrProfile,
  PatientRegistration,
  RegistrationStatus,
} from '../types/queue';

interface LaporanViewProps {
  defaultSessionDate: string;
  emrByPhone: Map<string, PatientEmrProfile>;
  ensureEmrLoadedForPhones: (phones: string[]) => Promise<void>;
  clinicProfile?: ClinicProfile;
  statusLabels: Record<RegistrationStatus, string>;
  mapRegistrationDoc: (docSnap: {
    id: string;
    data: () => Record<string, any>;
  }) => PatientRegistration;
}

type PeriodPreset = 'today' | '7d' | '30d' | 'month' | 'custom';
type DetailFilter = 'all' | 'paid' | 'icd10' | 'bpjs';

const DETAIL_PAGE_SIZE = 15;

function shiftWibDateString(baseYmd: string, deltaDays: number): string {
  const parts = baseYmd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return baseYmd;
  const [y, m, d] = parts;
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getMonthStartYmd(baseYmd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseYmd)) return baseYmd;
  return `${baseYmd.slice(0, 7)}-01`;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function LaporanView({
  defaultSessionDate,
  emrByPhone,
  ensureEmrLoadedForPhones,
  clinicProfile = DEFAULT_CLINIC_PROFILE,
  statusLabels,
  mapRegistrationDoc,
}: LaporanViewProps) {
  const [preset, setPreset] = useState<PeriodPreset>('30d');
  const [startDate, setStartDate] = useState<string>(() =>
    shiftWibDateString(defaultSessionDate, -29)
  );
  const [endDate, setEndDate] = useState<string>(defaultSessionDate);
  const [insuranceFilter, setInsuranceFilter] = useState<string>('Semua');

  const [rows, setRows] = useState<PatientRegistration[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [detailFilter, setDetailFilter] = useState<DetailFilter>('all');
  const [detailPage, setDetailPage] = useState(1);

  const applyPreset = (nextPreset: Exclude<PeriodPreset, 'custom'>) => {
    setPreset(nextPreset);
    if (nextPreset === 'today') {
      setStartDate(defaultSessionDate);
      setEndDate(defaultSessionDate);
    } else if (nextPreset === '7d') {
      setStartDate(shiftWibDateString(defaultSessionDate, -6));
      setEndDate(defaultSessionDate);
    } else if (nextPreset === '30d') {
      setStartDate(shiftWibDateString(defaultSessionDate, -29));
      setEndDate(defaultSessionDate);
    } else if (nextPreset === 'month') {
      setStartDate(getMonthStartYmd(defaultSessionDate));
      setEndDate(defaultSessionDate);
    }
  };

  const fetchReportData = useCallback(async () => {
    if (!startDate || !endDate) return;
    const normalizedStart = startDate <= endDate ? startDate : endDate;
    const normalizedEnd = startDate <= endDate ? endDate : startDate;

    setLoading(true);
    setErrorText(null);
    try {
      const q = query(
        collection(db, 'registrations'),
        where('sessionDate', '>=', normalizedStart),
        where('sessionDate', '<=', normalizedEnd),
        limit(1000)
      );
      const snapshot = await getDocs(q);
      const loaded = snapshot.docs.map((docSnap) => mapRegistrationDoc(docSnap));
      loaded.sort((a, b) => {
        const dateCmp = b.sessionDate.localeCompare(a.sessionDate);
        if (dateCmp !== 0) return dateCmp;
        return a.queueNumber - b.queueNumber;
      });
      setRows(loaded);
      setDetailPage(1);
      const phonesToLoad = Array.from(
        new Set(loaded.map((row) => row.phone).filter(Boolean))
      );
      if (phonesToLoad.length > 0) {
        void ensureEmrLoadedForPhones(phonesToLoad);
      }
    } catch (error) {
      setErrorText('Gagal memuat data laporan dari server. Silakan coba muat ulang.');
      handleFirestoreError(error, OperationType.LIST, 'registrations');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, mapRegistrationDoc, ensureEmrLoadedForPhones]);

  useEffect(() => {
    void fetchReportData();
  }, [fetchReportData]);

  const scopedRows = useMemo(() => {
    if (insuranceFilter === 'Semua') return rows;
    return rows.filter((row) => {
      const emr = row.phone ? emrByPhone.get(row.phone) : undefined;
      const ins = emr?.insuranceType || 'Umum';
      return ins === insuranceFilter;
    });
  }, [rows, insuranceFilter, emrByPhone]);

  const summary = useMemo(() => {
    let servedCount = 0;
    let skippedCount = 0;
    let activeCount = 0;
    let totalRevenue = 0;
    let paidTransactions = 0;
    let diagnosedCount = 0;
    let bpjsCount = 0;
    let umumCount = 0;
    let otherInsCount = 0;
    let maleCount = 0;
    let femaleCount = 0;

    const uniquePatients = new Set<string>();
    const diagnosisMap = new Map<
      string,
      { code: string; name: string; count: number }
    >();
    const villageMap = new Map<string, number>();
    const dailyMap = new Map<
      string,
      {
        sessionDate: string;
        total: number;
        served: number;
        bpjs: number;
        umum: number;
        revenue: number;
      }
    >();

    for (const row of scopedRows) {
      if (row.status === 'served') servedCount += 1;
      else if (row.status === 'skipped') skippedCount += 1;
      else activeCount += 1;

      const emr = row.phone ? emrByPhone.get(row.phone) : undefined;
      const insurance = emr?.insuranceType || 'Umum';
      if (insurance === 'BPJS Kesehatan') bpjsCount += 1;
      else if (insurance === 'Asuransi Lain') otherInsCount += 1;
      else umumCount += 1;

      if (row.gender === 'Perempuan') femaleCount += 1;
      else if (row.gender === 'Laki-laki') maleCount += 1;

      const patientKey =
        row.phone || `${row.patientName.toLowerCase()}|${row.village}`;
      uniquePatients.add(patientKey);

      const amount =
        typeof row.totalPayment === 'number' && row.totalPayment > 0
          ? row.totalPayment
          : 0;
      const isPaid = row.paymentStatus === 'paid' || amount > 0;
      if (isPaid && amount > 0) {
        totalRevenue += amount;
        paidTransactions += 1;
      }

      const rawCode = (row.icd10Code || '').trim().toUpperCase();
      const rawIcdName = (row.icd10Name || '').trim();
      const rawDocDiag = (row.doctorDiagnosis || '').trim();
      if (rawCode || rawIcdName || rawDocDiag) {
        diagnosedCount += 1;
        const diagKey = rawCode
          ? `CODE:${rawCode}`
          : `TXT:${(rawIcdName || rawDocDiag).toLowerCase()}`;
        const displayName = rawIcdName || rawDocDiag || rawCode;
        const existing = diagnosisMap.get(diagKey);
        if (existing) {
          existing.count += 1;
        } else {
          diagnosisMap.set(diagKey, {
            code: rawCode || 'Manual',
            name: displayName,
            count: 1,
          });
        }
      }

      villageMap.set(row.village, (villageMap.get(row.village) || 0) + 1);

      const dayEntry = dailyMap.get(row.sessionDate) || {
        sessionDate: row.sessionDate,
        total: 0,
        served: 0,
        bpjs: 0,
        umum: 0,
        revenue: 0,
      };
      dayEntry.total += 1;
      if (row.status === 'served') dayEntry.served += 1;
      if (insurance === 'BPJS Kesehatan') dayEntry.bpjs += 1;
      else dayEntry.umum += 1;
      if (isPaid && amount > 0) dayEntry.revenue += amount;
      dailyMap.set(row.sessionDate, dayEntry);
    }

    const topDiagnoses = Array.from(diagnosisMap.values())
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
      .slice(0, 10);

    const topVillages = Array.from(villageMap.entries())
      .map(([village, count]) => ({ village, count }))
      .sort((a, b) => b.count - a.count || a.village.localeCompare(b.village));

    const dailyRecap = Array.from(dailyMap.values()).sort((a, b) =>
      b.sessionDate.localeCompare(a.sessionDate)
    );

    const avgRevenue =
      paidTransactions > 0 ? Math.round(totalRevenue / paidTransactions) : 0;

    return {
      totalVisits: scopedRows.length,
      uniquePatients: uniquePatients.size,
      servedCount,
      skippedCount,
      activeCount,
      totalRevenue,
      paidTransactions,
      avgRevenue,
      diagnosedCount,
      bpjsCount,
      umumCount,
      otherInsCount,
      maleCount,
      femaleCount,
      topDiagnoses,
      topVillages,
      dailyRecap,
    };
  }, [scopedRows, emrByPhone]);

  const filteredDetailRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRows.filter((row) => {
      const emr = row.phone ? emrByPhone.get(row.phone) : undefined;
      const insurance = emr?.insuranceType || 'Umum';

      if (
        detailFilter === 'paid' &&
        row.status !== 'served' &&
        row.paymentStatus !== 'paid'
      ) {
        return false;
      }
      if (
        detailFilter === 'icd10' &&
        !row.icd10Code?.trim() &&
        !row.icd10Name?.trim() &&
        !row.doctorDiagnosis?.trim()
      ) {
        return false;
      }
      if (detailFilter === 'bpjs' && insurance !== 'BPJS Kesehatan') {
        return false;
      }

      if (!q) return true;
      const haystack = [
        row.patientName,
        row.rmNumber || emr?.rmNumber || '',
        row.village,
        row.icd10Code || '',
        row.icd10Name || '',
        row.doctorDiagnosis || '',
        row.complaint,
        insurance,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [scopedRows, searchQuery, detailFilter, emrByPhone]);

  useEffect(() => {
    setDetailPage(1);
  }, [searchQuery, detailFilter, insuranceFilter]);

  const totalDetailPages = Math.max(
    1,
    Math.ceil(filteredDetailRows.length / DETAIL_PAGE_SIZE)
  );
  const safeDetailPage = Math.min(detailPage, totalDetailPages);
  const paginatedDetailRows = filteredDetailRows.slice(
    (safeDetailPage - 1) * DETAIL_PAGE_SIZE,
    safeDetailPage * DETAIL_PAGE_SIZE
  );

  const handleExportCsv = () => {
    const headers = [
      'Tanggal Kunjungan',
      'No Antrian',
      'No RM',
      'Nama Pasien',
      'Jenis Kelamin',
      'Desa',
      'Penjamin',
      'Keluhan Utama',
      'Kode ICD-10',
      'Nama Penyakit ICD-10',
      'Diagnosa Dokter',
      'Tindakan Medis',
      'Resep Obat',
      'Status Layanan',
      'Status Bayar',
      'Total Biaya (Rp)',
    ];

    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredDetailRows.map((row) => {
        const emr = row.phone ? emrByPhone.get(row.phone) : undefined;
        return [
          row.sessionDate,
          formatQueueNumber(row.queueNumber),
          row.rmNumber || emr?.rmNumber || '',
          row.patientName,
          row.gender || '',
          row.village,
          emr?.insuranceType || 'Umum',
          row.complaint,
          row.icd10Code || '',
          row.icd10Name || '',
          row.doctorDiagnosis || '',
          row.medicalAction || '',
          row.prescription || '',
          statusLabels[row.status],
          row.paymentStatus === 'paid' ? 'Lunas' : 'Belum Lunas',
          row.totalPayment ?? 0,
        ]
          .map(escapeCsvCell)
          .join(',');
      }),
    ];

    const csvBlob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(csvBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Laporan_Klinik_${startDate}_sd_${endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintReport = () => {
    window.print();
  };

  const effectiveStart = startDate <= endDate ? startDate : endDate;
  const effectiveEnd = startDate <= endDate ? endDate : startDate;

  return (
    <div className="space-y-6">
      {/* Toolbar Periode & Aksi */}
      <section className="no-print bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Filter Periode &amp; Ekspor Laporan
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Menampilkan rekap kunjungan pasien, 10 diagnosa ICD-10 terbanyak,
              dan pendapatan apotek klinik.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || filteredDetailRows.length === 0}
              onClick={handleExportCsv}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-teal-700" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              disabled={loading || scopedRows.length === 0}
              onClick={handlePrintReport}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Laporan</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
            {(
              [
                ['today', 'Hari Ini'],
                ['7d', '7 Hari'],
                ['30d', '30 Hari'],
                ['month', 'Bulan Ini'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  preset === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="report-start"
                className="text-xs text-slate-500 whitespace-nowrap"
              >
                Dari
              </label>
              <input
                id="report-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="min-h-[38px] px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="report-end"
                className="text-xs text-slate-500 whitespace-nowrap"
              >
                s/d
              </label>
              <input
                id="report-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="min-h-[38px] px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <select
              aria-label="Filter penjamin"
              value={insuranceFilter}
              onChange={(e) => setInsuranceFilter(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="Semua">Semua Penjamin</option>
              <option value="Umum">Umum</option>
              <option value="BPJS Kesehatan">BPJS Kesehatan</option>
              <option value="Asuransi Lain">Asuransi Lain</option>
            </select>
            <button
              type="button"
              onClick={() => void fetchReportData()}
              disabled={loading}
              aria-label="Muat ulang laporan"
              className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>
      </section>

      {errorText && (
        <div className="no-print bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorText}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchReportData()}
            className="px-3 py-1.5 bg-white border border-rose-200 rounded-lg font-semibold hover:bg-rose-100 whitespace-nowrap shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Printable Report Sheet */}
      <div className="emr-print-sheet space-y-6">
        {/* Print-only Clinic Letterhead */}
        <div className="hidden print:flex justify-between items-start border-b-2 border-slate-900 pb-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">{clinicProfile.clinicName}</h1>
            <p className="text-xs text-slate-700">{clinicProfile.clinicAddress}</p>
          </div>
          <div className="text-right text-xs text-slate-700">
            <p className="font-bold text-slate-900">
              LAPORAN KUNJUNGAN &amp; PENDAPATAN KLINIK
            </p>
            <p>
              Periode: {formatSessionDateShort(effectiveStart)} –{' '}
              {formatSessionDateShort(effectiveEnd)}
            </p>
            <p>Penjamin: {insuranceFilter}</p>
          </div>
        </div>

        {/* 4 Summary KPI Cards */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5 animate-pulse"
              >
                <div className="h-3.5 w-24 bg-slate-200 rounded" />
                <div className="h-8 w-20 bg-slate-200 rounded" />
                <div className="h-3 w-36 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Total Kunjungan</span>
                <Calendar className="w-4 h-4 text-teal-700" />
              </div>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {summary.totalVisits.toLocaleString('id-ID')}
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                {summary.servedCount} selesai · {summary.activeCount} proses ·{' '}
                {summary.skippedCount} dilewati
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Pasien Unik</span>
                <Users className="w-4 h-4 text-sky-700" />
              </div>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {summary.uniquePatients.toLocaleString('id-ID')}
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                {summary.bpjsCount} BPJS · {summary.umumCount} Umum
                {summary.otherInsCount > 0
                  ? ` · ${summary.otherInsCount} Lainnya`
                  : ''}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Total Pendapatan</span>
                <Banknote className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-bold text-emerald-800 font-mono tabular-nums">
                {formatRupiah(summary.totalRevenue)}
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                {summary.paidTransactions} transaksi · rata-rata{' '}
                {formatRupiah(summary.avgRevenue)}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Diagnosa ICD-10</span>
                <Activity className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {summary.diagnosedCount.toLocaleString('id-ID')}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {summary.topDiagnoses[0]
                  ? `Terbanyak: ${summary.topDiagnoses[0].code} (${summary.topDiagnoses[0].count}x)`
                  : 'Belum ada diagnosa tercatat'}
              </p>
            </div>
          </section>
        )}

        {!loading && scopedRows.length === 0 ? (
          <section className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <h4 className="text-sm font-bold text-slate-800">
              Belum Ada Data Kunjungan pada Periode Ini
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Ubah rentang tanggal atau filter penjamin di atas untuk melihat
              rekap laporan klinik {clinicProfile.clinicName}.
            </p>
          </section>
        ) : (
          <>
            {/* 2-Column Analytics: Top 10 ICD-10 + Sebaran Desa & Demografi */}
            {!loading && (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Top 10 Diagnosa ICD-10 */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-bold text-slate-900">
                        10 Diagnosa &amp; Penyakit Terbanyak (ICD-10)
                      </h4>
                      <p className="text-xs text-slate-500">
                        {formatSessionDateShort(effectiveStart)} –{' '}
                        {formatSessionDateShort(effectiveEnd)}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {summary.diagnosedCount} kasus
                    </span>
                  </div>

                  {summary.topDiagnoses.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Belum ada diagnosa dokter yang diisi pada periode ini.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {summary.topDiagnoses.map((item, idx) => {
                        const maxCount = summary.topDiagnoses[0]?.count || 1;
                        const barWidth = Math.max(
                          6,
                          Math.round((item.count / maxCount) * 100)
                        );
                        const sharePct =
                          summary.diagnosedCount > 0
                            ? ((item.count / summary.diagnosedCount) * 100).toFixed(1)
                            : '0.0';
                        return (
                          <div key={`${item.code}-${idx}`} className="space-y-1">
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                              <div className="min-w-0 flex items-baseline gap-2">
                                <span className="font-mono text-slate-400 tabular-nums w-5 shrink-0">
                                  {String(idx + 1).padStart(2, '0')}.
                                </span>
                                <span className="font-mono font-bold text-teal-800 shrink-0">
                                  {item.code}
                                </span>
                                <span className="text-slate-800 font-medium truncate">
                                  {item.name}
                                </span>
                              </div>
                              <span className="font-mono text-slate-700 font-semibold tabular-nums shrink-0">
                                {item.count} ({sharePct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-teal-700 rounded-full"
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Sebaran Wilayah Desa & Demografi */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-bold text-slate-900">
                        Sebaran Desa &amp; Penjamin Pasien
                      </h4>
                      <p className="text-xs text-slate-500">
                        Kec. Panceng · Kab. Gresik
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {summary.topVillages.length} desa
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100 text-xs">
                    <div>
                      <p className="text-slate-500">Jenis Kelamin</p>
                      <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                        L: {summary.maleCount} · P: {summary.femaleCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Rasio Penjamin</p>
                      <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                        BPJS {summary.bpjsCount} · Umum {summary.umumCount}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {summary.topVillages.map((entry) => {
                      const pct =
                        summary.totalVisits > 0
                          ? Math.round((entry.count / summary.totalVisits) * 100)
                          : 0;
                      return (
                        <div key={entry.village} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-800">
                              Desa {entry.village}
                            </span>
                            <span className="font-mono text-slate-700 tabular-nums">
                              {entry.count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-500 rounded-full"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Rekap Harian */}
            {!loading && summary.dailyRecap.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-base font-bold text-slate-900">
                      Rekapitulasi Harian Klinik
                    </h4>
                    <p className="text-xs text-slate-500">
                      Ringkasan jumlah pasien dan penerimaan kas per tanggal
                      praktik
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {summary.dailyRecap.length} hari aktif
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4 sm:px-6">Tanggal Praktik</th>
                        <th className="py-3 px-3 text-right">Total Pasien</th>
                        <th className="py-3 px-3 text-right">Selesai</th>
                        <th className="py-3 px-3 text-right">BPJS</th>
                        <th className="py-3 px-3 text-right">Umum / Lain</th>
                        <th className="py-3 px-4 sm:px-6 text-right">
                          Pendapatan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.dailyRecap.map((day) => (
                        <tr
                          key={day.sessionDate}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-2.5 px-4 sm:px-6 font-medium text-slate-900 whitespace-nowrap">
                            {formatSessionDateShort(day.sessionDate)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            {day.total}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-800 font-semibold">
                            {day.served}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {day.bpjs}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {day.umum}
                          </td>
                          <td className="py-2.5 px-4 sm:px-6 text-right font-mono tabular-nums font-semibold text-emerald-800 whitespace-nowrap">
                            {formatRupiah(day.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                        <td className="py-3 px-4 sm:px-6">Total Periode</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {summary.totalVisits}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-teal-800">
                          {summary.servedCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {summary.bpjsCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {summary.umumCount + summary.otherInsCount}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                          {formatRupiah(summary.totalRevenue)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            )}

            {/* Rincian Data Kunjungan */}
            {!loading && (
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 sm:px-6 py-4 border-b border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-bold text-slate-900">
                        Rincian Kunjungan &amp; Transaksi Pasien
                      </h4>
                      <p className="text-xs text-slate-500">
                        {filteredDetailRows.length} data cocok untuk diekspor
                        atau dicetak
                      </p>
                    </div>
                  </div>

                  <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
                    <div className="relative flex-1 min-w-[220px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari pasien, No. RM, ICD-10, diagnosa, atau desa..."
                        className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                      />
                    </div>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                      {(
                        [
                          ['all', 'Semua'],
                          ['paid', 'Selesai / Lunas'],
                          ['icd10', 'Ada Diagnosa'],
                          ['bpjs', 'BPJS'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDetailFilter(key)}
                          className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                            detailFilter === key
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {filteredDetailRows.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    Tidak ada rincian kunjungan yang cocok dengan kata kunci
                    pencarian.
                  </p>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                            <th className="py-3 px-4 sm:px-6">Tanggal / No.</th>
                            <th className="py-3 px-3">Pasien &amp; RM</th>
                            <th className="py-3 px-3">Penjamin</th>
                            <th className="py-3 px-3">Diagnosa / ICD-10</th>
                            <th className="py-3 px-3">Status</th>
                            <th className="py-3 px-4 sm:px-6 text-right">
                              Biaya
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {paginatedDetailRows.map((row) => {
                            const emr = row.phone
                              ? emrByPhone.get(row.phone)
                              : undefined;
                            const rmNumber = row.rmNumber || emr?.rmNumber || '—';
                            const insurance = emr?.insuranceType || 'Umum';
                            return (
                              <tr
                                key={row.id}
                                className="hover:bg-slate-50/70 transition-colors align-top"
                              >
                                <td className="py-3 px-4 sm:px-6 whitespace-nowrap">
                                  <p className="font-mono font-semibold text-slate-900 tabular-nums">
                                    {row.sessionDate}
                                  </p>
                                  <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                                    No. {formatQueueNumber(row.queueNumber)}
                                  </p>
                                </td>
                                <td className="py-3 px-3 min-w-[160px]">
                                  <p className="font-semibold text-slate-900">
                                    {row.patientName}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    {rmNumber} · Desa {row.village}
                                  </p>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap text-slate-700">
                                  {insurance}
                                </td>
                                <td className="py-3 px-3 max-w-[260px]">
                                  {row.icd10Code ||
                                  row.icd10Name ||
                                  row.doctorDiagnosis ? (
                                    <div className="space-y-0.5">
                                      {(row.icd10Code || row.icd10Name) && (
                                        <p className="text-slate-900 font-medium">
                                          {row.icd10Code && (
                                            <span className="font-mono font-bold text-teal-800 mr-1.5">
                                              {row.icd10Code}
                                            </span>
                                          )}
                                          {row.icd10Name}
                                        </p>
                                      )}
                                      {row.doctorDiagnosis &&
                                        row.doctorDiagnosis !== row.icd10Name && (
                                          <p className="text-[11px] text-slate-500">
                                            {row.doctorDiagnosis}
                                          </p>
                                        )}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">
                                      Keluhan: {row.complaint}
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap text-slate-700">
                                  {statusLabels[row.status]}
                                </td>
                                <td className="py-3 px-4 sm:px-6 text-right font-mono tabular-nums whitespace-nowrap font-semibold text-slate-900">
                                  {row.totalPayment !== null &&
                                  row.totalPayment !== undefined &&
                                  row.totalPayment > 0
                                    ? formatRupiah(row.totalPayment)
                                    : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {totalDetailPages > 1 && (
                      <div className="no-print px-4 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-slate-600 tabular-nums">
                          Halaman{' '}
                          <span className="font-semibold text-slate-900">
                            {safeDetailPage}
                          </span>{' '}
                          dari{' '}
                          <span className="font-semibold text-slate-900">
                            {totalDetailPages}
                          </span>
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safeDetailPage <= 1}
                            onClick={() =>
                              setDetailPage((p) => Math.max(1, p - 1))
                            }
                            className="min-h-[36px] px-3 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                          >
                            <ChevronLeft className="w-4 h-4" />
                            <span>Sebelumnya</span>
                          </button>
                          <button
                            type="button"
                            disabled={safeDetailPage >= totalDetailPages}
                            onClick={() =>
                              setDetailPage((p) =>
                                Math.min(totalDetailPages, p + 1)
                              )
                            }
                            className="min-h-[36px] px-3 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                          >
                            <span>Berikutnya</span>
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { FileCheck2, FileText, PenLine, Printer, RotateCcw, X } from 'lucide-react';
import { calculateAgeYears, formatBirthDateId } from '../constants/emr';
import {
  CLINIC_NAME,
  DEFAULT_CLINIC_PROFILE,
  formatQueueNumber,
  formatSessionDateShort,
} from '../constants/panceng';
import type { ClinicProfile, PatientEmrProfile, PatientRegistration, StaffRole } from '../types/queue';
import { writeAuditLog } from '../utils/auditTrail';

export type MedicalLetterType = 'sick' | 'referral';

interface MedicalLetterModalProps {
  open: boolean;
  initialType?: MedicalLetterType;
  visit: PatientRegistration | null;
  patientProfile: PatientEmrProfile | null;
  clinicProfile?: ClinicProfile;
  currentDoctorName: string;
  currentDoctorSip: string;
  actorUid: string;
  actorName: string;
  actorRole: StaffRole;
  onClose: () => void;
  onAuditLogged?: () => void;
}

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d + Math.max(0, days - 1)));
  return dt.toISOString().slice(0, 10);
}

function formatLongDateId(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [y, m, d] = parts;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function MedicalLetterModal({
  open,
  initialType = 'sick',
  visit,
  patientProfile,
  clinicProfile = DEFAULT_CLINIC_PROFILE,
  currentDoctorName,
  currentDoctorSip,
  actorUid,
  actorName,
  actorRole,
  onClose,
  onAuditLogged,
}: MedicalLetterModalProps) {
  const [letterType, setLetterType] = useState<MedicalLetterType>(initialType);
  const [letterNumber, setLetterNumber] = useState('');
  const [doctorNameInput, setDoctorNameInput] = useState('');
  const [doctorSipInput, setDoctorSipInput] = useState('');

  // Sick leave fields
  const [restDays, setRestDays] = useState(2);
  const [restStartDate, setRestStartDate] = useState('');
  const [occupation, setOccupation] = useState('');
  const [sickNote, setSickNote] = useState('');

  // Referral fields
  const [targetHospital, setTargetHospital] = useState('RSUD Ibnu Sina Gresik');
  const [targetPoli, setTargetPoli] = useState('Poli Penyakit Dalam');
  const [referralSummary, setReferralSummary] = useState('');
  const [referralTherapy, setReferralTherapy] = useState('');

  // Signature pad
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasSignature, setHasSignature] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string>('');

  useEffect(() => {
    if (!open || !visit) return;
    setLetterType(initialType);
    const ym = (visit.sessionDate || '2026-12-01').slice(0, 7);
    const qPad = formatQueueNumber(visit.queueNumber);
    setLetterNumber(
      initialType === 'sick' ? `SKD/${ym}/${qPad}` : `RUJ/${ym}/${qPad}`
    );
    setDoctorNameInput(
      visit.doctorName?.trim() || currentDoctorName || clinicProfile.clinicName || CLINIC_NAME
    );
    setDoctorSipInput(visit.doctorSip?.trim() || currentDoctorSip || '');
    setRestDays(2);
    setRestStartDate(visit.sessionDate);
    setOccupation('');
    setSickNote(
      visit.doctorDiagnosis || visit.icd10Name
        ? `Perlu beristirahat karena kondisi medis (${visit.icd10Code ? `${visit.icd10Code} - ` : ''}${visit.doctorDiagnosis || visit.icd10Name}).`
        : 'Perlu beristirahat karena kondisi kesehatan saat ini.'
    );

    const vitalsSummary = [
      visit.bloodPressure ? `TD ${visit.bloodPressure} mmHg` : '',
      visit.bodyTemperature ? `Suhu ${visit.bodyTemperature}°C` : '',
      visit.heartRate ? `Nadi ${visit.heartRate}x/m` : '',
      visit.spo2 ? `SpO2 ${visit.spo2}%` : '',
      visit.bloodSugar ? `GDS ${visit.bloodSugar} mg/dL` : '',
    ]
      .filter(Boolean)
      .join(', ');
    setReferralSummary(
      [
        `Keluhan: ${visit.complaint}`,
        vitalsSummary ? `TTV: ${vitalsSummary}` : '',
        visit.icd10Code || visit.doctorDiagnosis
          ? `Diagnosa sementara: ${visit.icd10Code ? `[${visit.icd10Code}] ` : ''}${visit.doctorDiagnosis || visit.icd10Name}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
    setReferralTherapy(
      [visit.medicalAction, visit.prescription].filter(Boolean).join(' · ') ||
        'Belum ada terapi awal'
    );
  }, [open, initialType, visit, currentDoctorName, currentDoctorSip, clinicProfile.clinicName]);

  useEffect(() => {
    if (!open || !visit) return;
    const ym = (visit.sessionDate || '2026-12-01').slice(0, 7);
    const qPad = formatQueueNumber(visit.queueNumber);
    setLetterNumber(letterType === 'sick' ? `SKD/${ym}/${qPad}` : `RUJ/${ym}/${qPad}`);
  }, [letterType, open, visit]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const restEndDate = useMemo(
    () => addDaysIso(restStartDate, restDays),
    [restStartDate, restDays]
  );

  if (!open || !visit) return null;

  const patientAge = calculateAgeYears(patientProfile?.birthDate);

  const getCanvasPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    isDrawingRef.current = true;
    setHasSignature(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      setSignatureDataUrl(canvas.toDataURL('image/png'));
    }
  };

  const handleClearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasSignature(false);
    setSignatureDataUrl('');
  };

  const handlePrintLetter = async () => {
    const latestUrl = canvasRef.current && hasSignature ? canvasRef.current.toDataURL('image/png') : signatureDataUrl;
    if (latestUrl) setSignatureDataUrl(latestUrl);

    if (visit.phone && actorUid) {
      await writeAuditLog({
        registrationId: visit.id,
        patientPhone: visit.phone,
        patientName: visit.patientName,
        rmNumber: visit.rmNumber || patientProfile?.rmNumber,
        action: 'letter_print',
        actorUid,
        actorName,
        actorRole,
        summary:
          letterType === 'sick'
            ? `Mencetak Surat Keterangan Sakit (${letterNumber}, istirahat ${restDays} hari)`
            : `Mencetak Surat Rujukan (${letterNumber} ke ${targetHospital} · ${targetPoli})`,
        changedFields: ['letterType', 'letterNumber', 'doctorSip'],
      });
      onAuditLogged?.();
    }

    document.body.classList.add('printing-medical-letter');
    const cleanup = () => {
      document.body.classList.remove('printing-medical-letter');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1200);
    }, 60);
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="medical-letter-modal-title"
        onClick={onClose}
        className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-3xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col"
        >
          {/* Modal Header */}
          <div className="flex items-start justify-between gap-3 p-5 pb-3.5 border-b border-slate-100 shrink-0">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-teal-700">
                <FileCheck2 className="w-4 h-4 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wide">
                  Penerbitan Surat Medis Resmi
                </span>
              </div>
              <h3
                id="medical-letter-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900 truncate"
              >
                {visit.patientName} · {visit.rmNumber || patientProfile?.rmNumber || 'Non-RM'}
              </h3>
              <p className="text-xs text-slate-500">
                Kunjungan {formatSessionDateShort(visit.sessionDate)} · No. Antrian{' '}
                {formatQueueNumber(visit.queueNumber)}
              </p>
            </div>
            <button
              type="button"
              aria-label="Tutup modal surat medis"
              onClick={onClose}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto">
            {/* Switch Letter Type */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLetterType('sick')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                  letterType === 'sick'
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Surat Keterangan Sakit</span>
              </button>
              <button
                type="button"
                onClick={() => setLetterType('referral')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                  letterType === 'referral'
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FileCheck2 className="w-4 h-4" />
                <span>Surat Rujukan Pasien</span>
              </button>
            </div>

            {/* Common Letter Metadata + Doctor SIP */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Nomor Surat
                </label>
                <input
                  type="text"
                  value={letterNumber}
                  onChange={(e) => setLetterNumber(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Nama Dokter Penandatangan
                </label>
                <input
                  type="text"
                  value={doctorNameInput}
                  onChange={(e) => setDoctorNameInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Nomor SIP Dokter
                </label>
                <input
                  type="text"
                  value={doctorSipInput}
                  onChange={(e) => setDoctorSipInput(e.target.value)}
                  placeholder="Contoh: 503/0412/SIP.Dr/2025"
                  className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900"
                />
              </div>
            </div>

            {letterType === 'sick' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Lama Istirahat (Hari)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={restDays}
                    onChange={(e) => setRestDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                    className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Mulai Tanggal
                  </label>
                  <input
                    type="date"
                    value={restStartDate}
                    onChange={(e) => setRestStartDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pekerjaan / Sekolah (opsional)
                  </label>
                  <input
                    type="text"
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    placeholder="Mis. Karyawan / Pelajar"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Keterangan Dokter
                  </label>
                  <textarea
                    rows={2}
                    value={sickNote}
                    onChange={(e) => setSickNote(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 resize-none"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Rumah Sakit / Faskes Tujuan
                  </label>
                  <input
                    type="text"
                    value={targetHospital}
                    onChange={(e) => setTargetHospital(e.target.value)}
                    placeholder="Contoh: RSUD Ibnu Sina Gresik"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Poli / Dokter Spesialis Tujuan
                  </label>
                  <input
                    type="text"
                    value={targetPoli}
                    onChange={(e) => setTargetPoli(e.target.value)}
                    placeholder="Contoh: Poli Penyakit Dalam"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Ringkasan Pemeriksaan &amp; Alasan Rujukan
                  </label>
                  <textarea
                    rows={3}
                    value={referralSummary}
                    onChange={(e) => setReferralSummary(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 resize-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Tindakan / Obat Sementara yang Sudah Diberikan
                  </label>
                  <input
                    type="text"
                    value={referralTherapy}
                    onChange={(e) => setReferralTherapy(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
              </div>
            )}

            {/* Interactive Digital Signature Pad */}
            <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <PenLine className="w-4 h-4 text-teal-700" />
                  <span>Tanda Tangan Dokter (Gores dengan Mouse / Layar Sentuh)</span>
                </span>
                <button
                  type="button"
                  onClick={handleClearSignature}
                  className="text-xs font-semibold text-slate-600 hover:text-rose-700 inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Bersihkan</span>
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={520}
                height={130}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full h-28 bg-white border border-dashed border-slate-300 rounded-lg cursor-crosshair touch-none"
              />
              <p className="text-[11px] text-slate-500">
                {hasSignature
                  ? 'Tanda tangan tersimpan dan akan langsung dicetak di atas nama & nomor SIP dokter.'
                  : 'Tanda tangan opsional — jika dikosongkan, area tanda tangan disiapkan untuk paraf basah.'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 p-4 sm:px-6 border-t border-slate-100 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => void handlePrintLetter()}
              className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak / Simpan PDF Surat</span>
            </button>
          </div>
        </div>
      </div>

      {/* Hidden Printable Formal Medical Letter */}
      <div className="emr-letter-print-sheet hidden print:block bg-white text-slate-900 p-8 text-sm leading-relaxed">
        <div className="border-b-2 border-slate-900 pb-3 mb-5 flex justify-between items-start">
          <div>
            <h1 className="text-xl font-bold uppercase tracking-wide">
              {clinicProfile.clinicName}
            </h1>
            <p className="text-xs text-slate-700">{clinicProfile.clinicAddress}</p>
            <p className="text-xs text-slate-700">Jam Pelayanan: {clinicProfile.clinicHours}</p>
          </div>
          <div className="text-right text-xs">
            <p className="font-mono font-bold">No: {letterNumber}</p>
            <p>No. RM: {visit.rmNumber || patientProfile?.rmNumber || '—'}</p>
          </div>
        </div>

        <div className="text-center mb-6">
          <h2 className="text-lg font-bold underline underline-offset-4 uppercase">
            {letterType === 'sick' ? 'Surat Keterangan Sakit' : 'Surat Rujukan Pasien'}
          </h2>
        </div>

        {letterType === 'sick' ? (
          <div className="space-y-4">
            <p>
              Yang bertanda tangan di bawah ini, Dokter pemeriksa pada{' '}
              <strong>{clinicProfile.clinicName}</strong>, menerangkan dengan sesungguhnya bahwa:
            </p>
            <table className="w-full text-sm my-3">
              <tbody>
                <tr>
                  <td className="w-44 py-1 font-semibold">Nama Pasien</td>
                  <td className="py-1">: {visit.patientName}</td>
                </tr>
                <tr>
                  <td className="py-1 font-semibold">Umur / Jenis Kelamin</td>
                  <td className="py-1">
                    : {patientAge !== null ? `${patientAge} tahun` : '—'} /{' '}
                    {visit.gender || patientProfile?.gender || '—'}
                  </td>
                </tr>
                {patientProfile?.birthDate && (
                  <tr>
                    <td className="py-1 font-semibold">Tanggal Lahir</td>
                    <td className="py-1">: {formatBirthDateId(patientProfile.birthDate)}</td>
                  </tr>
                )}
                {patientProfile?.nik && (
                  <tr>
                    <td className="py-1 font-semibold">NIK</td>
                    <td className="py-1 font-mono">: {patientProfile.nik}</td>
                  </tr>
                )}
                {occupation && (
                  <tr>
                    <td className="py-1 font-semibold">Pekerjaan / Sekolah</td>
                    <td className="py-1">: {occupation}</td>
                  </tr>
                )}
                <tr>
                  <td className="py-1 font-semibold">Alamat</td>
                  <td className="py-1">
                    : {patientProfile?.addressDetail ? `${patientProfile.addressDetail}, ` : ''}
                    Desa {visit.village}, Kec. Panceng, Kab. Gresik
                  </td>
                </tr>
              </tbody>
            </table>

            <p>
              Berdasarkan hasil pemeriksaan kesehatan pada tanggal{' '}
              <strong>{formatLongDateId(visit.sessionDate)}</strong>, pasien tersebut di atas dalam
              keadaan <strong>SAKIT</strong> dan memerlukan istirahat selama{' '}
              <strong>{restDays} hari</strong>, terhitung mulai tanggal{' '}
              <strong>{formatLongDateId(restStartDate)}</strong> sampai dengan{' '}
              <strong>{formatLongDateId(restEndDate)}</strong>.
            </p>
            {sickNote && <p className="text-slate-700">{sickNote}</p>}
            <p>
              Demikian surat keterangan sakit ini dibuat agar dapat dipergunakan sebagaimana mestinya.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-0.5">
              <p>Kepada Yth.</p>
              <p className="font-bold">Dokter {targetPoli}</p>
              <p className="font-bold">{targetHospital}</p>
              <p>Di Tempat</p>
            </div>

            <p>Dengan hormat, mohon pemeriksaan dan penanganan lebih lanjut terhadap pasien berikut:</p>
            <table className="w-full text-sm my-3">
              <tbody>
                <tr>
                  <td className="w-44 py-1 font-semibold">Nama Pasien / No. RM</td>
                  <td className="py-1">
                    : {visit.patientName} ({visit.rmNumber || patientProfile?.rmNumber || '—'})
                  </td>
                </tr>
                <tr>
                  <td className="py-1 font-semibold">Umur / Jenis Kelamin</td>
                  <td className="py-1">
                    : {patientAge !== null ? `${patientAge} tahun` : '—'} /{' '}
                    {visit.gender || patientProfile?.gender || '—'}
                  </td>
                </tr>
                {patientProfile?.nik && (
                  <tr>
                    <td className="py-1 font-semibold">NIK / Penjamin</td>
                    <td className="py-1">
                      : {patientProfile.nik} · {patientProfile.insuranceType || 'Umum'}
                      {patientProfile.bpjsNumber ? ` (${patientProfile.bpjsNumber})` : ''}
                    </td>
                  </tr>
                )}
                <tr>
                  <td className="py-1 font-semibold">Alamat</td>
                  <td className="py-1">
                    : Desa {visit.village}, Kec. Panceng, Kab. Gresik
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="border border-slate-300 rounded p-3 space-y-2 text-xs">
              <div>
                <p className="font-bold">Ringkasan Klinis &amp; Diagnosa Sementara:</p>
                <p className="whitespace-pre-line">{referralSummary}</p>
              </div>
              <div>
                <p className="font-bold">Tindakan / Terapi yang Sudah Diberikan:</p>
                <p>{referralTherapy}</p>
              </div>
            </div>

            <p>Atas perhatian dan kerja sama sejawat, kami ucapkan terima kasih.</p>
          </div>
        )}

        {/* Signature Block with Digital Signature & Doctor SIP */}
        <div className="mt-10 flex justify-end">
          <div className="w-72 text-center">
            <p>Tanggal {formatLongDateId(visit.sessionDate)}</p>
            <p className="font-semibold">Dokter Pemeriksa,</p>
            <div className="h-24 flex items-center justify-center my-1">
              {signatureDataUrl ? (
                <img
                  src={signatureDataUrl}
                  alt="Tanda tangan dokter"
                  className="max-h-20 object-contain"
                />
              ) : null}
            </div>
            <p className="font-bold underline underline-offset-4">
              {doctorNameInput || clinicProfile.clinicName || CLINIC_NAME}
            </p>
            <p className="text-xs font-mono mt-0.5">
              SIP: {doctorSipInput || '—'}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

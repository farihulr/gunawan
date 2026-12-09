import { useEffect, useRef, useState, type FormEvent } from 'react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { ChevronDown, UserPlus, X } from 'lucide-react';
import { BLOOD_TYPES, INSURANCE_TYPES } from '../constants/emr';
import {
  formatQueueNumber,
  generateTicketCode,
  isValidPhoneNumber,
  maskComplaint,
  maskName,
  maskPhone,
  normalizePhoneNumber,
  PANCENG_VILLAGES,
  type PancengVillage,
} from '../constants/panceng';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  MAX_ADDRESS_DETAIL_LENGTH,
  MAX_ALLERGIES_LENGTH,
  MAX_BPJS_NUMBER_LENGTH,
  MAX_CHRONIC_CONDITIONS_LENGTH,
  MAX_COMPLAINT_LENGTH,
  MAX_NIK_LENGTH,
  MAX_PATIENT_NAME_LENGTH,
  MIN_COMPLAINT_LENGTH,
  MIN_PATIENT_NAME_LENGTH,
  type BloodType,
  type InsuranceType,
  type PatientEmrProfile,
  type PatientGender,
  type StaffRole,
} from '../types/queue';
import { writeAuditLog } from '../utils/auditTrail';
import { fetchNextRmNumberFromServer, fetchSingleEmrProfile } from '../utils/emrCache';
import { applyNewRegistrationToSummary } from '../utils/queueSummary';

interface WalkInQueueModalProps {
  isOpen: boolean;
  sessionDate: string;
  initialPatient: PatientEmrProfile | null;
  existingEmrByPhone: Map<string, PatientEmrProfile>;
  onEmrProfileSaved?: (profile: PatientEmrProfile) => void;
  actorUid?: string;
  actorName?: string;
  actorRole?: StaffRole;
  onClose: () => void;
  onRegistered: (message: string) => void;
}

export function WalkInQueueModal({
  isOpen,
  sessionDate,
  initialPatient,
  existingEmrByPhone,
  onEmrProfileSaved,
  actorUid = '',
  actorName = '',
  actorRole = 'admin',
  onClose,
  onRegistered,
}: WalkInQueueModalProps) {
  const [phoneInput, setPhoneInput] = useState('');
  const [patientName, setPatientName] = useState('');
  const [gender, setGender] = useState<PatientGender>('Laki-laki');
  const [village, setVillage] = useState<PancengVillage | ''>('Prupuh');
  const [birthDate, setBirthDate] = useState('');
  const [nik, setNik] = useState('');
  const [bloodType, setBloodType] = useState<BloodType>('-');
  const [insuranceType, setInsuranceType] = useState<InsuranceType>('Umum');
  const [bpjsNumber, setBpjsNumber] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  const [allergies, setAllergies] = useState('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [complaint, setComplaint] = useState('');

  const [matchedExisting, setMatchedExisting] = useState<PatientEmrProfile | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const checkedPhoneRef = useRef<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setComplaint('');
    if (initialPatient) {
      setMatchedExisting(initialPatient);
      setPhoneInput(initialPatient.phone);
      setPatientName(initialPatient.patientName);
      setGender(initialPatient.gender);
      setVillage(initialPatient.village);
      setBirthDate(initialPatient.birthDate || '');
      setNik(initialPatient.nik || '');
      setBloodType(initialPatient.bloodType || '-');
      setInsuranceType(initialPatient.insuranceType || 'Umum');
      setBpjsNumber(initialPatient.bpjsNumber || '');
      setAddressDetail(initialPatient.addressDetail || '');
      setAllergies(initialPatient.allergies || '');
      setChronicConditions(initialPatient.chronicConditions || '');
    } else {
      setMatchedExisting(null);
      setPhoneInput('');
      setPatientName('');
      setGender('Laki-laki');
      setVillage('');
      setBirthDate('');
      setNik('');
      setBloodType('-');
      setInsuranceType('Umum');
      setBpjsNumber('');
      setAddressDetail('');
      setAllergies('');
      setChronicConditions('');
    }
  }, [isOpen, initialPatient]);

  const applyMatchedProfile = (found: PatientEmrProfile) => {
    setMatchedExisting(found);
    setPatientName(found.patientName);
    setGender(found.gender);
    setVillage(found.village);
    setBirthDate(found.birthDate || '');
    setNik(found.nik || '');
    setBloodType(found.bloodType || '-');
    setInsuranceType(found.insuranceType || 'Umum');
    setBpjsNumber(found.bpjsNumber || '');
    setAddressDetail(found.addressDetail || '');
    setAllergies(found.allergies || '');
    setChronicConditions(found.chronicConditions || '');
  };

  useEffect(() => {
    if (!isOpen) return;
    checkedPhoneRef.current = '';
    const norm = normalizePhoneNumber(phoneInput);
    if (initialPatient || !isValidPhoneNumber(norm)) return;
    const cached = existingEmrByPhone.get(norm);
    if (cached) {
      applyMatchedProfile(cached);
      checkedPhoneRef.current = norm;
      return;
    }
    if (norm.length < 10 || checkedPhoneRef.current === norm) return;
    const timer = window.setTimeout(() => {
      checkedPhoneRef.current = norm;
      void fetchSingleEmrProfile(norm).then((found) => {
        if (found) {
          applyMatchedProfile(found);
          onEmrProfileSaved?.(found);
        }
      });
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, phoneInput, initialPatient]);

  if (!isOpen) return null;

  const handlePhoneInputChange = (val: string) => {
    setPhoneInput(val);
    setErrorMsg(null);
    const norm = normalizePhoneNumber(val);
    const found = existingEmrByPhone.get(norm);
    if (found) {
      applyMatchedProfile(found);
      checkedPhoneRef.current = norm;
    } else if (matchedExisting && matchedExisting.phone !== norm) {
      setMatchedExisting(null);
      checkedPhoneRef.current = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const normalizedPhone = normalizePhoneNumber(phoneInput);
    if (!isValidPhoneNumber(normalizedPhone)) {
      setErrorMsg('Nomor HP/WA tidak valid (9–15 angka).');
      return;
    }

    const cleanName = patientName.trim().slice(0, MAX_PATIENT_NAME_LENGTH);
    if (cleanName.length < MIN_PATIENT_NAME_LENGTH) {
      setErrorMsg('Nama pasien minimal 2 huruf.');
      return;
    }
    if (!village || !PANCENG_VILLAGES.includes(village)) {
      setErrorMsg('Pilih desa asal di Kecamatan Panceng.');
      return;
    }
    const cleanComplaint = complaint.trim().slice(0, MAX_COMPLAINT_LENGTH);
    if (cleanComplaint.length < MIN_COMPLAINT_LENGTH) {
      setErrorMsg('Keluhan utama minimal 3 huruf.');
      return;
    }

    const cleanNik = nik.replace(/\D/g, '').slice(0, MAX_NIK_LENGTH);
    setSubmitting(true);
    try {
      const existingOnServer =
        matchedExisting ?? (await fetchSingleEmrProfile(normalizedPhone));
      const cachedRms = Array.from(existingEmrByPhone.values()).map((p) => p.rmNumber);
      const rmNumber =
        existingOnServer?.rmNumber ||
        (await fetchNextRmNumberFromServer(cachedRms));

      const ticketCode = generateTicketCode();
      const assignedQueueNumber = await runTransaction(db, async (tx) => {
        const sessionRef = doc(db, 'clinicSessions', sessionDate);
        const profileRef = doc(db, 'patientProfiles', normalizedPhone);
        const emrRef = doc(db, 'patientEmrProfiles', normalizedPhone);
        const summaryRef = doc(db, 'queue_summary', sessionDate);

        const [sessionSnap, profileSnap, emrSnap, summarySnap] = await Promise.all([
          tx.get(sessionRef),
          tx.get(profileRef),
          tx.get(emrRef),
          tx.get(summaryRef),
        ]);

        const currentLast = sessionSnap.exists()
          ? Number(sessionSnap.data().lastQueueNumber || 0)
          : 0;
        const nextNumber = currentLast + 1;
        const regId = `${sessionDate}_${nextNumber}`;
        const regRef = doc(db, 'registrations', regId);
        const publicRef = doc(db, 'publicQueue', regId);

        if (sessionSnap.exists()) {
          tx.update(sessionRef, {
            lastQueueNumber: nextNumber,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(sessionRef, {
            sessionDate,
            lastQueueNumber: nextNumber,
            currentServingNumber: 0,
            lastServedNumber: 0,
            servedCount: 0,
            isOpen: true,
            updatedAt: serverTimestamp(),
          });
        }

        if (!profileSnap.exists()) {
          tx.set(profileRef, {
            phone: normalizedPhone,
            patientName: cleanName,
            gender,
            village,
            lastSessionDate: sessionDate,
            lastQueueNumber: nextNumber,
            lastRegisteredAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(profileRef, {
            patientName: cleanName,
            gender,
            village,
            lastSessionDate: sessionDate,
            lastQueueNumber: nextNumber,
            lastRegisteredAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const emrUpdatePayload = {
          rmNumber,
          patientName: cleanName,
          gender,
          village,
          nik: cleanNik,
          birthDate: birthDate.trim().slice(0, 10),
          bloodType,
          addressDetail: addressDetail.trim().slice(0, MAX_ADDRESS_DETAIL_LENGTH),
          allergies: allergies.trim().slice(0, MAX_ALLERGIES_LENGTH),
          chronicConditions: chronicConditions.trim().slice(0, MAX_CHRONIC_CONDITIONS_LENGTH),
          insuranceType,
          bpjsNumber: bpjsNumber.trim().slice(0, MAX_BPJS_NUMBER_LENGTH),
          updatedAt: serverTimestamp(),
        };

        if (!emrSnap.exists()) {
          tx.set(emrRef, {
            phone: normalizedPhone,
            ...emrUpdatePayload,
            createdAt: serverTimestamp(),
          });
        } else {
          tx.update(emrRef, emrUpdatePayload);
        }

        tx.set(regRef, {
          sessionDate,
          queueNumber: nextNumber,
          rmNumber,
          phone: normalizedPhone,
          patientName: cleanName,
          gender,
          village,
          complaint: cleanComplaint,
          status: 'waiting',
          ticketCode,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const maskedPatientName = maskName(cleanName);
        const maskedPatientPhone = maskPhone(normalizedPhone);

        tx.set(publicRef, {
          sessionDate,
          queueNumber: nextNumber,
          maskedName: maskedPatientName,
          maskedPhone: maskedPatientPhone,
          maskedComplaint: maskComplaint(),
          gender,
          village,
          status: 'waiting',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(
          summaryRef,
          applyNewRegistrationToSummary(
            summarySnap.exists() ? (summarySnap.data() as Record<string, unknown>) : null,
            sessionDate,
            {
              queueNumber: nextNumber,
              maskedName: maskedPatientName,
              maskedPhone: maskedPatientPhone,
              gender,
              village,
              status: 'waiting',
            },
            nextNumber
          )
        );

        return nextNumber;
      });

      onEmrProfileSaved?.({
        phone: normalizedPhone,
        rmNumber,
        patientName: cleanName,
        gender,
        village,
        nik: cleanNik,
        birthDate: birthDate.trim().slice(0, 10),
        bloodType,
        addressDetail: addressDetail.trim().slice(0, MAX_ADDRESS_DETAIL_LENGTH),
        allergies: allergies.trim().slice(0, MAX_ALLERGIES_LENGTH),
        chronicConditions: chronicConditions.trim().slice(0, MAX_CHRONIC_CONDITIONS_LENGTH),
        insuranceType,
        bpjsNumber: bpjsNumber.trim().slice(0, MAX_BPJS_NUMBER_LENGTH),
        satusehatIhsNumber: matchedExisting?.satusehatIhsNumber || '',
        createdAt: matchedExisting?.createdAt ?? new Date(),
        updatedAt: new Date(),
      });

      if (actorUid) {
        void writeAuditLog({
          registrationId: `${sessionDate}_${assignedQueueNumber}`,
          patientPhone: normalizedPhone,
          patientName: cleanName,
          rmNumber,
          action: 'register',
          actorUid,
          actorName: actorName || 'Petugas Loket',
          actorRole,
          summary: `Pendaftaran loket Antrian No. ${formatQueueNumber(assignedQueueNumber)} · Keluhan: ${cleanComplaint}`,
          changedFields: ['queueNumber', 'rmNumber', 'complaint', 'status'],
        });
      }

      onRegistered(
        `Pasien ${cleanName} (${rmNumber}) terdaftar ke Antrian No. ${formatQueueNumber(assignedQueueNumber)}.`
      );
      onClose();
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `registrations/${sessionDate}`);
      } catch {
        // Structured error logged above for diagnostics
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
        setErrorMsg(
          'Izin akses ditolak saat menyimpan RM & antrian. Pastikan Anda masuk sebagai Admin, Dokter, atau Suster.'
        );
      } else if (msg.includes('Quota exceeded')) {
        setErrorMsg('Kuota harian database tercapai. Silakan coba lagi besok.');
      } else {
        setErrorMsg('Gagal menyimpan RM & mendaftarkan antrian. Periksa koneksi lalu coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkin-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl lg:max-w-3xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto p-5 sm:p-6 lg:p-7 space-y-4 lg:space-y-5"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-teal-700">
              <UserPlus className="w-4 h-4" />
              <span className="text-xs font-bold uppercase tracking-wide">
                Pendaftaran Loket &amp; Rekam Medis
              </span>
            </div>
            <h3 id="walkin-modal-title" className="text-base sm:text-lg font-bold text-slate-900">
              {matchedExisting
                ? `Daftarkan Pasien Lama (${matchedExisting.rmNumber})`
                : 'Daftar Pasien Baru / Walk-in ke Antrian'}
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup form pendaftaran"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="wi-phone" className="block text-xs font-semibold text-slate-700">
                Nomor HP / WhatsApp (ID Pasien) *
              </label>
              <input
                id="wi-phone"
                type="tel"
                inputMode="numeric"
                required
                value={phoneInput}
                onChange={(e) => handlePhoneInputChange(e.target.value)}
                placeholder="08123456xxxx"
                className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="wi-name" className="block text-xs font-semibold text-slate-700">
                Nama Lengkap Pasien *
              </label>
              <input
                id="wi-name"
                type="text"
                required
                minLength={MIN_PATIENT_NAME_LENGTH}
                maxLength={MAX_PATIENT_NAME_LENGTH}
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Nama sesuai KTP"
                className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <span className="block text-xs font-semibold text-slate-700">Jenis Kelamin *</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['Laki-laki', 'Perempuan'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGender(g)}
                    className={`min-h-[44px] px-2 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                      gender === g
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="wi-village" className="block text-xs font-semibold text-slate-700">
                Desa (Kec. Panceng) *
              </label>
              <div className="relative">
                <select
                  id="wi-village"
                  required
                  value={village}
                  onChange={(e) => setVillage(e.target.value as PancengVillage | '')}
                  className="w-full min-h-[44px] pl-3 pr-8 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 appearance-none focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                >
                  <option value="">-- Pilih Desa --</option>
                  {PANCENG_VILLAGES.map((d) => (
                    <option key={d} value={d}>
                      Desa {d}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="wi-dob" className="block text-xs font-semibold text-slate-700">
                Tanggal Lahir
              </label>
              <input
                id="wi-dob"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="wi-nik" className="block text-xs font-semibold text-slate-700">
                NIK (16 digit, opsional)
              </label>
              <input
                id="wi-nik"
                type="text"
                inputMode="numeric"
                maxLength={MAX_NIK_LENGTH}
                value={nik}
                onChange={(e) => setNik(e.target.value.replace(/\D/g, ''))}
                placeholder="3525xxxxxxxxxxxx"
                className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="wi-blood" className="block text-xs font-semibold text-slate-700">
                Gol. Darah
              </label>
              <select
                id="wi-blood"
                value={bloodType}
                onChange={(e) => setBloodType(e.target.value as BloodType)}
                className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
              >
                {BLOOD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt === '-' ? 'Belum diketahui' : bt}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="wi-ins" className="block text-xs font-semibold text-slate-700">
                Penjamin
              </label>
              <select
                id="wi-ins"
                value={insuranceType}
                onChange={(e) => setInsuranceType(e.target.value as InsuranceType)}
                className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
              >
                {INSURANCE_TYPES.map((ins) => (
                  <option key={ins} value={ins}>
                    {ins}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="wi-allergies" className="block text-xs font-semibold text-slate-700">
                Riwayat Alergi Obat / Makanan
              </label>
              <input
                id="wi-allergies"
                type="text"
                maxLength={MAX_ALLERGIES_LENGTH}
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
                placeholder="Kosongkan jika tidak ada alergi"
                className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="wi-chronic" className="block text-xs font-semibold text-slate-700">
                Penyakit Penyerta / Kronis
              </label>
              <input
                id="wi-chronic"
                type="text"
                maxLength={MAX_CHRONIC_CONDITIONS_LENGTH}
                value={chronicConditions}
                onChange={(e) => setChronicConditions(e.target.value)}
                placeholder="Misal: Hipertensi, Diabetes"
                className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="wi-complaint" className="block text-xs font-semibold text-slate-700">
              Keluhan Utama Kunjungan Hari Ini *
            </label>
            <textarea
              id="wi-complaint"
              required
              rows={2}
              minLength={MIN_COMPLAINT_LENGTH}
              maxLength={MAX_COMPLAINT_LENGTH}
              value={complaint}
              onChange={(e) => setComplaint(e.target.value)}
              placeholder="Contoh: Demam dan batuk sejak kemarin sore"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white resize-none"
            />
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              <span>{submitting ? 'Mendaftarkan...' : 'Simpan RM & Masuk Antrian'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

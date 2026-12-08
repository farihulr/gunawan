import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Pencil,
  Printer,
  Save,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  BLOOD_TYPES,
  calculateAgeYears,
  calculateBmi,
  formatBirthDateId,
  getNextRmNumber,
  INSURANCE_TYPES,
} from '../constants/emr';
import {
  CLINIC_ADDRESS_FULL,
  CLINIC_NAME,
  formatDateTimeWib,
  formatQueueNumber,
  formatRupiah,
  formatSessionDateShort,
  isValidPhoneNumber,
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
  MAX_NIK_LENGTH,
  MAX_PATIENT_NAME_LENGTH,
  MIN_PATIENT_NAME_LENGTH,
  type BloodType,
  type InsuranceType,
  type PatientEmrProfile,
  type PatientGender,
  type PatientRegistration,
  type RegistrationStatus,
  type StaffRole,
} from '../types/queue';

interface RekamMedisViewProps {
  emrProfiles: PatientEmrProfile[];
  loadingEmrProfiles: boolean;
  staffRole: StaffRole;
  statusLabels: Record<RegistrationStatus, string>;
  statusClasses: Record<RegistrationStatus, string>;
  onOpenWalkInForPatient: (patient: PatientEmrProfile | null) => void;
  mapRegistrationDoc: (docSnap: { id: string; data: () => Record<string, any> }) => PatientRegistration;
}

type EmrFilter = 'all' | 'allergies' | 'chronic' | 'bpjs';

export function RekamMedisView({
  emrProfiles,
  loadingEmrProfiles,
  staffRole,
  statusLabels,
  statusClasses,
  onOpenWalkInForPatient,
  mapRegistrationDoc,
}: RekamMedisViewProps) {
  const canEditEmr = staffRole === 'admin' || staffRole === 'suster' || staffRole === 'dokter';

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<EmrFilter>('all');
  const [directoryPage, setDirectoryPage] = useState(1);
  const [selectedPhone, setSelectedPhone] = useState<string>('');

  const [visits, setVisits] = useState<PatientRegistration[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(false);

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isCreatingNewRm, setIsCreatingNewRm] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Form states for Edit / Create Master RM
  const [formPhone, setFormPhone] = useState('');
  const [formName, setFormName] = useState('');
  const [formGender, setFormGender] = useState<PatientGender>('Laki-laki');
  const [formVillage, setFormVillage] = useState<PancengVillage>('Prupuh');
  const [formNik, setFormNik] = useState('');
  const [formBirthDate, setFormBirthDate] = useState('');
  const [formBloodType, setFormBloodType] = useState<BloodType>('-');
  const [formAddressDetail, setFormAddressDetail] = useState('');
  const [formAllergies, setFormAllergies] = useState('');
  const [formChronic, setFormChronic] = useState('');
  const [formInsurance, setFormInsurance] = useState<InsuranceType>('Umum');
  const [formBpjs, setFormBpjs] = useState('');

  const emrStats = useMemo(() => {
    let withAllergy = 0;
    let withChronic = 0;
    let withBpjs = 0;
    for (const p of emrProfiles) {
      if (p.allergies?.trim()) withAllergy++;
      if (p.chronicConditions?.trim()) withChronic++;
      if (p.insuranceType === 'BPJS Kesehatan') withBpjs++;
    }
    return {
      total: emrProfiles.length,
      withAllergy,
      withChronic,
      withBpjs,
    };
  }, [emrProfiles]);

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return emrProfiles.filter((p) => {
      if (filterMode === 'allergies' && !p.allergies?.trim()) return false;
      if (filterMode === 'chronic' && !p.chronicConditions?.trim()) return false;
      if (filterMode === 'bpjs' && p.insuranceType !== 'BPJS Kesehatan') return false;
      if (!q) return true;
      return (
        p.rmNumber.toLowerCase().includes(q) ||
        p.patientName.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.village.toLowerCase().includes(q) ||
        (p.nik || '').toLowerCase().includes(q) ||
        (p.allergies || '').toLowerCase().includes(q) ||
        (p.chronicConditions || '').toLowerCase().includes(q)
      );
    });
  }, [emrProfiles, filterMode, searchQuery]);

  const EMR_PAGE_SIZE = 10;

  useEffect(() => {
    setDirectoryPage(1);
  }, [searchQuery, filterMode]);

  const totalDirectoryPages = Math.max(1, Math.ceil(filteredProfiles.length / EMR_PAGE_SIZE));
  const safeDirectoryPage = Math.min(directoryPage, totalDirectoryPages);
  const directoryStartIndex = (safeDirectoryPage - 1) * EMR_PAGE_SIZE;
  const paginatedProfiles = useMemo(
    () =>
      filteredProfiles.slice(
        directoryStartIndex,
        directoryStartIndex + EMR_PAGE_SIZE
      ),
    [filteredProfiles, directoryStartIndex]
  );

  // Select first patient automatically when list loads
  useEffect(() => {
    if (!selectedPhone && filteredProfiles.length > 0 && !isCreatingNewRm) {
      setSelectedPhone(filteredProfiles[0].phone);
    }
  }, [filteredProfiles, selectedPhone, isCreatingNewRm]);

  const selectedPatient = useMemo(
    () => emrProfiles.find((p) => p.phone === selectedPhone) ?? null,
    [emrProfiles, selectedPhone]
  );

  // Load chronological SOAP visits whenever selected patient changes
  useEffect(() => {
    if (!selectedPatient) {
      setVisits([]);
      return;
    }

    let cancelled = false;
    const loadVisits = async () => {
      setLoadingVisits(true);
      try {
        const q = query(
          collection(db, 'registrations'),
          where('phone', '==', selectedPatient.phone),
          limit(50)
        );
        const snap = await getDocs(q);
        if (cancelled) return;
        const rows = snap.docs.map((d) => mapRegistrationDoc(d));
        rows.sort((a, b) => {
          const dateCmp = b.sessionDate.localeCompare(a.sessionDate);
          if (dateCmp !== 0) return dateCmp;
          const timeA = a.createdAt?.getTime() ?? 0;
          const timeB = b.createdAt?.getTime() ?? 0;
          if (timeB !== timeA) return timeB - timeA;
          return b.queueNumber - a.queueNumber;
        });
        setVisits(rows);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'registrations');
      } finally {
        if (!cancelled) setLoadingVisits(false);
      }
    };

    void loadVisits();
    return () => {
      cancelled = true;
    };
  }, [selectedPatient, mapRegistrationDoc]);

  const startEditPatient = (patient: PatientEmrProfile) => {
    setIsCreatingNewRm(false);
    setIsEditingProfile(true);
    setProfileFeedback(null);
    setFormPhone(patient.phone);
    setFormName(patient.patientName);
    setFormGender(patient.gender);
    setFormVillage(patient.village);
    setFormNik(patient.nik || '');
    setFormBirthDate(patient.birthDate || '');
    setFormBloodType(patient.bloodType || '-');
    setFormAddressDetail(patient.addressDetail || '');
    setFormAllergies(patient.allergies || '');
    setFormChronic(patient.chronicConditions || '');
    setFormInsurance(patient.insuranceType || 'Umum');
    setFormBpjs(patient.bpjsNumber || '');
  };

  const startCreateNewRm = () => {
    setIsCreatingNewRm(true);
    setIsEditingProfile(false);
    setProfileFeedback(null);
    setFormPhone('');
    setFormName('');
    setFormGender('Laki-laki');
    setFormVillage('Prupuh');
    setFormNik('');
    setFormBirthDate('');
    setFormBloodType('-');
    setFormAddressDetail('');
    setFormAllergies('');
    setFormChronic('');
    setFormInsurance('Umum');
    setFormBpjs('');
  };

  const handleSaveMasterRm = async (e: FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);

    const normalizedPhone = normalizePhoneNumber(formPhone);
    if (!isValidPhoneNumber(normalizedPhone)) {
      setProfileFeedback({
        type: 'error',
        text: 'Nomor HP/WA tidak valid (9–15 angka).',
      });
      return;
    }

    const cleanName = formName.trim().slice(0, MAX_PATIENT_NAME_LENGTH);
    if (cleanName.length < MIN_PATIENT_NAME_LENGTH) {
      setProfileFeedback({ type: 'error', text: 'Nama pasien minimal 2 huruf.' });
      return;
    }

    const cleanNik = formNik.replace(/\D/g, '').slice(0, MAX_NIK_LENGTH);
    if (cleanNik.length > 0 && cleanNik.length !== 16) {
      setProfileFeedback({
        type: 'error',
        text: 'NIK harus 16 digit angka (atau kosongkan jika belum ada).',
      });
      return;
    }

    if (isCreatingNewRm && emrProfiles.some((p) => p.phone === normalizedPhone)) {
      setProfileFeedback({
        type: 'error',
        text: 'Nomor HP ini sudah memiliki Nomor Rekam Medis. Pilih pasien tersebut dari daftar.',
      });
      return;
    }

    const rmNumber = isCreatingNewRm
      ? getNextRmNumber(emrProfiles.map((p) => p.rmNumber))
      : selectedPatient?.rmNumber || getNextRmNumber(emrProfiles.map((p) => p.rmNumber));

    setSavingProfile(true);
    try {
      const batch = writeBatch(db);
      const emrRef = doc(db, 'patientEmrProfiles', normalizedPhone);
      const emrPayload = {
        phone: normalizedPhone,
        rmNumber,
        patientName: cleanName,
        gender: formGender,
        village: formVillage,
        nik: cleanNik,
        birthDate: formBirthDate.trim().slice(0, 10),
        bloodType: formBloodType,
        addressDetail: formAddressDetail.trim().slice(0, MAX_ADDRESS_DETAIL_LENGTH),
        allergies: formAllergies.trim().slice(0, MAX_ALLERGIES_LENGTH),
        chronicConditions: formChronic.trim().slice(0, MAX_CHRONIC_CONDITIONS_LENGTH),
        insuranceType: formInsurance,
        bpjsNumber: formBpjs.trim().slice(0, MAX_BPJS_NUMBER_LENGTH),
        updatedAt: serverTimestamp(),
      };

      if (isCreatingNewRm) {
        batch.set(emrRef, {
          ...emrPayload,
          createdAt: serverTimestamp(),
        });
      } else {
        batch.update(emrRef, emrPayload);
      }

      await batch.commit();
      setSelectedPhone(normalizedPhone);
      setIsCreatingNewRm(false);
      setIsEditingProfile(false);
      setProfileFeedback({
        type: 'success',
        text: `Data Rekam Medis ${rmNumber} (${cleanName}) berhasil disimpan.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `patientEmrProfiles/${normalizedPhone}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const ageYears = calculateAgeYears(selectedPatient?.birthDate);

  return (
    <div className="space-y-5">
      {/* EMR Summary Strip + Primary Action */}
      <section className="no-print bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 lg:px-7 lg:py-6 space-y-4 lg:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg lg:text-xl font-bold text-slate-900">
              Buku Induk &amp; Rekam Medis Elektronik (RME)
            </h3>
            <p className="text-xs lg:text-sm text-slate-500">
              Master data pasien berstandar Nomor RM, alergi klinis, riwayat penyakit, dan arsip SOAP.
            </p>
          </div>
          {canEditEmr && (
            <div className="flex flex-wrap items-center gap-2 lg:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={startCreateNewRm}
                className="min-h-[42px] lg:min-h-[44px] px-3.5 lg:px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FileText className="w-4 h-4" />
                <span>+ Pasien Baru (RM)</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenWalkInForPatient(selectedPatient)}
                className="min-h-[42px] lg:min-h-[44px] px-4 lg:px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>+ Daftar Antrian Hari Ini</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 lg:gap-4 pt-3 border-t border-slate-100">
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 lg:p-4">
            <p className="text-[11px] lg:text-xs text-slate-500">Total Pasien (No. RM)</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-slate-900">
              {emrStats.total}
            </p>
          </div>
          <div className="bg-rose-50/70 border border-rose-200/80 rounded-xl p-3 lg:p-4">
            <p className="text-[11px] lg:text-xs text-rose-800">Memiliki Alergi</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-rose-900">
              {emrStats.withAllergy}
            </p>
          </div>
          <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-3 lg:p-4">
            <p className="text-[11px] lg:text-xs text-amber-800">Penyakit Kronis</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-amber-900">
              {emrStats.withChronic}
            </p>
          </div>
          <div className="bg-teal-50/70 border border-teal-200/80 rounded-xl p-3 lg:p-4">
            <p className="text-[11px] lg:text-xs text-teal-800">Peserta BPJS</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-teal-900">
              {emrStats.withBpjs}
            </p>
          </div>
        </div>
      </section>

      {/* Master-Detail EMR Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Left: Patient Directory */}
        <section className="no-print lg:col-span-5 xl:col-span-4 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 lg:sticky lg:top-6 space-y-3.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari No. RM, nama, NIK, HP, desa, alergi..."
              className="w-full min-h-[42px] lg:min-h-[44px] pl-10 pr-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto lg:overflow-visible lg:flex-wrap">
            {(
              [
                ['all', `Semua (${emrProfiles.length})`],
                ['allergies', `Alergi (${emrStats.withAllergy})`],
                ['chronic', `Kronis (${emrStats.withChronic})`],
                ['bpjs', `BPJS (${emrStats.withBpjs})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`min-h-[34px] px-2.5 py-1 text-[11px] lg:text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loadingEmrProfiles ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Memuat buku induk rekam medis...
            </div>
          ) : filteredProfiles.length === 0 ? (
            <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-xl">
              <Users className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">
                Tidak ada data pasien RM yang cocok.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100">
                {paginatedProfiles.map((patient) => {
                  const isSelected = !isCreatingNewRm && selectedPhone === patient.phone;
                  const pAge = calculateAgeYears(patient.birthDate);
                  return (
                    <button
                      key={patient.phone}
                      type="button"
                      onClick={() => {
                        setIsCreatingNewRm(false);
                        setIsEditingProfile(false);
                        setProfileFeedback(null);
                        setSelectedPhone(patient.phone);
                      }}
                      className={`w-full text-left py-3 lg:py-3.5 px-3 rounded-xl transition-colors flex items-start justify-between gap-2.5 ${
                        isSelected ? 'bg-teal-50/90 border border-teal-200' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] lg:text-xs font-bold text-teal-800">
                            {patient.rmNumber}
                          </span>
                          <span className="text-xs text-slate-300">·</span>
                          <span className="text-sm lg:text-[15px] font-bold text-slate-900 truncate">
                            {patient.patientName}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 truncate">
                          {patient.gender}
                          {pAge !== null ? ` · ${pAge} thn` : ''} · Desa {patient.village}
                        </p>
                        <p className="text-[11px] lg:text-xs font-mono text-slate-500 tabular-nums">
                          {patient.phone}
                          {patient.insuranceType === 'BPJS Kesehatan' ? ' · BPJS' : ''}
                        </p>
                      </div>
                      {patient.allergies?.trim() && (
                        <span
                          title={`Alergi: ${patient.allergies}`}
                          className="text-[10px] font-semibold text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded shrink-0"
                        >
                          Alergi
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="tabular-nums">
                  {directoryStartIndex + 1}–
                  {Math.min(directoryStartIndex + EMR_PAGE_SIZE, filteredProfiles.length)} dari{' '}
                  {filteredProfiles.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeDirectoryPage <= 1}
                    onClick={() => setDirectoryPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="min-w-[34px] min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 inline-flex items-center justify-center transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-1.5 font-mono font-semibold text-slate-800 tabular-nums">
                    {safeDirectoryPage}/{totalDirectoryPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeDirectoryPage >= totalDirectoryPages}
                    onClick={() => setDirectoryPage((p) => Math.min(totalDirectoryPages, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="min-w-[34px] min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 inline-flex items-center justify-center transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right: Patient EMR Dossier or Create/Edit Form */}
        <section className="lg:col-span-7 xl:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-5 lg:space-y-6">
          {(isCreatingNewRm || isEditingProfile) && canEditEmr ? (
            <form onSubmit={handleSaveMasterRm} className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h4 className="text-base font-bold text-slate-900">
                    {isCreatingNewRm
                      ? 'Buat Rekam Medis Pasien Baru'
                      : `Edit Master Data · ${selectedPatient?.rmNumber}`}
                  </h4>
                  <p className="text-xs text-slate-500">
                    Lengkapi biodata identitas, penjamin, serta catatan alergi &amp; riwayat kronis.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingNewRm(false);
                    setIsEditingProfile(false);
                  }}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nomor HP / WhatsApp *
                  </label>
                  <input
                    type="tel"
                    required
                    disabled={!isCreatingNewRm}
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="08123456xxxx"
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 disabled:opacity-70 border border-slate-300 rounded-xl font-mono text-sm text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Lengkap Pasien *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={MIN_PATIENT_NAME_LENGTH}
                    maxLength={MAX_PATIENT_NAME_LENGTH}
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900"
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
                        onClick={() => setFormGender(g)}
                        className={`min-h-[42px] px-2 py-1.5 rounded-xl border text-xs font-semibold ${
                          formGender === g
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
                  <label className="block text-xs font-semibold text-slate-700">Tanggal Lahir</label>
                  <input
                    type="date"
                    value={formBirthDate}
                    onChange={(e) => setFormBirthDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Golongan Darah</label>
                  <select
                    value={formBloodType}
                    onChange={(e) => setFormBloodType(e.target.value as BloodType)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  >
                    {BLOOD_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt === '-' ? 'Belum diketahui' : bt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">NIK (16 Digit)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={MAX_NIK_LENGTH}
                    value={formNik}
                    onChange={(e) => setFormNik(e.target.value.replace(/\D/g, ''))}
                    placeholder="3525xxxxxxxxxxxx"
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Desa (Kec. Panceng) *
                  </label>
                  <div className="relative">
                    <select
                      value={formVillage}
                      onChange={(e) => setFormVillage(e.target.value as PancengVillage)}
                      className="w-full min-h-[42px] pl-3 pr-8 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 appearance-none"
                    >
                      {PANCENG_VILLAGES.map((d) => (
                        <option key={d} value={d}>
                          Desa {d}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Alamat Lengkap (Dusun / RT-RW)
                </label>
                <input
                  type="text"
                  maxLength={MAX_ADDRESS_DETAIL_LENGTH}
                  value={formAddressDetail}
                  onChange={(e) => setFormAddressDetail(e.target.value)}
                  placeholder="Contoh: Dusun Krajan RT 02 / RW 01"
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Penjamin</label>
                  <select
                    value={formInsurance}
                    onChange={(e) => setFormInsurance(e.target.value as InsuranceType)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  >
                    {INSURANCE_TYPES.map((ins) => (
                      <option key={ins} value={ins}>
                        {ins}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    No. Kartu BPJS / Asuransi
                  </label>
                  <input
                    type="text"
                    maxLength={MAX_BPJS_NUMBER_LENGTH}
                    value={formBpjs}
                    onChange={(e) => setFormBpjs(e.target.value)}
                    placeholder="Kosongkan jika Umum"
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-rose-800">
                    Alergi Obat / Makanan (Penting)
                  </label>
                  <input
                    type="text"
                    maxLength={MAX_ALLERGIES_LENGTH}
                    value={formAllergies}
                    onChange={(e) => setFormAllergies(e.target.value)}
                    placeholder="Misal: Amoxicillin, Sulfa, Udang"
                    className="w-full min-h-[42px] px-3 py-2 bg-rose-50/40 border border-rose-200 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Riwayat Penyakit Kronis / Dahulu
                  </label>
                  <input
                    type="text"
                    maxLength={MAX_CHRONIC_CONDITIONS_LENGTH}
                    value={formChronic}
                    onChange={(e) => setFormChronic(e.target.value)}
                    placeholder="Misal: Hipertensi, Diabetes Mellitus"
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
              </div>

              {profileFeedback && (
                <p
                  className={`text-xs font-medium rounded-xl px-3.5 py-2 border ${
                    profileFeedback.type === 'success'
                      ? 'text-teal-800 bg-teal-50 border-teal-200'
                      : 'text-rose-800 bg-rose-50 border-rose-200'
                  }`}
                >
                  {profileFeedback.text}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={() => {
                    setIsCreatingNewRm(false);
                    setIsEditingProfile(false);
                  }}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingProfile ? 'Menyimpan...' : 'Simpan Data RM'}</span>
                </button>
              </div>
            </form>
          ) : !selectedPatient ? (
            <div className="py-16 text-center space-y-2">
              <FileText className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                Pilih pasien dari daftar untuk melihat Rekam Medis lengkap
              </p>
              <p className="text-xs text-slate-500">
                Atau klik &ldquo;+ Pasien Baru (RM)&rdquo; untuk mendaftarkan berkas rekam medis baru.
              </p>
            </div>
          ) : (
            <div className="space-y-5 emr-print-sheet">
              {/* Printable Clinic Header (visible only when printing) */}
              <div className="hidden print:flex justify-between items-start border-b-2 border-slate-900 pb-3 mb-4">
                <div>
                  <h1 className="text-lg font-bold">{CLINIC_NAME}</h1>
                  <p className="text-xs">{CLINIC_ADDRESS_FULL}</p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-bold">RINGKASAN REKAM MEDIS ELEKTRONIK</p>
                  <p>No. RM: {selectedPatient.rmNumber}</p>
                </div>
              </div>

              {/* Dossier Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-md">
                      {selectedPatient.rmNumber}
                    </span>
                    <span className="text-xs text-slate-500">
                      {selectedPatient.insuranceType || 'Umum'}
                      {selectedPatient.bpjsNumber ? ` · ${selectedPatient.bpjsNumber}` : ''}
                    </span>
                  </div>
                  <h4 className="text-lg sm:text-xl lg:text-2xl font-bold text-slate-900">
                    {selectedPatient.patientName}
                  </h4>
                  <p className="text-xs lg:text-sm text-slate-600">
                    {selectedPatient.gender}
                    {ageYears !== null ? ` · ${ageYears} tahun` : ''}
                    {selectedPatient.birthDate
                      ? ` (Lahir ${formatBirthDateId(selectedPatient.birthDate)})`
                      : ''}
                    {selectedPatient.bloodType && selectedPatient.bloodType !== '-'
                      ? ` · Gol. Darah ${selectedPatient.bloodType}`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[38px] lg:min-h-[42px] px-3 lg:px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak RM</span>
                  </button>
                  {canEditEmr && (
                    <>
                      <button
                        type="button"
                        onClick={() => startEditPatient(selectedPatient)}
                        className="min-h-[38px] lg:min-h-[42px] px-3 lg:px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Biodata</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWalkInForPatient(selectedPatient)}
                        className="min-h-[38px] lg:min-h-[42px] px-3.5 lg:px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>Daftarkan Antrian</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {profileFeedback && (
                <p
                  className={`text-xs font-medium rounded-xl px-3.5 py-2 border no-print ${
                    profileFeedback.type === 'success'
                      ? 'text-teal-800 bg-teal-50 border-teal-200'
                      : 'text-rose-800 bg-rose-50 border-rose-200'
                  }`}
                >
                  {profileFeedback.text}
                </p>
              )}

              {/* Identity Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4 text-xs lg:text-[13px] bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 lg:p-4">
                <div>
                  <span className="text-slate-500 block">No. WhatsApp / HP</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {selectedPatient.phone}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">NIK</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {selectedPatient.nik || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Penjamin</span>
                  <span className="font-semibold text-slate-900">
                    {selectedPatient.insuranceType || 'Umum'}
                    {selectedPatient.bpjsNumber ? ` (${selectedPatient.bpjsNumber})` : ''}
                  </span>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <span className="text-slate-500 block">Alamat</span>
                  <span className="font-medium text-slate-900">
                    {selectedPatient.addressDetail ? `${selectedPatient.addressDetail}, ` : ''}
                    Desa {selectedPatient.village}, Kec. Panceng, Kab. Gresik
                  </span>
                </div>
              </div>

              {/* Clinical Alerts: Allergies & Chronic Conditions */}
              <div
                className={`rounded-xl p-3.5 lg:p-4 border text-xs lg:text-[13px] space-y-1 ${
                  selectedPatient.allergies?.trim()
                    ? 'bg-rose-50 border-rose-200 text-rose-950'
                    : 'bg-amber-50/60 border-amber-200/80 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Catatan Keamanan Klinis</span>
                </div>
                <p>
                  <strong>Alergi Obat/Makanan:</strong>{' '}
                  {selectedPatient.allergies?.trim() || 'Tidak ada catatan alergi'}
                </p>
                <p>
                  <strong>Riwayat Penyakit Kronis:</strong>{' '}
                  {selectedPatient.chronicConditions?.trim() || 'Tidak ada catatan kronis'}
                </p>
              </div>

              {/* Chronological SOAP Visits */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-sm lg:text-base font-bold text-slate-900">
                    Riwayat Kunjungan &amp; Catatan SOAP
                  </h5>
                  <span className="text-xs lg:text-[13px] text-slate-500 tabular-nums">
                    {visits.length} kunjungan tercatat
                  </span>
                </div>

                {loadingVisits ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Memuat riwayat kunjungan SOAP...
                  </p>
                ) : visits.length === 0 ? (
                  <div className="py-8 text-center border border-dashed border-slate-200 rounded-xl text-xs text-slate-500">
                    Belum ada catatan kunjungan pemeriksaan untuk pasien ini.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visits.map((v) => {
                      const bmi = calculateBmi(v.weightKg, v.heightCm);
                      return (
                        <article
                          key={v.id}
                          className="border border-slate-200 rounded-xl p-4 lg:p-5 space-y-2.5 lg:space-y-3 bg-white"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs lg:text-[13px] font-bold text-slate-900">
                                {formatSessionDateShort(v.sessionDate)}
                              </span>
                              <span className="font-mono text-[11px] lg:text-xs font-semibold text-slate-600">
                                Antrian No. {formatQueueNumber(v.queueNumber)}
                              </span>
                              <span className="text-[11px] lg:text-xs text-slate-400">
                                · {formatDateTimeWib(v.createdAt)}
                              </span>
                            </div>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${statusClasses[v.status]}`}
                            >
                              {statusLabels[v.status]}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 text-xs lg:text-[13px] leading-relaxed">
                            <div>
                              <span className="font-bold text-slate-800">S (Subjective): </span>
                              <span className="text-slate-700">{v.complaint}</span>
                              {v.anamnesis && (
                                <p className="text-slate-600 mt-0.5">Anamnesis: {v.anamnesis}</p>
                              )}
                            </div>

                            <div>
                              <span className="font-bold text-slate-800">O (Objective): </span>
                              <span className="font-mono text-slate-800 tabular-nums">
                                {[
                                  v.bloodPressure ? `TD ${v.bloodPressure} mmHg` : '',
                                  v.bodyTemperature ? `Suhu ${v.bodyTemperature}°C` : '',
                                  v.heartRate ? `Nadi ${v.heartRate}x/m` : '',
                                  v.respiratoryRate ? `RR ${v.respiratoryRate}x/m` : '',
                                  v.spo2 ? `SpO2 ${v.spo2}%` : '',
                                  v.bloodSugar ? `GDS ${v.bloodSugar} mg/dL` : '',
                                  v.weightKg ? `BB ${v.weightKg}kg` : '',
                                  v.heightCm ? `TB ${v.heightCm}cm` : '',
                                  bmi ? `IMT ${bmi.bmi} (${bmi.category})` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'Belum ada data tanda vital'}
                              </span>
                              {v.examinationNote && (
                                <p className="text-slate-600 mt-0.5">
                                  Pemeriksaan fisik: {v.examinationNote}
                                </p>
                              )}
                            </div>

                            {(v.icd10Code || v.doctorDiagnosis) && (
                              <div>
                                <span className="font-bold text-teal-900">A (Assessment): </span>
                                {v.icd10Code && (
                                  <span className="font-mono font-semibold text-teal-800 mr-1">
                                    [{v.icd10Code}]
                                  </span>
                                )}
                                <span className="text-slate-800">
                                  {v.doctorDiagnosis || v.icd10Name}
                                </span>
                              </div>
                            )}

                            {(v.medicalAction || v.prescription || v.followUpNote) && (
                              <div className="space-y-0.5">
                                <span className="font-bold text-teal-900">P (Plan): </span>
                                {v.medicalAction && (
                                  <p className="text-slate-700">Tindakan: {v.medicalAction}</p>
                                )}
                                {v.prescription && (
                                  <p className="text-slate-800">Resep: {v.prescription}</p>
                                )}
                                {v.followUpNote && (
                                  <p className="text-slate-600">Edukasi: {v.followUpNote}</p>
                                )}
                              </div>
                            )}

                            {(v.totalPayment !== null && v.totalPayment !== undefined) && (
                              <p className="text-emerald-800 font-medium pt-1 border-t border-slate-100">
                                Apotek: {formatRupiah(v.totalPayment)}
                                {v.paymentStatus === 'paid' ? ' (Lunas)' : ''}
                                {v.pharmacyNote ? ` · ${v.pharmacyNote}` : ''}
                              </p>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

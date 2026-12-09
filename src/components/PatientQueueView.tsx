import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Lock,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Ticket,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  COOLDOWN_MS,
  DEFAULT_CLINIC_PROFILE,
  formatOpenDaysSummary,
  formatQueueNumber,
  formatRemainingCooldown,
  generateTicketCode,
  getNextOpenDayInfo,
  isValidPhoneNumber,
  maskName,
  maskPhone,
  normalizePhoneNumber,
  PANCENG_VILLAGES,
  type PancengVillage,
} from '../constants/panceng';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { usePublicQueueBoard } from '../hooks/usePublicQueueBoard';
import { LiveQueueBoard } from './LiveQueueBoard';
import {
  MAX_COMPLAINT_LENGTH,
  MAX_PATIENT_NAME_LENGTH,
  MIN_COMPLAINT_LENGTH,
  MIN_PATIENT_NAME_LENGTH,
  type ClinicProfile,
  type ClinicSession,
  type LocalTicket,
  type PatientGender,
  type RegistrationStatus,
} from '../types/queue';
import {
  applyNewRegistrationToSummary,
  safeMaskedName,
  safeMaskedPhone,
} from '../utils/queueSummary';

interface PatientQueueViewProps {
  sessionDate: string;
  formattedDate: string;
  todayDayOfWeek: number;
  openDays: number[];
  clinicProfile?: ClinicProfile;
  session: ClinicSession | null;
  sessionLoading: boolean;
  tickets: LocalTicket[];
  onTicketCreated: (ticket: LocalTicket) => void;
  onOpenQueueDisplay?: () => void;
}

type LookupStatus = 'idle' | 'checking' | 'found' | 'not_found';

interface RecognizedProfile {
  phone: string;
  patientName: string;
  gender?: PatientGender;
  village: PancengVillage;
  lastSessionDate?: string;
  lastQueueNumber?: number;
  lastRegisteredAtMs?: number | null;
}

const PUBLIC_STATUS_LABELS: Record<RegistrationStatus, string> = {
  waiting: 'Menunggu Suster',
  in_nurse: 'Cek Suster',
  ready_doctor: 'Menunggu Dokter',
  serving: 'Di Ruang Dokter',
  ready_pharmacy: 'Menunggu Apotek',
  in_pharmacy: 'Di Apotek',
  served: 'Selesai / Pulang',
  skipped: 'Dilewati',
};

const PUBLIC_STATUS_CLASSES: Record<RegistrationStatus, string> = {
  waiting: 'text-amber-800 bg-amber-50 border-amber-200',
  in_nurse: 'text-sky-800 bg-sky-50 border-sky-200',
  ready_doctor: 'text-indigo-800 bg-indigo-50 border-indigo-200',
  serving: 'text-teal-800 bg-teal-50 border-teal-200',
  ready_pharmacy: 'text-violet-800 bg-violet-50 border-violet-200',
  in_pharmacy: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  served: 'text-slate-700 bg-slate-100 border-slate-200',
  skipped: 'text-rose-800 bg-rose-50 border-rose-200',
};

export function PatientQueueView({
  sessionDate,
  formattedDate,
  todayDayOfWeek,
  openDays,
  clinicProfile = DEFAULT_CLINIC_PROFILE,
  session,
  sessionLoading,
  tickets,
  onTicketCreated,
  onOpenQueueDisplay,
}: PatientQueueViewProps) {
  const [phoneInput, setPhoneInput] = useState('');
  const [lookupStatus, setLookupStatus] = useState<LookupStatus>('idle');
  const [recognizedProfile, setRecognizedProfile] = useState<RecognizedProfile | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);

  const [patientName, setPatientName] = useState('');
  const [gender, setGender] = useState<PatientGender | ''>('');
  const [village, setVillage] = useState<PancengVillage | ''>('');
  const [complaint, setComplaint] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showFormWhenHasTicket, setShowFormWhenHasTicket] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const lastCheckedPhoneRef = useRef<string>('');

  const normalizedPhone = normalizePhoneNumber(phoneInput);
  const phoneIsValid = isValidPhoneNumber(normalizedPhone);

  const isScheduledOpenToday = openDays.includes(todayDayOfWeek);
  const openDaysSummary = formatOpenDaysSummary(openDays);
  const nextOpenInfo = !isScheduledOpenToday ? getNextOpenDayInfo(openDays) : null;

  const isClinicOpen = (session ? session.isOpen : true) && isScheduledOpenToday;
  const currentServingNumber = session?.currentServingNumber ?? 0;
  const lastServedNumber = session?.lastServedNumber ?? 0;

  const board = usePublicQueueBoard(sessionDate, currentServingNumber);
  const { publicQueue, totalPasienSesiIni, loadingPublicQueue } = board;

  const latestTicket = tickets.length > 0 ? tickets[0] : null;
  const shouldShowForm = tickets.length === 0 || showFormWhenHasTicket;

  // Tick every 30s while cooldown is active so remaining time updates naturally
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const cooldownRemainingMs = (() => {
    if (
      lookupStatus !== 'found' ||
      !recognizedProfile ||
      recognizedProfile.lastSessionDate !== sessionDate ||
      !recognizedProfile.lastRegisteredAtMs
    ) {
      return 0;
    }
    return Math.max(0, COOLDOWN_MS - (nowMs - recognizedProfile.lastRegisteredAtMs));
  })();

  const isInCooldown = cooldownRemainingMs > 0;

  const performPhoneLookup = async (targetPhone: string) => {
    if (!isValidPhoneNumber(targetPhone)) {
      setFormError('Masukkan nomor WhatsApp/HP yang valid (9–15 angka, contoh: 08233389901).');
      return;
    }

    setFormError(null);
    setLookupStatus('checking');
    lastCheckedPhoneRef.current = targetPhone;

    try {
      const profileSnap = await getDoc(doc(db, 'patientProfiles', targetPhone));
      if (normalizePhoneNumber(phoneInput) !== targetPhone && lastCheckedPhoneRef.current !== targetPhone) {
        return;
      }

      if (profileSnap.exists()) {
        const data = profileSnap.data();
        const foundName = String(data.patientName || '');
        const foundVillage = data.village as PancengVillage;
        const foundGender = data.gender as PatientGender | undefined;
        const lastRegisteredAtMs = data.lastRegisteredAt?.toMillis
          ? data.lastRegisteredAt.toMillis()
          : null;

        const foundSessionDate = data.lastSessionDate ? String(data.lastSessionDate) : undefined;
        const foundQueueNumber = data.lastQueueNumber ? Number(data.lastQueueNumber) : undefined;

        setRecognizedProfile({
          phone: targetPhone,
          patientName: foundName,
          gender: foundGender,
          village: foundVillage,
          lastSessionDate: foundSessionDate,
          lastQueueNumber: foundQueueNumber,
          lastRegisteredAtMs,
        });
        setNowMs(Date.now());
        setPatientName(foundName);
        setGender(foundGender || '');
        setVillage(foundVillage);
        setEditingProfile(false);
        setLookupStatus('found');

        // Auto-detect and restore the active ticket on this phone if registered today
        if (foundSessionDate === sessionDate && foundQueueNumber && foundQueueNumber > 0) {
          onTicketCreated({
            id: `${sessionDate}_${foundQueueNumber}`,
            sessionDate,
            queueNumber: foundQueueNumber,
            maskedPhone: maskPhone(targetPhone),
            maskedName: maskName(foundName),
            gender: foundGender || 'Laki-laki',
            village: foundVillage,
            registeredAtIso: lastRegisteredAtMs
              ? new Date(lastRegisteredAtMs).toISOString()
              : new Date().toISOString(),
          });
        }
      } else {
        setRecognizedProfile(null);
        setPatientName('');
        setGender('');
        setVillage('');
        setEditingProfile(false);
        setLookupStatus('not_found');
      }
    } catch (error) {
      setLookupStatus('idle');
      lastCheckedPhoneRef.current = '';
      handleFirestoreError(error, OperationType.GET, `patientProfiles/${targetPhone}`);
    }
  };

  // Auto-lookup after short pause when user finishes entering >= 10 digits
  useEffect(() => {
    if (!normalizedPhone || normalizedPhone.length < 10 || !isValidPhoneNumber(normalizedPhone)) {
      return;
    }
    if (lastCheckedPhoneRef.current === normalizedPhone) {
      return;
    }

    const timer = window.setTimeout(() => {
      void performPhoneLookup(normalizedPhone);
    }, 450);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedPhone]);

  const handlePhoneChange = (raw: string) => {
    setPhoneInput(raw);
    setFormError(null);
    const nextNorm = normalizePhoneNumber(raw);
    if (nextNorm !== lastCheckedPhoneRef.current) {
      lastCheckedPhoneRef.current = '';
      setLookupStatus('idle');
      setRecognizedProfile(null);
      setEditingProfile(false);
    }
  };

  const getTicketStatusText = (ticketNumber: number) => {
    const liveItem = publicQueue.find((item) => item.queueNumber === ticketNumber);

    if (liveItem?.status === 'in_nurse' || board.inNurseItem?.queueNumber === ticketNumber) {
      return {
        label: 'Cek Fisik Suster',
        detail: 'Silakan menuju meja perawat untuk cek tensi, suhu & gula.',
        tone: 'text-sky-900 bg-sky-50 border-sky-200',
      };
    }
    if (liveItem?.status === 'ready_doctor') {
      const doctorAhead = publicQueue.filter(
        (item) => item.status === 'ready_doctor' && item.queueNumber < ticketNumber
      ).length;
      return {
        label: 'Menunggu Dokter',
        detail:
          doctorAhead === 0
            ? 'Cek suster selesai. Silakan duduk menunggu panggilan ruang dokter.'
            : `Cek suster selesai. ${doctorAhead} pasien lagi menuju ruang dokter.`,
        tone: 'text-indigo-900 bg-indigo-50 border-indigo-200',
      };
    }
    if (
      liveItem?.status === 'serving' ||
      board.servingItem?.queueNumber === ticketNumber ||
      (!liveItem && currentServingNumber === ticketNumber)
    ) {
      return {
        label: 'Di Ruang Dokter',
        detail: 'Giliran Anda sekarang. Silakan masuk ke ruang periksa dokter.',
        tone: 'text-teal-800 bg-teal-50 border-teal-200',
      };
    }
    if (liveItem?.status === 'ready_pharmacy') {
      const pharmacyAhead = publicQueue.filter(
        (item) => item.status === 'ready_pharmacy' && item.queueNumber < ticketNumber
      ).length;
      return {
        label: 'Menunggu Apotek',
        detail:
          pharmacyAhead === 0
            ? 'Pemeriksaan dokter selesai. Silakan tunggu panggilan ambil obat di apotek.'
            : `Menunggu panggilan apotek (${pharmacyAhead} antrian di depan).`,
        tone: 'text-violet-900 bg-violet-50 border-violet-200',
      };
    }
    if (
      liveItem?.status === 'in_pharmacy' ||
      board.inPharmacyItem?.queueNumber === ticketNumber
    ) {
      return {
        label: 'Di Loket Apotek',
        detail: 'Silakan menuju apotek untuk pengambilan obat & pembayaran.',
        tone: 'text-emerald-900 bg-emerald-50 border-emerald-200',
      };
    }
    if (liveItem?.status === 'skipped') {
      return {
        label: 'Dilewati',
        detail: 'Silakan konfirmasi ke petugas.',
        tone: 'text-rose-800 bg-rose-50 border-rose-200',
      };
    }
    const earliestSummaryQueue =
      publicQueue.length > 0 ? publicQueue[0].queueNumber : 0;
    if (
      liveItem?.status === 'served' ||
      (!liveItem &&
        (lastServedNumber >= ticketNumber ||
          (currentServingNumber > ticketNumber && currentServingNumber > 0) ||
          (earliestSummaryQueue > 0 && ticketNumber < earliestSummaryQueue)))
    ) {
      return {
        label: 'Selesai / Pulang',
        detail: 'Pemeriksaan & pengambilan obat selesai. Semoga lekas sembuh.',
        tone: 'text-slate-700 bg-slate-100 border-slate-200',
      };
    }

    const waitingAhead =
      liveItem && publicQueue.length > 0
        ? publicQueue.filter((item) => item.status === 'waiting' && item.queueNumber < ticketNumber)
            .length
        : Math.max(
            board.waitingNurseCount > 0 ? 1 : 0,
            ticketNumber -
              Math.max(currentServingNumber, lastServedNumber, board.inNurseItem?.queueNumber ?? 0) -
              (currentServingNumber > 0 ? 0 : 1)
          );

    return {
      label: 'Menunggu Suster',
      detail:
        waitingAhead === 0
          ? 'Bersiap, giliran Anda berikutnya dipanggil perawat.'
          : `${waitingAhead} antrian lagi sebelum cek perawat.`,
      tone: 'text-amber-800 bg-amber-50 border-amber-200',
    };
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!phoneIsValid) {
      setFormError('Masukkan nomor WhatsApp/HP yang valid (9–15 angka, contoh: 08233389901).');
      return;
    }

    if (lookupStatus === 'idle' || lastCheckedPhoneRef.current !== normalizedPhone) {
      await performPhoneLookup(normalizedPhone);
      return;
    }

    if (lookupStatus === 'checking' || isInCooldown) {
      return;
    }

    const useExistingUnchanged =
      lookupStatus === 'found' &&
      recognizedProfile !== null &&
      !editingProfile &&
      Boolean(recognizedProfile.gender);

    const finalName = useExistingUnchanged
      ? recognizedProfile.patientName
      : patientName.trim().slice(0, MAX_PATIENT_NAME_LENGTH);
    const finalGender = useExistingUnchanged ? recognizedProfile.gender! : gender;
    const finalVillage = useExistingUnchanged ? recognizedProfile.village : village;
    const trimmedComplaint = complaint.trim().slice(0, MAX_COMPLAINT_LENGTH);

    if (finalName.length < MIN_PATIENT_NAME_LENGTH) {
      setFormError('Nama pasien minimal 2 huruf.');
      return;
    }
    if (finalGender !== 'Laki-laki' && finalGender !== 'Perempuan') {
      setFormError('Silakan pilih jenis kelamin pasien (Laki-laki atau Perempuan).');
      return;
    }
    if (!finalVillage || !PANCENG_VILLAGES.includes(finalVillage)) {
      setFormError('Silakan pilih desa asal di Kecamatan Panceng.');
      return;
    }
    if (trimmedComplaint.length < MIN_COMPLAINT_LENGTH) {
      setFormError('Tuliskan keluhan singkat minimal 3 huruf.');
      return;
    }

    setSubmitting(true);
    try {
      const ticketCode = generateTicketCode();
      const assignedNumber = await runTransaction(db, async (tx) => {
        const sessionRef = doc(db, 'clinicSessions', sessionDate);
        const profileRef = doc(db, 'patientProfiles', normalizedPhone);
        const summaryRef = doc(db, 'queue_summary', sessionDate);

        const [sessionSnap, profileSnap, summarySnap] = await Promise.all([
          tx.get(sessionRef),
          tx.get(profileRef),
          tx.get(summaryRef),
        ]);

        if (sessionSnap.exists() && sessionSnap.data().isOpen === false) {
          throw new Error('CLINIC_CLOSED');
        }

        if (profileSnap.exists()) {
          const pData = profileSnap.data();
          if (pData.lastSessionDate === sessionDate && pData.lastRegisteredAt?.toMillis) {
            const elapsed = Date.now() - pData.lastRegisteredAt.toMillis();
            if (elapsed < COOLDOWN_MS) {
              throw new Error(
                `COOLDOWN_ACTIVE:${pData.lastQueueNumber || ''}:${COOLDOWN_MS - elapsed}`
              );
            }
          }
        }

        const currentLast = sessionSnap.exists()
          ? Number(sessionSnap.data().lastQueueNumber || 0)
          : 0;
        const nextNumber = currentLast + 1;
        const regId = `${sessionDate}_${nextNumber}`;
        const regRef = doc(db, 'registrations', regId);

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
            patientName: finalName,
            gender: finalGender,
            village: finalVillage,
            lastSessionDate: sessionDate,
            lastQueueNumber: nextNumber,
            lastRegisteredAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(profileRef, {
            patientName: finalName,
            gender: finalGender,
            village: finalVillage,
            lastSessionDate: sessionDate,
            lastQueueNumber: nextNumber,
            lastRegisteredAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(regRef, {
          sessionDate,
          queueNumber: nextNumber,
          phone: normalizedPhone,
          patientName: finalName,
          gender: finalGender,
          village: finalVillage,
          complaint: trimmedComplaint,
          status: 'waiting',
          ticketCode,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const maskedPatientName = safeMaskedName(finalName);
        const maskedPatientPhone = safeMaskedPhone(normalizedPhone);

        tx.set(
          summaryRef,
          applyNewRegistrationToSummary(
            summarySnap.exists() ? (summarySnap.data() as Record<string, unknown>) : null,
            sessionDate,
            {
              queueNumber: nextNumber,
              maskedName: maskedPatientName,
              maskedPhone: maskedPatientPhone,
              gender: finalGender,
              village: finalVillage,
              status: 'waiting',
            },
            nextNumber
          )
        );

        return nextNumber;
      });

      const newTicket: LocalTicket = {
        id: `${sessionDate}_${assignedNumber}`,
        sessionDate,
        queueNumber: assignedNumber,
        maskedPhone: safeMaskedPhone(normalizedPhone),
        maskedName: safeMaskedName(finalName),
        gender: finalGender,
        village: finalVillage,
        ticketCode,
        registeredAtIso: new Date().toISOString(),
      };

      onTicketCreated(newTicket);
      setPhoneInput('');
      lastCheckedPhoneRef.current = '';
      setLookupStatus('idle');
      setRecognizedProfile(null);
      setEditingProfile(false);
      setPatientName('');
      setGender('');
      setVillage('');
      setComplaint('');
      setShowFormWhenHasTicket(false);
    } catch (error) {
      if (error instanceof Error && error.message === 'CLINIC_CLOSED') {
        setFormError('Pendaftaran antrian untuk sesi ini sedang ditutup oleh petugas.');
      } else if (error instanceof Error && error.message.startsWith('COOLDOWN_ACTIVE:')) {
        const [, qNum, remStr] = error.message.split(':');
        const remMs = Number(remStr || COOLDOWN_MS);
        setFormError(
          `Nomor HP ini sudah terdaftar hari ini (Antrian No. ${qNum}). Silakan tunggu ${formatRemainingCooldown(remMs)} lagi (jeda 2 jam) untuk mendaftar ulang.`
        );
      } else if (error instanceof Error && error.message.includes('Quota exceeded')) {
        setFormError('Kuota harian database tercapai. Silakan coba lagi besok.');
      } else {
        const errMsg = error instanceof Error ? error.message : String(error);
        const errCode = (error as { code?: string } | null)?.code || '';
        try {
          handleFirestoreError(error, OperationType.WRITE, `registrations/${sessionDate}`);
        } catch {
          if (errCode === 'aborted' || errCode === 'failed-precondition') {
            setFormError(
              'Antrian baru saja berubah saat Anda mengirim. Silakan tekan Ambil Nomor Antrian sekali lagi.'
            );
          } else if (errCode === 'permission-denied' || errMsg.includes('insufficient permissions')) {
            setFormError(
              'Pendaftaran ditolak oleh aturan keamanan server. Periksa kembali isian formulir atau coba muat ulang halaman.'
            );
          } else {
            setFormError('Gagal menyimpan pendaftaran. Periksa koneksi internet dan coba lagi.');
          }
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const needsGenderOnly =
    lookupStatus === 'found' &&
    recognizedProfile !== null &&
    !editingProfile &&
    !recognizedProfile.gender &&
    !isInCooldown;

  const showNameAndVillageFields =
    (lookupStatus === 'not_found' || (lookupStatus === 'found' && editingProfile)) &&
    !isInCooldown;

  const canShowComplaintAndSubmit =
    (lookupStatus === 'found' || lookupStatus === 'not_found') && !isInCooldown;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Top Column: Live Queue Board + Active Ticket */}
        <div className="lg:col-span-5 space-y-4">
          {/* Dominant Focal Anchor at Top: Pantauan Antrian Langsung */}
          <LiveQueueBoard
            formattedDate={formattedDate}
            isClinicOpen={isClinicOpen}
            sessionLoading={sessionLoading}
            board={board}
            clinicProfile={clinicProfile}
            variant="card"
            onOpenDisplay={onOpenQueueDisplay}
          />

          {/* Compact Clinic Schedule Strip (minimal vertical space) */}
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <Calendar className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              {openDaysSummary}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {clinicProfile.clinicHours}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {clinicProfile.clinicAddress}
            </span>
          </div>

          {/* Patient's Own Single Active Ticket Card (Privacy Masked) */}
          {latestTicket && (() => {
            const statusInfo = getTicketStatusText(latestTicket.queueNumber);
            const displayName =
              latestTicket.maskedName ||
              maskName((latestTicket as unknown as { patientName?: string }).patientName || 'Pasien');

            return (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Ticket className="w-5 h-5 text-teal-700" />
                    <h3 className="text-base font-bold text-slate-900">Nomor Antrian Anda</h3>
                  </div>
                  {!showFormWhenHasTicket && isClinicOpen && (
                    <button
                      type="button"
                      onClick={() => setShowFormWhenHasTicket(true)}
                      className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 hover:bg-teal-50 rounded-xl inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Cek / Daftar Lain</span>
                    </button>
                  )}
                </div>

                <div className={`border rounded-xl p-4 space-y-3 ${statusInfo.tone}`}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium opacity-80">Nomor Antrian Anda</p>
                      <p className="font-mono text-4xl font-bold tabular-nums tracking-tight">
                        {formatQueueNumber(latestTicket.queueNumber)}
                      </p>
                      <p className="text-xs font-semibold mt-1 opacity-90">a.n. {displayName}</p>
                    </div>
                    {latestTicket.ticketCode && (
                      <div className="text-right">
                        <p className="text-xs font-medium opacity-80">Kode Tiket HP</p>
                        <p className="font-mono text-lg font-bold tracking-wider">
                          {latestTicket.ticketCode}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-current/15 flex flex-col gap-1 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {statusInfo.label}
                    </span>
                    <span className="opacity-90 leading-relaxed">{statusInfo.detail}</span>
                  </div>
                </div>
              </section>
            );
          })()}
        </div>

        {/* Right / Main Column: Patient Registration Form */}
        <div className="lg:col-span-7">
          {shouldShowForm ? (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                    Formulir Pendaftaran Pasien
                  </h2>
                  <p className="text-sm text-slate-600">
                    Masukkan Nomor WhatsApp / HP terlebih dahulu sebagai ID pasien.
                  </p>
                </div>
                {tickets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowFormWhenHasTicket(false)}
                    className="min-h-[44px] px-3 text-xs font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
                  >
                    Tutup Form
                  </button>
                )}
              </div>

              {!isClinicOpen ? (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-800 leading-relaxed space-y-1">
                  {!isScheduledOpenToday ? (
                    <>
                      <p className="font-semibold">
                        Praktik {clinicProfile.clinicName} hari ini tutup.
                      </p>
                      <p className="text-xs text-rose-900">
                        Jadwal buka yang aktif: <strong>{openDaysSummary}</strong> ({clinicProfile.clinicHours}).
                        {nextOpenInfo
                          ? ` Praktik buka kembali pada ${nextOpenInfo.formattedDate}.`
                          : ''}
                      </p>
                    </>
                  ) : (
                    <p>
                      Pendaftaran antrian online untuk sesi hari ini sedang ditutup oleh petugas
                      klinik. Silakan hubungi petugas di lokasi praktik.
                    </p>
                  )}
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Step 1: WhatsApp / Phone Number ID */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="patient-phone"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Nomor WhatsApp / HP Pasien
                    </label>
                    <div className="flex items-stretch gap-2">
                      <div className="relative flex-1">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="patient-phone"
                          type="tel"
                          inputMode="numeric"
                          required
                          value={phoneInput}
                          onChange={(e) => handlePhoneChange(e.target.value)}
                          placeholder="Contoh: 08233389901"
                          className="w-full min-h-[48px] pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-base tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-colors"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!phoneIsValid || lookupStatus === 'checking'}
                        onClick={() => void performPhoneLookup(normalizedPhone)}
                        className="min-h-[48px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
                      >
                        {lookupStatus === 'checking' ? 'Mengecek...' : 'Cek Nomor'}
                      </button>
                    </div>
                    <p className="text-xs text-slate-500">
                      Jika nomor HP sudah pernah terdaftar, Anda tidak perlu mengisi ulang Nama dan
                      Desa.
                    </p>
                  </div>

                  {/* Returning Patient Recognized Summary (Privacy Masked) */}
                  {lookupStatus === 'found' && recognizedProfile && !editingProfile && (
                    <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-teal-800">
                            Data Pasien Ditemukan · ID {maskPhone(recognizedProfile.phone)}
                          </p>
                          <p className="text-base font-bold text-slate-900">
                            {maskName(recognizedProfile.patientName)}
                          </p>
                          <p className="text-xs text-slate-600">
                            {recognizedProfile.gender ? `${recognizedProfile.gender} · ` : ''}
                            Desa {recognizedProfile.village}, Kec. Panceng
                          </p>
                        </div>
                        {!isInCooldown && (
                          <button
                            type="button"
                            onClick={() => setEditingProfile(true)}
                            className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Ubah Data</span>
                          </button>
                        )}
                      </div>
                      {!isInCooldown && (
                        <p className="text-xs text-teal-900/90 pt-1 border-t border-teal-200/70">
                          {recognizedProfile.gender
                            ? 'Silakan langsung isi keluhan Anda di bawah ini.'
                            : 'Pilih jenis kelamin dan isi keluhan Anda di bawah ini.'}
                        </p>
                      )}
                    </div>
                  )}

                  {/* 2-Hour Duplicate Registration Cooldown Notice */}
                  {isInCooldown && recognizedProfile && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2 text-amber-950">
                      <div className="flex items-start gap-2.5">
                        <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div className="space-y-1 text-sm">
                          <p className="font-bold">
                            Nomor {maskPhone(recognizedProfile.phone)} sudah terdaftar hari ini
                            {recognizedProfile.lastQueueNumber
                              ? ` (Antrian No. ${formatQueueNumber(recognizedProfile.lastQueueNumber)})`
                              : ''}
                            .
                          </p>
                          <p className="text-xs text-amber-900 leading-relaxed">
                            Untuk mencegah antrian ganda pada hari yang sama, nomor HP yang sama
                            baru dapat mendaftar lagi setelah jeda <strong>2 jam</strong> (tersisa{' '}
                            <strong>{formatRemainingCooldown(cooldownRemainingMs)}</strong> lagi).
                            Jika mendaftarkan anggota keluarga lain, gunakan nomor HP yang berbeda.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {lookupStatus === 'not_found' && (
                    <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                      Nomor baru (
                      <span className="font-mono font-semibold">{maskPhone(normalizedPhone)}</span>
                      ). Silakan lengkapi Nama, Jenis Kelamin, dan Asal Desa untuk pendaftaran
                      pertama kali.
                    </p>
                  )}

                  {/* Name & Village Inputs (only shown for new patients or when editing profile) */}
                  {showNameAndVillageFields && (
                    <>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="patient-name"
                          className="block text-sm font-semibold text-slate-800"
                        >
                          Nama Lengkap Pasien
                        </label>
                        <input
                          id="patient-name"
                          type="text"
                          required
                          minLength={MIN_PATIENT_NAME_LENGTH}
                          maxLength={MAX_PATIENT_NAME_LENGTH}
                          value={patientName}
                          onChange={(e) => setPatientName(e.target.value)}
                          placeholder="Contoh: Krisdatanti"
                          className="w-full min-h-[48px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-colors"
                        />
                        <p className="text-xs text-slate-500">
                          Di halaman utama nama disamarkan otomatis (misal Kr*******ti) demi privasi.
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="patient-village"
                          className="block text-sm font-semibold text-slate-800"
                        >
                          Asal Desa (Kecamatan Panceng)
                        </label>
                        <div className="relative">
                          <select
                            id="patient-village"
                            required
                            value={village}
                            onChange={(e) => setVillage(e.target.value as PancengVillage | '')}
                            className="w-full min-h-[48px] pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-base text-slate-900 appearance-none focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-colors"
                          >
                            <option value="">-- Pilih Desa di Kecamatan Panceng --</option>
                            {PANCENG_VILLAGES.map((desa) => (
                              <option key={desa} value={desa}>
                                Desa {desa}
                              </option>
                            ))}
                          </select>
                          <ChevronDown
                            aria-hidden="true"
                            className="w-5 h-5 text-slate-500 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
                          />
                        </div>
                        <p className="text-xs text-slate-500">
                          Khusus 14 desa wilayah Kecamatan Panceng, Kabupaten Gresik.
                        </p>
                      </div>
                    </>
                  )}

                  {/* Gender Selector (shown for new patients, edits, or legacy profiles missing gender) */}
                  {(showNameAndVillageFields || needsGenderOnly) && (
                    <div className="space-y-1.5">
                      <span className="block text-sm font-semibold text-slate-800">
                        Jenis Kelamin
                      </span>
                      <div className="grid grid-cols-2 gap-2.5">
                        {(['Laki-laki', 'Perempuan'] as const).map((option) => (
                          <button
                            key={option}
                            type="button"
                            onClick={() => setGender(option)}
                            className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
                              gender === option
                                ? 'bg-teal-700 border-teal-700 text-white'
                                : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Complaint Input (shown once phone is checked and not in cooldown) */}
                  {canShowComplaintAndSubmit && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="patient-complaint"
                          className="block text-sm font-semibold text-slate-800"
                        >
                          Keluhan Utama
                        </label>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {complaint.length}/{MAX_COMPLAINT_LENGTH}
                        </span>
                      </div>
                      <textarea
                        id="patient-complaint"
                        required
                        rows={3}
                        minLength={MIN_COMPLAINT_LENGTH}
                        maxLength={MAX_COMPLAINT_LENGTH}
                        value={complaint}
                        onChange={(e) => setComplaint(e.target.value)}
                        placeholder="Contoh: Demam sejak kemarin sore, batuk, badan pegal"
                        className="w-full px-3.5 py-3 bg-slate-50 border border-slate-300 rounded-xl text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-colors resize-none"
                      />
                    </div>
                  )}

                  {formError && (
                    <p
                      role="alert"
                      className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5"
                    >
                      {formError}
                    </p>
                  )}

                  {!isInCooldown &&
                    (canShowComplaintAndSubmit ? (
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full min-h-[48px] px-5 py-3 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
                      >
                        <UserCheck className="w-5 h-5" />
                        <span>
                          {submitting ? 'Memproses Nomor Antrian...' : 'Ambil Nomor Antrian'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!phoneIsValid || lookupStatus === 'checking'}
                        className="w-full min-h-[48px] px-5 py-3 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
                      >
                        <span>{lookupStatus === 'checking' ? 'Memeriksa Nomor...' : 'Lanjut'}</span>
                        <ArrowRight className="w-5 h-5" />
                      </button>
                    ))}
                </form>
              )}
            </section>
          ) : (
            <section className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
              <h2 className="text-lg font-bold text-slate-900">Nomor Antrian Anda Sudah Terbit</h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Pantau nomor antrian yang sedang dilayani di atas. Jika ingin mendaftarkan anggota
                keluarga lain, tekan tombol di bawah ini.
              </p>
              <button
                type="button"
                onClick={() => setShowFormWhenHasTicket(true)}
                className="min-h-[48px] px-6 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Daftarkan Pasien Lain</span>
              </button>
            </section>
          )}
        </div>
      </div>

      {/* Public Privacy-Masked Queue Feed */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Daftar Antrian Sesi Ini
            </h3>
            <p className="text-xs text-slate-500">
              Nama, nomor HP, dan keluhan disamarkan otomatis untuk menjaga privasi pasien.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            {totalPasienSesiIni} pasien terdaftar
          </span>
        </div>

        {loadingPublicQueue ? (
          <div className="py-8 text-center text-sm text-slate-500">Memuat daftar antrian...</div>
        ) : publicQueue.length === 0 ? (
          <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-xl">
            <Users className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">
              Belum ada antrian terdaftar untuk sesi hari ini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {publicQueue.map((item) => (
              <div
                key={item.id}
                className="py-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                    <span className="font-mono text-base font-bold tabular-nums text-slate-900">
                      {formatQueueNumber(item.queueNumber)}
                    </span>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {item.maskedName}
                      <span className="font-normal text-slate-500"> · {item.gender}</span>
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      Desa {item.village} ·{' '}
                      <span className="font-mono tabular-nums">{item.maskedPhone}</span> · Keluhan:{' '}
                      {item.maskedComplaint}
                    </p>
                  </div>
                </div>

                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-md border shrink-0 whitespace-nowrap ${PUBLIC_STATUS_CLASSES[item.status]}`}
                >
                  {PUBLIC_STATUS_LABELS[item.status]}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

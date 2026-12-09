import { useEffect, useState } from 'react';
import { ArrowLeft, Clock, Monitor } from 'lucide-react';
import {
  DEFAULT_CLINIC_PROFILE,
  formatQueueNumber,
} from '../constants/panceng';
import type { PublicQueueBoardState } from '../hooks/usePublicQueueBoard';
import type { ClinicProfile } from '../types/queue';

interface LiveQueueBoardProps {
  formattedDate: string;
  isClinicOpen: boolean;
  sessionLoading: boolean;
  board: PublicQueueBoardState;
  clinicProfile?: ClinicProfile;
  variant?: 'card' | 'display';
  onOpenDisplay?: () => void;
  onNavigateHome?: () => void;
}

function formatWibClock(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const second = parts.find((p) => p.type === 'second')?.value ?? '00';
  return `${hour}:${minute}:${second} WIB`;
}

export function LiveQueueBoard({
  formattedDate,
  isClinicOpen,
  sessionLoading,
  board,
  clinicProfile = DEFAULT_CLINIC_PROFILE,
  variant = 'card',
  onOpenDisplay,
  onNavigateHome,
}: LiveQueueBoardProps) {
  const {
    publicQueue,
    totalPasienSesiIni,
    loadingPublicQueue,
    servingItem,
    inNurseItem,
    inPharmacyItem,
    waitingNurseCount,
    readyDoctorCount,
    readyPharmacyCount,
    primaryActiveCall,
    primaryNextCall,
  } = board;

  const isDisplay = variant === 'display';
  const [wibTimeText, setWibTimeText] = useState<string>(() => formatWibClock(new Date()));

  useEffect(() => {
    if (!isDisplay) return;
    setWibTimeText(formatWibClock(new Date()));
    const intervalId = window.setInterval(() => {
      setWibTimeText(formatWibClock(new Date()));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isDisplay]);

  if (!isDisplay) {
    return (
      <section
        aria-label="Status Antrian Saat Ini"
        className="bg-teal-900 text-white rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xs font-semibold text-teal-200">Pantauan Antrian Langsung</h2>
            <p className="font-display text-lg sm:text-xl font-bold text-white tracking-tight mt-0.5">
              {formattedDate}
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span
              className={`text-xs font-semibold whitespace-nowrap ${
                isClinicOpen ? 'text-teal-200' : 'text-rose-200'
              }`}
            >
              {isClinicOpen ? 'Pendaftaran Buka' : 'Pendaftaran Tutup'}
            </span>

            {onOpenDisplay && (
              <button
                type="button"
                onClick={onOpenDisplay}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-200/90 hover:text-white underline underline-offset-2 transition-colors whitespace-nowrap"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Layar /antrian</span>
              </button>
            )}
          </div>
        </div>

        {sessionLoading && loadingPublicQueue ? (
          <div className="py-5 text-sm text-teal-100/80">Memuat status antrian...</div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="bg-white text-slate-900 rounded-xl p-4 space-y-1.5">
                <p className="text-xs font-semibold text-teal-700">Sedang Dilayani</p>
                <p className="font-mono text-3xl sm:text-4xl font-bold tabular-nums tracking-tight text-teal-800">
                  {primaryActiveCall ? formatQueueNumber(primaryActiveCall.item.queueNumber) : '—'}
                </p>
                <p className="text-xs font-semibold text-slate-700 truncate">
                  {primaryActiveCall
                    ? `${primaryActiveCall.item.maskedName} · ${primaryActiveCall.roomLabel}`
                    : 'Belum ada panggilan'}
                </p>
              </div>

              <div className="bg-amber-50 text-slate-900 border border-amber-200 rounded-xl p-4 space-y-1.5">
                <p className="text-xs font-semibold text-amber-800 truncate">
                  {primaryNextCall ? primaryNextCall.title : 'Antrian Berikutnya'}
                </p>
                <p className="font-mono text-3xl sm:text-4xl font-bold tabular-nums tracking-tight text-amber-950">
                  {primaryNextCall ? formatQueueNumber(primaryNextCall.item.queueNumber) : '—'}
                </p>
                <p className="text-xs font-semibold text-amber-900 truncate">
                  {primaryNextCall
                    ? `${primaryNextCall.item.maskedName} · ${primaryNextCall.countLabel}`
                    : 'Belum ada antrian'}
                </p>
              </div>
            </div>

            {(totalPasienSesiIni > 0 || publicQueue.length > 0) && (
              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div className="bg-teal-950/50 border border-teal-700/60 rounded-lg px-2.5 py-2">
                  <p className="text-teal-200 font-medium">Meja Suster</p>
                  <p className="font-mono font-bold text-white mt-0.5 tabular-nums">
                    {inNurseItem ? `No. ${formatQueueNumber(inNurseItem.queueNumber)}` : 'Kosong'}
                  </p>
                  <p className="text-teal-200/80 tabular-nums">{waitingNurseCount} antri</p>
                </div>

                <div className="bg-teal-950/50 border border-teal-700/60 rounded-lg px-2.5 py-2">
                  <p className="text-teal-200 font-medium">Ruang Dokter</p>
                  <p className="font-mono font-bold text-white mt-0.5 tabular-nums">
                    {servingItem ? `No. ${formatQueueNumber(servingItem.queueNumber)}` : 'Kosong'}
                  </p>
                  <p className="text-teal-200/80 tabular-nums">{readyDoctorCount} siap</p>
                </div>

                <div className="bg-teal-950/50 border border-teal-700/60 rounded-lg px-2.5 py-2">
                  <p className="text-teal-200 font-medium">Loket Apotek</p>
                  <p className="font-mono font-bold text-white mt-0.5 tabular-nums">
                    {inPharmacyItem
                      ? `No. ${formatQueueNumber(inPharmacyItem.queueNumber)}`
                      : 'Kosong'}
                  </p>
                  <p className="text-teal-200/80 tabular-nums">{readyPharmacyCount} siap</p>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#f4faf6] text-slate-900 flex flex-col">
      {/* Top Green Clinic Header with Live WIB Clock */}
      <header className="w-full bg-emerald-800 text-white border-b-4 border-amber-400 px-4 py-4 sm:px-8 sm:py-5 lg:px-10">
        <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-emerald-100">
              {clinicProfile.clinicName} · Pantauan Antrian Langsung
            </p>
            <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-white tracking-tight mt-0.5">
              {formattedDate}
            </h1>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 sm:gap-1 shrink-0">
            <div className="inline-flex items-center gap-2 bg-emerald-900/80 border border-emerald-600/80 rounded-xl px-3.5 py-1.5 sm:px-4 sm:py-2">
              <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
              <span className="font-mono text-lg sm:text-2xl lg:text-3xl font-bold tabular-nums tracking-tight text-amber-300 whitespace-nowrap">
                {wibTimeText}
              </span>
            </div>

            <span
              className={`text-xs sm:text-sm font-semibold whitespace-nowrap ${
                isClinicOpen ? 'text-emerald-100' : 'text-amber-200'
              }`}
            >
              {isClinicOpen ? 'Pendaftaran Buka' : 'Pendaftaran Tutup'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Full-Screen Queue Content (Putih, Kuning, Hijau) */}
      <main className="flex-1 w-full px-4 py-4 sm:px-8 sm:py-6 lg:px-10 lg:py-8 flex flex-col gap-4 sm:gap-6">
        {sessionLoading && loadingPublicQueue ? (
          <div className="flex-1 flex items-center justify-center bg-white border-2 border-emerald-200 rounded-3xl p-8 text-base sm:text-lg font-medium text-emerald-900">
            Memuat status antrian...
          </div>
        ) : (
          <>
            {/* 2 Primary Cards filling main display space */}
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* Card 1: Putih + Hijau */}
              <section
                aria-label="Sedang Dilayani"
                className="bg-white border-2 border-emerald-600 rounded-2xl sm:rounded-3xl p-6 sm:p-8 lg:p-10 shadow-sm flex flex-col justify-between gap-4"
              >
                <p className="text-sm sm:text-lg lg:text-xl font-bold text-emerald-800">
                  Sedang Dilayani
                </p>

                <p className="font-mono text-7xl sm:text-8xl lg:text-9xl font-bold tabular-nums tracking-tight text-emerald-800 leading-none py-2">
                  {primaryActiveCall ? formatQueueNumber(primaryActiveCall.item.queueNumber) : '—'}
                </p>

                <p className="text-base sm:text-xl lg:text-2xl font-semibold text-slate-800 break-words">
                  {primaryActiveCall
                    ? `${primaryActiveCall.item.maskedName} · ${primaryActiveCall.roomLabel}`
                    : 'Belum ada panggilan'}
                </p>
              </section>

              {/* Card 2: Kuning */}
              <section
                aria-label="Antrian Berikutnya"
                className="bg-amber-50 border-2 border-amber-400 rounded-2xl sm:rounded-3xl p-6 sm:p-8 lg:p-10 shadow-sm flex flex-col justify-between gap-4"
              >
                <p className="text-sm sm:text-lg lg:text-xl font-bold text-amber-900">
                  {primaryNextCall ? primaryNextCall.title : 'Antrian Berikutnya'}
                </p>

                <p className="font-mono text-7xl sm:text-8xl lg:text-9xl font-bold tabular-nums tracking-tight text-amber-950 leading-none py-2">
                  {primaryNextCall ? formatQueueNumber(primaryNextCall.item.queueNumber) : '—'}
                </p>

                <p className="text-base sm:text-xl lg:text-2xl font-semibold text-amber-950 break-words">
                  {primaryNextCall
                    ? `${primaryNextCall.item.maskedName} · ${primaryNextCall.countLabel}`
                    : 'Belum ada antrian'}
                </p>
              </section>
            </div>

            {/* 3 Station Strip in Hijau + Kuning accents */}
            <section
              aria-label="Ringkasan Ruangan"
              className="grid grid-cols-3 gap-2.5 sm:gap-5"
            >
              <div className="bg-emerald-800 text-white border border-emerald-700 rounded-2xl px-3 py-3.5 sm:px-6 sm:py-5">
                <p className="text-[11px] sm:text-sm lg:text-base font-semibold text-emerald-100">
                  Meja Suster
                </p>
                <p
                  className={`font-mono text-lg sm:text-3xl lg:text-4xl font-bold mt-1 tabular-nums ${
                    inNurseItem ? 'text-amber-300' : 'text-white/90'
                  }`}
                >
                  {inNurseItem ? `No. ${formatQueueNumber(inNurseItem.queueNumber)}` : 'Kosong'}
                </p>
                <p className="text-[11px] sm:text-sm lg:text-base text-emerald-100/90 mt-1 tabular-nums">
                  {waitingNurseCount} antri
                </p>
              </div>

              <div className="bg-emerald-800 text-white border border-emerald-700 rounded-2xl px-3 py-3.5 sm:px-6 sm:py-5">
                <p className="text-[11px] sm:text-sm lg:text-base font-semibold text-emerald-100">
                  Ruang Dokter
                </p>
                <p
                  className={`font-mono text-lg sm:text-3xl lg:text-4xl font-bold mt-1 tabular-nums ${
                    servingItem ? 'text-amber-300' : 'text-white/90'
                  }`}
                >
                  {servingItem ? `No. ${formatQueueNumber(servingItem.queueNumber)}` : 'Kosong'}
                </p>
                <p className="text-[11px] sm:text-sm lg:text-base text-emerald-100/90 mt-1 tabular-nums">
                  {readyDoctorCount} siap
                </p>
              </div>

              <div className="bg-emerald-800 text-white border border-emerald-700 rounded-2xl px-3 py-3.5 sm:px-6 sm:py-5">
                <p className="text-[11px] sm:text-sm lg:text-base font-semibold text-emerald-100">
                  Loket Apotek
                </p>
                <p
                  className={`font-mono text-lg sm:text-3xl lg:text-4xl font-bold mt-1 tabular-nums ${
                    inPharmacyItem ? 'text-amber-300' : 'text-white/90'
                  }`}
                >
                  {inPharmacyItem ? `No. ${formatQueueNumber(inPharmacyItem.queueNumber)}` : 'Kosong'}
                </p>
                <p className="text-[11px] sm:text-sm lg:text-base text-emerald-100/90 mt-1 tabular-nums">
                  {readyPharmacyCount} siap
                </p>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Clean White Footer */}
      <footer className="w-full bg-white border-t border-emerald-200 px-4 py-3 sm:px-8 lg:px-10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs sm:text-sm text-slate-600">
        <p className="text-center sm:text-left">
          {clinicProfile.clinicHours} · {clinicProfile.clinicAddress}
        </p>
        {onNavigateHome && (
          <button
            type="button"
            onClick={onNavigateHome}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors shadow-xs shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Halaman Pendaftaran</span>
          </button>
        )}
      </footer>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { ClipboardList, Stethoscope, UserCog } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveQueueBoard } from './components/LiveQueueBoard';
import { PatientQueueView } from './components/PatientQueueView';
import { AdminQueueView } from './components/AdminQueueView';
import {
  DEFAULT_CLINIC_PROFILE,
  DEFAULT_OPEN_DAYS,
  getActiveSessionInfo,
  normalizeClinicProfile,
  normalizeOpenDays,
} from './constants/panceng';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { usePublicQueueBoard } from './hooks/usePublicQueueBoard';
import type { ClinicProfile, ClinicSession, LocalTicket } from './types/queue';

type ActiveTab = 'patient' | 'admin';

function isStandaloneQueueRoute(pathname: string, hash: string): boolean {
  const cleanPath = pathname.replace(/\/+$/, '');
  return cleanPath === '/antrian' || hash === '#/antrian';
}

interface StandaloneQueueDisplayProps {
  sessionDate: string;
  formattedDate: string;
  todayDayOfWeek: number;
  openDays: number[];
  clinicProfile: ClinicProfile;
  session: ClinicSession | null;
  sessionLoading: boolean;
  onNavigateHome: () => void;
}

function StandaloneQueueDisplay({
  sessionDate,
  formattedDate,
  todayDayOfWeek,
  openDays,
  clinicProfile,
  session,
  sessionLoading,
  onNavigateHome,
}: StandaloneQueueDisplayProps) {
  const isScheduledOpenToday = openDays.includes(todayDayOfWeek);
  const isClinicOpen = (session ? session.isOpen : true) && isScheduledOpenToday;
  const board = usePublicQueueBoard(sessionDate, session?.currentServingNumber ?? 0);

  return (
    <LiveQueueBoard
      formattedDate={formattedDate}
      isClinicOpen={isClinicOpen}
      sessionLoading={sessionLoading}
      board={board}
      clinicProfile={clinicProfile}
      variant="display"
      onNavigateHome={onNavigateHome}
    />
  );
}

function QueueAppShell() {
  const { sessionDate, formattedDate, dayOfWeek } = getActiveSessionInfo();
  const [activeTab, setActiveTab] = useState<ActiveTab>('patient');
  const [isQueueDisplayRoute, setIsQueueDisplayRoute] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isStandaloneQueueRoute(window.location.pathname, window.location.hash)
      : false
  );

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [session, setSession] = useState<ClinicSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [openDays, setOpenDays] = useState<number[]>(DEFAULT_OPEN_DAYS);
  const [clinicProfile, setClinicProfile] = useState<ClinicProfile>(DEFAULT_CLINIC_PROFILE);

  const storageKey = `panceng_clinic_tickets_${sessionDate}`;
  const [tickets, setTickets] = useState<LocalTicket[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? [parsed[0]] : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncRoute = () => {
      setIsQueueDisplayRoute(
        isStandaloneQueueRoute(window.location.pathname, window.location.hash)
      );
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigateTo = (targetPath: '/' | '/antrian') => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', targetPath);
      setIsQueueDisplayRoute(isStandaloneQueueRoute(targetPath, ''));
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    setSessionLoading(true);
    const sessionRef = doc(db, 'clinicSessions', sessionDate);
    const unsubscribe = onSnapshot(
      sessionRef,
      (snap) => {
        if (!snap.exists()) {
          setSession(null);
          setSessionLoading(false);
          return;
        }
        const data = snap.data();
        setSession({
          sessionDate: String(data.sessionDate || sessionDate),
          lastQueueNumber: Number(data.lastQueueNumber || 0),
          currentServingNumber: Number(data.currentServingNumber || 0),
          lastServedNumber: Number(data.lastServedNumber || 0),
          servedCount: Number(data.servedCount || 0),
          isOpen: Boolean(data.isOpen),
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        });
        setSessionLoading(false);
      },
      (error) => {
        setSessionLoading(false);
        handleFirestoreError(error, OperationType.GET, `clinicSessions/${sessionDate}`);
      }
    );

    return unsubscribe;
  }, [sessionDate]);

  useEffect(() => {
    const scheduleRef = doc(db, 'clinicSettings', 'schedule');
    const unsubscribe = onSnapshot(
      scheduleRef,
      (snap) => {
        if (!snap.exists()) {
          setOpenDays(DEFAULT_OPEN_DAYS);
          setClinicProfile(DEFAULT_CLINIC_PROFILE);
          return;
        }
        const raw = snap.data();
        setOpenDays(normalizeOpenDays(raw.openDays));
        setClinicProfile(normalizeClinicProfile(raw));
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'clinicSettings/schedule');
      }
    );

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `Rekam Medis & Antrian · ${clinicProfile.clinicName}`;
    }
  }, [clinicProfile.clinicName]);

  const handleTicketCreated = (newTicket: LocalTicket) => {
    const next = [newTicket];
    setTickets(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  if (isQueueDisplayRoute) {
    return (
      <StandaloneQueueDisplay
        sessionDate={sessionDate}
        formattedDate={formattedDate}
        todayDayOfWeek={dayOfWeek}
        openDays={openDays}
        clinicProfile={clinicProfile}
        session={session}
        sessionLoading={sessionLoading}
        onNavigateHome={() => navigateTo('/')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-900 pb-20 md:pb-10">
      {/* Top Bar: non-fixed on mobile to respect 15% sticky viewport budget; clean 3-zone header on desktop */}
      <header className="no-print bg-white border-b border-slate-200">
        <div
          className={`mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center justify-between gap-6 ${
            activeTab === 'admin' ? 'max-w-5xl lg:max-w-none lg:px-8 xl:px-10' : 'max-w-5xl'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Stethoscope className="w-5 h-5 text-teal-700 shrink-0" />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate whitespace-nowrap">
              {clinicProfile.clinicName}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('patient')}
              className={`min-h-[38px] px-4 py-1.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'patient'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Antrian Pasien
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`min-h-[38px] px-4 py-1.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'admin'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Petugas Klinik
            </button>
          </nav>
        </div>
      </header>

      <main
        className={`mx-auto px-4 sm:px-6 py-5 sm:py-8 ${
          activeTab === 'admin'
            ? 'max-w-5xl lg:max-w-none lg:px-8 xl:px-10 lg:py-7'
            : 'max-w-5xl'
        }`}
      >
        {activeTab === 'patient' ? (
          <PatientQueueView
            sessionDate={sessionDate}
            formattedDate={formattedDate}
            todayDayOfWeek={dayOfWeek}
            openDays={openDays}
            clinicProfile={clinicProfile}
            session={session}
            sessionLoading={sessionLoading}
            tickets={tickets}
            onTicketCreated={handleTicketCreated}
            onOpenQueueDisplay={() => navigateTo('/antrian')}
          />
        ) : (
          <AdminQueueView
            defaultSessionDate={sessionDate}
            openDays={openDays}
            clinicProfile={clinicProfile}
            user={user}
            authReady={authReady}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (56px height, well under 15% mobile sticky cap) */}
      <nav
        aria-label="Navigasi utama"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200"
      >
        <div className="grid grid-cols-2 h-14">
          <button
            type="button"
            onClick={() => setActiveTab('patient')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
              activeTab === 'patient' ? 'text-teal-700' : 'text-slate-500'
            }`}
          >
            <ClipboardList className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
              Antrian Pasien
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('admin')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
              activeTab === 'admin' ? 'text-teal-700' : 'text-slate-500'
            }`}
          >
            <UserCog className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
              Petugas Klinik
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueueAppShell />
    </ErrorBoundary>
  );
}

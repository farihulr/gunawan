import type { ClinicProfile } from '../types/queue';

export const PANCENG_VILLAGES = [
  'Banyutengah',
  'Campurejo',
  'Dalegan',
  'Doudo',
  'Ketanen',
  'Pantenan',
  'Petung',
  'Prupuh',
  'Serah',
  'Siwalan',
  'Sukodono',
  'Sumurber',
  'Surowiti',
  'Wotan',
] as const;

export type PancengVillage = (typeof PANCENG_VILLAGES)[number];

export const CLINIC_NAME = 'Dr. H. Gunawan, MMRS';
export const CLINIC_HOURS_LABEL = '06.00 – 21.00 WIB';
export const CLINIC_ADDRESS_SHORT = 'Prupuh, Kec. Panceng, Gresik';
export const CLINIC_ADDRESS_FULL = 'Prupuh, Kec. Panceng, Kabupaten Gresik';

export const DEFAULT_CLINIC_PROFILE: ClinicProfile = {
  clinicName: CLINIC_NAME,
  clinicAddress: CLINIC_ADDRESS_FULL,
  clinicHours: CLINIC_HOURS_LABEL,
};

export function normalizeClinicProfile(data?: Record<string, unknown> | null): ClinicProfile {
  const rawName = typeof data?.clinicName === 'string' ? data.clinicName.trim() : '';
  const rawAddress = typeof data?.clinicAddress === 'string' ? data.clinicAddress.trim() : '';
  const rawHours = typeof data?.clinicHours === 'string' ? data.clinicHours.trim() : '';
  return {
    clinicName: rawName.length >= 2 ? rawName.slice(0, 80) : CLINIC_NAME,
    clinicAddress: rawAddress.length >= 3 ? rawAddress.slice(0, 160) : CLINIC_ADDRESS_FULL,
    clinicHours: rawHours.length >= 3 ? rawHours.slice(0, 60) : CLINIC_HOURS_LABEL,
  };
}

export const DEFAULT_OPEN_DAYS: number[] = [0, 1, 2, 3, 4, 5, 6];

export const WEEKDAY_OPTIONS = [
  { value: 1, short: 'Sen', label: 'Senin' },
  { value: 2, short: 'Sel', label: 'Selasa' },
  { value: 3, short: 'Rab', label: 'Rabu' },
  { value: 4, short: 'Kam', label: 'Kamis' },
  { value: 5, short: 'Jum', label: 'Jumat' },
  { value: 6, short: 'Sab', label: 'Sabtu' },
  { value: 0, short: 'Min', label: 'Minggu' },
] as const;

const DAY_NAME_BY_INDEX: Record<number, string> = {
  0: 'Minggu',
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
};

const DISPLAY_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function normalizeOpenDays(days: unknown): number[] {
  if (!Array.isArray(days)) return [...DEFAULT_OPEN_DAYS];
  const unique = new Set<number>();
  for (const d of days) {
    if (typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6) {
      unique.add(d);
    }
  }
  return DISPLAY_DAY_ORDER.filter((d) => unique.has(d));
}

export function formatOpenDaysSummary(openDays: number[]): string {
  const ordered = normalizeOpenDays(openDays);
  if (ordered.length === 0) return 'Sementara Tutup';
  if (ordered.length === 7) return 'Buka Setiap Hari';
  const names = ordered.map((d) => DAY_NAME_BY_INDEX[d]);
  if (names.length === 1) return `Buka Hari ${names[0]}`;
  if (names.length === 2) return `Buka Hari ${names[0]} & ${names[1]}`;
  return `Buka: ${names.join(', ')}`;
}

/**
 * Returns today's active clinic session date in YYYY-MM-DD (Asia/Jakarta / WIB).
 */
export function getActiveSessionInfo(now: Date = new Date()): {
  sessionDate: string;
  formattedDate: string;
  dayOfWeek: number;
} {
  const sessionDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = sessionDate.split('-').map(Number);
  const wibUtc = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = wibUtc.getUTCDay();

  const formattedDate = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(wibUtc);

  return {
    sessionDate,
    formattedDate,
    dayOfWeek,
  };
}

export function getNextOpenDayInfo(
  openDays: number[],
  now: Date = new Date()
): { sessionDate: string; formattedDate: string } | null {
  const normalized = normalizeOpenDays(openDays);
  if (normalized.length === 0) return null;

  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = todayStr.split('-').map(Number);
  const baseUtc = new Date(Date.UTC(y, m - 1, d));

  for (let offset = 1; offset <= 7; offset++) {
    const candidate = new Date(baseUtc);
    candidate.setUTCDate(baseUtc.getUTCDate() + offset);
    if (normalized.includes(candidate.getUTCDay())) {
      const year = candidate.getUTCFullYear();
      const month = String(candidate.getUTCMonth() + 1).padStart(2, '0');
      const day = String(candidate.getUTCDate()).padStart(2, '0');
      const formattedDate = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'UTC',
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(candidate);
      return { sessionDate: `${year}-${month}-${day}`, formattedDate };
    }
  }
  return null;
}

const ADMIN_SYNTHETIC_DOMAIN = 'klinik-gunawan.local';

export function resolveAdminAuthEmail(usernameOrEmail: string): string {
  const cleaned = usernameOrEmail.trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned.includes('@')) return cleaned;
  return `${cleaned}@${ADMIN_SYNTHETIC_DOMAIN}`;
}

export const STAFF_ROLE_LABELS: Record<'admin' | 'suster' | 'dokter' | 'apoteker', string> = {
  admin: 'Admin',
  suster: 'Suster / Perawat',
  dokter: 'Dokter',
  apoteker: 'Apoteker',
};

export function formatRupiah(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return 'Rp 0';
  return `Rp ${new Intl.NumberFormat('id-ID').format(Math.max(0, Math.round(amount)))}`;
}

export function formatAdminIdentity(email: string | null | undefined): string {
  if (!email) return 'Petugas';
  if (email.toLowerCase().endsWith(`@${ADMIN_SYNTHETIC_DOMAIN}`)) {
    return email.slice(0, email.indexOf('@'));
  }
  return email;
}

export function formatQueueNumber(num: number): string {
  if (num <= 0) return '00';
  return String(num).padStart(2, '0');
}

export function formatTimeWib(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateTimeWib(date: Date | null): string {
  if (!date) return '—';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `${formatted} WIB`;
}

export function formatSessionDateShort(sessionDate: string): string {
  const parts = sessionDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return sessionDate;
  const [y, m, d] = parts;
  const utc = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(utc);
}

/**
 * Normalizes an Indonesian WhatsApp / mobile phone number into digits-only ID
 * starting with '0' when prefixed with +62 or 62 (e.g. +62 823-338-9901 -> 08233389901).
 */
export function normalizePhoneNumber(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('62')) {
    digits = '0' + digits.slice(2);
  }
  return digits;
}

export function isValidPhoneNumber(normalized: string): boolean {
  return /^[0-9]{9,15}$/.test(normalized);
}

export const COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Masks patient name: 2 chars at start + asterisks + 2 chars at end.
 * Example: "Krisdatanti" -> "Kr*******ti"
 */
export function maskName(rawName: string): string {
  const trimmed = rawName.trim();
  if (trimmed.length <= 2) return '*'.repeat(Math.max(2, trimmed.length));
  if (trimmed.length === 3) return `${trimmed[0]}*${trimmed[2]}`;
  if (trimmed.length === 4) return `${trimmed.slice(0, 2)}**`;
  const starCount = Math.min(trimmed.length - 4, 8);
  return `${trimmed.slice(0, 2)}${'*'.repeat(starCount)}${trimmed.slice(-2)}`;
}

/**
 * Masks patient phone number: 3 digits at start + *** + 2 digits at end.
 * Example: "08233389921" -> "082***21"
 */
export function maskPhone(rawPhone: string): string {
  const digits = normalizePhoneNumber(rawPhone);
  if (digits.length < 5) return '*****';
  return `${digits.slice(0, 3)}***${digits.slice(-2)}`;
}

export function maskComplaint(): '****' {
  return '****';
}

export function formatRemainingCooldown(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} jam ${minutes} menit`;
  if (hours > 0) return `${hours} jam`;
  return `${minutes} menit`;
}

/**
 * Generates a short 6-char device-bound ticket verification code (e.g. "K7M9P4")
 * stored on the patient's device session and visible to clinic Admin for anti-spoof verification.
 */
export function generateTicketCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

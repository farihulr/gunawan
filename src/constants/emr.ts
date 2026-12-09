import type { BloodType, InsuranceType } from '../types/queue';
import type { Icd10Entry } from './icd10Catalog';

export type { Icd10Entry };
export { ICD10_CATALOG, ICD10_CATEGORIES } from './icd10Catalog';

export const BLOOD_TYPES: readonly BloodType[] = ['-', 'A', 'B', 'AB', 'O'] as const;

export const INSURANCE_TYPES: readonly InsuranceType[] = [
  'Umum',
  'BPJS Kesehatan',
  'Asuransi Lain',
] as const;

export const COMMON_ICD10_CODES: readonly Icd10Entry[] = [
  { code: 'J06.9', name: 'ISPA Akut (Infeksi Saluran Napas Atas)', category: 'Respirasi' },
  { code: 'J00', name: 'Nasofaringitis Akut / Common Cold (Flu)', category: 'Respirasi' },
  { code: 'J02.9', name: 'Faringitis Akut (Radang Tenggorokan)', category: 'Respirasi' },
  { code: 'J20.9', name: 'Bronkitis Akut', category: 'Respirasi' },
  { code: 'J45.9', name: 'Asma Bronkial', category: 'Respirasi' },
  { code: 'I10', name: 'Hipertensi Esensial (Primer)', category: 'Kardiovaskular' },
  { code: 'I11.9', name: 'Penyakit Jantung Hipertensi', category: 'Kardiovaskular' },
  { code: 'E11.9', name: 'Diabetes Mellitus Tipe 2 Tanpa Komplikasi', category: 'Endokrin' },
  { code: 'E78.5', name: 'Dislipidemia / Hiperlipidemia', category: 'Endokrin' },
  { code: 'E79.0', name: 'Hiperurisemia (Asam Urat Tinggi)', category: 'Endokrin' },
  { code: 'M10.9', name: 'Gout / Artritis Gout', category: 'Muskuloskeletal' },
  { code: 'K30', name: 'Dispepsia / Maag Fungsional', category: 'Pencernaan' },
  { code: 'K29.7', name: 'Gastritis', category: 'Pencernaan' },
  { code: 'K21.9', name: 'GERD (Penyakit Refluks Gastroesofageal)', category: 'Pencernaan' },
  { code: 'A09', name: 'Diare & Gastroenteritis Akut', category: 'Pencernaan' },
  { code: 'A01.0', name: 'Demam Tifoid (Tipes)', category: 'Infeksi' },
  { code: 'R50.9', name: 'Demam Tidak Spesifik (Febris)', category: 'Gejala Umum' },
  { code: 'R51', name: 'Sakit Kepala (Cephalgia)', category: 'Saraf' },
  { code: 'G43.9', name: 'Migrain', category: 'Saraf' },
  { code: 'H81.1', name: 'Vertigo Perifer (BPPV)', category: 'THT / Saraf' },
  { code: 'M79.1', name: 'Myalgia (Nyeri Otot / Pegal Linu)', category: 'Muskuloskeletal' },
  { code: 'M17.9', name: 'Osteoarthritis Lutut', category: 'Muskuloskeletal' },
  { code: 'M54.5', name: 'Nyeri Punggung Bawah (Low Back Pain)', category: 'Muskuloskeletal' },
  { code: 'D50.9', name: 'Anemia Defisiensi Besi', category: 'Hematologi' },
  { code: 'N39.0', name: 'Infeksi Saluran Kemih (ISK)', category: 'Urologi' },
  { code: 'L20.9', name: 'Dermatitis Atopik / Alergi Kulit', category: 'Kulit' },
  { code: 'L30.9', name: 'Dermatitis Lainnya (Eksim)', category: 'Kulit' },
  { code: 'B35.9', name: 'Mikosis / Infeksi Jamur Kulit', category: 'Kulit' },
  { code: 'H10.9', name: 'Konjungtivitis (Mata Merah)', category: 'Mata' },
  { code: 'H66.9', name: 'Otitis Media (Infeksi Telinga)', category: 'THT' },
  { code: 'K04.7', name: 'Abses Periapikal / Sakit Gigi', category: 'Gigi' },
  { code: 'Z00.0', name: 'Pemeriksaan Kesehatan Umum (Check-up)', category: 'Kontrol' },
] as const;

export function formatRmNumber(num: number): string {
  const safe = Math.max(1, Math.floor(num));
  return `RM-${String(safe).padStart(4, '0')}`;
}

export function extractRmSequence(rmNumber?: string): number {
  if (!rmNumber) return 0;
  const match = rmNumber.match(/^RM-(\d+)$/);
  if (!match) return 0;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getNextRmNumber(existingRmNumbers: Array<string | undefined>): string {
  let maxSeq = 0;
  for (const rm of existingRmNumbers) {
    const seq = extractRmSequence(rm);
    if (seq > maxSeq) maxSeq = seq;
  }
  return formatRmNumber(maxSeq + 1);
}

export function calculateAgeYears(birthDate?: string): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  const monthDiff = now.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < d)) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

export function formatBirthDateId(birthDate?: string): string {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return '—';
  const [y, m, d] = birthDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(utc);
}

export function calculateBmi(
  weightKg?: string,
  heightCm?: string
): { bmi: string; category: string } | null {
  const w = Number.parseFloat((weightKg || '').replace(',', '.'));
  const h = Number.parseFloat((heightCm || '').replace(',', '.'));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 40) return null;
  const heightM = h / 100;
  const raw = w / (heightM * heightM);
  if (!Number.isFinite(raw) || raw <= 0 || raw > 100) return null;
  const bmi = raw.toFixed(1);
  let category = 'Normal';
  if (raw < 18.5) category = 'Kurus';
  else if (raw < 23) category = 'Normal';
  else if (raw < 25) category = 'Berlebih';
  else category = 'Obesitas';
  return { bmi, category };
}

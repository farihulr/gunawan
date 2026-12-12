import type { MedicineUnit, PrescriptionLineItem } from '../types/queue';

export const MEDICINE_UNIT_OPTIONS: readonly MedicineUnit[] = [
  'Tablet',
  'Kapsul',
  'Sirup / Botol',
  'Strip',
  'Tube / Salep',
  'Sachet',
  'Ampul / Vial',
  'Tetes / Botol',
] as const;

export const MEDICINE_CATEGORY_OPTIONS: readonly string[] = [
  'Analgesik & Antipiretik',
  'Antibiotik',
  'Antihipertensi',
  'Antidiabetes',
  'Saluran Cerna & Lambung',
  'Batuk, Pilek & Pernapasan',
  'Alergi & Antihistamin',
  'Antiinflamasi & Nyeri',
  'Vitamin & Suplemen',
  'Topikal & Kulit',
  'Lainnya',
] as const;

export const DOSAGE_PRESET_OPTIONS: readonly string[] = [
  '3x1 sesudah makan',
  '2x1 sesudah makan',
  '1x1 pagi sesudah makan',
  '1x1 malam sebelum tidur',
  '3x1 sebelum makan',
  '2x1 sebelum makan',
  '3x1 sendok takar sesudah makan',
  'Bila demam / nyeri (maks 3x1)',
  'Oles tipis 2-3x sehari',
  'Habiskan sesuai anjuran',
] as const;

export interface StarterMedicineSeed {
  id: string;
  code: string;
  name: string;
  genericName: string;
  category: string;
  unit: MedicineUnit;
  stock: number;
  minStock: number;
  sellPrice: number;
  expiryDate: string;
}

export const STARTER_CLINIC_MEDICINES: readonly StarterMedicineSeed[] = [
  {
    id: 'obt_paracetamol_500',
    code: 'OBT-001',
    name: 'Paracetamol 500 mg',
    genericName: 'Paracetamol',
    category: 'Analgesik & Antipiretik',
    unit: 'Tablet',
    stock: 250,
    minStock: 40,
    sellPrice: 1500,
    expiryDate: '2028-06-30',
  },
  {
    id: 'obt_amoxicillin_500',
    code: 'OBT-002',
    name: 'Amoxicillin 500 mg',
    genericName: 'Amoxicillin (Penisilin)',
    category: 'Antibiotik',
    unit: 'Kapsul',
    stock: 150,
    minStock: 30,
    sellPrice: 2500,
    expiryDate: '2028-03-31',
  },
  {
    id: 'obt_amlodipine_5',
    code: 'OBT-003',
    name: 'Amlodipine 5 mg',
    genericName: 'Amlodipine Besilate',
    category: 'Antihipertensi',
    unit: 'Tablet',
    stock: 180,
    minStock: 30,
    sellPrice: 2000,
    expiryDate: '2028-08-31',
  },
  {
    id: 'obt_captopril_12',
    code: 'OBT-004',
    name: 'Captopril 12.5 mg',
    genericName: 'Captopril',
    category: 'Antihipertensi',
    unit: 'Tablet',
    stock: 120,
    minStock: 25,
    sellPrice: 1500,
    expiryDate: '2028-05-31',
  },
  {
    id: 'obt_metformin_500',
    code: 'OBT-005',
    name: 'Metformin 500 mg',
    genericName: 'Metformin HCl',
    category: 'Antidiabetes',
    unit: 'Tablet',
    stock: 200,
    minStock: 40,
    sellPrice: 1800,
    expiryDate: '2028-09-30',
  },
  {
    id: 'obt_glimepiride_2',
    code: 'OBT-006',
    name: 'Glimepiride 2 mg',
    genericName: 'Glimepiride',
    category: 'Antidiabetes',
    unit: 'Tablet',
    stock: 100,
    minStock: 20,
    sellPrice: 2500,
    expiryDate: '2028-04-30',
  },
  {
    id: 'obt_antasida_doen',
    code: 'OBT-007',
    name: 'Antasida DOEN Tablet',
    genericName: 'Aluminium Hidroksida + Magnesium Hidroksida',
    category: 'Saluran Cerna & Lambung',
    unit: 'Tablet',
    stock: 200,
    minStock: 40,
    sellPrice: 1200,
    expiryDate: '2028-10-31',
  },
  {
    id: 'obt_omeprazole_20',
    code: 'OBT-008',
    name: 'Omeprazole 20 mg',
    genericName: 'Omeprazole',
    category: 'Saluran Cerna & Lambung',
    unit: 'Kapsul',
    stock: 140,
    minStock: 30,
    sellPrice: 3000,
    expiryDate: '2028-07-31',
  },
  {
    id: 'obt_lansoprazole_30',
    code: 'OBT-009',
    name: 'Lansoprazole 30 mg',
    genericName: 'Lansoprazole',
    category: 'Saluran Cerna & Lambung',
    unit: 'Kapsul',
    stock: 90,
    minStock: 20,
    sellPrice: 3500,
    expiryDate: '2028-05-31',
  },
  {
    id: 'obt_sucralfate_syr',
    code: 'OBT-010',
    name: 'Sucralfate Sirup 100 ml',
    genericName: 'Sucralfate',
    category: 'Saluran Cerna & Lambung',
    unit: 'Sirup / Botol',
    stock: 24,
    minStock: 6,
    sellPrice: 22000,
    expiryDate: '2027-11-30',
  },
  {
    id: 'obt_ambroxol_30',
    code: 'OBT-011',
    name: 'Ambroxol 30 mg',
    genericName: 'Ambroxol HCl',
    category: 'Batuk, Pilek & Pernapasan',
    unit: 'Tablet',
    stock: 160,
    minStock: 30,
    sellPrice: 1500,
    expiryDate: '2028-08-31',
  },
  {
    id: 'obt_obh_sirup',
    code: 'OBT-012',
    name: 'OBH Combi Batuk Sirup 100 ml',
    genericName: 'Succus Liquiritiae + Paracetamol + CTM',
    category: 'Batuk, Pilek & Pernapasan',
    unit: 'Sirup / Botol',
    stock: 30,
    minStock: 8,
    sellPrice: 18000,
    expiryDate: '2027-12-31',
  },
  {
    id: 'obt_ctm_4',
    code: 'OBT-013',
    name: 'CTM 4 mg (Chlorpheniramine)',
    genericName: 'Chlorpheniramine Maleate',
    category: 'Alergi & Antihistamin',
    unit: 'Tablet',
    stock: 180,
    minStock: 30,
    sellPrice: 1000,
    expiryDate: '2028-11-30',
  },
  {
    id: 'obt_cetirizine_10',
    code: 'OBT-014',
    name: 'Cetirizine 10 mg',
    genericName: 'Cetirizine HCl',
    category: 'Alergi & Antihistamin',
    unit: 'Tablet',
    stock: 120,
    minStock: 25,
    sellPrice: 2000,
    expiryDate: '2028-06-30',
  },
  {
    id: 'obt_meloxicam_75',
    code: 'OBT-015',
    name: 'Meloxicam 7.5 mg',
    genericName: 'Meloxicam (NSAID)',
    category: 'Antiinflamasi & Nyeri',
    unit: 'Tablet',
    stock: 90,
    minStock: 20,
    sellPrice: 2500,
    expiryDate: '2028-04-30',
  },
  {
    id: 'obt_natrium_diclofenac_50',
    code: 'OBT-016',
    name: 'Natrium Diclofenac 50 mg',
    genericName: 'Diclofenac Sodium (NSAID)',
    category: 'Antiinflamasi & Nyeri',
    unit: 'Tablet',
    stock: 110,
    minStock: 20,
    sellPrice: 2000,
    expiryDate: '2028-07-31',
  },
  {
    id: 'obt_vit_c_500',
    code: 'OBT-017',
    name: 'Vitamin C 500 mg',
    genericName: 'Asam Askorbat',
    category: 'Vitamin & Suplemen',
    unit: 'Tablet',
    stock: 220,
    minStock: 40,
    sellPrice: 1500,
    expiryDate: '2028-12-31',
  },
  {
    id: 'obt_vit_b_complex',
    code: 'OBT-018',
    name: 'Vitamin B Complex',
    genericName: 'Vitamin B1 + B2 + B6 + B12',
    category: 'Vitamin & Suplemen',
    unit: 'Tablet',
    stock: 200,
    minStock: 40,
    sellPrice: 1500,
    expiryDate: '2028-10-31',
  },
  {
    id: 'obt_oralit_sachet',
    code: 'OBT-019',
    name: 'Oralit 200 ml Sachet',
    genericName: 'Natrium Klorida + Kalium Klorida + Glukosa',
    category: 'Saluran Cerna & Lambung',
    unit: 'Sachet',
    stock: 80,
    minStock: 20,
    sellPrice: 2000,
    expiryDate: '2029-01-31',
  },
  {
    id: 'obt_hydrocortisone_cr',
    code: 'OBT-020',
    name: 'Hydrocortisone Krim 2.5% 5g',
    genericName: 'Hydrocortisone Acetate',
    category: 'Topikal & Kulit',
    unit: 'Tube / Salep',
    stock: 18,
    minStock: 5,
    sellPrice: 12000,
    expiryDate: '2027-10-31',
  },
];

const ALLERGY_CLASS_SYNONYMS: readonly (readonly string[])[] = [
  ['amoxicillin', 'amoksisilin', 'ampicillin', 'penisilin', 'penicillin', 'beta laktam', 'cefadroxil', 'cefixime'],
  ['nsaid', 'asam mefenamat', 'mefenamat', 'ibuprofen', 'meloxicam', 'diclofenac', 'diklofenak', 'natrium diklofenak', 'piroxicam', 'aspirin', 'ketorolac'],
  ['paracetamol', 'asetaminofen', 'acetaminophen'],
  ['sulfa', 'sulfonamida', 'cotrimoxazole', 'kotrimoksazol'],
  ['ciprofloxacin', 'siprofloksasin', 'levofloxacin'],
];

/**
 * Checks if a medicine name or generic name conflicts with a patient's recorded allergies.
 * Returns matched allergy tokens/classes so clinicians can see a clear alert.
 */
export function findAllergyMatches(
  allergiesText: string | undefined | null,
  medicineName: string,
  genericName?: string
): string[] {
  const rawAllergies = (allergiesText || '').trim().toLowerCase();
  if (!rawAllergies) return [];

  const target = `${medicineName} ${genericName || ''}`.toLowerCase();
  const tokens = rawAllergies
    .split(/[,;/\n]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  const matches: string[] = [];

  for (const token of tokens) {
    if (target.includes(token)) {
      matches.push(token);
      continue;
    }

    for (const group of ALLERGY_CLASS_SYNONYMS) {
      const tokenInGroup = group.some((kw) => token.includes(kw) || kw.includes(token));
      if (tokenInGroup) {
        const targetInGroup = group.some((kw) => target.includes(kw));
        if (targetInGroup) {
          matches.push(`${token} (golongan sejenis)`);
          break;
        }
      }
    }
  }

  return Array.from(new Set(matches));
}

export function formatPrescriptionItemsText(items: PrescriptionLineItem[]): string {
  return items
    .map((item) => {
      const qtyPart = `${item.qty} ${item.unit}`;
      const dosagePart = item.dosage.trim() ? ` (${item.dosage.trim()})` : '';
      return `${item.medicineName} [${qtyPart}]${dosagePart}`;
    })
    .join(', ');
}

export function isNearExpiryDate(expiryDate: string | undefined, withinDays = 90): boolean {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) return false;
  const expMs = new Date(`${expiryDate}T00:00:00`).getTime();
  if (Number.isNaN(expMs)) return false;
  const now = new Date();
  const todayMidnightMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = (expMs - todayMidnightMs) / (1000 * 60 * 60 * 24);
  return diffDays <= withinDays;
}

export function isExpiredDate(expiryDate: string | undefined): boolean {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) return false;
  const expMs = new Date(`${expiryDate}T00:00:00`).getTime();
  if (Number.isNaN(expMs)) return false;
  const now = new Date();
  const todayMidnightMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return expMs < todayMidnightMs;
}

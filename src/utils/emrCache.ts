import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { getNextRmNumber } from '../constants/emr';
import { isValidPhoneNumber, type PancengVillage } from '../constants/panceng';
import { db } from '../firebase';
import type {
  BloodType,
  InsuranceType,
  PatientEmrProfile,
  PatientGender,
} from '../types/queue';

export function mapEmrProfileDoc(docSnap: {
  id: string;
  data: () => Record<string, any>;
}): PatientEmrProfile {
  const d = docSnap.data();
  return {
    phone: String(d.phone || docSnap.id),
    rmNumber: String(d.rmNumber || ''),
    patientName: String(d.patientName || ''),
    gender: (d.gender as PatientGender) || 'Laki-laki',
    village: d.village as PancengVillage,
    nik: d.nik ? String(d.nik) : '',
    birthDate: d.birthDate ? String(d.birthDate) : '',
    bloodType: (d.bloodType as BloodType) || '-',
    addressDetail: d.addressDetail ? String(d.addressDetail) : '',
    allergies: d.allergies ? String(d.allergies) : '',
    chronicConditions: d.chronicConditions ? String(d.chronicConditions) : '',
    insuranceType: (d.insuranceType as InsuranceType) || 'Umum',
    bpjsNumber: d.bpjsNumber ? String(d.bpjsNumber) : '',
    satusehatIhsNumber: d.satusehatIhsNumber ? String(d.satusehatIhsNumber) : '',
    createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : null,
    updatedAt: d.updatedAt?.toDate ? d.updatedAt.toDate() : null,
  };
}

export async function fetchEmrProfilesByPhones(
  phones: string[]
): Promise<PatientEmrProfile[]> {
  const unique = Array.from(
    new Set(phones.filter((p) => isValidPhoneNumber(p)))
  );
  if (unique.length === 0) return [];

  const results: PatientEmrProfile[] = [];
  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const q = query(
      collection(db, 'patientEmrProfiles'),
      where('phone', 'in', chunk),
      limit(30)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      results.push(mapEmrProfileDoc(d));
    }
  }
  return results;
}

export async function fetchSingleEmrProfile(
  phone: string
): Promise<PatientEmrProfile | null> {
  if (!isValidPhoneNumber(phone)) return null;
  const snap = await getDoc(doc(db, 'patientEmrProfiles', phone));
  if (!snap.exists()) return null;
  return mapEmrProfileDoc(snap);
}

export async function fetchNextRmNumberFromServer(
  knownRmNumbers: string[] = []
): Promise<string> {
  try {
    const q = query(
      collection(db, 'patientEmrProfiles'),
      orderBy('rmNumber', 'desc'),
      limit(5)
    );
    const snap = await getDocs(q);
    const serverRms = snap.docs
      .map((d) => String(d.data().rmNumber || ''))
      .filter(Boolean);
    return getNextRmNumber([...knownRmNumbers, ...serverRms]);
  } catch {
    return getNextRmNumber(knownRmNumbers);
  }
}

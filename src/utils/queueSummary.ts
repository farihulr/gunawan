import { serverTimestamp } from 'firebase/firestore';
import {
  maskName,
  maskPhone,
  PANCENG_VILLAGES,
  type PancengVillage,
} from '../constants/panceng';
import {
  MAX_QUEUE_SUMMARY_LIST,
  type PatientGender,
  type PatientRegistration,
  type QueueSummaryDaftarItem,
  type QueueSummaryDoc,
  type RegistrationStatus,
} from '../types/queue';

const VALID_STATUSES = new Set<RegistrationStatus>([
  'waiting',
  'in_nurse',
  'ready_doctor',
  'serving',
  'ready_pharmacy',
  'in_pharmacy',
  'served',
  'skipped',
]);

function isFinishedStatus(status: RegistrationStatus): boolean {
  return status === 'served' || status === 'skipped';
}

export function safeMaskedName(rawName: string): string {
  const singleLine = rawName.replace(/\s+/g, ' ').trim();
  const masked = maskName(singleLine).slice(0, 80);
  if (masked.length < 2 || !masked.includes('*')) {
    return '**';
  }
  return masked;
}

export function safeMaskedPhone(rawPhone: string): string {
  const masked = maskPhone(rawPhone || '000000000').slice(0, 20);
  if (!/^[0-9]{3}\*+[0-9]{2}$/.test(masked)) {
    return '000***00';
  }
  return masked;
}

export function buildSummaryDaftarRingkas(
  items: QueueSummaryDaftarItem[]
): QueueSummaryDaftarItem[] {
  const dedupedMap = new Map<number, QueueSummaryDaftarItem>();
  for (const item of items) {
    if (item.queueNumber >= 1) {
      dedupedMap.set(item.queueNumber, item);
    }
  }
  const unique = Array.from(dedupedMap.values()).sort(
    (a, b) => a.queueNumber - b.queueNumber
  );
  if (unique.length <= MAX_QUEUE_SUMMARY_LIST) {
    return unique;
  }

  const active = unique.filter((item) => !isFinishedStatus(item.status));
  if (active.length >= MAX_QUEUE_SUMMARY_LIST) {
    return active.slice(0, MAX_QUEUE_SUMMARY_LIST);
  }

  const remaining = MAX_QUEUE_SUMMARY_LIST - active.length;
  const finishedRecent = unique
    .filter((item) => isFinishedStatus(item.status))
    .slice(-remaining);

  return [...active, ...finishedRecent].sort(
    (a, b) => a.queueNumber - b.queueNumber
  );
}

export function buildQueueSummaryPayloadFromRegistrations(
  sessionDate: string,
  rows: PatientRegistration[]
) {
  const sorted = [...rows].sort((a, b) => a.queueNumber - b.queueNumber);

  const servingItem = sorted.find((r) => r.status === 'serving');
  const inNurseItem = sorted.find((r) => r.status === 'in_nurse');
  const inPharmacyItem = sorted.find((r) => r.status === 'in_pharmacy');

  const waitingNurseCount = sorted.filter((r) => r.status === 'waiting').length;
  const readyDoctorCount = sorted.filter((r) => r.status === 'ready_doctor').length;
  const readyPharmacyCount = sorted.filter(
    (r) => r.status === 'ready_pharmacy'
  ).length;

  const nextWaitingNurseItem = sorted.find((r) => r.status === 'waiting');
  const nextReadyDoctorItem = sorted.find((r) => r.status === 'ready_doctor');
  const nextReadyPharmacyItem = sorted.find(
    (r) => r.status === 'ready_pharmacy'
  );

  const sedangDilayani = servingItem
    ? {
        queueNumber: servingItem.queueNumber,
        maskedName: safeMaskedName(servingItem.patientName),
        roomLabel: 'Di Ruang Dokter',
      }
    : inNurseItem
      ? {
          queueNumber: inNurseItem.queueNumber,
          maskedName: safeMaskedName(inNurseItem.patientName),
          roomLabel: 'Di Meja Suster',
        }
      : inPharmacyItem
        ? {
            queueNumber: inPharmacyItem.queueNumber,
            maskedName: safeMaskedName(inPharmacyItem.patientName),
            roomLabel: 'Di Loket Apotek',
          }
        : {
            queueNumber: 0,
            maskedName: '',
            roomLabel: '',
          };

  const berikutnya = nextReadyDoctorItem
    ? {
        title: 'Berikutnya ke Dokter',
        queueNumber: nextReadyDoctorItem.queueNumber,
        maskedName: safeMaskedName(nextReadyDoctorItem.patientName),
        countLabel: `${readyDoctorCount} antri dokter`.slice(0, 40),
      }
    : nextWaitingNurseItem
      ? {
          title: 'Berikutnya ke Suster',
          queueNumber: nextWaitingNurseItem.queueNumber,
          maskedName: safeMaskedName(nextWaitingNurseItem.patientName),
          countLabel: `${waitingNurseCount} antri suster`.slice(0, 40),
        }
      : nextReadyPharmacyItem
        ? {
            title: 'Berikutnya ke Apotek',
            queueNumber: nextReadyPharmacyItem.queueNumber,
            maskedName: safeMaskedName(nextReadyPharmacyItem.patientName),
            countLabel: `${readyPharmacyCount} antri obat`.slice(0, 40),
          }
        : {
            title: '',
            queueNumber: 0,
            maskedName: '',
            countLabel: '',
          };

  const allItems: QueueSummaryDaftarItem[] = sorted.map((r) => ({
    queueNumber: r.queueNumber,
    maskedName: safeMaskedName(r.patientName),
    maskedPhone: safeMaskedPhone(r.phone),
    gender: r.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki',
    village: PANCENG_VILLAGES.includes(r.village) ? r.village : 'Prupuh',
    status: VALID_STATUSES.has(r.status) ? r.status : 'waiting',
  }));

  return {
    sessionDate,
    sedangDilayani,
    berikutnya,
    mejaSuster: {
      queueNumber: inNurseItem?.queueNumber ?? 0,
      waitingCount: waitingNurseCount,
    },
    ruangDokter: {
      queueNumber: servingItem?.queueNumber ?? 0,
      readyCount: readyDoctorCount,
    },
    loketApotek: {
      queueNumber: inPharmacyItem?.queueNumber ?? 0,
      readyCount: readyPharmacyCount,
    },
    daftarRingkas: buildSummaryDaftarRingkas(allItems),
    totalPasienSesiIni: sorted.length,
    updatedAt: serverTimestamp(),
  };
}

function normalizeDaftarItem(raw: unknown): QueueSummaryDaftarItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const queueNumber = Number(r.queueNumber || 0);
  if (!Number.isInteger(queueNumber) || queueNumber < 1) return null;
  const status = VALID_STATUSES.has(r.status as RegistrationStatus)
    ? (r.status as RegistrationStatus)
    : 'waiting';
  const village = PANCENG_VILLAGES.includes(r.village as PancengVillage)
    ? (r.village as PancengVillage)
    : 'Prupuh';
  const gender: PatientGender =
    r.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki';

  return {
    queueNumber,
    maskedName: String(r.maskedName || '***').slice(0, 80),
    maskedPhone: String(r.maskedPhone || '080***00').slice(0, 20),
    gender,
    village,
    status,
  };
}

export function mapQueueSummaryDoc(
  sessionDate: string,
  rawData: Record<string, unknown> | undefined | null
): QueueSummaryDoc | null {
  if (!rawData) return null;
  const sedangRaw = (rawData.sedangDilayani as Record<string, unknown>) || {};
  const nextRaw = (rawData.berikutnya as Record<string, unknown>) || {};
  const susterRaw = (rawData.mejaSuster as Record<string, unknown>) || {};
  const dokterRaw = (rawData.ruangDokter as Record<string, unknown>) || {};
  const apotekRaw = (rawData.loketApotek as Record<string, unknown>) || {};

  const daftarRaw = Array.isArray(rawData.daftarRingkas)
    ? rawData.daftarRingkas
    : [];
  const daftarRingkas = daftarRaw
    .map(normalizeDaftarItem)
    .filter((item): item is QueueSummaryDaftarItem => item !== null)
    .slice(0, MAX_QUEUE_SUMMARY_LIST);

  const ts = rawData.updatedAt as { toDate?: () => Date } | undefined;

  return {
    sessionDate: String(rawData.sessionDate || sessionDate),
    sedangDilayani: {
      queueNumber: Number(sedangRaw.queueNumber || 0),
      maskedName: String(sedangRaw.maskedName || ''),
      roomLabel: String(sedangRaw.roomLabel || ''),
    },
    berikutnya: {
      title: String(nextRaw.title || ''),
      queueNumber: Number(nextRaw.queueNumber || 0),
      maskedName: String(nextRaw.maskedName || ''),
      countLabel: String(nextRaw.countLabel || ''),
    },
    mejaSuster: {
      queueNumber: Number(susterRaw.queueNumber || 0),
      waitingCount: Number(susterRaw.waitingCount || 0),
    },
    ruangDokter: {
      queueNumber: Number(dokterRaw.queueNumber || 0),
      readyCount: Number(dokterRaw.readyCount || 0),
    },
    loketApotek: {
      queueNumber: Number(apotekRaw.queueNumber || 0),
      readyCount: Number(apotekRaw.readyCount || 0),
    },
    daftarRingkas,
    totalPasienSesiIni: Number(rawData.totalPasienSesiIni || daftarRingkas.length),
    updatedAt: ts?.toDate ? ts.toDate() : null,
  };
}

/**
 * Atomically updates or initializes the public queue summary document
 * when a new patient registers (either self-service or walk-in).
 */
export function applyNewRegistrationToSummary(
  existingData: Record<string, unknown> | null | undefined,
  sessionDate: string,
  newItem: QueueSummaryDaftarItem,
  totalRegisteredInSession: number
) {
  const existing = mapQueueSummaryDoc(sessionDate, existingData);
  const nextWaitingCount = (existing?.mejaSuster.waitingCount ?? 0) + 1;

  const prevBerikutnya = existing?.berikutnya;
  let berikutnya = prevBerikutnya ?? {
    title: '',
    queueNumber: 0,
    maskedName: '',
    countLabel: '',
  };

  if (berikutnya.title === 'Berikutnya ke Dokter' && berikutnya.queueNumber > 0) {
    // Doctor waiting queue takes priority over Suster waiting queue in the primary card
  } else if (
    berikutnya.title === 'Berikutnya ke Suster' &&
    berikutnya.queueNumber > 0
  ) {
    berikutnya = {
      ...berikutnya,
      countLabel: `${nextWaitingCount} antri suster`,
    };
  } else {
    berikutnya = {
      title: 'Berikutnya ke Suster',
      queueNumber: newItem.queueNumber,
      maskedName: newItem.maskedName,
      countLabel: `${nextWaitingCount} antri suster`,
    };
  }

  const prevList = existing?.daftarRingkas ?? [];
  const nextDaftar = buildSummaryDaftarRingkas([...prevList, newItem]);

  return {
    sessionDate,
    sedangDilayani: existing?.sedangDilayani ?? {
      queueNumber: 0,
      maskedName: '',
      roomLabel: '',
    },
    berikutnya,
    mejaSuster: {
      queueNumber: existing?.mejaSuster.queueNumber ?? 0,
      waitingCount: nextWaitingCount,
    },
    ruangDokter: existing?.ruangDokter ?? {
      queueNumber: 0,
      readyCount: 0,
    },
    loketApotek: existing?.loketApotek ?? {
      queueNumber: 0,
      readyCount: 0,
    },
    daftarRingkas: nextDaftar,
    totalPasienSesiIni: Math.max(totalRegisteredInSession, nextDaftar.length),
    updatedAt: serverTimestamp(),
  };
}

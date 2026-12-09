import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { PublicQueueItem, QueueSummaryDoc } from '../types/queue';
import { mapQueueSummaryDoc } from '../utils/queueSummary';

export interface PrimaryActiveCall {
  item: PublicQueueItem;
  roomLabel: string;
}

export interface PrimaryNextCall {
  title: string;
  item: PublicQueueItem;
  countLabel: string;
}

export interface PublicQueueBoardState {
  publicQueue: PublicQueueItem[];
  totalPasienSesiIni: number;
  loadingPublicQueue: boolean;
  servingItem?: PublicQueueItem;
  inNurseItem?: PublicQueueItem;
  inPharmacyItem?: PublicQueueItem;
  waitingNurseCount: number;
  readyDoctorCount: number;
  readyPharmacyCount: number;
  primaryActiveCall: PrimaryActiveCall | null;
  primaryNextCall: PrimaryNextCall | null;
}

function buildSynthItem(
  sessionDate: string,
  queueNumber: number,
  maskedName: string,
  status: PublicQueueItem['status']
): PublicQueueItem {
  return {
    id: `${sessionDate}_${queueNumber}`,
    sessionDate,
    queueNumber,
    maskedName: maskedName || '***',
    maskedPhone: '080***00',
    maskedComplaint: '****',
    gender: 'Laki-laki',
    village: 'Prupuh',
    status,
    createdAt: null,
    updatedAt: null,
  };
}

export function usePublicQueueBoard(
  sessionDate: string,
  currentServingNumber = 0
): PublicQueueBoardState {
  const [summary, setSummary] = useState<QueueSummaryDoc | null>(null);
  const [loadingPublicQueue, setLoadingPublicQueue] = useState(true);

  useEffect(() => {
    setLoadingPublicQueue(true);
    const summaryRef = doc(db, 'queue_summary', sessionDate);

    const unsubscribe = onSnapshot(
      summaryRef,
      (docSnap) => {
        if (!docSnap.exists()) {
          setSummary(null);
          setLoadingPublicQueue(false);
          return;
        }
        setSummary(
          mapQueueSummaryDoc(sessionDate, docSnap.data() as Record<string, unknown>)
        );
        setLoadingPublicQueue(false);
      },
      (error) => {
        setLoadingPublicQueue(false);
        handleFirestoreError(error, OperationType.GET, `queue_summary/${sessionDate}`);
      }
    );

    return unsubscribe;
  }, [sessionDate]);

  const publicQueue: PublicQueueItem[] = (summary?.daftarRingkas ?? []).map((item) => ({
    id: `${sessionDate}_${item.queueNumber}`,
    sessionDate,
    queueNumber: item.queueNumber,
    maskedName: item.maskedName,
    maskedPhone: item.maskedPhone,
    maskedComplaint: '****',
    gender: item.gender,
    village: item.village,
    status: item.status,
    createdAt: null,
    updatedAt: summary?.updatedAt ?? null,
  }));

  const findOrBuild = (
    qNum: number,
    fallbackName: string,
    status: PublicQueueItem['status']
  ): PublicQueueItem | undefined => {
    if (qNum <= 0) return undefined;
    return (
      publicQueue.find((item) => item.queueNumber === qNum) ??
      buildSynthItem(sessionDate, qNum, fallbackName, status)
    );
  };

  const servingQueueNum =
    summary?.ruangDokter.queueNumber && summary.ruangDokter.queueNumber > 0
      ? summary.ruangDokter.queueNumber
      : !summary && currentServingNumber > 0
        ? currentServingNumber
        : 0;

  const servingItem =
    servingQueueNum > 0
      ? findOrBuild(
          servingQueueNum,
          summary?.sedangDilayani.roomLabel === 'Di Ruang Dokter'
            ? summary.sedangDilayani.maskedName
            : '***',
          'serving'
        )
      : undefined;

  const inNurseItem = summary?.mejaSuster.queueNumber
    ? findOrBuild(
        summary.mejaSuster.queueNumber,
        summary.sedangDilayani.roomLabel === 'Di Meja Suster'
          ? summary.sedangDilayani.maskedName
          : '***',
        'in_nurse'
      )
    : undefined;

  const inPharmacyItem = summary?.loketApotek.queueNumber
    ? findOrBuild(
        summary.loketApotek.queueNumber,
        summary.sedangDilayani.roomLabel === 'Di Loket Apotek'
          ? summary.sedangDilayani.maskedName
          : '***',
        'in_pharmacy'
      )
    : undefined;

  const waitingNurseCount = summary?.mejaSuster.waitingCount ?? 0;
  const readyDoctorCount = summary?.ruangDokter.readyCount ?? 0;
  const readyPharmacyCount = summary?.loketApotek.readyCount ?? 0;

  const primaryActiveCall: PrimaryActiveCall | null =
    summary && summary.sedangDilayani.queueNumber > 0
      ? {
          item: findOrBuild(
            summary.sedangDilayani.queueNumber,
            summary.sedangDilayani.maskedName,
            summary.sedangDilayani.roomLabel === 'Di Ruang Dokter'
              ? 'serving'
              : summary.sedangDilayani.roomLabel === 'Di Meja Suster'
                ? 'in_nurse'
                : 'in_pharmacy'
          )!,
          roomLabel: summary.sedangDilayani.roomLabel || 'Sedang Dilayani',
        }
      : null;

  const primaryNextCall: PrimaryNextCall | null =
    summary && summary.berikutnya.queueNumber > 0
      ? {
          title: summary.berikutnya.title || 'Antrian Berikutnya',
          item: findOrBuild(
            summary.berikutnya.queueNumber,
            summary.berikutnya.maskedName,
            summary.berikutnya.title === 'Berikutnya ke Dokter'
              ? 'ready_doctor'
              : summary.berikutnya.title === 'Berikutnya ke Apotek'
                ? 'ready_pharmacy'
                : 'waiting'
          )!,
          countLabel: summary.berikutnya.countLabel || '',
        }
      : null;

  return {
    publicQueue,
    totalPasienSesiIni: summary?.totalPasienSesiIni ?? publicQueue.length,
    loadingPublicQueue,
    servingItem,
    inNurseItem,
    inPharmacyItem,
    waitingNurseCount,
    readyDoctorCount,
    readyPharmacyCount,
    primaryActiveCall,
    primaryNextCall,
  };
}

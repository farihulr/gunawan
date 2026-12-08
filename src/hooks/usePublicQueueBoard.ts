import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import type { PancengVillage } from '../constants/panceng';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { PatientGender, PublicQueueItem, RegistrationStatus } from '../types/queue';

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

export function usePublicQueueBoard(
  sessionDate: string,
  currentServingNumber = 0
): PublicQueueBoardState {
  const [publicQueue, setPublicQueue] = useState<PublicQueueItem[]>([]);
  const [loadingPublicQueue, setLoadingPublicQueue] = useState(true);

  useEffect(() => {
    setLoadingPublicQueue(true);
    const q = query(
      collection(db, 'publicQueue'),
      where('sessionDate', '==', sessionDate),
      limit(200)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: PublicQueueItem[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            sessionDate: String(d.sessionDate),
            queueNumber: Number(d.queueNumber),
            maskedName: String(d.maskedName || '***'),
            maskedPhone: String(d.maskedPhone || '08***'),
            maskedComplaint: '****',
            gender: (d.gender as PatientGender) || 'Laki-laki',
            village: d.village as PancengVillage,
            status: d.status as RegistrationStatus,
            createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : null,
            updatedAt: d.updatedAt?.toDate ? d.updatedAt.toDate() : null,
          };
        });
        items.sort((a, b) => a.queueNumber - b.queueNumber);
        setPublicQueue(items);
        setLoadingPublicQueue(false);
      },
      (error) => {
        setLoadingPublicQueue(false);
        handleFirestoreError(error, OperationType.LIST, 'publicQueue');
      }
    );

    return unsubscribe;
  }, [sessionDate]);

  const servingItem =
    publicQueue.find((item) => item.status === 'serving') ??
    (publicQueue.length === 0 && currentServingNumber > 0
      ? publicQueue.find((item) => item.queueNumber === currentServingNumber)
      : undefined);
  const inNurseItem = publicQueue.find((item) => item.status === 'in_nurse');
  const inPharmacyItem = publicQueue.find((item) => item.status === 'in_pharmacy');

  const waitingNurseCount = publicQueue.filter((item) => item.status === 'waiting').length;
  const readyDoctorCount = publicQueue.filter((item) => item.status === 'ready_doctor').length;
  const readyPharmacyCount = publicQueue.filter((item) => item.status === 'ready_pharmacy').length;

  const nextWaitingNurseItem = publicQueue.find((item) => item.status === 'waiting');
  const nextReadyDoctorItem = publicQueue.find((item) => item.status === 'ready_doctor');
  const nextReadyPharmacyItem = publicQueue.find((item) => item.status === 'ready_pharmacy');

  const primaryActiveCall = servingItem
    ? { item: servingItem, roomLabel: 'Di Ruang Dokter' }
    : inNurseItem
      ? { item: inNurseItem, roomLabel: 'Di Meja Suster' }
      : inPharmacyItem
        ? { item: inPharmacyItem, roomLabel: 'Di Loket Apotek' }
        : null;

  const primaryNextCall = nextReadyDoctorItem
    ? {
        title: 'Berikutnya ke Dokter',
        item: nextReadyDoctorItem,
        countLabel: `${readyDoctorCount} antri dokter`,
      }
    : nextWaitingNurseItem
      ? {
          title: 'Berikutnya ke Suster',
          item: nextWaitingNurseItem,
          countLabel: `${waitingNurseCount} antri suster`,
        }
      : nextReadyPharmacyItem
        ? {
            title: 'Berikutnya ke Apotek',
            item: nextReadyPharmacyItem,
            countLabel: `${readyPharmacyCount} antri obat`,
          }
        : null;

  return {
    publicQueue,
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

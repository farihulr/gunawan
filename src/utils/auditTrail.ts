import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  MAX_AUDIT_SUMMARY_LENGTH,
  MAX_DOCTOR_NAME_LENGTH,
  MAX_PATIENT_NAME_LENGTH,
  MAX_RM_NUMBER_LENGTH,
  type AuditActionType,
  type MedicalAuditLog,
  type StaffRole,
} from '../types/queue';

export const AUDIT_ACTION_LABELS: Record<AuditActionType, string> = {
  register: 'Pendaftaran Kunjungan',
  nurse_vitals: 'Asesmen Suster & TTV',
  doctor_soap: 'SOAP & Diagnosa Dokter',
  pharmacy_dispense: 'Pelayanan Apotek & Kasir',
  status_change: 'Perubahan Status Antrian',
  lock_record: 'Kunci Permanen RM',
  satusehat_sync: 'Sinkronisasi SATUSEHAT',
  letter_print: 'Penerbitan Surat Medis',
  emr_profile_update: 'Pembaruan Master Pasien',
};

export const AUDIT_ACTION_CLASSES: Record<AuditActionType, string> = {
  register: 'bg-slate-100 text-slate-800 border-slate-200',
  nurse_vitals: 'bg-sky-50 text-sky-800 border-sky-200',
  doctor_soap: 'bg-teal-50 text-teal-800 border-teal-200',
  pharmacy_dispense: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  status_change: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  lock_record: 'bg-amber-50 text-amber-900 border-amber-300',
  satusehat_sync: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  letter_print: 'bg-violet-50 text-violet-800 border-violet-200',
  emr_profile_update: 'bg-slate-100 text-slate-700 border-slate-300',
};

export interface AuditLogInput {
  registrationId: string;
  patientPhone: string;
  patientName: string;
  rmNumber?: string;
  action: AuditActionType;
  actorUid: string;
  actorName: string;
  actorRole: StaffRole;
  summary: string;
  changedFields?: string[];
}

function generateAuditLogId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `aud_${Date.now()}_${rand}`;
}

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length >= 1 ? cleaned : fallback;
}

function sanitizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 9 && digits.length <= 15) return digits;
  return null;
}

export function buildAuditLogPayload(input: AuditLogInput): Record<string, unknown> | null {
  const phone = sanitizePhone(input.patientPhone);
  if (!phone || !input.actorUid.trim()) return null;

  const cleanPatientName = (input.patientName.trim() || 'Pasien').slice(0, MAX_PATIENT_NAME_LENGTH);
  const safePatientName = cleanPatientName.length >= 2 ? cleanPatientName : 'Pasien';

  const cleanActorName = (input.actorName.trim() || 'Petugas').slice(0, MAX_DOCTOR_NAME_LENGTH);
  const safeSummary = (input.summary.trim() || 'Perubahan catatan rekam medis').slice(
    0,
    MAX_AUDIT_SUMMARY_LENGTH
  );
  const safeFields = (input.changedFields ?? [])
    .map((f) => f.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 25);

  const payload: Record<string, unknown> = {
    registrationId: sanitizeId(input.registrationId, phone),
    patientPhone: phone,
    patientName: safePatientName,
    action: input.action,
    actorUid: input.actorUid.trim().slice(0, 128),
    actorName: cleanActorName,
    actorRole: input.actorRole,
    summary: safeSummary.length >= 3 ? safeSummary : 'Update RM',
    changedFields: safeFields,
    createdAt: serverTimestamp(),
  };

  const cleanRm = (input.rmNumber ?? '').trim().slice(0, MAX_RM_NUMBER_LENGTH);
  if (cleanRm) {
    payload.rmNumber = cleanRm;
  }

  return payload;
}

export function addAuditLogToBatch(batch: WriteBatch, input: AuditLogInput): void {
  const payload = buildAuditLogPayload(input);
  if (!payload) return;
  const logRef = doc(db, 'medicalAuditLogs', generateAuditLogId());
  batch.set(logRef, payload);
}

export async function writeAuditLog(input: AuditLogInput): Promise<void> {
  const payload = buildAuditLogPayload(input);
  if (!payload) return;
  try {
    const logRef = doc(db, 'medicalAuditLogs', generateAuditLogId());
    await setDoc(logRef, payload);
  } catch (error) {
    console.warn('Gagal menulis log audit:', error);
  }
}

export function mapAuditLogDoc(docSnap: {
  id: string;
  data: () => Record<string, any>;
}): MedicalAuditLog {
  const d = docSnap.data();
  return {
    id: docSnap.id,
    registrationId: String(d.registrationId || ''),
    patientPhone: String(d.patientPhone || ''),
    patientName: String(d.patientName || ''),
    rmNumber: d.rmNumber ? String(d.rmNumber) : undefined,
    action: (d.action as AuditActionType) || 'status_change',
    actorUid: String(d.actorUid || ''),
    actorName: String(d.actorName || 'Petugas'),
    actorRole: (d.actorRole as StaffRole) || 'admin',
    summary: String(d.summary || ''),
    changedFields: Array.isArray(d.changedFields)
      ? d.changedFields.map((x: unknown) => String(x))
      : [],
    createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : null,
  };
}

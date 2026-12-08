import type { PancengVillage } from '../constants/panceng';

export const MAX_PATIENT_NAME_LENGTH = 80;
export const MIN_PATIENT_NAME_LENGTH = 2;
export const MAX_COMPLAINT_LENGTH = 300;
export const MIN_COMPLAINT_LENGTH = 3;
export const MIN_PHONE_LENGTH = 9;
export const MAX_PHONE_LENGTH = 15;

export const MAX_RM_NUMBER_LENGTH = 12;
export const MAX_NIK_LENGTH = 16;
export const MAX_BIRTH_DATE_LENGTH = 10;
export const MAX_ADDRESS_DETAIL_LENGTH = 160;
export const MAX_ALLERGIES_LENGTH = 250;
export const MAX_CHRONIC_CONDITIONS_LENGTH = 250;
export const MAX_BPJS_NUMBER_LENGTH = 20;

export const MAX_ANAMNESIS_LENGTH = 600;
export const MAX_BLOOD_PRESSURE_LENGTH = 30;
export const MAX_BODY_TEMP_LENGTH = 20;
export const MAX_BLOOD_SUGAR_LENGTH = 30;
export const MAX_HEART_RATE_LENGTH = 15;
export const MAX_RESPIRATORY_RATE_LENGTH = 15;
export const MAX_SPO2_LENGTH = 10;
export const MAX_WEIGHT_KG_LENGTH = 10;
export const MAX_HEIGHT_CM_LENGTH = 10;
export const MAX_EXAM_NOTE_LENGTH = 500;
export const MAX_ICD10_CODE_LENGTH = 15;
export const MAX_ICD10_NAME_LENGTH = 150;
export const MAX_DOCTOR_DIAGNOSIS_LENGTH = 500;
export const MAX_MEDICAL_ACTION_LENGTH = 300;
export const MAX_PRESCRIPTION_LENGTH = 600;
export const MAX_FOLLOW_UP_NOTE_LENGTH = 400;
export const MAX_PHARMACY_NOTE_LENGTH = 400;

export type StaffRole = 'admin' | 'suster' | 'dokter' | 'apoteker';
export type PatientGender = 'Laki-laki' | 'Perempuan';
export type BloodType = '-' | 'A' | 'B' | 'AB' | 'O';
export type InsuranceType = 'Umum' | 'BPJS Kesehatan' | 'Asuransi Lain';
export type RegistrationStatus =
  | 'waiting'
  | 'in_nurse'
  | 'ready_doctor'
  | 'serving'
  | 'ready_pharmacy'
  | 'in_pharmacy'
  | 'served'
  | 'skipped';
export type PaymentStatus = 'unpaid' | 'paid';

export interface StaffAccount {
  uid: string;
  email: string;
  role: StaffRole;
  displayName?: string;
  createdAt: Date | null;
}

export interface ClinicSession {
  sessionDate: string;
  lastQueueNumber: number;
  currentServingNumber: number;
  lastServedNumber: number;
  servedCount: number;
  isOpen: boolean;
  updatedAt: Date | null;
}

export interface ClinicScheduleSettings {
  openDays: number[];
  updatedAt: Date | null;
}

export interface PatientProfile {
  phone: string;
  patientName: string;
  gender?: PatientGender;
  village: PancengVillage;
  lastSessionDate?: string;
  lastQueueNumber?: number;
  lastRegisteredAt?: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PatientEmrProfile {
  phone: string;
  rmNumber: string;
  patientName: string;
  gender: PatientGender;
  village: PancengVillage;
  nik?: string;
  birthDate?: string;
  bloodType?: BloodType;
  addressDetail?: string;
  allergies?: string;
  chronicConditions?: string;
  insuranceType?: InsuranceType;
  bpjsNumber?: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PatientRegistration {
  id: string;
  sessionDate: string;
  queueNumber: number;
  rmNumber?: string;
  phone: string;
  patientName: string;
  gender?: PatientGender;
  village: PancengVillage;
  complaint: string;
  anamnesis?: string;
  status: RegistrationStatus;
  ticketCode?: string;
  bloodPressure?: string;
  bodyTemperature?: string;
  bloodSugar?: string;
  heartRate?: string;
  respiratoryRate?: string;
  spo2?: string;
  weightKg?: string;
  heightCm?: string;
  examinationNote?: string;
  examinedAt?: Date | null;
  icd10Code?: string;
  icd10Name?: string;
  doctorDiagnosis?: string;
  medicalAction?: string;
  prescription?: string;
  followUpNote?: string;
  doctorExaminedAt?: Date | null;
  totalPayment?: number | null;
  paymentStatus?: PaymentStatus;
  pharmacyNote?: string;
  dispensedAt?: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PublicQueueItem {
  id: string;
  sessionDate: string;
  queueNumber: number;
  maskedName: string;
  maskedPhone: string;
  maskedComplaint: '****';
  gender: PatientGender;
  village: PancengVillage;
  status: RegistrationStatus;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface LocalTicket {
  id: string;
  sessionDate: string;
  queueNumber: number;
  maskedPhone: string;
  maskedName: string;
  gender: PatientGender;
  village: PancengVillage;
  ticketCode?: string;
  registeredAtIso: string;
}

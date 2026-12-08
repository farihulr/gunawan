# Security Specification: Sistem Antrian & Rekam Medis Elektronik (RME) Praktik Dr. H. Gunawan, MMRS

## 1. Data Invariants
1. **No PII or Clinical Data Exposure to Public**: `registrations/{registrationId}` (visits & SOAP medical records) and `patientEmrProfiles/{phone}` (master patient EMR dossiers containing No. RM, NIK, birth date, blood type, allergies, chronic conditions, and BPJS numbers) must NEVER be readable (`get` or `list`) by unauthenticated or non-staff users. Only verified clinic staff (`isStaff()`) may access them.
2. **Public Queue Status Only**: `clinicSessions/{sessionDate}` stores strictly numeric queue progress (`lastQueueNumber`, `currentServingNumber`, `lastServedNumber`, `servedCount`, `isOpen`, `sessionDate`, `updatedAt`) with zero PII. Only single-document `get` by valid `YYYY-MM-DD` ID is allowed publicly.
3. **Public Privacy-Masked Queue Feed**: `publicQueue/{registrationId}` exposes only masked names, masked phones, `"****"` complaints, village, gender, and queue status.
4. **Atomic Sequential Queue Numbering**: A non-admin creating a registration MUST simultaneously create/increment `clinicSessions/{sessionDate}` and `publicQueue/{registrationId}` in the exact same transaction (`getAfter` + `existsAfter`), with deterministic `registrationId = sessionDate + "_" + queueNumber`.
5. **Village Allowlist**: `village` MUST strictly match one of the 14 official villages in Kecamatan Panceng, Kabupaten Gresik.
6. **Role-Based Staff Verification**: Verified clinic staff (`isStaff()`) must authenticate via Firebase Auth and hold a role entry (`admin`, `suster`, `dokter`, or `apoteker`) in `/admins/{uid}` (or verified owner email `sufaah297@gmail.com` / `farihulrouf@gmail.com`). Each role may only update its own clinical/pharmacy workflow fields on `/registrations`, while `admin`, `suster`, and `dokter` may create/update master EMR dossiers in `/patientEmrProfiles`, and only `admin` can manage staff accounts, schedule settings, or delete records.
7. **Strict Server Timestamps & Bounded Strings**: All non-admin `createdAt` and all `updatedAt` fields must equal `request.time`. Verified admins (`isAdmin()`) may record historical registration/checkup timestamps when backfilling patient visit history, still bounded by schema rules. Every string field has explicit `size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **PII List Scrape**: Unauthenticated or non-staff user calls `list` on `/registrations` or `/patientEmrProfiles`.
2. **PII Single Doc Read**: Unauthenticated or non-staff user calls `get` on `/registrations/2026-12-06_1` or `/patientEmrProfiles/081234560001`.
3. **Ghost Field Shadow Create**: Creating a registration or EMR profile with an extra `isVip: true` or `role: "admin"` field.
4. **Invalid Village Injection**: Creating a registration or EMR profile with `village: "Jakarta"` (outside Kecamatan Panceng).
5. **Queue Number Forgery**: Creating `/registrations/2026-12-06_99` without incrementing `/clinicSessions/2026-12-06.lastQueueNumber` to `99` by `+1`.
6. **Skipped Status Create**: Creating a registration with `status: "serving"` or `status: "served"` instead of `"waiting"`.
7. **Timestamp Spoofing**: Creating a registration or EMR profile with a backdated or future `createdAt` instead of `request.time` (as non-admin).
8. **Payload Bloat (Denial of Wallet)**: Creating a registration with a 5,000-character `complaint` or `anamnesis`, or creating an EMR profile with a 500-character `allergies`.
9. **Public Session Tampering**: Non-staff attempting to update `currentServingNumber`, `lastServedNumber`, or `isOpen` on `/clinicSessions/2026-12-06`.
10. **Unauthorized Role Cross-Mutation**: `apoteker` attempting to modify `doctorDiagnosis`, `icd10Code`, or `allergies` on `/registrations` or `/patientEmrProfiles`.
11. **Unverified Admin Email Spoof**: User with `email == 'sufaah297@gmail.com'` and `email_verified == false` attempting to read `/registrations` or `/patientEmrProfiles`.
12. **Self-Assigned Admin Escalation**: Non-admin attempting to write `/admins/{uid}` to grant themselves admin privileges.

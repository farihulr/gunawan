import { useEffect, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { KeyRound, RotateCcw, Save, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import {
  formatAdminIdentity,
  resolveAdminAuthEmail,
  STAFF_ROLE_LABELS,
} from '../constants/panceng';
import {
  db,
  getSecondaryAuth,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { StaffAccount, StaffRole } from '../types/queue';

interface StaffAccountSectionProps {
  user: User;
  staffRole: StaffRole;
  actionBusy: boolean;
  onResetDemoData: () => Promise<void>;
}

const ROLE_BADGE_CLASSES: Record<StaffRole, string> = {
  admin: 'text-slate-800 bg-slate-100 border-slate-300',
  suster: 'text-sky-800 bg-sky-50 border-sky-200',
  dokter: 'text-teal-800 bg-teal-50 border-teal-200',
  apoteker: 'text-emerald-800 bg-emerald-50 border-emerald-200',
};

export function StaffAccountSection({
  user,
  staffRole,
  actionBusy,
  onResetDemoData,
}: StaffAccountSectionProps) {
  const isAdmin = staffRole === 'admin';
  const isPasswordProvider = user.providerData.some((p) => p.providerId === 'password');

  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  // Own password change state (available to any username/password user)
  const [oldPassword, setOldPassword] = useState('');
  const [ownNewPassword, setOwnNewPassword] = useState('');
  const [ownConfirmPassword, setOwnConfirmPassword] = useState('');
  const [ownPwdBusy, setOwnPwdBusy] = useState(false);
  const [ownPwdFeedback, setOwnPwdFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Staff provisioning form (Admin only)
  const [staffRoleInput, setStaffRoleInput] = useState<StaffRole>('suster');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffDisplayName, setStaffDisplayName] = useState('');
  const [staffNewPassword, setStaffNewPassword] = useState('');
  const [staffConfirmPassword, setStaffConfirmPassword] = useState('');
  const [staffExistingPassword, setStaffExistingPassword] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffFeedback, setStaffFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setStaffAccounts([]);
      return;
    }

    setLoadingAccounts(true);
    const unsubscribe = onSnapshot(
      collection(db, 'admins'),
      (snap) => {
        const list: StaffAccount[] = snap.docs.map((d) => {
          const data = d.data();
          const role = (data.role as StaffRole) || 'admin';
          return {
            uid: d.id,
            email: String(data.email || ''),
            role,
            displayName: data.displayName ? String(data.displayName) : undefined,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          };
        });
        const order: Record<StaffRole, number> = {
          admin: 0,
          suster: 1,
          dokter: 2,
          apoteker: 3,
        };
        list.sort((a, b) => {
          const rDiff = order[a.role] - order[b.role];
          if (rDiff !== 0) return rDiff;
          return a.email.localeCompare(b.email);
        });
        setStaffAccounts(list);
        setLoadingAccounts(false);
      },
      (error) => {
        setLoadingAccounts(false);
        handleFirestoreError(error, OperationType.LIST, 'admins');
      }
    );

    return unsubscribe;
  }, [isAdmin]);

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault();
    setOwnPwdFeedback(null);
    if (!user.email) return;

    if (!oldPassword) {
      setOwnPwdFeedback({ type: 'error', text: 'Masukkan password saat ini.' });
      return;
    }
    if (ownNewPassword.length < 6) {
      setOwnPwdFeedback({ type: 'error', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (ownNewPassword !== ownConfirmPassword) {
      setOwnPwdFeedback({ type: 'error', text: 'Konfirmasi password baru tidak cocok.' });
      return;
    }

    setOwnPwdBusy(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, oldPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, ownNewPassword);
      setOldPassword('');
      setOwnNewPassword('');
      setOwnConfirmPassword('');
      setOwnPwdFeedback({
        type: 'success',
        text: 'Password berhasil diperbarui. Gunakan password baru untuk login berikutnya.',
      });
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setOwnPwdFeedback({ type: 'error', text: 'Password saat ini tidak sesuai.' });
      } else if (code === 'auth/weak-password') {
        setOwnPwdFeedback({ type: 'error', text: 'Password baru terlalu lemah (minimal 6 karakter).' });
      } else if (code === 'auth/requires-recent-login') {
        setOwnPwdFeedback({
          type: 'error',
          text: 'Sesi login terlalu lama. Silakan keluar lalu masuk kembali sebelum mengganti password.',
        });
      } else {
        setOwnPwdFeedback({ type: 'error', text: 'Gagal mengubah password. Silakan coba lagi.' });
      }
    } finally {
      setOwnPwdBusy(false);
    }
  };

  const handleProvisionStaffAccount = async (e: FormEvent) => {
    e.preventDefault();
    setStaffFeedback(null);

    const cleanedUsername = staffUsername.trim().toLowerCase().replace(/\s+/g, '');
    if (cleanedUsername.length < 3) {
      setStaffFeedback({
        type: 'error',
        text: 'Username minimal 3 karakter (contoh: suster1, drgunawan, apotik).',
      });
      return;
    }
    if (staffNewPassword.length < 6) {
      setStaffFeedback({ type: 'error', text: 'Password minimal 6 karakter.' });
      return;
    }
    if (staffNewPassword !== staffConfirmPassword) {
      setStaffFeedback({ type: 'error', text: 'Konfirmasi password tidak cocok.' });
      return;
    }

    const targetEmail = resolveAdminAuthEmail(cleanedUsername);
    const cleanedDisplayName = staffDisplayName.trim().slice(0, 80);
    const secondaryAuth = getSecondaryAuth();
    setStaffBusy(true);

    try {
      let targetUid = '';
      let actionLabel = 'dibuat';

      try {
        const created = await createUserWithEmailAndPassword(
          secondaryAuth,
          targetEmail,
          staffNewPassword
        );
        targetUid = created.user.uid;
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use') {
          if (!staffExistingPassword) {
            setStaffFeedback({
              type: 'error',
              text: `Username "${cleanedUsername}" sudah terdaftar. Isi "Password Saat Ini" untuk memperbarui password/perannya.`,
            });
            return;
          }
          const signed = await signInWithEmailAndPassword(
            secondaryAuth,
            targetEmail,
            staffExistingPassword
          );
          await updatePassword(signed.user, staffNewPassword);
          targetUid = signed.user.uid;
          actionLabel = 'diperbarui';
        } else {
          throw err;
        }
      }

      if (targetUid) {
        const staffDocRef = doc(db, 'admins', targetUid);
        const existingSnap = await getDoc(staffDocRef);
        const payload: {
          email: string;
          role: StaffRole;
          displayName?: string;
        } = {
          email: targetEmail,
          role: staffRoleInput,
        };
        if (cleanedDisplayName) {
          payload.displayName = cleanedDisplayName;
        }

        if (!existingSnap.exists()) {
          await setDoc(staffDocRef, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        } else {
          await updateDoc(staffDocRef, payload);
        }
      }

      setStaffUsername('');
      setStaffDisplayName('');
      setStaffNewPassword('');
      setStaffConfirmPassword('');
      setStaffExistingPassword('');
      setStaffFeedback({
        type: 'success',
        text: `Akun ${STAFF_ROLE_LABELS[staffRoleInput]} "${cleanedUsername}" berhasil ${actionLabel} dan siap dipakai login.`,
      });
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setStaffFeedback({
          type: 'error',
          text: 'Metode Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password → Enable).',
        });
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setStaffFeedback({
          type: 'error',
          text: 'Password saat ini untuk username tersebut tidak cocok.',
        });
      } else if (code === 'auth/weak-password') {
        setStaffFeedback({ type: 'error', text: 'Password minimal 6 karakter.' });
      } else {
        setStaffFeedback({
          type: 'error',
          text: 'Gagal menyimpan akun petugas. Pastikan Email/Password aktif di Firebase Console.',
        });
      }
    } finally {
      try {
        await signOut(secondaryAuth);
      } catch {
        // Ignore secondary signout errors
      }
      setStaffBusy(false);
    }
  };

  const handleDeleteStaff = async (account: StaffAccount) => {
    if (account.uid === user.uid) return;
    setStaffBusy(true);
    setStaffFeedback(null);
    try {
      await deleteDoc(doc(db, 'admins', account.uid));
      setStaffFeedback({
        type: 'success',
        text: `Akses petugas "${formatAdminIdentity(account.email)}" dicabut dari sistem klinik.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `admins/${account.uid}`);
    } finally {
      setStaffBusy(false);
    }
  };

  return (
    <div
      className={
        isAdmin
          ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
          : 'space-y-6 max-w-2xl mx-auto'
      }
    >
      <div className={isAdmin ? 'lg:col-span-7 space-y-6' : 'space-y-6'}>
        {isAdmin && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-teal-700" />
                <h3 className="text-lg lg:text-xl font-bold text-slate-900">
                  Tambah / Kelola Akun Petugas Klinik
                </h3>
              </div>
              <p className="text-sm text-slate-600">
                Buat akun login terpisah untuk Suster, Dokter, Apoteker, atau Admin agar
                masing-masing dapat login dan menjalankan alur pelayanannya.
              </p>
            </div>

            <form onSubmit={handleProvisionStaffAccount} className="space-y-3.5">
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">Peran Petugas</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['suster', 'dokter', 'apoteker', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setStaffRoleInput(r)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs lg:text-[13px] font-semibold transition-colors ${
                        staffRoleInput === r
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {STAFF_ROLE_LABELS[r]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="staff-username"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Username Login
                  </label>
                  <input
                    id="staff-username"
                    type="text"
                    required
                    value={staffUsername}
                    onChange={(e) => setStaffUsername(e.target.value)}
                    placeholder={
                      staffRoleInput === 'suster'
                        ? 'Contoh: suster1'
                        : staffRoleInput === 'dokter'
                          ? 'Contoh: dokter'
                          : staffRoleInput === 'apoteker'
                            ? 'Contoh: apoteker'
                            : 'Contoh: admin'
                    }
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="staff-display"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Nama Petugas (opsional)
                  </label>
                  <input
                    id="staff-display"
                    type="text"
                    maxLength={80}
                    value={staffDisplayName}
                    onChange={(e) => setStaffDisplayName(e.target.value)}
                    placeholder={
                      staffRoleInput === 'suster'
                        ? 'Contoh: Suster Rina'
                        : staffRoleInput === 'dokter'
                          ? 'Contoh: Dr. H. Gunawan'
                          : staffRoleInput === 'apoteker'
                            ? 'Contoh: Apt. Budi'
                            : 'Contoh: Admin Utama'
                    }
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="staff-new-pwd"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Password (minimal 6 karakter)
                  </label>
                  <input
                    id="staff-new-pwd"
                    type="password"
                    required
                    minLength={6}
                    value={staffNewPassword}
                    onChange={(e) => setStaffNewPassword(e.target.value)}
                    placeholder="Buat password akun"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="staff-confirm-pwd"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Ulangi Password
                  </label>
                  <input
                    id="staff-confirm-pwd"
                    type="password"
                    required
                    minLength={6}
                    value={staffConfirmPassword}
                    onChange={(e) => setStaffConfirmPassword(e.target.value)}
                    placeholder="Ulangi password"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="staff-old-pwd"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Password Lama (isi hanya jika mengubah password/peran username yang sudah ada)
                </label>
                <input
                  id="staff-old-pwd"
                  type="password"
                  value={staffExistingPassword}
                  onChange={(e) => setStaffExistingPassword(e.target.value)}
                  placeholder="Kosongkan jika membuat akun baru"
                  className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              {staffFeedback && (
                <p
                  className={`text-xs font-medium rounded-xl px-3.5 py-2.5 border ${
                    staffFeedback.type === 'success'
                      ? 'text-teal-800 bg-teal-50 border-teal-200'
                      : 'text-rose-800 bg-rose-50 border-rose-200'
                  }`}
                >
                  {staffFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={staffBusy}
                className="min-h-[48px] px-6 py-3 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{staffBusy ? 'Memproses...' : 'Simpan Akun Petugas'}</span>
              </button>
            </form>
          </section>
        )}

        {isPasswordProvider && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-teal-700" />
                <h3 className="text-lg lg:text-xl font-bold text-slate-900">
                  Ganti Password Saya
                </h3>
              </div>
              <p className="text-sm text-slate-600">
                Anda masuk sebagai username{' '}
                <strong className="text-slate-900">{formatAdminIdentity(user.email)}</strong> (
                {STAFF_ROLE_LABELS[staffRole]}).
              </p>
            </div>

            <form onSubmit={handleChangeOwnPassword} className="space-y-3.5">
              <div className="space-y-1.5">
                <label htmlFor="old-pwd" className="block text-xs font-semibold text-slate-700">
                  Password Saat Ini
                </label>
                <input
                  id="old-pwd"
                  type="password"
                  required
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  placeholder="Masukkan password saat ini"
                  className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="new-pwd" className="block text-xs font-semibold text-slate-700">
                    Password Baru (minimal 6 karakter)
                  </label>
                  <input
                    id="new-pwd"
                    type="password"
                    required
                    minLength={6}
                    value={ownNewPassword}
                    onChange={(e) => setOwnNewPassword(e.target.value)}
                    placeholder="Masukkan password baru"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="confirm-pwd"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Ulangi Password Baru
                  </label>
                  <input
                    id="confirm-pwd"
                    type="password"
                    required
                    minLength={6}
                    value={ownConfirmPassword}
                    onChange={(e) => setOwnConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              </div>

              {ownPwdFeedback && (
                <p
                  className={`text-xs font-medium rounded-xl px-3.5 py-2.5 border ${
                    ownPwdFeedback.type === 'success'
                      ? 'text-teal-800 bg-teal-50 border-teal-200'
                      : 'text-rose-800 bg-rose-50 border-rose-200'
                  }`}
                >
                  {ownPwdFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={ownPwdBusy}
                className="min-h-[48px] px-6 py-3 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{ownPwdBusy ? 'Menyimpan...' : 'Simpan Password Baru'}</span>
              </button>
            </form>
          </section>
        )}
      </div>

      {(isAdmin || !isPasswordProvider) && (
        <div className={isAdmin ? 'lg:col-span-5 space-y-6' : 'space-y-6'}>
          {isAdmin && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm lg:text-base font-bold text-slate-900">
                  <Users className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Daftar Akun Petugas Terdaftar</span>
                </div>
                <span className="text-xs lg:text-[13px] text-slate-500 tabular-nums">
                  {staffAccounts.length} akun
                </span>
              </div>

              {loadingAccounts ? (
                <p className="text-xs text-slate-500 py-3">Memuat daftar akun...</p>
              ) : staffAccounts.length === 0 ? (
                <p className="text-xs lg:text-[13px] text-slate-500 py-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl px-3.5">
                  Belum ada akun username tambahan. Gunakan formulir di samping untuk membuat akun
                  Suster, Dokter, dan Apoteker.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {staffAccounts.map((acc) => (
                    <div
                      key={acc.uid}
                      className="px-3.5 py-3 flex items-center justify-between gap-3 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {acc.displayName || formatAdminIdentity(acc.email)}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${ROLE_BADGE_CLASSES[acc.role]}`}
                          >
                            {STAFF_ROLE_LABELS[acc.role]}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 font-mono truncate">
                          Username: {formatAdminIdentity(acc.email)}
                        </p>
                      </div>
                      {acc.uid !== user.uid ? (
                        <button
                          type="button"
                          disabled={staffBusy}
                          onClick={() => void handleDeleteStaff(acc)}
                          title="Hapus akses petugas ini"
                          className="min-h-[38px] px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-teal-700 font-semibold shrink-0">
                          Sedang Dipakai
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {!isPasswordProvider && (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 lg:p-6 flex items-center gap-3 text-xs lg:text-[13px] text-slate-600">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>
                Anda masuk sebagai Pemilik Klinik menggunakan akun Google{' '}
                <strong className="text-slate-900">{user.email}</strong>.
              </span>
            </section>
          )}

          {isAdmin && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-3">
              <p className="text-xs lg:text-sm font-bold text-slate-900">
                Reset Data Demo Pasien &amp; Rekam Medis
              </p>
              <p className="text-xs lg:text-[13px] text-slate-500 leading-relaxed">
                Hapus seluruh data antrian, profil &amp; rekam medis lalu buat ulang 10 pasien sample
                lengkap dengan No. RM, alergi, TTV lengkap, diagnosa ICD-10, SOAP, serta riwayat
                kunjungan (24 Nov, 1 Des &amp; hari ini).
              </p>
              <button
                type="button"
                disabled={actionBusy || staffBusy}
                onClick={() => void onResetDemoData()}
                className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-2 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{actionBusy ? 'Memproses...' : 'Reset & Buat 10 Sample Pasien'}</span>
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

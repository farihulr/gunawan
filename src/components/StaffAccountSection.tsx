import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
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
import {
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Pencil,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  formatAdminIdentity,
  resolveAdminAuthEmail,
  STAFF_ROLE_LABELS,
} from '../constants/panceng';
import {
  auth,
  db,
  getSecondaryAuth,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { MAX_SIP_NUMBER_LENGTH, type StaffAccount, type StaffRole } from '../types/queue';

interface StaffAccountSectionProps {
  user: User;
  staffRole: StaffRole;
  currentDisplayName: string;
  currentSipNumber: string;
  actionBusy: boolean;
  onResetDemoData: () => Promise<void>;
}

const ROLE_BADGE_CLASSES: Record<StaffRole, string> = {
  admin: 'text-slate-800 bg-slate-100 border-slate-300',
  suster: 'text-sky-800 bg-sky-50 border-sky-200',
  dokter: 'text-teal-800 bg-teal-50 border-teal-200',
  apoteker: 'text-emerald-800 bg-emerald-50 border-emerald-200',
};

const SYNTHETIC_DOMAIN_SUFFIX = '@klinik-gunawan.local';

export function StaffAccountSection({
  user,
  staffRole,
  currentDisplayName,
  currentSipNumber,
  actionBusy,
  onResetDemoData,
}: StaffAccountSectionProps) {
  const isAdmin = staffRole === 'admin';
  const isPasswordProvider = user.providerData.some((p) => p.providerId === 'password');

  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountSearch, setAccountSearch] = useState('');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [listFeedback, setListFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Own profile display name & SIP state (all staff)
  const [ownDisplayNameInput, setOwnDisplayNameInput] = useState(currentDisplayName);
  const [ownSipInput, setOwnSipInput] = useState(currentSipNumber);
  const [ownProfileBusy, setOwnProfileBusy] = useState(false);
  const [ownProfileFeedback, setOwnProfileFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Own password change state (username/password user)
  const [oldPassword, setOldPassword] = useState('');
  const [ownNewPassword, setOwnNewPassword] = useState('');
  const [ownConfirmPassword, setOwnConfirmPassword] = useState('');
  const [showOwnPasswords, setShowOwnPasswords] = useState(false);
  const [ownPwdBusy, setOwnPwdBusy] = useState(false);
  const [ownPwdFeedback, setOwnPwdFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Staff provisioning form (Admin only)
  const [staffRoleInput, setStaffRoleInput] = useState<StaffRole>('suster');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffDisplayName, setStaffDisplayName] = useState('');
  const [staffSipInput, setStaffSipInput] = useState('');
  const [staffNewPassword, setStaffNewPassword] = useState('');
  const [staffConfirmPassword, setStaffConfirmPassword] = useState('');
  const [staffExistingPassword, setStaffExistingPassword] = useState('');
  const [showCreatePasswords, setShowCreatePasswords] = useState(false);
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffFeedback, setStaffFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Edit registered staff modal (Admin only)
  const [editingAccount, setEditingAccount] = useState<StaffAccount | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editSipNumber, setEditSipNumber] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('suster');
  const [changeEditPassword, setChangeEditPassword] = useState(false);
  const [editCurrentPassword, setEditCurrentPassword] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editConfirmPassword, setEditConfirmPassword] = useState('');
  const [showEditPasswords, setShowEditPasswords] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [resetEmailBusy, setResetEmailBusy] = useState(false);
  const [editFeedback, setEditFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setOwnDisplayNameInput(currentDisplayName);
  }, [currentDisplayName]);

  useEffect(() => {
    setOwnSipInput(currentSipNumber);
  }, [currentSipNumber]);

  useEffect(() => {
    if (!editingAccount) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editBusy) {
        setEditingAccount(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingAccount, editBusy]);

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
            sipNumber: data.sipNumber ? String(data.sipNumber) : undefined,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          };
        });
        const order: Record<StaffRole, number> = {
          admin: 0,
          dokter: 1,
          suster: 2,
          apoteker: 3,
        };
        list.sort((a, b) => {
          const rDiff = order[a.role] - order[b.role];
          if (rDiff !== 0) return rDiff;
          return (a.displayName || a.email).localeCompare(b.displayName || b.email);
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

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return staffAccounts;
    return staffAccounts.filter((acc) => {
      const identity = formatAdminIdentity(acc.email).toLowerCase();
      const name = (acc.displayName || '').toLowerCase();
      const roleLabel = STAFF_ROLE_LABELS[acc.role].toLowerCase();
      return (
        identity.includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        name.includes(q) ||
        roleLabel.includes(q)
      );
    });
  }, [staffAccounts, accountSearch]);

  const handleSaveOwnDisplayName = async (e: FormEvent) => {
    e.preventDefault();
    setOwnProfileFeedback(null);
    const cleaned = ownDisplayNameInput.trim().slice(0, 80);
    const cleanedSip = ownSipInput.trim().slice(0, MAX_SIP_NUMBER_LENGTH);
    if (!cleaned) {
      setOwnProfileFeedback({
        type: 'error',
        text: 'Nama tampilan tidak boleh kosong.',
      });
      return;
    }

    setOwnProfileBusy(true);
    try {
      const ref = doc(db, 'admins', user.uid);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, { displayName: cleaned, sipNumber: cleanedSip });
      } else {
        await setDoc(ref, {
          email: user.email || resolveAdminAuthEmail(user.uid),
          role: staffRole,
          displayName: cleaned,
          sipNumber: cleanedSip,
          createdAt: serverTimestamp(),
        });
      }
      setOwnProfileFeedback({
        type: 'success',
        text: cleanedSip
          ? `Profil "${cleaned}" (SIP: ${cleanedSip}) berhasil disimpan.`
          : `Nama tampilan berhasil diubah menjadi "${cleaned}".`,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `admins/${user.uid}`);
      } catch {
        // Logged
      }
      setOwnProfileFeedback({
        type: 'error',
        text: 'Gagal menyimpan nama tampilan. Pastikan sesi Anda masih aktif.',
      });
    } finally {
      setOwnProfileBusy(false);
    }
  };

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
        setOwnPwdFeedback({
          type: 'error',
          text: 'Password baru terlalu lemah (minimal 6 karakter).',
        });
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
        text: 'Username minimal 3 karakter (contoh: suster1, drbudi, apotik).',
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
              text: `Username "${cleanedUsername}" sudah terdaftar. Gunakan tombol "Edit" di daftar sebelah kanan untuk ubah nama/peran, atau isi Password Lama untuk ubah password.`,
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
        const cleanedSip = staffSipInput.trim().slice(0, MAX_SIP_NUMBER_LENGTH);
        const payload: {
          email: string;
          role: StaffRole;
          displayName?: string;
          sipNumber?: string;
        } = {
          email: targetEmail,
          role: staffRoleInput,
        };
        if (cleanedDisplayName) {
          payload.displayName = cleanedDisplayName;
        }
        if (cleanedSip) {
          payload.sipNumber = cleanedSip;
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
      setStaffSipInput('');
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

  const openEditModal = (account: StaffAccount) => {
    setEditingAccount(account);
    setEditDisplayName(account.displayName || formatAdminIdentity(account.email));
    setEditSipNumber(account.sipNumber || '');
    setEditRole(account.role);
    setChangeEditPassword(false);
    setEditCurrentPassword('');
    setEditNewPassword('');
    setEditConfirmPassword('');
    setShowEditPasswords(false);
    setEditFeedback(null);
  };

  const handleSaveEditedAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setEditFeedback(null);

    const cleanedName = editDisplayName.trim().slice(0, 80);
    const cleanedSip = editSipNumber.trim().slice(0, MAX_SIP_NUMBER_LENGTH);
    if (cleanedName.length < 2) {
      setEditFeedback({
        type: 'error',
        text: 'Nama petugas minimal 2 karakter.',
      });
      return;
    }

    if (changeEditPassword) {
      if (!editCurrentPassword) {
        setEditFeedback({
          type: 'error',
          text: 'Masukkan Password Saat Ini akun tersebut untuk mengganti password.',
        });
        return;
      }
      if (editNewPassword.length < 6) {
        setEditFeedback({
          type: 'error',
          text: 'Password baru minimal 6 karakter.',
        });
        return;
      }
      if (editNewPassword !== editConfirmPassword) {
        setEditFeedback({
          type: 'error',
          text: 'Konfirmasi password baru tidak cocok.',
        });
        return;
      }
    }

    setEditBusy(true);
    const isSelf = editingAccount.uid === user.uid;
    const secondaryAuth = getSecondaryAuth();

    try {
      // 1. Update password first if requested (so if wrong current password, profile doesn't give false partial success)
      if (changeEditPassword) {
        if (isSelf) {
          if (!user.email) {
            throw new Error('Akun ini tidak memiliki kredensial password.');
          }
          const cred = EmailAuthProvider.credential(user.email, editCurrentPassword);
          await reauthenticateWithCredential(user, cred);
          await updatePassword(user, editNewPassword);
        } else {
          const signed = await signInWithEmailAndPassword(
            secondaryAuth,
            editingAccount.email,
            editCurrentPassword
          );
          await updatePassword(signed.user, editNewPassword);
        }
      }

      // 2. Update Firestore /admins/{uid} (Nama Petugas, SIP, & Peran)
      const staffDocRef = doc(db, 'admins', editingAccount.uid);
      const nextRole: StaffRole = isSelf ? editingAccount.role : editRole;
      await updateDoc(staffDocRef, {
        displayName: cleanedName,
        sipNumber: cleanedSip,
        role: nextRole,
      });

      setListFeedback({
        type: 'success',
        text: changeEditPassword
          ? `Nama, peran, dan password akun "${formatAdminIdentity(editingAccount.email)}" berhasil diperbarui.`
          : `Data akun "${formatAdminIdentity(editingAccount.email)}" (${cleanedName} · ${STAFF_ROLE_LABELS[nextRole]}) berhasil diperbarui.`,
      });
      setEditingAccount(null);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setEditFeedback({
          type: 'error',
          text: 'Password saat ini untuk akun tersebut tidak cocok.',
        });
      } else if (code === 'auth/weak-password') {
        setEditFeedback({
          type: 'error',
          text: 'Password baru terlalu lemah (minimal 6 karakter).',
        });
      } else if (code === 'auth/too-many-requests') {
        setEditFeedback({
          type: 'error',
          text: 'Terlalu banyak percobaan login. Tunggu beberapa menit lalu coba lagi.',
        });
      } else if (code === 'auth/requires-recent-login') {
        setEditFeedback({
          type: 'error',
          text: 'Sesi Anda terlalu lama. Silakan keluar lalu login ulang terlebih dahulu.',
        });
      } else {
        setEditFeedback({
          type: 'error',
          text:
            error instanceof Error
              ? error.message
              : 'Gagal memperbarui akun petugas. Silakan coba lagi.',
        });
      }
    } finally {
      if (!isSelf && changeEditPassword) {
        try {
          await signOut(secondaryAuth);
        } catch {
          // Ignore secondary signout errors
        }
      }
      setEditBusy(false);
    }
  };

  const handleSendResetEmail = async (email: string) => {
    setEditFeedback(null);
    setResetEmailBusy(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setEditFeedback({
        type: 'success',
        text: `Link reset password telah dikirim ke ${email}.`,
      });
    } catch {
      setEditFeedback({
        type: 'error',
        text: 'Gagal mengirim email reset password. Pastikan alamat email aktif.',
      });
    } finally {
      setResetEmailBusy(false);
    }
  };

  const handleDeleteStaff = async (account: StaffAccount) => {
    if (account.uid === user.uid) return;
    setStaffBusy(true);
    setListFeedback(null);
    try {
      await deleteDoc(doc(db, 'admins', account.uid));
      setConfirmDeleteUid(null);
      setListFeedback({
        type: 'success',
        text: `Akses petugas "${account.displayName || formatAdminIdentity(account.email)}" dicabut dari sistem klinik.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `admins/${account.uid}`);
    } finally {
      setStaffBusy(false);
    }
  };

  const editingIsSynthetic =
    editingAccount?.email.toLowerCase().endsWith(SYNTHETIC_DOMAIN_SUFFIX) ?? true;
  const editingIsSelf = editingAccount?.uid === user.uid;

  return (
    <div
      className={
        isAdmin
          ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
          : 'space-y-6 max-w-2xl mx-auto'
      }
    >
      <div className={isAdmin ? 'lg:col-span-6 space-y-6' : 'space-y-6'}>
        {isAdmin && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-teal-700" />
                <h3 className="text-lg lg:text-xl font-bold text-slate-900">
                  Tambah Akun Petugas Klinik
                </h3>
              </div>
              <p className="text-sm text-slate-600">
                Buat akun login baru untuk Suster, Dokter, Apoteker, atau Admin. Untuk mengubah
                nama, peran, atau password akun yang sudah ada, klik{' '}
                <strong className="text-slate-800">Edit</strong> di daftar akun.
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
                          ? 'Contoh: drbudi'
                          : staffRoleInput === 'apoteker'
                            ? 'Contoh: apoteker'
                            : 'Contoh: admin2'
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
                          ? 'Contoh: dr. Budi Santoso'
                          : staffRoleInput === 'apoteker'
                            ? 'Contoh: Apt. Sari'
                            : 'Contoh: Admin Utama'
                    }
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              </div>

              {(staffRoleInput === 'dokter' || staffRoleInput === 'admin') && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="staff-sip-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Nomor SIP Dokter (opsional — tampil di surat sakit/rujukan &amp; RM)
                  </label>
                  <input
                    id="staff-sip-input"
                    type="text"
                    maxLength={MAX_SIP_NUMBER_LENGTH}
                    value={staffSipInput}
                    onChange={(e) => setStaffSipInput(e.target.value)}
                    placeholder="Contoh: 503/0412/SIP.Dr/437.52/2025"
                    className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="staff-new-pwd"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Password (minimal 6 karakter)
                  </label>
                  <div className="relative">
                    <input
                      id="staff-new-pwd"
                      type={showCreatePasswords ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={staffNewPassword}
                      onChange={(e) => setStaffNewPassword(e.target.value)}
                      placeholder="Buat password akun"
                      className="w-full min-h-[46px] pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                    />
                    <button
                      type="button"
                      aria-label={showCreatePasswords ? 'Sembunyikan password' : 'Lihat password'}
                      onClick={() => setShowCreatePasswords((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                    >
                      {showCreatePasswords ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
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
                    type={showCreatePasswords ? 'text' : 'password'}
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
                  Password Lama (kosongkan jika membuat akun baru)
                </label>
                <input
                  id="staff-old-pwd"
                  type={showCreatePasswords ? 'text' : 'password'}
                  value={staffExistingPassword}
                  onChange={(e) => setStaffExistingPassword(e.target.value)}
                  placeholder="Isi hanya jika menimpa username yang sudah ada"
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
                <span>{staffBusy ? 'Memproses...' : 'Buat / Simpan Akun Baru'}</span>
              </button>
            </form>
          </section>
        )}

        {/* Profil Nama Tampilan Saya (Tersedia untuk semua peran login) */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserCog className="w-5 h-5 text-teal-700" />
              <h3 className="text-lg lg:text-xl font-bold text-slate-900">
                Profil &amp; Nama Tampilan Saya
              </h3>
            </div>
            <p className="text-sm text-slate-600">
              Nama ini ditampilkan pada header aplikasi serta nama pemeriksa pada diagnosa
              dokter dan rekam medis.
            </p>
          </div>

          <form onSubmit={handleSaveOwnDisplayName} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="own-display-name" className="block text-xs font-semibold text-slate-700">
                Nama Lengkap / Gelar ({STAFF_ROLE_LABELS[staffRole]})
              </label>
              <input
                id="own-display-name"
                type="text"
                required
                maxLength={80}
                value={ownDisplayNameInput}
                onChange={(e) => setOwnDisplayNameInput(e.target.value)}
                placeholder="Contoh: dr. Budi Santoso / Dr. H. Gunawan, MMRS"
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>

            {(staffRole === 'dokter' || staffRole === 'admin') && (
              <div className="space-y-1.5">
                <label htmlFor="own-sip-input" className="block text-xs font-semibold text-slate-700">
                  Nomor SIP Dokter (Surat Izin Praktik)
                </label>
                <input
                  id="own-sip-input"
                  type="text"
                  maxLength={MAX_SIP_NUMBER_LENGTH}
                  value={ownSipInput}
                  onChange={(e) => setOwnSipInput(e.target.value)}
                  placeholder="Contoh: 503/0412/SIP.Dr/437.52/2025"
                  className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={ownProfileBusy}
              className="min-h-[46px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>{ownProfileBusy ? 'Menyimpan...' : 'Simpan Profil'}</span>
            </button>

            {ownProfileFeedback && (
              <p
                className={`text-xs font-medium rounded-xl px-3.5 py-2.5 border ${
                  ownProfileFeedback.type === 'success'
                    ? 'text-teal-800 bg-teal-50 border-teal-200'
                    : 'text-rose-800 bg-rose-50 border-rose-200'
                }`}
              >
                {ownProfileFeedback.text}
              </p>
            )}
          </form>
        </section>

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
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="old-pwd" className="block text-xs font-semibold text-slate-700">
                    Password Saat Ini
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowOwnPasswords((v) => !v)}
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 inline-flex items-center gap-1"
                  >
                    {showOwnPasswords ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Sembunyikan</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Lihat Password</span>
                      </>
                    )}
                  </button>
                </div>
                <input
                  id="old-pwd"
                  type={showOwnPasswords ? 'text' : 'password'}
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
                    type={showOwnPasswords ? 'text' : 'password'}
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
                    type={showOwnPasswords ? 'text' : 'password'}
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
        <div className={isAdmin ? 'lg:col-span-6 space-y-6' : 'space-y-6'}>
          {isAdmin && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm lg:text-base font-bold text-slate-900">
                  <Users className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Daftar Akun Petugas Terdaftar</span>
                </div>
                <span className="text-xs lg:text-[13px] text-slate-500 tabular-nums">
                  {staffAccounts.length} akun
                </span>
              </div>

              {staffAccounts.length > 3 && (
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={accountSearch}
                    onChange={(e) => setAccountSearch(e.target.value)}
                    placeholder="Cari nama, username, atau peran..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              )}

              {listFeedback && (
                <p
                  className={`text-xs font-medium rounded-xl px-3.5 py-2.5 border ${
                    listFeedback.type === 'success'
                      ? 'text-teal-800 bg-teal-50 border-teal-200'
                      : 'text-rose-800 bg-rose-50 border-rose-200'
                  }`}
                >
                  {listFeedback.text}
                </p>
              )}

              {loadingAccounts ? (
                <p className="text-xs text-slate-500 py-3">Memuat daftar akun...</p>
              ) : filteredAccounts.length === 0 ? (
                <p className="text-xs lg:text-[13px] text-slate-500 py-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl px-3.5">
                  {staffAccounts.length === 0
                    ? 'Belum ada akun username tambahan. Gunakan formulir di samping untuk membuat akun Suster, Dokter, dan Apoteker.'
                    : 'Tidak ada akun yang cocok dengan kata pencarian.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {filteredAccounts.map((acc) => {
                    const isSelfRow = acc.uid === user.uid;
                    const isConfirmingDelete = confirmDeleteUid === acc.uid;
                    return (
                      <div
                        key={acc.uid}
                        className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {acc.displayName || formatAdminIdentity(acc.email)}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${ROLE_BADGE_CLASSES[acc.role]}`}
                            >
                              {STAFF_ROLE_LABELS[acc.role]}
                            </span>
                            {isSelfRow && (
                              <span className="text-[11px] text-teal-700 font-semibold shrink-0">
                                · Sedang Dipakai
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 font-mono truncate mt-0.5">
                            Username: {formatAdminIdentity(acc.email)}
                            {acc.sipNumber ? ` · SIP: ${acc.sipNumber}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={staffBusy}
                            onClick={() => openEditModal(acc)}
                            title="Ubah nama, peran, atau password akun ini"
                            className="min-h-[36px] px-2.5 py-1.5 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 border border-slate-200 hover:border-teal-300 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>

                          {!isSelfRow &&
                            (isConfirmingDelete ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={staffBusy}
                                  onClick={() => void handleDeleteStaff(acc)}
                                  className="min-h-[36px] px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition-colors"
                                >
                                  Yakin?
                                </button>
                                <button
                                  type="button"
                                  disabled={staffBusy}
                                  onClick={() => setConfirmDeleteUid(null)}
                                  className="min-h-[36px] px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={staffBusy}
                                onClick={() => setConfirmDeleteUid(acc.uid)}
                                title="Cabut akses petugas ini"
                                className="min-h-[36px] px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })}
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

      {/* Modal Edit Akun Petugas Terdaftar (Admin) */}
      {editingAccount && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-staff-modal-title"
          onClick={() => !editBusy && setEditingAccount(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col"
          >
            <div className="flex items-start justify-between gap-3 p-5 pb-3.5 border-b border-slate-100 shrink-0">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-1.5 text-teal-700">
                  <UserCog className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wide">
                    Edit Akun Petugas
                  </span>
                </div>
                <h4
                  id="edit-staff-modal-title"
                  className="text-base sm:text-lg font-bold text-slate-900 truncate"
                >
                  {editingAccount.displayName || formatAdminIdentity(editingAccount.email)}
                </h4>
                <p className="text-xs text-slate-500 font-mono truncate">
                  Username login: {formatAdminIdentity(editingAccount.email)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit akun"
                disabled={editBusy}
                onClick={() => setEditingAccount(null)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedAccount} className="p-5 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-staff-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Petugas / Dokter *
                </label>
                <input
                  id="edit-staff-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  placeholder="Contoh: dr. Budi Santoso"
                  className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              {(editRole === 'dokter' || editRole === 'admin' || editSipNumber) && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-staff-sip"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Nomor SIP Dokter (opsional)
                  </label>
                  <input
                    id="edit-staff-sip"
                    type="text"
                    maxLength={MAX_SIP_NUMBER_LENGTH}
                    value={editSipNumber}
                    onChange={(e) => setEditSipNumber(e.target.value)}
                    placeholder="Contoh: 503/0412/SIP.Dr/437.52/2025"
                    className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="block text-xs font-semibold text-slate-700">Peran Petugas</span>
                  {editingIsSelf && (
                    <span className="text-[11px] text-slate-500">
                      Akun aktif sendiri tidak dapat diubah perannya
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['suster', 'dokter', 'apoteker', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={editingIsSelf}
                      onClick={() => setEditRole(r)}
                      className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                        editRole === r
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {STAFF_ROLE_LABELS[r]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Password section */}
              {editingIsSelf && !isPasswordProvider ? (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                  Akun ini login menggunakan Google Sign-In, sehingga password dikelola langsung
                  melalui akun Google Anda.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                    <KeyRound className="w-4 h-4 text-teal-700" />
                    <span>Ganti Password Akun Ini (Opsional)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={changeEditPassword}
                    onChange={(e) => setChangeEditPassword(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </label>

                {changeEditPassword && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200/80">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {editingIsSynthetic
                          ? 'Mengubah password memerlukan Password Saat Ini akun tersebut.'
                          : 'Masukkan Password Saat Ini atau kirim link reset ke email.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowEditPasswords((v) => !v)}
                        className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 shrink-0"
                      >
                        {showEditPasswords ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Tutup</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Lihat</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-curr-pwd"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Password Saat Ini *
                      </label>
                      <input
                        id="edit-curr-pwd"
                        type={showEditPasswords ? 'text' : 'password'}
                        required={changeEditPassword}
                        value={editCurrentPassword}
                        onChange={(e) => setEditCurrentPassword(e.target.value)}
                        placeholder="Masukkan password akun saat ini"
                        className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="edit-new-pwd"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Password Baru (min. 6) *
                        </label>
                        <input
                          id="edit-new-pwd"
                          type={showEditPasswords ? 'text' : 'password'}
                          required={changeEditPassword}
                          minLength={6}
                          value={editNewPassword}
                          onChange={(e) => setEditNewPassword(e.target.value)}
                          placeholder="Password baru"
                          className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-confirm-pwd"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Ulangi Password Baru *
                        </label>
                        <input
                          id="edit-confirm-pwd"
                          type={showEditPasswords ? 'text' : 'password'}
                          required={changeEditPassword}
                          minLength={6}
                          value={editConfirmPassword}
                          onChange={(e) => setEditConfirmPassword(e.target.value)}
                          placeholder="Ulangi password baru"
                          className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                    </div>

                    {!editingIsSynthetic && (
                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={resetEmailBusy}
                          onClick={() => void handleSendResetEmail(editingAccount.email)}
                          className="min-h-[36px] px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5 text-teal-700" />
                          <span>
                            {resetEmailBusy
                              ? 'Mengirim...'
                              : 'Lupa Password? Kirim Link Reset ke Email'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!changeEditPassword && (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Biarkan tidak dicentang jika hanya ingin mengubah <strong>Nama Petugas</strong>{' '}
                    atau <strong>Peran</strong> (langsung tersimpan tanpa password).
                  </p>
                )}
              </div>
              )}

              {editFeedback && (
                <p
                  className={`text-xs font-medium rounded-xl px-3.5 py-2.5 border ${
                    editFeedback.type === 'success'
                      ? 'text-teal-800 bg-teal-50 border-teal-200'
                      : 'text-rose-800 bg-rose-50 border-rose-200'
                  }`}
                >
                  {editFeedback.text}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={editBusy}
                  onClick={() => setEditingAccount(null)}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  <span>{editBusy ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

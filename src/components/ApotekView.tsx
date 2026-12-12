import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Edit3,
  Package,
  Pill,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  MEDICINE_CATEGORY_OPTIONS,
  MEDICINE_UNIT_OPTIONS,
  STARTER_CLINIC_MEDICINES,
  isExpiredDate,
  isNearExpiryDate,
} from '../constants/pharmacy';
import { formatDateTimeWib, formatRupiah } from '../constants/panceng';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  MAX_MEDICINE_CATEGORY_LENGTH,
  MAX_MEDICINE_CODE_LENGTH,
  MAX_MEDICINE_GENERIC_LENGTH,
  MAX_MEDICINE_NAME_LENGTH,
  MAX_STOCK_LOG_NOTE_LENGTH,
  type MedicineItem,
  type MedicineStockAction,
  type MedicineStockLog,
  type MedicineUnit,
  type StaffRole,
} from '../types/queue';

interface ApotekViewProps {
  medicines: MedicineItem[];
  loadingMedicines: boolean;
  staffRole: StaffRole;
  actorUid: string;
  actorName: string;
}

type InventoryFilter = 'all' | 'low' | 'out' | 'expiry' | 'inactive';
type ApotekSubTab = 'master' | 'logs';
type StockAdjustMode = 'in' | 'adjustment' | 'opname';

function buildSafeLogId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function buildSafeMedicineId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `obt_${slug || 'item'}_${Date.now().toString(36)}_${rand}`;
}

export function ApotekView({
  medicines,
  loadingMedicines,
  staffRole,
  actorUid,
  actorName,
}: ApotekViewProps) {
  const canManage = staffRole === 'admin' || staffRole === 'apoteker';
  const canDelete = staffRole === 'admin';

  const [subTab, setSubTab] = useState<ApotekSubTab>('master');
  const [searchText, setSearchText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>('all');
  const [medsPage, setMedsPage] = useState(1);
  const [medsPageSize, setMedsPageSize] = useState<number>(10);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [seedingBusy, setSeedingBusy] = useState(false);

  // Stock Logs state (loaded only when logs tab opened)
  const [stockLogs, setStockLogs] = useState<MedicineStockLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logActionFilter, setLogActionFilter] = useState<'all' | MedicineStockAction>('all');
  const [logSearchText, setLogSearchText] = useState('');
  const [logsPage, setLogsPage] = useState(1);

  // Add / Edit Medicine Modal
  const [medicineModalOpen, setMedicineModalOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<MedicineItem | null>(null);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formGeneric, setFormGeneric] = useState('');
  const [formCategory, setFormCategory] = useState<string>(MEDICINE_CATEGORY_OPTIONS[0]);
  const [formUnit, setFormUnit] = useState<MedicineUnit>('Tablet');
  const [formStockDigits, setFormStockDigits] = useState('0');
  const [formMinStockDigits, setFormMinStockDigits] = useState('20');
  const [formPriceDigits, setFormPriceDigits] = useState('0');
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Stock Adjustment / Opname Modal
  const [adjustTarget, setAdjustTarget] = useState<MedicineItem | null>(null);
  const [adjustMode, setAdjustMode] = useState<StockAdjustMode>('in');
  const [adjustQtyDigits, setAdjustQtyDigits] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  useEffect(() => {
    if (subTab !== 'logs') return;
    setLoadingLogs(true);
    const q = query(
      collection(db, 'medicineStockLogs'),
      orderBy('createdAt', 'desc'),
      limit(120)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: MedicineStockLog[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            medicineId: String(d.medicineId || ''),
            medicineName: String(d.medicineName || ''),
            unit: (d.unit || 'Tablet') as MedicineUnit,
            action: (d.action || 'adjustment') as MedicineStockAction,
            qtyDelta: Number(d.qtyDelta || 0),
            stockBefore: Number(d.stockBefore || 0),
            stockAfter: Number(d.stockAfter || 0),
            note: String(d.note || ''),
            registrationId: d.registrationId ? String(d.registrationId) : undefined,
            patientName: d.patientName ? String(d.patientName) : undefined,
            actorUid: String(d.actorUid || ''),
            actorName: String(d.actorName || ''),
            actorRole: (d.actorRole || 'apoteker') as StaffRole,
            createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : null,
          };
        });
        setStockLogs(rows);
        setLoadingLogs(false);
      },
      (error) => {
        setLoadingLogs(false);
        handleFirestoreError(error, OperationType.LIST, 'medicineStockLogs');
      }
    );
    return unsub;
  }, [subTab]);

  const metrics = useMemo(() => {
    let activeCount = 0;
    let lowCount = 0;
    let outCount = 0;
    let expiryCount = 0;
    for (const m of medicines) {
      if (m.isActive) activeCount++;
      if (m.isActive && m.stock === 0) outCount++;
      else if (m.isActive && m.stock > 0 && m.stock <= m.minStock) lowCount++;
      if (m.isActive && isNearExpiryDate(m.expiryDate, 90)) expiryCount++;
    }
    return {
      total: medicines.length,
      activeCount,
      lowCount,
      outCount,
      expiryCount,
    };
  }, [medicines]);

  const categoriesInUse = useMemo(() => {
    const set = new Set<string>(MEDICINE_CATEGORY_OPTIONS);
    for (const m of medicines) {
      if (m.category) set.add(m.category);
    }
    return Array.from(set);
  }, [medicines]);

  const filteredMedicines = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return medicines.filter((m) => {
      if (selectedCategory !== 'Semua' && m.category !== selectedCategory) return false;
      if (inventoryFilter === 'low' && !(m.isActive && m.stock > 0 && m.stock <= m.minStock)) {
        return false;
      }
      if (inventoryFilter === 'out' && !(m.isActive && m.stock === 0)) return false;
      if (inventoryFilter === 'expiry' && !(m.isActive && isNearExpiryDate(m.expiryDate, 90))) {
        return false;
      }
      if (inventoryFilter === 'inactive' && m.isActive) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.genericName || '').toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
  }, [medicines, searchText, selectedCategory, inventoryFilter]);

  const filteredLogs = useMemo(() => {
    const q = logSearchText.trim().toLowerCase();
    return stockLogs.filter((log) => {
      if (logActionFilter !== 'all' && log.action !== logActionFilter) return false;
      if (!q) return true;
      return (
        log.medicineName.toLowerCase().includes(q) ||
        log.note.toLowerCase().includes(q) ||
        (log.patientName || '').toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q)
      );
    });
  }, [stockLogs, logActionFilter, logSearchText]);

  useEffect(() => {
    setMedsPage(1);
  }, [searchText, selectedCategory, inventoryFilter, medsPageSize]);

  useEffect(() => {
    setLogsPage(1);
  }, [logActionFilter, logSearchText]);

  const totalMedsPages = Math.max(1, Math.ceil(filteredMedicines.length / medsPageSize));
  const safeMedsPage = Math.min(medsPage, totalMedsPages);
  const paginatedMedicines = useMemo(() => {
    const start = (safeMedsPage - 1) * medsPageSize;
    return filteredMedicines.slice(start, start + medsPageSize);
  }, [filteredMedicines, safeMedsPage, medsPageSize]);

  const LOGS_PAGE_SIZE = 15;
  const totalLogsPages = Math.max(1, Math.ceil(filteredLogs.length / LOGS_PAGE_SIZE));
  const safeLogsPage = Math.min(logsPage, totalLogsPages);
  const paginatedLogs = useMemo(() => {
    const start = (safeLogsPage - 1) * LOGS_PAGE_SIZE;
    return filteredLogs.slice(start, start + LOGS_PAGE_SIZE);
  }, [filteredLogs, safeLogsPage]);

  const missingStarterMedicines = useMemo(() => {
    const existingIds = new Set(medicines.map((m) => m.id));
    const existingNames = new Set(medicines.map((m) => m.name.trim().toLowerCase()));
    return STARTER_CLINIC_MEDICINES.filter(
      (seed) => !existingIds.has(seed.id) && !existingNames.has(seed.name.trim().toLowerCase())
    );
  }, [medicines]);

  const openCreateModal = () => {
    setEditingMedicine(null);
    const nextIdx = medicines.length + 1;
    setFormCode(`OBT-${String(nextIdx).padStart(3, '0')}`);
    setFormName('');
    setFormGeneric('');
    setFormCategory(MEDICINE_CATEGORY_OPTIONS[0]);
    setFormUnit('Tablet');
    setFormStockDigits('50');
    setFormMinStockDigits('15');
    setFormPriceDigits('2000');
    setFormExpiryDate('');
    setFormIsActive(true);
    setFormError(null);
    setMedicineModalOpen(true);
  };

  const openEditModal = (med: MedicineItem) => {
    setEditingMedicine(med);
    setFormCode(med.code || '');
    setFormName(med.name);
    setFormGeneric(med.genericName || '');
    setFormCategory(med.category || MEDICINE_CATEGORY_OPTIONS[0]);
    setFormUnit(med.unit);
    setFormStockDigits(String(med.stock));
    setFormMinStockDigits(String(med.minStock));
    setFormPriceDigits(String(med.sellPrice));
    setFormExpiryDate(med.expiryDate || '');
    setFormIsActive(med.isActive);
    setFormError(null);
    setMedicineModalOpen(true);
  };

  const openAdjustModal = (med: MedicineItem, mode: StockAdjustMode = 'in') => {
    setAdjustTarget(med);
    setAdjustMode(mode);
    setAdjustQtyDigits(mode === 'opname' ? String(med.stock) : '');
    setAdjustNote('');
    setAdjustError(null);
  };

  const handleSeedStarterCatalog = async () => {
    if (!canManage || missingStarterMedicines.length === 0) return;
    setSeedingBusy(true);
    setFeedback(null);
    const safeActorName =
      (actorName || 'Petugas Apotek').trim().slice(0, 80) || 'Petugas Apotek';
    const itemsToSeed = [...missingStarterMedicines];
    let seededCount = 0;

    try {
      // Commit in small chunks (3 medicines + 3 stock logs = 6 writes per batch)
      // so every batch stays well below Firestore's 1,000-expression / 20-lookup rule limits.
      const CHUNK_SIZE = 3;
      for (let i = 0; i < itemsToSeed.length; i += CHUNK_SIZE) {
        const chunk = itemsToSeed.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const seed of chunk) {
          batch.set(doc(db, 'medicines', seed.id), {
            code: seed.code,
            name: seed.name,
            genericName: seed.genericName,
            category: seed.category,
            unit: seed.unit,
            stock: seed.stock,
            minStock: seed.minStock,
            sellPrice: seed.sellPrice,
            expiryDate: seed.expiryDate,
            isActive: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'medicineStockLogs', buildSafeLogId('seed')), {
            medicineId: seed.id,
            medicineName: seed.name,
            unit: seed.unit,
            action: 'in',
            qtyDelta: seed.stock,
            stockBefore: 0,
            stockAfter: seed.stock,
            note: 'Stok awal katalog standar klinik',
            actorUid,
            actorName: safeActorName,
            actorRole: staffRole,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
        seededCount += chunk.length;
      }
      setFeedback({
        type: 'success',
        text: `${seededCount} item obat standar klinik berhasil ditambahkan ke Master Obat.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'medicines');
    } finally {
      setSeedingBusy(false);
    }
  };

  const handleSaveMedicine = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) return;

    const cleanName = formName.trim().slice(0, MAX_MEDICINE_NAME_LENGTH);
    if (cleanName.length < 2) {
      setFormError('Nama obat minimal 2 karakter.');
      return;
    }

    const cleanCode = formCode.trim().toUpperCase().slice(0, MAX_MEDICINE_CODE_LENGTH);
    const cleanGeneric = formGeneric.trim().slice(0, MAX_MEDICINE_GENERIC_LENGTH);
    const cleanCategory =
      formCategory.trim().slice(0, MAX_MEDICINE_CATEGORY_LENGTH) || 'Lainnya';
    const parsedStock = Math.min(
      1000000,
      Math.max(0, Number.parseInt(formStockDigits || '0', 10) || 0)
    );
    const parsedMinStock = Math.min(
      100000,
      Math.max(0, Number.parseInt(formMinStockDigits || '0', 10) || 0)
    );
    const parsedPrice = Math.min(
      100000000,
      Math.max(0, Number.parseInt(formPriceDigits || '0', 10) || 0)
    );
    const cleanExpiry = formExpiryDate.trim();
    if (cleanExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(cleanExpiry)) {
      setFormError('Format tanggal kedaluwarsa harus YYYY-MM-DD.');
      return;
    }

    setFormBusy(true);
    setFormError(null);
    try {
      if (editingMedicine) {
        await runTransaction(db, async (tx) => {
          const medRef = doc(db, 'medicines', editingMedicine.id);
          const snap = await tx.get(medRef);
          if (!snap.exists()) {
            throw new Error('Data obat sudah tidak ditemukan.');
          }
          const currentData = snap.data();
          tx.update(medRef, {
            code: cleanCode,
            name: cleanName,
            genericName: cleanGeneric,
            category: cleanCategory,
            unit: formUnit,
            stock: Number(currentData.stock ?? editingMedicine.stock),
            minStock: parsedMinStock,
            sellPrice: parsedPrice,
            expiryDate: cleanExpiry,
            isActive: formIsActive,
            updatedAt: serverTimestamp(),
          });
        });
        setFeedback({
          type: 'success',
          text: `Data master obat "${cleanName}" berhasil diperbarui.`,
        });
      } else {
        const newId = buildSafeMedicineId(cleanName);
        await setDoc(doc(db, 'medicines', newId), {
          code: cleanCode,
          name: cleanName,
          genericName: cleanGeneric,
          category: cleanCategory,
          unit: formUnit,
          stock: parsedStock,
          minStock: parsedMinStock,
          sellPrice: parsedPrice,
          expiryDate: cleanExpiry,
          isActive: formIsActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (parsedStock > 0) {
          const safeActorName =
            (actorName || 'Petugas Apotek').trim().slice(0, 80) || 'Petugas Apotek';
          await setDoc(doc(db, 'medicineStockLogs', buildSafeLogId('init')), {
            medicineId: newId,
            medicineName: cleanName,
            unit: formUnit,
            action: 'in',
            qtyDelta: parsedStock,
            stockBefore: 0,
            stockAfter: parsedStock,
            note: 'Stok awal saat tambah item obat baru',
            actorUid,
            actorName: safeActorName,
            actorRole: staffRole,
            createdAt: serverTimestamp(),
          });
        }

        setFeedback({
          type: 'success',
          text: `Obat "${cleanName}" berhasil ditambahkan dengan stok ${parsedStock} ${formUnit}.`,
        });
      }

      setMedicineModalOpen(false);
    } catch (error) {
      if (error instanceof Error && error.message.includes('tidak ditemukan')) {
        setFormError(error.message);
      } else {
        handleFirestoreError(error, OperationType.WRITE, 'medicines');
      }
    } finally {
      setFormBusy(false);
    }
  };

  const handleDeleteMedicine = async (med: MedicineItem) => {
    if (!canDelete) return;
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'medicines', med.id));
      setFeedback({
        type: 'success',
        text: `Item "${med.name}" dihapus dari master obat.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `medicines/${med.id}`);
    }
  };

  const parsedAdjustQty = Number.parseInt(adjustQtyDigits || '0', 10) || 0;
  const previewAdjustResult = useMemo(() => {
    if (!adjustTarget) return { delta: 0, after: 0 };
    if (adjustMode === 'in') {
      const q = Math.max(0, parsedAdjustQty);
      return { delta: q, after: Math.min(1000000, adjustTarget.stock + q) };
    }
    if (adjustMode === 'adjustment') {
      const q = Math.max(0, parsedAdjustQty);
      return { delta: -q, after: Math.max(0, adjustTarget.stock - q) };
    }
    const targetQty = Math.min(1000000, Math.max(0, parsedAdjustQty));
    return { delta: targetQty - adjustTarget.stock, after: targetQty };
  }, [adjustTarget, adjustMode, parsedAdjustQty]);

  const handleSaveStockAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || !canManage) return;

    if (adjustMode !== 'opname' && parsedAdjustQty <= 0) {
      setAdjustError('Masukkan jumlah stok lebih dari 0.');
      return;
    }

    const cleanNote =
      adjustNote.trim().slice(0, MAX_STOCK_LOG_NOTE_LENGTH) ||
      (adjustMode === 'in'
        ? 'Penambahan stok masuk'
        : adjustMode === 'adjustment'
          ? 'Pengurangan / penyesuaian stok'
          : 'Stock opname fisik apotek');

    setAdjustBusy(true);
    setAdjustError(null);
    try {
      const result = await runTransaction(db, async (tx) => {
        const medRef = doc(db, 'medicines', adjustTarget.id);
        const snap = await tx.get(medRef);
        if (!snap.exists()) {
          throw new Error('Obat tidak ditemukan di database.');
        }
        const currentStock = Number(snap.data().stock || 0);
        let nextStock = currentStock;
        let delta = 0;

        if (adjustMode === 'in') {
          delta = Math.min(100000, Math.max(1, parsedAdjustQty));
          nextStock = Math.min(1000000, currentStock + delta);
        } else if (adjustMode === 'adjustment') {
          if (parsedAdjustQty > currentStock) {
            throw new Error(
              `Pengurangan (${parsedAdjustQty}) melebihi stok tersedia (${currentStock}).`
            );
          }
          delta = -parsedAdjustQty;
          nextStock = currentStock - parsedAdjustQty;
        } else {
          nextStock = Math.min(1000000, Math.max(0, parsedAdjustQty));
          delta = nextStock - currentStock;
        }

        if (delta === 0) {
          throw new Error('Jumlah stok baru sama dengan stok saat ini.');
        }

        tx.update(medRef, {
          stock: nextStock,
          updatedAt: serverTimestamp(),
        });

        const safeActorName =
          (actorName || 'Petugas Apotek').trim().slice(0, 80) || 'Petugas Apotek';
        const logRef = doc(collection(db, 'medicineStockLogs'), buildSafeLogId('stk'));
        tx.set(logRef, {
          medicineId: adjustTarget.id,
          medicineName: adjustTarget.name,
          unit: adjustTarget.unit,
          action: adjustMode,
          qtyDelta: delta,
          stockBefore: currentStock,
          stockAfter: nextStock,
          note: cleanNote,
          actorUid,
          actorName: safeActorName,
          actorRole: staffRole,
          createdAt: serverTimestamp(),
        });

        return { currentStock, nextStock, delta };
      });

      setFeedback({
        type: 'success',
        text: `Stok "${adjustTarget.name}" diperbarui: ${result.currentStock} → ${result.nextStock} ${adjustTarget.unit}.`,
      });
      setAdjustTarget(null);
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('melebihi stok') ||
          error.message.includes('sama dengan stok') ||
          error.message.includes('tidak ditemukan'))
      ) {
        setAdjustError(error.message);
      } else {
        handleFirestoreError(error, OperationType.WRITE, `medicines/${adjustTarget.id}`);
      }
    } finally {
      setAdjustBusy(false);
    }
  };

  const renderStockStatus = (med: MedicineItem) => {
    if (!med.isActive) {
      return <span className="text-xs font-medium text-slate-400">Nonaktif</span>;
    }
    if (med.stock === 0) {
      return <span className="text-xs font-semibold text-rose-700">Habis</span>;
    }
    if (med.stock <= med.minStock) {
      return <span className="text-xs font-semibold text-amber-700">Menipis</span>;
    }
    if (isExpiredDate(med.expiryDate)) {
      return <span className="text-xs font-semibold text-rose-700">Kedaluwarsa</span>;
    }
    if (isNearExpiryDate(med.expiryDate, 90)) {
      return <span className="text-xs font-semibold text-amber-700">Mendekati ED</span>;
    }
    return <span className="text-xs font-semibold text-emerald-700">Tersedia</span>;
  };

  const renderLogActionLabel = (action: MedicineStockAction) => {
    if (action === 'in') return 'Stok Masuk';
    if (action === 'out_dispense') return 'Keluar (Resep)';
    if (action === 'opname') return 'Stock Opname';
    return 'Penyesuaian';
  };

  const renderPaginationBar = (
    currentPage: number,
    totalPages: number,
    pageSize: number,
    totalItems: number,
    itemLabel: string,
    onPageChange: (nextPage: number) => void,
    onPageSizeChange?: (nextSize: number) => void
  ) => {
    if (totalItems === 0) return null;
    const startIdx = (currentPage - 1) * pageSize + 1;
    const endIdx = Math.min(totalItems, currentPage * pageSize);

    return (
      <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <p className="tabular-nums">
            Menampilkan{' '}
            <span className="font-semibold text-slate-900">
              {startIdx}–{endIdx}
            </span>{' '}
            dari <span className="font-semibold text-slate-900">{totalItems}</span>{' '}
            {itemLabel}
          </p>

          {onPageSizeChange && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>Per halaman:</span>
              <select
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value) || 10)}
                className="min-h-[30px] px-2 py-0.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </label>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              aria-label="Halaman sebelumnya"
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>

            {Array.from({ length: totalPages }, (_, idx) => idx + 1)
              .filter((pageNum) => {
                if (totalPages <= 7) return true;
                return (
                  pageNum === 1 ||
                  pageNum === totalPages ||
                  Math.abs(pageNum - currentPage) <= 1
                );
              })
              .map((pageNum, idx, arr) => {
                const prevPage = idx > 0 ? arr[idx - 1] : null;
                const showEllipsis = prevPage !== null && pageNum - prevPage > 1;
                const isActive = pageNum === currentPage;
                return (
                  <span key={pageNum} className="inline-flex items-center gap-1.5">
                    {showEllipsis && (
                      <span className="px-1 text-slate-400 select-none">…</span>
                    )}
                    <button
                      type="button"
                      onClick={() => onPageChange(pageNum)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`min-w-[34px] min-h-[34px] px-2 rounded-lg font-mono font-semibold tabular-nums transition-colors ${
                        isActive
                          ? 'bg-teal-700 text-white border border-teal-700'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {pageNum}
                    </button>
                  </span>
                );
              })}

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              aria-label="Halaman berikutnya"
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Berikutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Top Action Bar */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-teal-700">
              <Pill className="w-5 h-5 shrink-0" />
              <h2 className="text-lg lg:text-xl font-bold text-slate-900">
                Apotek &amp; Master Obat Klinik
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-600">
              Kelola daftar obat, harga jual, batas stok minimum, tanggal kedaluwarsa, dan kartu
              mutasi stok otomatis dari penyerahan resep pasien.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManage && missingStarterMedicines.length > 0 && (
              <button
                type="button"
                disabled={seedingBusy}
                onClick={() => void handleSeedStarterCatalog()}
                className="min-h-[42px] px-3.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-4 h-4 text-teal-700" />
                <span>
                  {seedingBusy
                    ? 'Menambahkan...'
                    : `Isi ${missingStarterMedicines.length} Obat Standar Klinik`}
                </span>
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs lg:text-[13px] font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Obat Baru</span>
              </button>
            )}
          </div>
        </div>

        {/* Read-only notice for Dokter / Suster */}
        {!canManage && (
          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
            Mode lihat stok untuk {staffRole === 'dokter' ? 'Dokter' : 'Petugas'} — penambahan
            obat dan penyesuaian stok dikelola oleh Apoteker atau Admin Klinik.
          </p>
        )}

        {/* KPI Metric Strip (Single-Elevation Cells, Tabular Numerals) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              setSubTab('master');
              setInventoryFilter('all');
            }}
            className={`text-left rounded-xl p-3.5 lg:p-4 border transition-colors ${
              subTab === 'master' && inventoryFilter === 'all'
                ? 'bg-teal-50/60 border-teal-300'
                : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] lg:text-xs text-slate-600">Total Item Obat</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-slate-900 mt-0.5">
              {metrics.total}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {metrics.activeCount} item aktif
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('master');
              setInventoryFilter('low');
            }}
            className={`text-left rounded-xl p-3.5 lg:p-4 border transition-colors ${
              subTab === 'master' && inventoryFilter === 'low'
                ? 'bg-amber-50 border-amber-300'
                : 'bg-amber-50/50 border-amber-200/80 hover:bg-amber-50'
            }`}
          >
            <p className="text-[11px] lg:text-xs text-amber-800">Stok Menipis</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-amber-900 mt-0.5">
              {metrics.lowCount}
            </p>
            <p className="text-[11px] text-amber-700 mt-0.5">Di bawah batas minimum</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('master');
              setInventoryFilter('out');
            }}
            className={`text-left rounded-xl p-3.5 lg:p-4 border transition-colors ${
              subTab === 'master' && inventoryFilter === 'out'
                ? 'bg-rose-50 border-rose-300'
                : 'bg-rose-50/40 border-rose-200/80 hover:bg-rose-50/70'
            }`}
          >
            <p className="text-[11px] lg:text-xs text-rose-800">Stok Habis</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-rose-900 mt-0.5">
              {metrics.outCount}
            </p>
            <p className="text-[11px] text-rose-700 mt-0.5">Perlu restok segera</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('master');
              setInventoryFilter('expiry');
            }}
            className={`text-left rounded-xl p-3.5 lg:p-4 border transition-colors ${
              subTab === 'master' && inventoryFilter === 'expiry'
                ? 'bg-amber-50 border-amber-300'
                : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] lg:text-xs text-slate-600">Kedaluwarsa ≤ 90 Hari</p>
            <p className="font-mono text-xl lg:text-2xl font-bold tabular-nums text-slate-900 mt-0.5">
              {metrics.expiryCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Pantau tanggal ED</p>
          </button>
        </div>

        {/* Sub-Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab('master')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs lg:text-[13px] font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                subTab === 'master'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>Daftar Master Obat</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('logs')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs lg:text-[13px] font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                subTab === 'logs'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Kartu Stok &amp; Mutasi</span>
            </button>
          </div>

          {feedback && (
            <p
              className={`text-xs font-medium rounded-xl px-3.5 py-2 border ${
                feedback.type === 'success'
                  ? 'text-teal-800 bg-teal-50 border-teal-200'
                  : 'text-rose-800 bg-rose-50 border-rose-200'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </div>
      </section>

      {/* SUBTAB 1: MASTER OBAT & STOK */}
      {subTab === 'master' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
              {(
                [
                  ['all', `Semua (${metrics.total})`],
                  ['low', `Menipis (${metrics.lowCount})`],
                  ['out', `Habis (${metrics.outCount})`],
                  ['expiry', `Mendekati ED (${metrics.expiryCount})`],
                  ['inactive', 'Nonaktif'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setInventoryFilter(key)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    inventoryFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                aria-label="Filter kategori obat"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs lg:text-[13px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="Semua">Semua Kategori</option>
                {categoriesInUse.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <div className="relative sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Cari nama obat, zat aktif, kode..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs lg:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>
            </div>
          </div>

          {loadingMedicines ? (
            <div className="space-y-2 py-2">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-12 bg-slate-100 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : filteredMedicines.length === 0 ? (
            <div className="py-12 text-center space-y-3 border border-dashed border-slate-200 rounded-xl px-4">
              <Pill className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">
                  {medicines.length === 0
                    ? 'Master Obat Klinik masih kosong'
                    : 'Tidak ada obat yang cocok dengan filter'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {medicines.length === 0
                    ? 'Tambahkan obat standar klinik Pratama secara otomatis atau buat item obat pertama Anda.'
                    : 'Coba ubah kata kunci pencarian atau filter status stok.'}
                </p>
              </div>
              {medicines.length === 0 && canManage && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={seedingBusy}
                    onClick={() => void handleSeedStarterCatalog()}
                    className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Isi 20 Obat Standar Klinik</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="min-h-[42px] px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Obat Manual</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto -mx-2 px-2">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-3">Kode &amp; Nama Obat</th>
                      <th className="py-2.5 px-3">Satuan</th>
                      <th className="py-2.5 px-3 text-right">Harga Jual</th>
                      <th className="py-2.5 px-3 text-right">Stok / Min</th>
                      <th className="py-2.5 px-3">Kedaluwarsa</th>
                      <th className="py-2.5 px-3">Status</th>
                      {canManage && <th className="py-2.5 pl-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs lg:text-[13px]">
                    {paginatedMedicines.map((med) => (
                      <tr
                        key={med.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          !med.isActive ? 'opacity-60' : ''
                        }`}
                      >
                        <td className="py-3 pr-3 min-w-[220px]">
                          <div className="font-semibold text-slate-900">
                            {med.code ? (
                              <span className="font-mono text-teal-800 mr-1.5">{med.code}</span>
                            ) : null}
                            <span>{med.name}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {med.genericName ? `${med.genericName} · ` : ''}
                            {med.category}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{med.unit}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatRupiah(med.sellPrice)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              med.stock === 0
                                ? 'text-rose-700'
                                : med.stock <= med.minStock
                                  ? 'text-amber-700'
                                  : 'text-slate-900'
                            }`}
                          >
                            {med.stock}
                          </span>
                          <span className="text-slate-400"> / {med.minStock}</span>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs tabular-nums whitespace-nowrap text-slate-700">
                          {med.expiryDate || '—'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">{renderStockStatus(med)}</td>
                        {canManage && (
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openAdjustModal(med, 'in')}
                                className="min-h-[34px] px-2.5 py-1 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 text-xs font-semibold rounded-lg inline-flex items-center gap-1 transition-colors"
                              >
                                <ArrowDownUp className="w-3.5 h-3.5" />
                                <span>Stok</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Edit ${med.name}`}
                                onClick={() => openEditModal(med)}
                                className="min-h-[34px] px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  aria-label={`Hapus ${med.name}`}
                                  onClick={() => void handleDeleteMedicine(med)}
                                  className="min-h-[34px] px-2 py-1 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-500 hover:text-rose-700 rounded-lg inline-flex items-center justify-center transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {renderPaginationBar(
                safeMedsPage,
                totalMedsPages,
                medsPageSize,
                filteredMedicines.length,
                'item obat',
                setMedsPage,
                setMedsPageSize
              )}
            </>
          )}
        </section>
      )}

      {/* SUBTAB 2: KARTU STOK / RIWAYAT MUTASI */}
      {subTab === 'logs' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 lg:p-7 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
              {(
                [
                  ['all', 'Semua Mutasi'],
                  ['in', 'Stok Masuk'],
                  ['out_dispense', 'Keluar Resep'],
                  ['opname', 'Opname'],
                  ['adjustment', 'Penyesuaian'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLogActionFilter(key)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    logActionFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={logSearchText}
                onChange={(e) => setLogSearchText(e.target.value)}
                placeholder="Cari obat, pasien, catatan, petugas..."
                className="w-full min-h-[42px] pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs lg:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>
          </div>

          {loadingLogs ? (
            <div className="space-y-2 py-2">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="h-11 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 rounded-xl px-4">
              <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                Belum ada catatan mutasi stok obat
              </p>
              <p className="text-xs text-slate-500">
                Setiap stok masuk, stock opname, dan penyerahan obat ke pasien akan tercatat
                otomatis di sini.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto -mx-2 px-2">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-3">Waktu</th>
                      <th className="py-2.5 px-3">Nama Obat</th>
                      <th className="py-2.5 px-3">Mutasi</th>
                      <th className="py-2.5 px-3 text-right">Perubahan</th>
                      <th className="py-2.5 px-3 text-right">Stok Akhir</th>
                      <th className="py-2.5 px-3">Keterangan</th>
                      <th className="py-2.5 pl-3">Petugas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs lg:text-[13px]">
                    {paginatedLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDateTimeWib(log.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {log.medicineName}
                          <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                            ({log.unit})
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              log.qtyDelta > 0
                                ? 'text-emerald-700'
                                : log.action === 'out_dispense'
                                  ? 'text-teal-800'
                                  : 'text-amber-700'
                            }`}
                          >
                            {renderLogActionLabel(log.action)}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            log.qtyDelta > 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {log.qtyDelta > 0 ? `+${log.qtyDelta}` : log.qtyDelta}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                          <span className="text-slate-400">{log.stockBefore} → </span>
                          <strong className="text-slate-900">{log.stockAfter}</strong>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 max-w-xs">
                          {log.patientName ? (
                            <span className="font-semibold text-slate-900">{log.patientName} · </span>
                          ) : null}
                          <span>{log.note}</span>
                        </td>
                        <td className="py-2.5 pl-3 text-slate-600 whitespace-nowrap">
                          {log.actorName}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {renderPaginationBar(
                safeLogsPage,
                totalLogsPages,
                LOGS_PAGE_SIZE,
                filteredLogs.length,
                'catatan mutasi',
                setLogsPage
              )}
            </>
          )}
        </section>
      )}

      {/* MODAL 1: TAMBAH / EDIT MASTER OBAT */}
      {medicineModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !formBusy && setMedicineModalOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingMedicine ? 'Edit Data Master Obat' : 'Tambah Obat Baru ke Master'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nama obat dan zat aktif dipakai untuk pencarian resep dokter &amp; cek alergi.
                </p>
              </div>
              <button
                type="button"
                disabled={formBusy}
                onClick={() => setMedicineModalOpen(false)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMedicine} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Kode Obat</label>
                  <input
                    type="text"
                    maxLength={MAX_MEDICINE_CODE_LENGTH}
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                    placeholder="OBT-021"
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-8 space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Obat &amp; Kekuatan *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={MAX_MEDICINE_NAME_LENGTH}
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Contoh: Ibuprofen 400 mg"
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Zat Aktif / Nama Generik (untuk cek alergi otomatis)
                </label>
                <input
                  type="text"
                  maxLength={MAX_MEDICINE_GENERIC_LENGTH}
                  value={formGeneric}
                  onChange={(e) => setFormGeneric(e.target.value)}
                  placeholder="Contoh: Ibuprofen (NSAID) / Amoxicillin (Penisilin)"
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Kategori</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {MEDICINE_CATEGORY_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Satuan</label>
                  <select
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value as MedicineUnit)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {MEDICINE_UNIT_OPTIONS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {!editingMedicine && (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-700">Stok Awal</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formStockDigits}
                      onChange={(e) => setFormStockDigits(e.target.value.replace(/\D/g, ''))}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Batas Stok Minimum
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formMinStockDigits}
                    onChange={(e) => setFormMinStockDigits(e.target.value.replace(/\D/g, ''))}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
                <div className={editingMedicine ? 'sm:col-span-2 space-y-1' : 'space-y-1'}>
                  <label className="block text-xs font-semibold text-slate-700">
                    Harga Jual / Satuan (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formPriceDigits}
                    onChange={(e) => setFormPriceDigits(e.target.value.replace(/\D/g, ''))}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tanggal Kedaluwarsa (opsional)
                  </label>
                  <input
                    type="date"
                    value={formExpiryDate}
                    onChange={(e) => setFormExpiryDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </div>

                <label className="flex items-center gap-2.5 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span className="text-xs font-semibold text-slate-700">
                    Aktif (tampil di pilihan resep dokter)
                  </span>
                </label>
              </div>

              {editingMedicine && (
                <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  Catatan: Perubahan jumlah stok fisik dilakukan melalui tombol{' '}
                  <strong>Stok / Opname</strong> agar setiap perubahan tercatat di Kartu Stok.
                </p>
              )}

              {formError && (
                <p className="text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={formBusy}
                  onClick={() => setMedicineModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-semibold rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={formBusy}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-xl"
                >
                  {formBusy ? 'Menyimpan...' : editingMedicine ? 'Simpan Perubahan' : 'Simpan Obat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: STOK MASUK / STOCK OPNAME */}
      {adjustTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !adjustBusy && setAdjustTarget(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Update Stok Obat</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {adjustTarget.name} · Stok saat ini:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {adjustTarget.stock} {adjustTarget.unit}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                disabled={adjustBusy}
                onClick={() => setAdjustTarget(null)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStockAdjustment} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('in');
                    setAdjustQtyDigits('');
                    setAdjustError(null);
                  }}
                  className={`py-2 px-2 rounded-lg transition-colors ${
                    adjustMode === 'in' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  + Stok Masuk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('adjustment');
                    setAdjustQtyDigits('');
                    setAdjustError(null);
                  }}
                  className={`py-2 px-2 rounded-lg transition-colors ${
                    adjustMode === 'adjustment'
                      ? 'bg-white text-rose-800 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  - Kurangi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('opname');
                    setAdjustQtyDigits(String(adjustTarget.stock));
                    setAdjustError(null);
                  }}
                  className={`py-2 px-2 rounded-lg transition-colors ${
                    adjustMode === 'opname'
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Opname Fisik
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {adjustMode === 'in'
                    ? `Jumlah Masuk (${adjustTarget.unit})`
                    : adjustMode === 'adjustment'
                      ? `Jumlah Pengurangan (${adjustTarget.unit})`
                      : `Total Stok Fisik Aktual (${adjustTarget.unit})`}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={adjustQtyDigits}
                  onChange={(e) => setAdjustQtyDigits(e.target.value.replace(/\D/g, ''))}
                  placeholder={adjustMode === 'opname' ? String(adjustTarget.stock) : 'Contoh: 50'}
                  className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-base tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-600">Perkiraan Stok Akhir:</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {adjustTarget.stock} → {previewAdjustResult.after} {adjustTarget.unit}{' '}
                  <span
                    className={
                      previewAdjustResult.delta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }
                  >
                    ({previewAdjustResult.delta >= 0 ? `+${previewAdjustResult.delta}` : previewAdjustResult.delta})
                  </span>
                </span>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Catatan / No. Faktur / Alasan
                </label>
                <input
                  type="text"
                  maxLength={MAX_STOCK_LOG_NOTE_LENGTH}
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder={
                    adjustMode === 'in'
                      ? 'Contoh: Beli PBF / Faktur #INV-102'
                      : adjustMode === 'adjustment'
                        ? 'Contoh: Obat rusak / kedaluwarsa'
                        : 'Contoh: Opname akhir shift'
                  }
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              {adjustError && (
                <div className="flex items-start gap-2 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{adjustError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={adjustBusy}
                  onClick={() => setAdjustTarget(null)}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-semibold rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={adjustBusy}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-xl"
                >
                  {adjustBusy ? 'Menyimpan...' : 'Simpan Mutasi Stok'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

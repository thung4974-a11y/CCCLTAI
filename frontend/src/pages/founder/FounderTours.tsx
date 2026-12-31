import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ, formatWithDots, parseDotsToNumber } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { TourCard } from '../../components/ui/TourCard';
import { BillViewerModal } from '../../components/ui/BillViewerModal';
import { DepositBillsManager, SavedBillItem } from '../../components/ui/DepositBillsManager';
import { ErrorState } from '../../components/ui/ErrorState';
import { NoteViewerModal } from '../../components/ui/NoteViewerModal';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { ScheduleMonthNavigator, ScheduleEmptyFilterState, TourEmptyMonthState } from '../../components/ui/ScheduleMonthFilterBar';
import {
  filterSchedulesByMonth,
  getVietnamDateInfo,
  doesSlotContainDate,
  getTourScheduleInfo,
  calculateNextSlotNum,
  getDefaultSlotDate,
  validateCapacity,
  validateEditCapacity,
} from '../../utils/scheduleFilter.util';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  calculateBookingPayment,
  calculateScheduleRevenue,
  getActiveSchedulePax,
  getActiveScheduleCarPax,
} from '../../utils/bookingPayment';
import { toursApi, bookingsApi, uploadApi, employeesApi } from '../../lib/api';
import { useRealtimeRefresh } from '../../lib/realtimeSync';
import { DESTINATION_PRESETS } from '../../constants/destinations';
import { exportToursList, exportCustomerList } from '../../utils/excelExport';
import {
  Plus,
  Search,
  LayoutGrid,
  ListFilter,
  Edit,
  Trash2,
  Image as ImageIcon,
  Sparkles,
  Check,
  CheckCircle2,
  UploadCloud,
  Download,
  Receipt,
  ArrowLeft,
  Users,
  FileText,
  Loader2,
  Calendar,
  MapPin,
  ShieldCheck,
  Clock,
  Ban,
  RotateCcw,
} from 'lucide-react';

export interface CustomerRecord {
  cid: number;
  booking_id?: number;
  customer_id?: number;
  name: string;
  citizen_id: string;
  dob: string;
  phone: string;
  email?: string;
  transport: 'Tự di chuyển' | 'Combo (Có xe đưa đón)';
  has_medal: boolean;
  medal_quantity?: number;
  medal_engraving?: string;
  deposit_bill?: string;
  deposit_proof_url?: string;
  deposit_bills?: string[];
  bills?: Array<{
    id?: number;
    file_path: string;
    original_name?: string;
    mime_type?: string;
    size?: number;
    sort_order?: number;
  }>;
  note?: string;
  seats: number;
  pay: 'Đã đủ' | 'Đã cọc' | 'Chưa TT' | 'Bỏ cọc' | string;
  status?: string;
  booking_status?: string;
  paid_amount?: number;
  total_price?: number;
  creator_id?: number;
  creator_name?: string;
}

export interface SlotItem {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  startDateRaw?: string;
  endDateRaw?: string;
  status: 'upcoming' | 'done';
  bookedPax: number;
  maxPax: number;
  car_slots?: number;
  car_type?: string;
  booked_car_pax?: number;
  price: number;
  base_price?: number;
  combo_price?: number;
  medal_price?: number;
  guide?: string;
  guide_ids?: number[];
  guides?: string[];
  paidRevenue?: number;
  expectedRevenue?: number;
  remainingRevenue?: number;
  cost?: number;
  custs: CustomerRecord[];
}

export interface TourWithSlots {
  id: number;
  code?: string;
  name: string;
  type: string;
  icon: string;
  loc: string;
  price: number;
  base_price?: number;
  combo_price?: number;
  medal_price?: number;
  maxPax: number;
  totalPax: number;
  paidRevenue?: number;
  expectedRevenue?: number;
  remainingRevenue?: number;
  cost?: number;
  status: 'upcoming' | 'done';
  date: string;
  endDate: string;
  startDateRaw?: string;
  endDateRaw?: string;
  hdvs: string[];
  image: string;
  slots: SlotItem[];
}

interface HDVOption {
  id: number;
  name: string;
  level: string;
  phone: string;
  status: 'active' | 'busy';
}

export default function FounderTours() {
  const { toast, confirm } = useToast();
  const { user } = useAuth();
  const isAdminOrOps = (user?.role || '').toLowerCase() === 'founder' || (user?.role || '').toLowerCase() === 'operations';
  const [tours, setTours] = useState<TourWithSlots[]>([]);
  const [hdvList, setHdvList] = useState<HDVOption[]>([]);
  const [filterStatus, setFilterStatus] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<{ message: string; code?: string } | null>(null);

  // URL Search Params for state persistence & sharable links
  const [searchParams, setSearchParams] = useSearchParams();
  const vnInfo = getVietnamDateInfo();
  const monthFilter = searchParams.get('thang') || vnInfo.currentYm;
  const selectedDate = searchParams.get('ngay') || null;

  const handleMonthChange = (newYm: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('thang', newYm);
      next.delete('ngay');
      return next;
    });
  };

  const handleSelectDate = (dateYmd: string | null) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (dateYmd) {
        next.set('ngay', dateYmd);
        const targetYm = dateYmd.substring(0, 7);
        next.set('thang', targetYm);
      } else {
        next.delete('ngay');
      }
      return next;
    });
  };

  const handleResetToday = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('thang');
      next.delete('ngay');
      return next;
    });
  };

  const handleToggleAll = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (monthFilter === 'tat-ca') {
        next.delete('thang');
      } else {
        next.set('thang', 'tat-ca');
      }
      next.delete('ngay');
      return next;
    });
  };

  // Active Navigation: Tier 1 (Catalog) -> Tier 2 (activeTour) -> Tier 3 (activeSlot)
  const [activeTour, setActiveTour] = useState<TourWithSlots | null>(null);
  const [activeSlot, setActiveSlot] = useState<string | null>(null);

  // Highlighting states for newly created tour or slot
  const [newlyCreatedTourId, setNewlyCreatedTourId] = useState<number | null>(null);
  const [newlyCreatedSlotId, setNewlyCreatedSlotId] = useState<string | null>(null);

  useEffect(() => {
    if (newlyCreatedTourId) {
      const scrollTimer = setTimeout(() => {
        const el = document.querySelector(`[data-tour-id="${newlyCreatedTourId}"]`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 100);
      const clearTimer = setTimeout(() => {
        setNewlyCreatedTourId(null);
      }, 4000);
      return () => {
        clearTimeout(scrollTimer);
        clearTimeout(clearTimer);
      };
    }
  }, [newlyCreatedTourId, tours]);

  useEffect(() => {
    if (newlyCreatedSlotId) {
      const scrollTimer = setTimeout(() => {
        const el = document.querySelector(`[data-slot-id="${newlyCreatedSlotId}"]`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 100);
      const clearTimer = setTimeout(() => {
        setNewlyCreatedSlotId(null);
      }, 4000);
      return () => {
        clearTimeout(scrollTimer);
        clearTimeout(clearTimer);
      };
    }
  }, [newlyCreatedSlotId, activeTour?.slots]);

  useEffect(() => {
    if (selectedDate && activeTour && !activeSlot) {
      const timer = setTimeout(() => {
        const el = document.querySelector('[data-highlighted-slot="true"]');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [selectedDate, monthFilter, activeTour?.id, activeSlot]);

  const handleSelectTour = (tour: TourWithSlots) => {
    setActiveTour(tour);
    setActiveSlot(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tour', String(tour.id));
      next.delete('slot');
      return next;
    });
  };

  const handleBackToCatalog = () => {
    setActiveTour(null);
    setActiveSlot(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('tour');
      next.delete('slot');
      return next;
    });
  };

  const handleSelectSlot = (slotId: string) => {
    setActiveSlot(slotId);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (activeTour) next.set('tour', String(activeTour.id));
      next.set('slot', slotId);
      return next;
    });
  };

  const handleBackToSlots = () => {
    setActiveSlot(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('slot');
      return next;
    });
  };

  // Modals Visibility
  const [showAddTour, setShowAddTour] = useState(false);
  const [showAddSlot, setShowAddSlot] = useState(false);
  const [editingTour, setEditingTour] = useState<TourWithSlots | null>(null);
  const [editingSlot, setEditingSlot] = useState<{ tourId: number; slot: SlotItem } | null>(null);
  const [showAddCust, setShowAddCust] = useState(false);
  const [viewingBillModal, setViewingBillModal] = useState<{ bills: any[]; name: string } | null>(null);
  const [viewingNote, setViewingNote] = useState<{ name: string; note: string } | null>(null);

  // New Tour Form State (Base price, combo bus price, medal price)
  const [newTourName, setNewTourName] = useState('');
  const [newTourType, setNewTourType] = useState('Trekking');
  const [newTourLoc, setNewTourLoc] = useState('');
  const [newTourStartDate, setNewTourStartDate] = useState(
    new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]
  );
  const [newTourEndDate, setNewTourEndDate] = useState(
    new Date(Date.now() + 9 * 86400000).toISOString().split('T')[0]
  );
  const [newTourPrice, setNewTourPrice] = useState('2500000');
  const [newTourComboPrice, setNewTourComboPrice] = useState('2800000');
  const [newTourMedalPrice, setNewTourMedalPrice] = useState('50000');
  const [newTourMax, setNewTourMax] = useState('20');
  const [newTourCarSlots, setNewTourCarSlots] = useState('16');
  const [newTourCarType, setNewTourCarType] = useState('16 chỗ');
  const [newTourImage, setNewTourImage] = useState(DESTINATION_PRESETS[0].image);
  const [selectedHdvs, setSelectedHdvs] = useState<string[]>([]);
  const [hdvSearch, setHdvSearch] = useState('');

  // Add Slot to Existing Tour Form State
  const [newSlotLabel, setNewSlotLabel] = useState('');
  const [newSlotStartDate, setNewSlotStartDate] = useState(
    new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]
  );
  const [newSlotEndDate, setNewSlotEndDate] = useState(
    new Date(Date.now() + 16 * 86400000).toISOString().split('T')[0]
  );
  const [newSlotPrice, setNewSlotPrice] = useState('2500000');
  const [newSlotComboPrice, setNewSlotComboPrice] = useState('2800000');
  const [newSlotMedalPrice, setNewSlotMedalPrice] = useState('50000');
  const [newSlotMax, setNewSlotMax] = useState('20');
  const [newSlotCarSlots, setNewSlotCarSlots] = useState('16');
  const [newSlotCarType, setNewSlotCarType] = useState('16 chỗ');
  const [newSlotGuide, setNewSlotGuide] = useState('');
  const [newSlotGuideIds, setNewSlotGuideIds] = useState<number[]>([]);

  // Edit Tour Form State
  const [editTourName, setEditTourName] = useState('');
  const [editTourType, setEditTourType] = useState('Trekking');
  const [editTourLoc, setEditTourLoc] = useState('');
  const [editTourPrice, setEditTourPrice] = useState('2500000');
  const [editTourComboPrice, setEditTourComboPrice] = useState('2800000');
  const [editTourMedalPrice, setEditTourMedalPrice] = useState('50000');
  const [editTourMax, setEditTourMax] = useState('20');
  const [editTourStatus, setEditTourStatus] = useState<'upcoming' | 'done'>('upcoming');
  const [editTourIcon, setEditTourIcon] = useState('⛰️');
  const [editTourImage, setEditTourImage] = useState(DESTINATION_PRESETS[0].image);
  const [editTourHdvs, setEditTourHdvs] = useState<string[]>([]);
  const [editHdvSearch, setEditHdvSearch] = useState('');

  // Edit Schedule Slot Form State
  const [editSlotLabel, setEditSlotLabel] = useState('');
  const [editSlotStartDate, setEditSlotStartDate] = useState('');
  const [editSlotEndDate, setEditSlotEndDate] = useState('');
  const [editSlotPrice, setEditSlotPrice] = useState('2500000');
  const [editSlotComboPrice, setEditSlotComboPrice] = useState('2800000');
  const [editSlotMedalPrice, setEditSlotMedalPrice] = useState('50000');
  const [editSlotMax, setEditSlotMax] = useState('20');
  const [editSlotCarSlots, setEditSlotCarSlots] = useState('16');
  const [editSlotCarType, setEditSlotCarType] = useState('16 chỗ');
  const [editSlotGuide, setEditSlotGuide] = useState('');
  const [editSlotGuideIds, setEditSlotGuideIds] = useState<number[]>([]);
  const [editSlotStatus, setEditSlotStatus] = useState<'upcoming' | 'done'>('upcoming');

  // Customer Form State (8 fields)
  const [custName, setCustName] = useState('');
  const [custCitizenId, setCustCitizenId] = useState('');
  const [custDob, setCustDob] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custTransport, setCustTransport] = useState<'Combo (Có xe đưa đón)' | 'Tự di chuyển'>('Combo (Có xe đưa đón)');
  const [custHasMedal, setCustHasMedal] = useState(false);
  const [custMedalQty, setCustMedalQty] = useState('1');
  const [custMedalEngravings, setCustMedalEngravings] = useState<string[]>(['']);
  const [custDepositBill, setCustDepositBill] = useState('');
  const [custBills, setCustBills] = useState<SavedBillItem[]>([]);
  const [custNote, setCustNote] = useState('');
  const [custSeats, setCustSeats] = useState<string>('1');
  const [custPaidAmount, setCustPaidAmount] = useState('');
  const [custPay, setCustPay] = useState<'Đã đủ' | 'Đã cọc' | 'Chưa TT'>('Đã đủ');
  const [formError, setFormError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Edit Customer Form State
  const [editingCust, setEditingCust] = useState<CustomerRecord | null>(null);
  const [editCustName, setEditCustName] = useState('');
  const [editCustCitizenId, setEditCustCitizenId] = useState('');
  const [editCustDob, setEditCustDob] = useState('');
  const [editCustPhone, setEditCustPhone] = useState('');
  const [editCustEmail, setEditCustEmail] = useState('');
  const [editCustTransport, setEditCustTransport] = useState<'Combo (Có xe đưa đón)' | 'Tự di chuyển'>('Combo (Có xe đưa đón)');
  const [editCustHasMedal, setEditCustHasMedal] = useState(false);
  const [editCustMedalQty, setEditCustMedalQty] = useState('1');
  const [editCustMedalEngravings, setEditCustMedalEngravings] = useState<string[]>(['']);
  const [editCustDepositBill, setEditCustDepositBill] = useState('');
  const [editCustBills, setEditCustBills] = useState<SavedBillItem[]>([]);
  const [editCustNote, setEditCustNote] = useState('');
  const [editCustSeats, setEditCustSeats] = useState<string>('1');
  const [editCustPaidAmount, setEditCustPaidAmount] = useState('');
  const [editCustPay, setEditCustPay] = useState<'Đã đủ' | 'Đã cọc' | 'Chưa TT'>('Đã đủ');
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [isEditUploading, setIsEditUploading] = useState(false);

  // Helper date formatter
  const formatD = (dStr: string) => {
    if (!dStr) return '';
    if (dStr.includes('/')) return dStr;
    const parts = dStr.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
  };

  // Fetch Tours & Group into Multi-Schedule Tiers
  const fetchTours = async () => {
    try {
      setLoading(true);
      setApiError(null);
      const res = await toursApi.list();
      const serverTours = res.data?.data;
      if (Array.isArray(serverTours) && serverTours.length > 0) {
        const tourMap = new Map<string, TourWithSlots>();

        for (const row of serverTours) {
          const normKey = (row.name || '').trim().toLowerCase();

          if (!tourMap.has(normKey)) {
            const matchedPreset = DESTINATION_PRESETS.find(
              (p) =>
                p.name.toLowerCase().includes((row.location || '').toLowerCase()) ||
                (row.name || '').toLowerCase().includes(p.name.toLowerCase())
            );
            const coverImage = row.cover_image || matchedPreset?.image || DESTINATION_PRESETS[0].image;

            tourMap.set(normKey, {
              id: row.id,
              code: row.code || `T${String(row.id).padStart(3, '0')}`,
              name: row.name || 'Tour Khám Phá',
              type: row.type || 'Trekking',
              icon: row.icon || '⛰️',
              loc: row.location || 'Miền Bắc',
              price: Number(row.base_price) || 2500000,
              base_price: Number(row.base_price) || 2500000,
              combo_price: Number(row.combo_price) || 0,
              medal_price: Number(row.medal_price) || 0,
              maxPax: row.max_pax || 20,
              totalPax: 0,
              status: row.status === 'completed' || row.status === 'done' ? 'done' : 'upcoming',
              date: formatD(row.start_date),
              endDate: formatD(row.end_date),
              startDateRaw: row.start_date || '',
              endDateRaw: row.end_date || '',
              hdvs: row.guide_name ? [row.guide_name] : [],
              image: coverImage,
              slots: [],
            });
          }

          const currentTour = tourMap.get(normKey)!;
          const scheduleCusts = Array.isArray(row.custs) ? row.custs : [];
          const slotId = row.schedule_id ? String(row.schedule_id) : null;

          if (row.guide_name) {
            const names = row.guide_name.split(',').map((s: string) => s.trim()).filter(Boolean);
            names.forEach((nm: string) => {
              if (!currentTour.hdvs.includes(nm)) currentTour.hdvs.push(nm);
            });
          }

          if (slotId && !currentTour.slots.some((s) => s.id === slotId)) {
            const slotIndex = currentTour.slots.length + 1;
            const fallbackLabel =
              slotIndex === 1
                ? row.schedule_label || `Lịch khởi hành (${formatD(row.start_date)} → ${formatD(row.end_date)})`
                : row.schedule_label || `Lịch đợt ${slotIndex} (${formatD(row.start_date)} → ${formatD(row.end_date)})`;

            const parsedGuideIds: number[] = Array.isArray(row.guide_ids)
              ? row.guide_ids
              : (typeof row.guide_ids === 'string'
                  ? (() => {
                      try {
                        const parsed = JSON.parse(row.guide_ids);
                        return Array.isArray(parsed) ? parsed : [];
                      } catch (e) {
                        return row.guide_ids.split(',').map((s: string) => parseInt(s.trim(), 10)).filter((n: number) => !isNaN(n));
                      }
                    })()
                  : (row.guide_id ? [Number(row.guide_id)] : []));

            const parsedGuides: string[] = Array.isArray(row.guide_details)
              ? row.guide_details.map((g: any) => g.name)
              : (row.guide_name ? row.guide_name.split(',').map((s: string) => s.trim()).filter(Boolean) : []);

            currentTour.slots.push({
              id: slotId,
              label: fallbackLabel,
              startDate: formatD(row.start_date),
              endDate: formatD(row.end_date),
              startDateRaw: row.start_date || '',
              endDateRaw: row.end_date || '',
              status: row.status === 'completed' || row.status === 'done' ? 'done' : 'upcoming',
              bookedPax: row.booked_pax !== undefined && row.booked_pax !== null ? Number(row.booked_pax) : getActiveSchedulePax(scheduleCusts),
              maxPax: row.max_pax || 20,
              car_slots: Number(row.car_slots) || 16,
              car_type: row.car_type || '16 chỗ',
              booked_car_pax: row.booked_car_pax !== undefined && row.booked_car_pax !== null ? Number(row.booked_car_pax) : getActiveScheduleCarPax(scheduleCusts),
              price: Number(row.base_price) || currentTour.price,
              base_price: Number(row.base_price) || currentTour.base_price || 2500000,
              combo_price: Number(row.combo_price) || currentTour.combo_price || 0,
              medal_price: Number(row.medal_price) || currentTour.medal_price || 0,
              guide: row.guide_name || '',
              guide_ids: parsedGuideIds,
              guides: parsedGuides,
              paidRevenue: row.paid_revenue !== undefined && row.paid_revenue !== null
                ? Number(row.paid_revenue)
                : (row.revenue !== undefined && row.revenue !== null ? Number(row.revenue) : 0),
              expectedRevenue: row.expected_revenue !== undefined && row.expected_revenue !== null
                ? Number(row.expected_revenue)
                : 0,
              remainingRevenue: row.remaining_revenue !== undefined && row.remaining_revenue !== null
                ? Number(row.remaining_revenue)
                : 0,
              cost: Number(row.cost) || 0,
              custs: scheduleCusts,
            });
          }
        }

        const tourList = Array.from(tourMap.values()).map((t) => {
          const totalPax = t.slots.reduce(
            (slotSum, slot) => slotSum + (slot.custs.length > 0 ? getActiveSchedulePax(slot.custs) : slot.bookedPax),
            0
          );
          const paidRevenue = t.slots.reduce((sum, slot) => {
            if (slot.custs.length > 0) {
              return sum + calculateScheduleRevenue(slot.custs, {
                base_price: slot.base_price ?? slot.price,
                combo_price: slot.combo_price ?? 0,
                medal_price: slot.medal_price ?? 0,
              }).paidRevenue;
            }
            return sum + (Number(slot.paidRevenue) || 0);
          }, 0);
          const expectedRevenue = t.slots.reduce((sum, slot) => {
            if (slot.custs.length > 0) {
              return sum + calculateScheduleRevenue(slot.custs, {
                base_price: slot.base_price ?? slot.price,
                combo_price: slot.combo_price ?? 0,
                medal_price: slot.medal_price ?? 0,
              }).totalRevenue;
            }
            return sum + (Number(slot.expectedRevenue) || 0);
          }, 0);
          const remainingRevenue = t.slots.reduce((sum, slot) => {
            if (slot.custs.length > 0) {
              return sum + calculateScheduleRevenue(slot.custs, {
                base_price: slot.base_price ?? slot.price,
                combo_price: slot.combo_price ?? 0,
                medal_price: slot.medal_price ?? 0,
              }).remainingRevenue;
            }
            return sum + (Number(slot.remainingRevenue) || 0);
          }, 0);
          const cost = t.slots.reduce((sum, slot) => sum + (Number(slot.cost) || 0), 0);
          return { ...t, totalPax, paidRevenue, expectedRevenue, remainingRevenue, cost };
        });

        if (tourList.length > 0) {
          setTours(tourList);

          if (activeTour) {
            const updatedActive = tourList.find(
              (t) => t.id === activeTour.id || t.name.trim().toLowerCase() === activeTour.name.trim().toLowerCase()
            );
            if (updatedActive) {
              setActiveTour(updatedActive);
            }
          }
        } else {
          setTours([]);
        }
      } else if (Array.isArray(serverTours) && serverTours.length === 0) {
        setTours([]);
        setActiveTour(null);
        setActiveSlot(null);
      }
    } catch (err: any) {
      console.warn('API tours list error:', err);
      setApiError({
        message: err.response?.data?.error || err.message || 'Không thể tải danh sách tour.',
        code: err.response?.status ? 'HTTP ' + err.response.status : undefined
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchHdvs = async () => {
    try {
      const res = await employeesApi.list({ department: 'Ban HDV', status: 'active' });
      const rows = res.data?.data;
      if (Array.isArray(rows)) {
        const mapped: HDVOption[] = rows
          .filter((r: any) => (r.department?.includes('HDV') || r.role?.includes('hdv')) && r.status === 'active')
          .map((r: any) => ({
            id: r.id,
            name: r.full_name,
            level: `${r.level || 'HDV'} · ${r.department || 'Ban HDV'}`,
            phone: r.phone || '0901 234 567',
            status: 'active',
          }));
        setHdvList(mapped);

        if (mapped.length > 0) {
          setSelectedHdvs((prev) => {
            const valid = prev.filter((name) => mapped.some((m) => m.name === name));
            return valid.length > 0 ? valid : [mapped[0].name];
          });
          setNewSlotGuide((prev) => {
            return mapped.some((m) => m.name === prev) ? prev : mapped[0].name;
          });
        } else {
          setSelectedHdvs([]);
          setNewSlotGuide('');
        }
      }
    } catch (e) {
      console.warn('API HDV list fallback:', e);
    }
  };

  useEffect(() => {
    fetchTours();
    fetchHdvs();
  }, []);

  useRealtimeRefresh(['tours', 'bookings'], () => {
    fetchTours();
  });

  // Synchronize activeTour and activeSlot with URL Search Params (supports browser back/forward & direct links)
  useEffect(() => {
    const tourParam = searchParams.get('tour');
    const slotParam = searchParams.get('slot');

    if (tourParam && tours.length > 0) {
      const match = tours.find(
        (t) => String(t.id) === tourParam || t.name.trim().toLowerCase() === tourParam.trim().toLowerCase()
      );
      if (match) {
        if (!activeTour || activeTour.id !== match.id) {
          setActiveTour(match);
        }
        if (slotParam !== activeSlot) {
          setActiveSlot(slotParam || null);
        }
      }
    } else if (!tourParam && activeTour) {
      setActiveTour(null);
      setActiveSlot(null);
    } else if (tourParam && !slotParam && activeSlot) {
      setActiveSlot(null);
    }
  }, [searchParams, tours]);

  // 1. Filter tours by selected month
  const monthFilteredTours = tours.filter((t) => {
    if (monthFilter === 'tat-ca') return true;
    const { hasSlotsInMonth } = getTourScheduleInfo(t, monthFilter);
    return hasSlotsInMonth;
  });

  // 2. Filter tours by search term (supports Tour ID/Code like T001, name, location, HDV) and status
  const filteredTours = monthFilteredTours.filter((t) => {
    const matchStatus = !filterStatus || t.status === filterStatus;
    const q = searchTerm.trim().toLowerCase();
    const tourCode = ((t as any).code || `T${String(t.id).padStart(3, '0')}`).toLowerCase();
    const matchSearch =
      !q ||
      tourCode.includes(q) ||
      String(t.id) === q ||
      t.name.toLowerCase().includes(q) ||
      t.loc.toLowerCase().includes(q) ||
      t.hdvs.some((h) => h.toLowerCase().includes(q));
    return matchStatus && matchSearch;
  });

  const toggleHdvSelection = (name: string) => {
    if (selectedHdvs.includes(name)) {
      if (selectedHdvs.length === 1) {
        toast.warning('Cần ít nhất 1 Hướng dẫn viên phụ trách tour!');
        return;
      }
      setSelectedHdvs(selectedHdvs.filter((h) => h !== name));
    } else {
      setSelectedHdvs([...selectedHdvs, name]);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // HANDLERS: TOUR CRUD
  // ─────────────────────────────────────────────────────────────────────────────

  // 1. Create New Tour
  const handleCreateTour = async () => {
    if (!newTourName.trim() || !newTourLoc.trim()) {
      toast.warning('Vui lòng nhập đầy đủ tên tour và địa điểm!');
      return;
    }

    const priceNum = parseInt(newTourPrice, 10) || 2500000;
    const comboPriceNum = parseInt(newTourComboPrice, 10) || 0;
    const medalPriceNum = parseInt(newTourMedalPrice, 10) || 0;
    const maxNum = parseInt(newTourMax, 10) || 20;
    const iconStr = newTourType === 'Trekking' ? '⛰️' : newTourType === 'Xe máy' ? '🏍️' : '🌲';

    try {
      const createRes = await toursApi.create({
        name: newTourName.trim(),
        type: newTourType,
        location: newTourLoc.trim(),
        cover_image: newTourImage,
        image: newTourImage,
        base_price: priceNum,
        combo_price: comboPriceNum,
        medal_price: medalPriceNum,
        max_pax: maxNum,
        icon: iconStr,
      });

      toast.success(`Đã tạo tuyến tour [${newTourName}] thành công! Bạn có thể vào chi tiết tour để tạo các đợt lịch trình.`);
      setShowAddTour(false);
      setNewTourName('');
      setNewTourLoc('');

      // Sau khi tạo tour, chuyển sang chế độ "Tất cả" và đánh dấu nhẹ tour mới để không bị ẩn
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('thang', 'tat-ca');
        next.delete('ngay');
        return next;
      });

      await fetchTours();
      const newId = createRes?.data?.data?.id;
      if (newId) {
        setNewlyCreatedTourId(Number(newId));
      }
    } catch (err: any) {
      console.error('Backend tour create error:', err);
      toast.error(err.response?.data?.message || 'Lỗi khi tạo tour trên máy chủ.');
    }
  };

  // 2. Open & Save Edit Tour
  const handleOpenEditTour = (t: TourWithSlots) => {
    setEditingTour(t);
    setEditTourName(t.name);
    setEditTourType(t.type);
    setEditTourLoc(t.loc);
    setEditTourPrice((t.base_price || t.price || 2500000).toString());
    setEditTourComboPrice((t.combo_price || 0).toString());
    setEditTourMedalPrice((t.medal_price || 0).toString());
    setEditTourMax(t.maxPax.toString());
    setEditTourStatus(t.status);
    setEditTourIcon(t.icon || '⛰️');
    setEditTourImage(t.image || DESTINATION_PRESETS[0].image);
    setEditTourHdvs(t.hdvs.length > 0 ? [...t.hdvs] : (hdvList.length > 0 ? [hdvList[0].name] : []));
  };

  const handleSaveEditTour = async () => {
    if (!editingTour) return;
    if (!editTourName.trim() || !editTourLoc.trim()) {
      toast.warning('Vui lòng nhập đầy đủ tên tour và địa điểm!');
      return;
    }

    const priceNum = parseInt(editTourPrice, 10) || editingTour.price;
    const comboPriceNum = parseInt(editTourComboPrice, 10) || 0;
    const medalPriceNum = parseInt(editTourMedalPrice, 10) || 0;
    const maxNum = parseInt(editTourMax, 10) || editingTour.maxPax;

    try {
      await toursApi.update(editingTour.id, {
        name: editTourName,
        type: editTourType,
        location: editTourLoc,
        cover_image: editTourImage,
        image: editTourImage,
        base_price: priceNum,
        combo_price: comboPriceNum,
        medal_price: medalPriceNum,
        max_pax: maxNum,
        icon: editTourIcon,
        status: editTourStatus === 'done' ? 'completed' : 'scheduled',
      });
    } catch (err) {
      console.warn('Backend tour update note:', err);
    }

    const updatedTour: TourWithSlots = {
      ...editingTour,
      name: editTourName.trim(),
      type: editTourType,
      loc: editTourLoc.trim(),
      price: priceNum,
      base_price: priceNum,
      combo_price: comboPriceNum,
      medal_price: medalPriceNum,
      maxPax: maxNum,
      icon: editTourIcon,
      image: editTourImage,
      hdvs: editTourHdvs.length > 0 ? editTourHdvs : editingTour.hdvs,
      status: editTourStatus,
    };

    setTours((prev) => prev.map((t) => (t.id === editingTour.id ? updatedTour : t)));
    if (activeTour?.id === editingTour.id) {
      setActiveTour(updatedTour);
    }

    toast.success(`Đã cập nhật thông tin tuyến tour [${editTourName}]!`);
    setEditingTour(null);
  };

  // 3. Delete Tour
  const handleDeleteTour = (id: number) => {
    confirm({
      title: 'Xóa tuyến tour',
      message: 'Bạn có chắc chắn muốn xóa tour này và toàn bộ các đợt lịch liên quan khỏi hệ thống không?',
      confirmText: 'Xác nhận xóa',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await toursApi.delete(id);
        } catch (e) {
          console.warn('Backend tour delete note:', e);
        }
        setTours((prev) => prev.filter((t) => t.id !== id));
        if (activeTour?.id === id) {
          setActiveTour(null);
          setActiveSlot(null);
        }
        toast.success('Đã xóa tuyến tour thành công!');
      },
    });
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // HANDLERS: SCHEDULE SLOT CRUD
  // ─────────────────────────────────────────────────────────────────────────────

  // 1. Open & Add New Slot
  const handleOpenAddSlot = (tour: TourWithSlots) => {
    setNewSlotLabel('');
    const defaultD = getDefaultSlotDate(monthFilter);
    setNewSlotStartDate(defaultD);
    setNewSlotEndDate(defaultD);
    setNewSlotPrice((tour.base_price || tour.price || 2500000).toString());
    setNewSlotComboPrice((tour.combo_price || 2800000).toString());
    setNewSlotMedalPrice((tour.medal_price || 50000).toString());
    setNewSlotMax(tour.maxPax.toString());
    setNewSlotCarSlots('16');
    setNewSlotCarType('16 chỗ');
    const matchedHdvs = hdvList.filter((h) => tour.hdvs.includes(h.name)).map((h) => h.id);
    const initialGuideIds = matchedHdvs.length > 0 ? matchedHdvs : (hdvList[0]?.id ? [hdvList[0].id] : []);
    setNewSlotGuideIds(initialGuideIds);
    setNewSlotGuide(hdvList.filter((h) => initialGuideIds.includes(h.id)).map((h) => h.name).join(', '));
    setShowAddSlot(true);
  };

  const handleAddSlot = async () => {
    if (!activeTour) return;
    if (!newSlotStartDate || !newSlotEndDate) {
      toast.warning('Vui lòng chọn ngày khởi hành và ngày kết thúc đợt lịch!');
      return;
    }

    const startD = formatD(newSlotStartDate);
    const endD = formatD(newSlotEndDate);
    const priceNum = activeTour.price || activeTour.base_price || 2500000;
    const comboPriceNum = activeTour.combo_price || 0;
    const medalPriceNum = activeTour.medal_price || 0;
    const maxNum = parseInt(newSlotMax, 10) || activeTour.maxPax;
    const carSlotsNum = parseInt(newSlotCarSlots, 10) || 16;
    const nextSlotNum = calculateNextSlotNum(activeTour.slots);
    const slotLabel = newSlotLabel.trim() || `Lịch đợt ${nextSlotNum} (${startD} → ${endD})`;

    const selectedHdvObjects = hdvList.filter((h) => newSlotGuideIds.includes(h.id));
    const guideNames = selectedHdvObjects.map((h) => h.name).join(', ') || newSlotGuide;
    const primaryGuideId = newSlotGuideIds[0] || null;

    try {
      const res = await toursApi.createSchedule(activeTour.id, {
        start_date: newSlotStartDate,
        end_date: newSlotEndDate,
        base_price: priceNum,
        combo_price: comboPriceNum,
        medal_price: medalPriceNum,
        max_pax: maxNum,
        car_slots: carSlotsNum,
        car_type: newSlotCarType,
        guide_name: guideNames,
        guide_id: primaryGuideId,
        guide_ids: newSlotGuideIds,
        schedule_label: slotLabel,
      });

      toast.success(`Đã thêm đợt lịch [${slotLabel}] thành công!`);
      setShowAddSlot(false);
      setNewSlotLabel('');

      // Sau khi LƯU đợt mới, nếu ngày khởi hành thuộc tháng khác tháng đang xem thì tự chuyển sang tháng của đợt đó
      const slotStartMonth = newSlotStartDate.substring(0, 7);
      if (monthFilter !== 'tat-ca' && monthFilter !== slotStartMonth) {
        handleMonthChange(slotStartMonth);
      }
      const newSlotId = res.data?.data?.id ? String(res.data.data.id) : null;
      if (newSlotId) {
        setNewlyCreatedSlotId(newSlotId);
      }
      await fetchTours();
    } catch (err: any) {
      console.error('API create schedule error:', err);
      toast.error(err.response?.data?.message || 'Lỗi khi lưu đợt lịch vào cơ sở dữ liệu.');
    }
  };

  // 2. Open & Save Edit Slot
  const handleOpenEditSlot = (tourId: number, slot: SlotItem) => {
    setEditingSlot({ tourId, slot });
    setEditSlotLabel(slot.label);
    setEditSlotStartDate(slot.startDateRaw || '');
    setEditSlotEndDate(slot.endDateRaw || '');
    setEditSlotPrice((slot.base_price || slot.price || 2500000).toString());
    setEditSlotComboPrice((slot.combo_price || 0).toString());
    setEditSlotMedalPrice((slot.medal_price || 0).toString());
    setEditSlotMax(slot.maxPax.toString());
    setEditSlotCarSlots((slot.car_slots || 16).toString());
    setEditSlotCarType(slot.car_type || '16 chỗ');

    let gIds: number[] = [];
    if (Array.isArray(slot.guide_ids) && slot.guide_ids.length > 0) {
      gIds = slot.guide_ids;
    } else if (slot.guide) {
      const names = slot.guide.split(',').map((s) => s.trim().toLowerCase());
      gIds = hdvList.filter((h) => names.includes(h.name.toLowerCase())).map((h) => h.id);
    }
    if (gIds.length === 0 && hdvList.length > 0) {
      gIds = [hdvList[0].id];
    }
    setEditSlotGuideIds(gIds);
    setEditSlotGuide(slot.guide || (hdvList[0]?.name || ''));
    setEditSlotStatus(slot.status || 'upcoming');
  };

  const handleSaveEditSlot = async () => {
    if (!editingSlot) return;
    const { tourId, slot } = editingSlot;

    const priceNum = parseInt(editSlotPrice, 10) || slot.base_price || slot.price || 2500000;
    const comboPriceNum = parseInt(editSlotComboPrice, 10) || 0;
    const medalPriceNum = parseInt(editSlotMedalPrice, 10) || 0;
    const maxNum = parseInt(editSlotMax, 10) || slot.maxPax;
    const carSlotsNum = parseInt(editSlotCarSlots, 10) || 16;
    const startD = editSlotStartDate ? formatD(editSlotStartDate) : slot.startDate;
    const endD = editSlotEndDate ? formatD(editSlotEndDate) : slot.endDate;
    const updatedLabel = editSlotLabel.trim() || `Lịch khởi hành (${startD} → ${endD})`;

    const selectedHdvObjects = hdvList.filter((h) => editSlotGuideIds.includes(h.id));
    const guideNames = selectedHdvObjects.map((h) => h.name).join(', ') || editSlotGuide;
    const primaryGuideId = editSlotGuideIds[0] || null;

    try {
      const numericScheduleId = Number(slot.id.replace(/\D/g, ''));
      if (numericScheduleId && !isNaN(numericScheduleId)) {
        await toursApi.updateSchedule(numericScheduleId, {
          start_date: editSlotStartDate,
          end_date: editSlotEndDate,
          base_price: priceNum,
          combo_price: comboPriceNum,
          medal_price: medalPriceNum,
          max_pax: maxNum,
          car_slots: carSlotsNum,
          car_type: editSlotCarType,
          guide_name: guideNames,
          guide_id: primaryGuideId,
          guide_ids: editSlotGuideIds,
          label: updatedLabel,
          status: editSlotStatus === 'done' ? 'completed' : 'scheduled',
        });
      }
      toast.success(`Đã cập nhật đợt lịch [${updatedLabel}] thành công!`);
      // Sửa lịch làm đợt rời khỏi tháng đang xem cũng tự chuyển sang tháng mới của nó
      const editedStartMonth = editSlotStartDate ? editSlotStartDate.substring(0, 7) : '';
      if (editedStartMonth && monthFilter !== 'tat-ca' && monthFilter !== editedStartMonth) {
        handleMonthChange(editedStartMonth);
      }
      setNewlyCreatedSlotId(String(slot.id));
      setEditingSlot(null);
      await fetchTours();
    } catch (err: any) {
      console.error('Backend update schedule error:', err);
      toast.error(err.response?.data?.message || 'Lỗi khi cập nhật đợt lịch.');
    }
  };

  // 3. Delete Slot
  const handleDeleteSlot = (tourId: number, slotId: string) => {
    confirm({
      title: 'Xóa đợt lịch khởi hành',
      message: 'Bạn có chắc chắn muốn xóa đợt lịch này không? Toàn bộ danh sách khách trong đợt lịch này sẽ bị xóa.',
      confirmText: 'Xác nhận xóa',
      variant: 'danger',
      onConfirm: async () => {
        try {
          const numericScheduleId = Number(slotId.replace(/\D/g, ''));
          if (numericScheduleId && !isNaN(numericScheduleId)) {
            await toursApi.deleteSchedule(numericScheduleId);
          }
          toast.success('Đã xóa đợt lịch khởi hành thành công!');
          await fetchTours();
        } catch (e: any) {
          console.error('Delete schedule API error:', e);
          toast.error(e.response?.data?.message || 'Lỗi khi xóa đợt lịch.');
        }

        setTours((prev) =>
          prev.map((t) => {
            if (t.id === tourId) {
              const remainingSlots = t.slots.filter((s) => s.id !== slotId);
              return { ...t, slots: remainingSlots };
            }
            return t;
          })
        );

        if (activeTour && activeTour.id === tourId) {
          const remainingSlots = activeTour.slots.filter((s) => s.id !== slotId);
          if (remainingSlots.length === 0) {
            setActiveTour(null);
            setActiveSlot(null);
          } else {
            setActiveTour({ ...activeTour, slots: remainingSlots });
          }
        }
      },
    });
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // HANDLERS: CUSTOMER MANAGEMENT
  // ─────────────────────────────────────────────────────────────────────────────

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setFormError('Dung lượng tệp vượt quá 5MB. Vui lòng chọn tệp nhỏ hơn!');
      return;
    }

    try {
      setIsUploading(true);
      setFormError(null);
      const res = await uploadApi.uploadBill(file);
      if (res.success && res.file?.url) {
        setCustDepositBill(res.file.url);
        toast.success(`Đã tải lên tệp: ${res.file.originalName}`);
      }
    } catch (err: any) {
      setFormError(err.message || 'Lỗi khi tải ảnh hóa đơn lên máy chủ.');
      setCustDepositBill(`${file.name} (${(file.size / 1024).toFixed(0)} KB)`);
    } finally {
      setIsUploading(false);
    }
  };

  const calculateBookingTotal = (
    transport: 'Combo (Có xe đưa đón)' | 'Tự di chuyển',
    seatsStr: string,
    hasMedal: boolean,
    medalQtyStr: string,
    slot?: SlotItem,
    tour?: TourWithSlots | null
  ) => {
    const currentSlot = slot || tour?.slots.find((s: SlotItem) => s.id === activeSlot) || tour?.slots[0];
    const basePrice = Number(currentSlot?.base_price || tour?.base_price || tour?.price || 2500000);
    const comboPrice = Number(currentSlot?.combo_price || tour?.combo_price || 0);
    const medalPrice = Number(currentSlot?.medal_price || tour?.medal_price || 0);

    const isCombo = transport === 'Combo (Có xe đưa đón)';
    const packagePrice = (isCombo && comboPrice > 0) ? comboPrice : basePrice;
    const seatsNum = Math.max(1, parseInt(seatsStr, 10) || 1);
    const medalNum = hasMedal ? Math.max(1, parseInt(medalQtyStr, 10) || 1) : 0;

    const packageTotal = packagePrice * seatsNum;
    const medalTotal = medalNum * medalPrice;
    const total = packageTotal + medalTotal;

    return {
      basePrice,
      comboPrice,
      medalPrice,
      packagePrice,
      seatsNum,
      medalNum,
      packageTotal,
      medalTotal,
      total,
    };
  };

  const handleTransportChange = (newTransport: 'Combo (Có xe đưa đón)' | 'Tự di chuyển') => {
    setCustTransport(newTransport);
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const { total } = calculateBookingTotal(newTransport, custSeats, custHasMedal, custMedalQty, currentSlot, activeTour);

    if (custPay === 'Đã đủ') {
      setCustPaidAmount(formatWithDots(total));
    } else if (custPay === 'Đã cọc') {
      setCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
    } else {
      setCustPaidAmount('0');
    }
  };

  const handleSeatsChange = (newSeats: string) => {
    setCustSeats(newSeats);
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const { total } = calculateBookingTotal(custTransport, newSeats, custHasMedal, custMedalQty, currentSlot, activeTour);

    if (custPay === 'Đã đủ') {
      setCustPaidAmount(formatWithDots(total));
    } else if (custPay === 'Đã cọc') {
      setCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
    }
  };

  const handleMedalToggle = (checked: boolean) => {
    setCustHasMedal(checked);
    if (checked && custMedalEngravings.length === 0) {
      setCustMedalEngravings(['']);
    }
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const { total } = calculateBookingTotal(custTransport, custSeats, checked, custMedalQty, currentSlot, activeTour);

    if (custPay === 'Đã đủ') {
      setCustPaidAmount(formatWithDots(total));
    } else if (custPay === 'Đã cọc') {
      setCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
    }
  };

  const handleEditTransportChange = (newTransport: 'Combo (Có xe đưa đón)' | 'Tự di chuyển') => {
    setEditCustTransport(newTransport);
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const { total } = calculateBookingTotal(newTransport, editCustSeats, editCustHasMedal, editCustMedalQty, currentSlot, activeTour);

    if (editCustPay === 'Đã đủ') {
      setEditCustPaidAmount(formatWithDots(total));
    } else if (editCustPay === 'Đã cọc') {
      setEditCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
    } else {
      setEditCustPaidAmount('0');
    }
  };

  const handleEditSeatsChange = (newSeats: string) => {
    setEditCustSeats(newSeats);
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const { total } = calculateBookingTotal(editCustTransport, newSeats, editCustHasMedal, editCustMedalQty, currentSlot, activeTour);

    if (editCustPay === 'Đã đủ') {
      setEditCustPaidAmount(formatWithDots(total));
    } else if (editCustPay === 'Đã cọc') {
      setEditCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
    }
  };

  const handleEditMedalToggle = (checked: boolean) => {
    setEditCustHasMedal(checked);
    if (checked && editCustMedalEngravings.length === 0) {
      setEditCustMedalEngravings(['']);
    }
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const { total } = calculateBookingTotal(editCustTransport, editCustSeats, checked, editCustMedalQty, currentSlot, activeTour);

    if (editCustPay === 'Đã đủ') {
      setEditCustPaidAmount(formatWithDots(total));
    } else if (editCustPay === 'Đã cọc') {
      setEditCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
    }
  };

  const handleMedalQtyChange = (val: string, isEdit = false) => {
    const count = Math.max(1, parseInt(val, 10) || 1);
    if (isEdit) {
      setEditCustMedalQty(val);
      setEditCustMedalEngravings((prev) => {
        const next = [...prev];
        while (next.length < count) next.push('');
        return next.slice(0, count);
      });
      if (editCustHasMedal) {
        const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
        const { total } = calculateBookingTotal(editCustTransport, editCustSeats, true, val, currentSlot, activeTour);
        if (editCustPay === 'Đã đủ') {
          setEditCustPaidAmount(formatWithDots(total));
        } else if (editCustPay === 'Đã cọc') {
          setEditCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
        }
      }
    } else {
      setCustMedalQty(val);
      setCustMedalEngravings((prev) => {
        const next = [...prev];
        while (next.length < count) next.push('');
        return next.slice(0, count);
      });
      if (custHasMedal) {
        const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
        const { total } = calculateBookingTotal(custTransport, custSeats, true, val, currentSlot, activeTour);
        if (custPay === 'Đã đủ') {
          setCustPaidAmount(formatWithDots(total));
        } else if (custPay === 'Đã cọc') {
          setCustPaidAmount(formatWithDots(Math.round(total * 0.5)));
        }
      }
    }
  };

  const handleMedalEngravingChange = (idx: number, text: string, isEdit = false) => {
    if (isEdit) {
      setEditCustMedalEngravings((prev) => {
        const next = [...prev];
        next[idx] = text;
        return next;
      });
    } else {
      setCustMedalEngravings((prev) => {
        const next = [...prev];
        next[idx] = text;
        return next;
      });
    }
  };

  const handleAddCustomer = async () => {
    if (isUploading) {
      toast.error('Đang tải ảnh chứng từ lên máy chủ, vui lòng đợi hoàn tất!');
      return;
    }
    if (!custName.trim()) {
      setFormError('Vui lòng nhập họ và tên khách hàng!');
      return;
    }
    if (!custPhone.trim()) {
      setFormError('Vui lòng nhập số điện thoại liên hệ của khách hàng!');
      return;
    }
    setFormError(null);
    if (!activeTour || !activeSlot) return;

    const currentSlot = activeTour.slots.find((s) => s.id === activeSlot) || activeTour.slots[0];
    const custs = currentSlot?.custs || [];
    const currentPax = getActiveSchedulePax(custs);
    const maxPax = currentSlot?.maxPax || 20;
    const requestedSeats = parseInt(custSeats, 10) || 1;

    const capCheck = validateCapacity({ maxPax, currentPax, seatsToAdd: requestedSeats });
    if (!capCheck.allowed) {
      setFormError(capCheck.message || 'Tour đã đủ số lượng khách, không thể thêm khách mới!');
      toast.error(capCheck.message || 'Tour đã đủ số lượng khách, không thể thêm khách mới!');
      return;
    }

    const {
      seatsNum,
      medalNum,
      total: calculatedTotalPrice,
    } = calculateBookingTotal(custTransport, custSeats, custHasMedal, custMedalQty, currentSlot, activeTour);
    const calculatedUnitPrice = Math.round(calculatedTotalPrice / seatsNum);

    const paidNum = parseDotsToNumber(custPaidAmount);
    const derivedPay: 'Đã đủ' | 'Đã cọc' | 'Chưa TT' =
      paidNum >= calculatedTotalPrice && calculatedTotalPrice > 0
        ? 'Đã đủ'
        : paidNum > 0
        ? 'Đã cọc'
        : 'Chưa TT';

    const finalEngraving = custHasMedal
      ? custMedalEngravings.map(s => s.trim()).filter(Boolean).join('; ')
      : null;

    try {
      const scheduleIdNum = parseInt(activeSlot.replace(/\D/g, ''), 10);
      await bookingsApi.create({
        tour_schedule_id: scheduleIdNum,
        full_name: custName.trim(),
        phone: custPhone.trim(),
        email: custEmail.trim() || null,
        citizen_id: custCitizenId.trim() || null,
        dob: custDob.trim() || null,
        transport: custTransport,
        has_medal: custHasMedal,
        medal_quantity: medalNum,
        medal_engraving: finalEngraving,
        deposit_bill: custBills[0]?.file_path || custDepositBill || null,
        deposit_bills: custBills,
        note: custNote.trim() || null,
        seats: seatsNum,
        pay: derivedPay,
        paid_amount: paidNum,
        unit_price: calculatedUnitPrice,
        total_price: calculatedTotalPrice,
      });

      toast.success('Đã thêm khách hàng và lưu vào cơ sở dữ liệu thành công!');
      setShowAddCust(false);

      // Reset Form
      setCustName('');
      setCustCitizenId('');
      setCustDob('');
      setCustPhone('');
      setCustEmail('');
      setCustTransport('Combo (Có xe đưa đón)');
      setCustHasMedal(false);
      setCustMedalQty('1');
      setCustMedalEngravings(['']);
      setCustDepositBill('');
      setCustBills([]);
      setCustNote('');
      setCustSeats('1');
      setCustPaidAmount('');
      setCustPay('Đã đủ');

      await fetchTours();
    } catch (err: any) {
      console.error('Backend booking save error:', err);
      toast.error(err.response?.data?.message || 'Lỗi khi lưu khách hàng vào cơ sở dữ liệu.');
    }
  };

  const handleOpenEditCust = (c: CustomerRecord) => {
    const cQty = c.medal_quantity || 1;
    const splitEngravings = c.medal_engraving ? c.medal_engraving.split(/;\s*|\n/).map(s => s.trim()) : [''];
    while (splitEngravings.length < cQty) splitEngravings.push('');

    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const bPrice = Number(currentSlot?.base_price || activeTour?.base_price || activeTour?.price || 2500000);
    const cPrice = Number(currentSlot?.combo_price || activeTour?.combo_price || 0);
    const mPrice = Number(currentSlot?.medal_price || activeTour?.medal_price || 0);
    const isC = c.transport === 'Combo (Có xe đưa đón)';
    const pPrice = (isC && cPrice > 0) ? cPrice : bPrice;
    const totalCalc = (pPrice * (c.seats || 1)) + (c.has_medal ? (cQty * mPrice) : 0);

    const initialPaid = c.paid_amount !== undefined && c.paid_amount !== null
      ? c.paid_amount
      : (c.pay === 'Đã đủ' ? totalCalc : (c.pay === 'Chưa TT' ? 0 : Math.round(totalCalc * 0.5)));

    setEditingCust(c);
    setEditCustName(c.name);
    setEditCustCitizenId(c.citizen_id?.includes('*') ? '' : c.citizen_id);
    setEditCustDob(c.dob || '');
    setEditCustPhone(c.phone);
    setEditCustEmail(c.email || '');
    setEditCustTransport(c.transport);
    setEditCustHasMedal(c.has_medal);
    setEditCustMedalQty(cQty.toString());
    setEditCustMedalEngravings(splitEngravings);
    setEditCustDepositBill(c.deposit_bill || '');
    setEditCustBills((c.bills && c.bills.length > 0) ? c.bills : (c.deposit_bill ? [{ file_path: c.deposit_bill }] : []));
    setEditCustNote(c.note || '');
    setEditCustSeats(c.seats.toString());
    setEditCustPaidAmount(formatWithDots(initialPaid));
    setEditCustPay(
      c.pay === 'Đã đủ' || c.pay === 'Đã cọc' || c.pay === 'Chưa TT'
        ? c.pay
        : (initialPaid > 0 ? 'Đã cọc' : 'Chưa TT')
    );
    setEditFormError(null);
  };

  const handleEditFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setEditFormError('Dung lượng tệp vượt quá 5MB. Vui lòng chọn tệp nhỏ hơn!');
      return;
    }

    try {
      setIsEditUploading(true);
      setEditFormError(null);
      const res = await uploadApi.uploadBill(file);
      if (res.success && res.file?.url) {
        setEditCustDepositBill(res.file.url);
        toast.success(`Đã tải lên tệp: ${res.file.originalName}`);
      }
    } catch (err: any) {
      setEditFormError(err.message || 'Lỗi khi tải ảnh hóa đơn lên máy chủ.');
      setEditCustDepositBill(`${file.name} (${(file.size / 1024).toFixed(0)} KB)`);
    } finally {
      setIsEditUploading(false);
    }
  };

  const handleSaveEditCust = async () => {
    if (!editingCust) return;
    if (isEditUploading) {
      toast.error('Đang tải ảnh chứng từ lên máy chủ, vui lòng đợi hoàn tất!');
      return;
    }
    if (!editCustName.trim()) {
      setEditFormError('Vui lòng nhập họ và tên khách hàng!');
      return;
    }
    if (!editCustPhone.trim()) {
      setEditFormError('Vui lòng nhập số điện thoại liên hệ của khách hàng!');
      return;
    }
    setEditFormError(null);
    if (!activeTour) return;

    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const maxPax = currentSlot?.maxPax || 20;
    const custs = currentSlot?.custs || [];
    const currentPaxTotal = getActiveSchedulePax(custs);
    const oldSeats = Number(editingCust.seats) || 1;
    const requestedSeats = parseInt(editCustSeats, 10) || 1;

    const editCheck = validateEditCapacity({
      maxPax,
      currentPaxTotal,
      oldSeats,
      newSeats: requestedSeats,
    });
    if (!editCheck.allowed) {
      setEditFormError(editCheck.message || 'Tour đã đủ số lượng khách, không thể thêm khách mới!');
      toast.error(editCheck.message || 'Tour đã đủ số lượng khách, không thể thêm khách mới!');
      return;
    }

    const {
      seatsNum,
      medalNum,
      total: calculatedTotalPrice,
    } = calculateBookingTotal(editCustTransport, editCustSeats, editCustHasMedal, editCustMedalQty, currentSlot, activeTour);
    const calculatedUnitPrice = Math.round(calculatedTotalPrice / seatsNum);

    const editPaidNum = parseDotsToNumber(editCustPaidAmount);
    const editDerivedPay: 'Đã đủ' | 'Đã cọc' | 'Chưa TT' =
      editPaidNum >= calculatedTotalPrice && calculatedTotalPrice > 0
        ? 'Đã đủ'
        : editPaidNum > 0
        ? 'Đã cọc'
        : 'Chưa TT';

    const editFinalEngraving = editCustHasMedal
      ? editCustMedalEngravings.map(s => s.trim()).filter(Boolean).join('; ')
      : null;

    try {
      await bookingsApi.update(editingCust.booking_id || editingCust.cid, {
        full_name: editCustName.trim(),
        phone: editCustPhone.trim(),
        email: editCustEmail.trim() || null,
        citizen_id: editCustCitizenId.trim() || null,
        dob: editCustDob.trim() || null,
        transport: editCustTransport,
        has_medal: editCustHasMedal,
        medal_quantity: medalNum,
        medal_engraving: editFinalEngraving,
        deposit_bill: editCustBills[0]?.file_path || editCustDepositBill || null,
        deposit_bills: editCustBills,
        note: editCustNote.trim() || null,
        seats: seatsNum,
        pay: editDerivedPay,
        paid_amount: editPaidNum,
        unit_price: calculatedUnitPrice,
        total_price: calculatedTotalPrice,
      });

      toast.success('Đã cập nhật thông tin khách hàng thành công!');
      setEditingCust(null);
      await fetchTours();
    } catch (err: any) {
      setEditFormError(err.response?.data?.message || 'Lỗi khi cập nhật khách hàng.');
      toast.error(err.response?.data?.message || 'Lỗi khi cập nhật khách hàng.');
    }
  };

  const handleForfeitCust = (c: CustomerRecord) => {
    const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
    const payInfo = calculateBookingPayment(c, {
      base_price: currentSlot?.base_price,
      combo_price: currentSlot?.combo_price,
      medal_price: currentSlot?.medal_price,
    });
    confirm({
      title: 'Xác nhận khách Bỏ cọc',
      message: `Chuyển "${c.name}" (${c.seats} chỗ) sang trạng thái Bỏ cọc? Hệ thống sẽ giữ lại ${formatVNĐ(payInfo.paid)} đã thu để tính hoa hồng, xóa phần còn thiếu (${formatVNĐ(payInfo.remaining)}) và giải phóng ${c.seats} chỗ trống cho tour.`,
      confirmText: 'Xác nhận Bỏ cọc',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await bookingsApi.forfeit(c.booking_id || c.cid);
          toast.success(`Đã chuyển "${c.name}" sang trạng thái Bỏ cọc và giải phóng ${c.seats} chỗ!`);
          await fetchTours();
        } catch (err: any) {
          toast.error(err.response?.data?.message || 'Lỗi khi chuyển trạng thái Bỏ cọc.');
        }
      },
    });
  };

  const handleRestoreCust = (c: CustomerRecord) => {
    confirm({
      title: 'Hoàn tác trạng thái Bỏ cọc',
      message: `Khôi phục "${c.name}" (${c.seats} chỗ) trở lại danh sách tham gia tour? Hệ thống sẽ kiểm tra sức chứa trước khi đặt lại ${c.seats} chỗ cho khách.`,
      confirmText: 'Xác nhận hoàn tác',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await bookingsApi.restore(c.booking_id || c.cid);
          toast.success(`Đã hoàn tác "${c.name}" về trạng thái bình thường!`);
          await fetchTours();
        } catch (err: any) {
          toast.error(err.response?.data?.message || 'Không thể hoàn tác khách hàng (tour có thể đã đủ chỗ).');
        }
      },
    });
  };

  const handleDeleteCust = (c: CustomerRecord) => {
    confirm({
      title: 'Xóa vĩnh viễn khách hàng',
      message: `CẢNH BÁO: Thao tác Xóa chỉ dùng khi nhập nhầm. Việc xóa "${c.name}" sẽ XÓA VĨNH VIỄN khách hàng và LÀM MẤT toàn bộ số tiền đã thu khỏi doanh thu & hoa hồng! Nếu khách bỏ cọc, hãy chọn nút "Bỏ cọc" để giữ lại hoa hồng.`,
      confirmText: 'Xác nhận xóa vĩnh viễn',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await bookingsApi.delete(c.booking_id || c.cid);
          toast.success('Đã xóa khách hàng khỏi danh sách đoàn!');
          await fetchTours();
        } catch (err: any) {
          console.error('Backend booking delete error:', err);
          toast.error(err.response?.data?.message || 'Lỗi khi xóa khách hàng.');
        }
      },
    });
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // RENDER MAIN CONTENT (3 TIERS)
  // ═════════════════════════════════════════════════════════════════════════════
  const filteredSlots = activeTour ? filterSchedulesByMonth(activeTour.slots, monthFilter) : [];

  return (
    <div className="space-y-6">
      {/* ─────────────────────────────────────────────────────────────────────────
          TIER 3: CUSTOMER MANAGEMENT FOR SELECTED SCHEDULE
      ───────────────────────────────────────────────────────────────────────── */}
      {activeTour && activeSlot && (() => {
        const currentSlot = activeTour.slots.find((s) => s.id === activeSlot) || activeTour.slots[0];
        const custs = currentSlot.custs || [];
        const totalSeats = getActiveSchedulePax(custs);
        const bookedCarPax = getActiveScheduleCarPax(custs);
        const isCompleted = currentSlot.status === 'done';

        const basePrice = Number(currentSlot.base_price || currentSlot.price || activeTour.base_price || activeTour.price || 0);
        const comboPrice = Number(currentSlot.combo_price || activeTour.combo_price || 0);
        const medalPrice = Number(currentSlot.medal_price || activeTour.medal_price || 0);

        const slotRevSummary = calculateScheduleRevenue(custs, {
          base_price: basePrice,
          combo_price: comboPrice,
          medal_price: medalPrice,
        });
        const slotPaidRevenue = slotRevSummary.paidRevenue;
        const slotRemainingRevenue = slotRevSummary.remainingRevenue;

        return (
          <div className="space-y-6 animate-fadeIn">
            {/* Header & Back Button */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
              <div className="flex items-center gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleBackToSlots}
                  icon={<ArrowLeft className="w-4 h-4" />}
                >
                  Quay lại đợt lịch
                </Button>
                <div>
                  <h1 className="text-xl font-bold text-[#17201A] tracking-tight">
                    {activeTour.name} — {currentSlot.label}
                  </h1>
                  <p className="text-xs text-[#66736A] mt-0.5">
                    Khởi hành: <strong>{currentSlot.startDate} → {currentSlot.endDate}</strong> · HDV: <strong>{currentSlot.guide || 'Chưa phân công'}</strong> · Trạng thái:{' '}
                    <span className={isCompleted ? 'text-[#66736A] font-semibold' : 'text-[#166534] font-semibold'}>
                      {isCompleted ? 'Đã hoàn thành' : 'Đang mở bán'}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleOpenEditSlot(activeTour.id, currentSlot)}
                  icon={<Edit className="w-4 h-4" />}
                >
                  Sửa lịch này
                </Button>
                <Badge variant={isCompleted ? 'gray' : 'green'} size="md">
                  {isCompleted ? 'Tour Đã Hoàn Thành' : 'Đang Mở Bán'}
                </Badge>
              </div>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <MetricCard
                label="Tổng khách đã đặt"
                value={`${totalSeats}/${currentSlot.maxPax} chỗ`}
                variant="green"
              />
              <MetricCard
                label="Slot ô tô đã đặt"
                value={`${bookedCarPax}/${currentSlot.car_slots || 16} chỗ`}
                variant={bookedCarPax >= (currentSlot.car_slots || 16) ? 'amber' : 'green'}
              />
              <MetricCard
                label="Doanh thu tạm tính"
                value={formatVNĐ(slotPaidRevenue)}
                subtext={`Còn phải thu: ${formatVNĐ(slotRemainingRevenue)}`}
                variant="default"
              />
            </div>

            {/* Customer Table */}
            <Card
              title={`Danh sách khách hàng trong đoàn (${totalSeats} chỗ)`}
              action={
                <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                  {custs.length > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1 sm:flex-initial"
                      onClick={() =>
                        exportCustomerList(custs, `${activeTour.name}_${currentSlot.label}`, {
                          isAdminOrOps,
                          slotContext: {
                            base_price: currentSlot.base_price,
                            combo_price: currentSlot.combo_price,
                            medal_price: currentSlot.medal_price,
                          },
                        })
                      }
                      icon={<Download className="w-4 h-4" />}
                    >
                      Xuất Excel danh sách đoàn
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    className="flex-1 sm:flex-initial"
                    onClick={() => {
                      const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
                      const custs = currentSlot?.custs || [];
                      const activeSeats = getActiveSchedulePax(custs);
                      const maxPax = currentSlot?.maxPax || 20;
                      if (activeSeats >= maxPax) {
                        toast.error('Tour đã đủ số lượng khách, không thể thêm khách mới!');
                        return;
                      }
                      setFormError(null);
                      const bPrice = Number(currentSlot?.base_price || activeTour?.base_price || activeTour?.price || 2500000);
                      const cPrice = Number(currentSlot?.combo_price || activeTour?.combo_price || 0);
                      const initialTransport: 'Combo (Có xe đưa đón)' | 'Tự di chuyển' = cPrice > 0 ? 'Combo (Có xe đưa đón)' : 'Tự di chuyển';
                      const initPrice = (initialTransport === 'Combo (Có xe đưa đón)' && cPrice > 0) ? cPrice : bPrice;
                      setCustName('');
                      setCustCitizenId('');
                      setCustDob('');
                      setCustPhone('');
                      setCustEmail('');
                      setCustTransport(initialTransport);
                      setCustHasMedal(false);
                      setCustMedalQty('1');
                      setCustMedalEngravings(['']);
                      setCustDepositBill('');
                      setCustNote('');
                      setCustSeats('1');
                      setCustPaidAmount(formatWithDots(initPrice));
                      setCustPay('Đã đủ');
                      setShowAddCust(true);
                    }}
                    icon={<Plus className="w-4 h-4" />}
                  >
                    + Thêm khách mới
                  </Button>
                </div>
              }
            >
              {custs.length === 0 ? (
                <div className="text-center py-10 text-[#66736A] bg-[#F7FAF7] rounded-md border border-dashed border-[#E2E8E3]">
                  <Users className="w-8 h-8 text-[#66736A]/50 mx-auto mb-2" />
                  <p className="text-xs font-medium">Chưa có khách nào trong đoàn này.</p>
                  <p className="text-[11px] text-[#66736A] mt-0.5">Bấm "+ Thêm khách mới" để ghi nhận đơn đặt chỗ.</p>
                </div>
              ) : (
                <div className="rounded-md border border-[#E2E8E3] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse min-w-[960px]">
                      <thead>
                        <tr className="bg-[#ECFDF5] border-b border-[#E2E8E3] text-[#166534]">
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap w-12 text-center">STT</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[140px]">Tên khách hàng</th>
                          {isAdminOrOps ? (
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[130px]">Sale chốt khách</th>
                          ) : (
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[130px]">Số CCCD (PII)</th>
                          )}
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[95px]">Ngày sinh</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[150px]">Điện thoại / Email</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[120px]">Phương tiện</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[130px]">Huy Chương (Medal)</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[90px]">Bill cọc</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[90px]">Ghi chú</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[80px]">Số chỗ</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[100px]">Thanh toán</th>
                          <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[80px] text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8E3] bg-white">
                        {custs.map((c, idx) => {
                          const paymentInfo = calculateBookingPayment(c, {
                            base_price: currentSlot.base_price,
                            combo_price: currentSlot.combo_price,
                            medal_price: currentSlot.medal_price,
                          });

                          return (
                            <tr key={c.cid} className={`${paymentInfo.isForfeited ? 'bg-[#FFFBEB]/60 hover:bg-[#FEF3C7]/40' : 'hover:bg-[#F7FAF7]'} transition-colors`}>
                              <td className="py-2.5 px-3 text-center text-[#66736A] font-medium">{idx + 1}</td>
                              <td className="py-2.5 px-3 font-semibold text-[#17201A] whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span>{c.name}</span>
                                  {paymentInfo.isForfeited && (
                                    <Badge variant="warning" size="xs">Bỏ cọc</Badge>
                                  )}
                                </div>
                              </td>
                              {isAdminOrOps ? (
                                <td className="py-2.5 px-3 whitespace-nowrap font-medium text-[#17201A]">
                                  {c.creator_name ? c.creator_name : '—'}
                                </td>
                              ) : (
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <PIIMaskedField
                                    targetType="customer"
                                    customerId={c.customer_id || c.cid}
                                    maskedValue={c.citizen_id}
                                  />
                                </td>
                              )}
                              <td className="py-2.5 px-3 text-[#66736A] tabular-nums whitespace-nowrap">{c.dob || '14/03/1990'}</td>
                              <td className="py-2.5 px-3 text-[#66736A] whitespace-nowrap">
                                <div className="tabular-nums font-medium text-[#17201A]">{c.phone}</div>
                                {c.email && <div className="text-[11px] text-[#66736A]">{c.email}</div>}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <Badge variant={c.transport === 'Tự di chuyển' ? 'warning' : 'info'} size="xs">
                                  {c.transport === 'Tự di chuyển' ? 'Tự túc' : 'Combo xe'}
                                </Badge>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {c.has_medal && c.medal_engraving ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 bg-[#FEF3C7] text-[#92400E] rounded-sm font-medium border border-[#F5A524]/30">
                                    {c.medal_engraving}
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[#66736A]">Không</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {(() => {
                                  const billItems = (c.bills && c.bills.length > 0)
                                    ? c.bills
                                    : (c.deposit_bills && c.deposit_bills.length > 0)
                                    ? c.deposit_bills.map((p) => ({ file_path: p }))
                                    : (c.deposit_bill ? [{ file_path: c.deposit_bill }] : []);
                                  const count = billItems.length;

                                  if (count >= 2) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => setViewingBillModal({ bills: billItems, name: c.name })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#166534] bg-[#DCFCE7] hover:bg-[#BBF7D0] rounded-md transition-colors cursor-pointer border border-[#86EFAC]"
                                        title="Bấm để xem danh sách bill cọc"
                                      >
                                        <Receipt className="w-3.5 h-3.5" />
                                        <span>Xem Bill ({count})</span>
                                      </button>
                                    );
                                  }
                                  if (count === 1) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => setViewingBillModal({ bills: billItems, name: c.name })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#166534] bg-[#DCFCE7] hover:bg-[#BBF7D0] rounded-md transition-colors cursor-pointer border border-[#86EFAC]"
                                        title="Bấm để xem bill cọc"
                                      >
                                        <Receipt className="w-3.5 h-3.5" />
                                        <span>Xem Bill</span>
                                      </button>
                                    );
                                  }
                                  return (
                                    <span className="text-xs text-[#9CA3AF] font-normal select-none">Không</span>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {c.note && c.note.trim() ? (
                                  <button
                                    type="button"
                                    onClick={() => setViewingNote({ name: c.name, note: c.note! })}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0E4336] bg-[#E8F2EE] hover:bg-[#D5E8E0] rounded-md transition-colors cursor-pointer border border-[#C5DDD2]"
                                    title="Bấm để xem ghi chú"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    <span>Có</span>
                                  </button>
                                ) : (
                                  <span className="text-xs text-[#9CA3AF] font-normal select-none">Không</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-[#17201A] tabular-nums whitespace-nowrap">
                                {paymentInfo.isForfeited ? (
                                  <div>
                                    <span className="text-[#9CA3AF] line-through font-normal">{c.seats} chỗ</span>
                                    <div className="text-[10px] text-[#B45309] font-medium">Đã trả chỗ</div>
                                  </div>
                                ) : (
                                  `${c.seats} chỗ`
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {paymentInfo.isCancelled ? (
                                  <Badge variant="gray" size="xs">Đã hủy</Badge>
                                ) : paymentInfo.isForfeited ? (
                                  <div className="flex flex-col gap-0.5">
                                    <Badge variant="warning" size="xs">Bỏ cọc</Badge>
                                    <span className="text-[10.5px] text-[#66736A] tabular-nums">
                                      Đã thu: {formatVNĐ(paymentInfo.paid)}
                                    </span>
                                  </div>
                                ) : paymentInfo.isFullyPaid ? (
                                  <span className="font-bold text-[#166534] tabular-nums text-xs">0 VNĐ</span>
                                ) : (
                                  <span className="font-semibold text-[#D97706] tabular-nums text-xs whitespace-nowrap">
                                    {paymentInfo.tableLabel}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1.5">
                                  {paymentInfo.isForfeited ? (
                                    <Button
                                      size="xs"
                                      variant="secondary"
                                      onClick={() => handleRestoreCust(c)}
                                      icon={<RotateCcw className="w-3 h-3" />}
                                    >
                                      Hoàn tác
                                    </Button>
                                  ) : (
                                    <>
                                      {!paymentInfo.isCancelled && (
                                        <Button size="xs" variant="secondary" onClick={() => handleOpenEditCust(c)} icon={<Edit className="w-3 h-3" />}>
                                          Sửa
                                        </Button>
                                      )}
                                      {!paymentInfo.isCancelled && (
                                        <Button
                                          size="xs"
                                          variant="secondary"
                                          onClick={() => handleForfeitCust(c)}
                                          icon={<Ban className="w-3 h-3 text-[#D97706]" />}
                                          className="text-[#B45309] border-[#FCD34D] bg-[#FFFBEB] hover:bg-[#FEF3C7]"
                                        >
                                          Bỏ cọc
                                        </Button>
                                      )}
                                    </>
                                  )}
                                  <Button size="xs" variant="danger" onClick={() => handleDeleteCust(c)} icon={<Trash2 className="w-3 h-3" />}>
                                    Xóa
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>
          </div>
        );
      })()}

      {/* ─────────────────────────────────────────────────────────────────────────
          TIER 2: SCHEDULES LIST FOR SELECTED TOUR (GIAO DIỆN CHUẨN ẢNH 1)
      ───────────────────────────────────────────────────────────────────────── */}
      {activeTour && !activeSlot && (
        <div className="space-y-6 animate-fadeIn">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
            <div>
              <button
                type="button"
                onClick={handleBackToCatalog}
                className="inline-flex items-center gap-1.5 text-xs text-[#66736A] hover:text-[#17201A] font-medium mb-2 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Quay lại danh sách Tour</span>
              </button>
              <h1 className="text-2xl font-bold text-[#17201A] tracking-tight flex items-center gap-2">
                <span>{activeTour.icon}</span>
                <span>{activeTour.name}</span>
              </h1>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => handleOpenEditTour(activeTour)}
                icon={<Edit className="w-4 h-4" />}
              >
                Sửa tour
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => handleDeleteTour(activeTour.id)}
                icon={<Trash2 className="w-4 h-4" />}
              >
                Xóa tour
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => handleOpenAddSlot(activeTour)}
                icon={<Plus className="w-4 h-4" />}
              >
                + Thêm đợt lịch mới
              </Button>
            </div>
          </div>

          {/* Schedule Month Navigator */}
          <ScheduleMonthNavigator
            currentYm={monthFilter}
            onChangeMonth={handleMonthChange}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            onResetToday={handleResetToday}
            onToggleAll={handleToggleAll}
          />

          {/* Schedule Cards List */}
          <div className="space-y-4">
            {filteredSlots.length === 0 ? (
              <ScheduleEmptyFilterState />
            ) : (
              filteredSlots.map((slot) => {
                const seats = slot.custs.reduce((sum, c) => sum + c.seats, 0);
                const isHighlighted = (!!selectedDate && doesSlotContainDate(slot, selectedDate)) || String(slot.id) === newlyCreatedSlotId;

                return (
                  <div
                    key={slot.id}
                    data-slot-id={slot.id}
                    data-highlighted-slot={isHighlighted ? "true" : undefined}
                    className={`rounded-xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
                      isHighlighted
                        ? 'ring-2 ring-[#166534] bg-[#F0FDF4]/70 border border-[#166534]'
                        : 'bg-white border border-[#E2E8E3] hover:border-[#166534]/50 hover:shadow-sm'
                    }`}
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-base font-semibold text-[#17201A]">
                          {slot.label}
                        </h3>
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#166534] font-medium border border-[#22C55E]/30">
                          {slot.status === 'done' ? 'Đã hoàn thành' : 'Đang mở bán'}
                        </span>
                      </div>
                      <p className="text-xs text-[#66736A]">
                        Khởi hành: <strong>{slot.startDate} → {slot.endDate}</strong>
                      </p>
                      <div className="flex items-center gap-4 flex-wrap text-xs text-[#66736A] pt-1">
                        <span>Tổng khách: <strong className="text-[#166534] font-semibold">{seats}/{slot.maxPax} chỗ</strong></span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-[#2563eb]">
                          <span>🚌 Slot ô tô:</span>
                          <strong className={(slot.booked_car_pax || 0) >= (slot.car_slots || 16) ? 'text-[#dc2626]' : 'text-[#2563eb]'}>
                            {slot.booked_car_pax || 0}/{slot.car_slots || 16} chỗ
                          </strong>
                          <span>({slot.car_type || '16 chỗ'})</span>
                        </span>
                        <span>·</span>
                        <span>HDV: <strong>{slot.guide || 'Chưa phân công'}</strong></span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleOpenEditSlot(activeTour.id, slot)}
                        className="px-3 py-2 text-xs font-medium text-[#374151] bg-white border border-[#E2E8E3] rounded-md hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                      >
                        Sửa lịch
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSlot(activeTour.id, slot.id)}
                        className="px-3 py-2 text-xs font-medium text-[#DC2626] bg-[#FEE2E2] border border-[#FCA5A5]/50 rounded-md hover:bg-[#FCA5A5]/30 transition-colors cursor-pointer"
                      >
                        Xóa lịch
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectSlot(slot.id)}
                        className="px-4 py-2 bg-[#166534] text-white text-xs font-semibold rounded-md hover:bg-[#14532D] transition-colors shadow-xs cursor-pointer"
                      >
                        Xem danh sách khách
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────
          TIER 1: TOURS CATALOG (DANH MỤC TOUR TỔNG QUAN)
      ───────────────────────────────────────────────────────────────────────── */}
      {!activeTour && (
        <div className="space-y-6 animate-fadeIn">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
            <div>
              <h1 className="text-2xl font-bold text-[#17201A] tracking-tight">
                Quản trị Tuyến Tour
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                className="flex-1 sm:flex-initial"
                onClick={() => exportToursList(filteredTours, { isOperations: (user?.role || '').toLowerCase() === 'operations' })}
                icon={<Download className="w-4 h-4" />}
              >
                Xuất Excel
              </Button>
              <Button
                variant="primary"
                size="md"
                className="flex-1 sm:flex-initial"
                onClick={() => {
                  setNewTourName('');
                  setNewTourLoc('');
                  setShowAddTour(true);
                }}
                icon={<Plus className="w-4 h-4" />}
              >
                + Tạo tour mới
              </Button>
            </div>
          </div>

          {/* Schedule Month Navigator Bar for Tour List */}
          <ScheduleMonthNavigator
            currentYm={monthFilter}
            onChangeMonth={handleMonthChange}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            onResetToday={handleResetToday}
            onToggleAll={handleToggleAll}
          />

          {/* Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-lg border border-[#E2E8E3] shadow-xs">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="w-4 h-4 text-[#66736A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Tìm theo mã (T001), tên tour, địa điểm, HDV..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F7FAF7] border border-[#E2E8E3] rounded-md text-[#17201A] placeholder:text-[#66736A]/70 focus:outline-none focus:border-[#166534] focus:bg-white transition-all"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Status Filter Pills */}
              <div className="flex items-center gap-1 bg-[#F7FAF7] p-1 rounded-md border border-[#E2E8E3]">
                {[
                  { id: '', label: 'Tất cả' },
                  { id: 'upcoming', label: 'Đang mở bán' },
                  { id: 'done', label: 'Đã hoàn thành' },
                ].map((st) => (
                  <button
                    key={st.id}
                    onClick={() => setFilterStatus(st.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-all cursor-pointer ${
                      filterStatus === st.id
                        ? 'bg-white text-[#166534] shadow-xs font-semibold'
                        : 'text-[#66736A] hover:text-[#17201A]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {/* View Mode Toggle */}
              <div className="flex items-center gap-1 bg-[#F7FAF7] p-1 rounded-md border border-[#E2E8E3]">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-sm transition-all cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-white text-[#166534] shadow-xs'
                      : 'text-[#66736A] hover:text-[#17201A]'
                  }`}
                  title="Chế độ lưới"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-sm transition-all cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-white text-[#166534] shadow-xs'
                      : 'text-[#66736A] hover:text-[#17201A]'
                  }`}
                  title="Chế độ danh sách bảng"
                >
                  <ListFilter className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Tours Grid View or Empty State */}
          {monthFilteredTours.length === 0 ? (
            <TourEmptyMonthState onShowAll={handleToggleAll} />
          ) : filteredTours.length === 0 ? (
            <div className="py-8 text-center text-sm font-medium text-[#66736A] bg-white border border-[#E2E8E3] rounded-xl shadow-xs">
              Không tìm thấy tour phù hợp
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredTours.map((t) => {
                const { countLabel } = getTourScheduleInfo(t, monthFilter);
                const isNewTourHighlighted = t.id === newlyCreatedTourId;

                return (
                  <div
                    key={t.id}
                    data-tour-id={t.id}
                    data-highlighted-tour={isNewTourHighlighted ? "true" : undefined}
                    className={`rounded-lg transition-all duration-300 ${
                      isNewTourHighlighted ? 'ring-2 ring-[#166534] bg-[#F0FDF4] shadow-md' : ''
                    }`}
                  >
                    <TourCard
                      id={t.id}
                      code={(t as any).code}
                      title={t.name}
                      location={t.loc}
                      category={t.type}
                      startDate={t.date}
                      bookedPax={t.totalPax}
                      maxPax={t.maxPax}
                      price={t.price}
                      image={t.image}
                      hdvNames={t.hdvs}
                      scheduleCountLabel={countLabel}
                      status={t.status === 'done' ? 'completed' : 'open'}
                      statusLabel={t.status === 'done' ? 'Đã hoàn thành' : countLabel}
                      onManage={() => handleSelectTour(t)}
                      onView={() => handleSelectTour(t)}
                      onEdit={user?.role === 'founder' ? () => handleOpenEditTour(t) : undefined}
                      onDelete={user?.role === 'founder' ? () => handleDeleteTour(t.id) : undefined}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            /* Tours Table View */
            <div className="bg-white rounded-lg border border-[#E2E8E3] shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#ECFDF5] border-b border-[#E2E8E3] text-[#166534]">
                      <th className="py-3 px-4 font-semibold">Tên Tuyến Tour</th>
                      <th className="py-3 px-4 font-semibold">Địa Điểm</th>
                      <th className="py-3 px-4 font-semibold">Số Đợt Lịch</th>
                      <th className="py-3 px-4 font-semibold">HDV Phụ Trách</th>
                      <th className="py-3 px-4 font-semibold">Tổng Chỗ Đặt</th>
                      <th className="py-3 px-4 font-semibold">Trạng Thái</th>
                      <th className="py-3 px-4 font-semibold text-right">Thao Tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E3]">
                    {filteredTours.map((t) => {
                      const bookedPercent = Math.min(100, Math.round((t.totalPax / (t.maxPax || 20)) * 100));
                      const { countLabel } = getTourScheduleInfo(t, monthFilter);
                      return (
                        <tr key={t.id} className="hover:bg-[#F7FAF7] transition-colors">
                          <td className="py-3 px-4 font-semibold text-[#17201A]">
                            <div className="flex items-center gap-2">
                              <span className="text-base">{t.icon}</span>
                              <span className="cursor-pointer hover:text-[#166534]" onClick={() => setActiveTour(t)}>
                                {t.name}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[#66736A]">{t.loc}</td>
                          <td className="py-3 px-4">
                            <Badge variant="green" size="xs">
                              {countLabel}
                            </Badge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1">
                              {t.hdvs.map((h, i) => (
                                <Badge key={i} variant="success" size="xs">
                                  {h}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="py-3 px-4 tabular-nums">
                            <div className="font-semibold text-[#17201A]">{t.totalPax} chỗ</div>
                            <div className="w-16 h-1 bg-[#ECFDF5] rounded-full overflow-hidden mt-1">
                              <div className="h-full bg-[#166534]" style={{ width: `${bookedPercent}%` }} />
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant={t.status === 'done' ? 'gray' : 'success'} dot size="xs">
                              {t.status === 'done' ? 'Đã hoàn thành' : 'Đang mở bán'}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button size="xs" variant="primary" onClick={() => handleSelectTour(t)}>
                                Quản lý khách
                              </Button>
                              <Button size="xs" variant="secondary" onClick={() => handleOpenEditTour(t)}>
                                Sửa
                              </Button>
                              <Button size="xs" variant="danger" onClick={() => handleDeleteTour(t.id)}>
                                Xóa
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────
          SHARED ROOT MODALS (RENDERED ON ALL TIERS)
      ───────────────────────────────────────────────────────────────────────── */}

      {/* 1. CREATE TOUR MODAL */}
      <Modal
        isOpen={showAddTour}
        onClose={() => setShowAddTour(false)}
        title="Tạo Tuyến Tour Mới"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3.5">
          <Input
            label="Tên Tour *"
            placeholder="Ví dụ: Tour Trekking Chinh Phục Hàm Lợn"
            value={newTourName}
            onChange={(e) => setNewTourName(e.target.value)}
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Loại Tour"
              value={newTourType}
              onChange={(e) => setNewTourType(e.target.value)}
            >
              <option value="Trekking">Trekking Leo núi</option>
              <option value="Khám phá">Khám phá Trải nghiệm</option>
              <option value="Team building">Team building Doanh nghiệp</option>
              <option value="Nghỉ dưỡng">Nghỉ dưỡng Thư giãn</option>
              <option value="Xe máy">Phượt Xe Máy</option>
            </Select>

            <Input
              label="Địa Điểm *"
              placeholder="Ví dụ: Sóc Sơn, Hà Nội"
              value={newTourLoc}
              onChange={(e) => setNewTourLoc(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MoneyInput
              label="Giá gốc (VNĐ/khách) *"
              placeholder="VD: 2500000"
              value={newTourPrice}
              onChange={(_, num) => setNewTourPrice(String(num))}
            />
            <MoneyInput
              label="Giá combo (VNĐ/khách)"
              placeholder="VD: 2800000"
              value={newTourComboPrice}
              onChange={(_, num) => setNewTourComboPrice(String(num))}
            />
            <MoneyInput
              label="Giá huy chương (VNĐ)"
              placeholder="VD: 50000"
              value={newTourMedalPrice}
              onChange={(_, num) => setNewTourMedalPrice(String(num))}
            />
          </div>

          <div>
            <Input
              label="Số Chỗ Tối Đa (Max Pax) *"
              type="number"
              value={newTourMax}
              onChange={(e) => setNewTourMax(e.target.value)}
            />
          </div>

          {/* Cover Image Picker */}
          <div className="p-3.5 bg-[#F7FAF7] border border-[#E2E8E3] rounded-lg space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#17201A] flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-[#166534]" />
                <span>Ảnh bìa Tuyến Tour *</span>
              </label>
              <span className="text-[11px] text-[#166534] font-medium flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                8 mẫu ảnh có sẵn
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2 pt-1">
              {DESTINATION_PRESETS.map((preset) => {
                const isSelected = newTourImage === preset.image;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setNewTourImage(preset.image)}
                    className={`relative aspect-[4/3] rounded-md overflow-hidden border-2 transition-all cursor-pointer group ${
                      isSelected
                        ? 'border-[#166534] ring-2 ring-[#22C55E]/40 scale-[1.02]'
                        : 'border-[#E2E8E3] hover:border-[#166534]/50 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <img src={preset.image} alt={preset.name} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/35 group-hover:bg-black/10 transition-colors" />
                    <span className="absolute bottom-1 left-1 right-1 text-[10px] font-semibold text-white truncate text-center leading-tight">
                      {preset.name}
                    </span>
                    {isSelected && (
                      <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#166534] text-white flex items-center justify-center shadow-xs">
                        <Check className="w-2.5 h-2.5" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E2E8E3]">
            <Button variant="secondary" size="sm" onClick={() => setShowAddTour(false)}>
              Hủy
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateTour} icon={<Plus className="w-4 h-4" />}>
              Tạo Tuyến Tour
            </Button>
          </div>
        </div>
      </Modal>

      {/* 2. ADD SCHEDULE SLOT MODAL */}
      {activeTour && (
        <Modal
          isOpen={showAddSlot}
          onClose={() => setShowAddSlot(false)}
          title={`Thêm Đợt Lịch Mới: ${activeTour.name}`}
          maxWidth="max-w-lg"
        >
          <div className="space-y-3.5">
            <Input
              label="Tên / Nhãn đợt lịch"
              placeholder={`Ví dụ: Lịch đợt ${calculateNextSlotNum(activeTour.slots)} - Cuối tuần`}
              value={newSlotLabel}
              onChange={(e) => setNewSlotLabel(e.target.value)}
            />

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Ngày Khởi Hành *"
                type="date"
                value={newSlotStartDate}
                onChange={(e) => setNewSlotStartDate(e.target.value)}
              />
              <Input
                label="Ngày Kết Thúc *"
                type="date"
                value={newSlotEndDate}
                onChange={(e) => setNewSlotEndDate(e.target.value)}
              />
            </div>

            <Input
              label="Số Chỗ Tối Đa (Max Pax) *"
              type="number"
              value={newSlotMax}
              onChange={(e) => setNewSlotMax(e.target.value)}
            />

            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Loại xe đưa đón / Slot ô tô *"
                value={newSlotCarType}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewSlotCarType(val);
                  if (val === '4 chỗ') setNewSlotCarSlots('4');
                  else if (val === '7 chỗ') setNewSlotCarSlots('7');
                  else if (val === '9 chỗ Limousine') setNewSlotCarSlots('9');
                  else if (val === '16 chỗ') setNewSlotCarSlots('16');
                  else if (val === '29 chỗ') setNewSlotCarSlots('29');
                  else if (val === '45 chỗ') setNewSlotCarSlots('45');
                  else if (val === 'Không dùng xe') setNewSlotCarSlots('0');
                }}
              >
                <option value="16 chỗ">Xe 16 chỗ (16 ghế)</option>
                <option value="29 chỗ">Xe 29 chỗ (29 ghế)</option>
                <option value="45 chỗ">Xe 45 chỗ (45 ghế)</option>
                <option value="9 chỗ Limousine">Xe 9 chỗ Limousine (9 ghế)</option>
                <option value="7 chỗ">Xe 7 chỗ (7 ghế)</option>
                <option value="4 chỗ">Xe 4 chỗ (4 ghế)</option>
                <option value="Không dùng xe">Không dùng xe / Tự lái (0 slot)</option>
                <option value="Tùy chỉnh">Tùy chỉnh số ghế</option>
              </Select>
              <Input
                label="Số slot ô tô tối đa *"
                type="number"
                value={newSlotCarSlots}
                onChange={(e) => setNewSlotCarSlots(e.target.value)}
              />
            </div>

            {/* Multi-Select HDV */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201A] block">
                Phân công Hướng dẫn viên (Có thể chọn nhiều HDV) *
              </label>

              {/* Selected Badges */}
              <div className="flex flex-wrap gap-1.5 min-h-[36px] p-2 bg-[#F7FAF7] border border-[#E2E8E3] rounded-md">
                {newSlotGuideIds.length === 0 ? (
                  <span className="text-xs text-[#66736A] italic py-0.5">Chưa chọn HDV nào</span>
                ) : (
                  newSlotGuideIds.map((id) => {
                    const hdv = hdvList.find((h) => h.id === id);
                    if (!hdv) return null;
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#DCFCE7] text-[#166534] border border-[#22C55E]/40 shadow-xs"
                      >
                        <span>{hdv.name}</span>
                        <span className="text-[10.5px] opacity-80 font-normal">({hdv.level})</span>
                        <button
                          type="button"
                          onClick={() => setNewSlotGuideIds((prev) => prev.filter((gid) => gid !== id))}
                          className="hover:text-red-700 font-bold ml-0.5 text-sm leading-none"
                          title="Bỏ chọn"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })
                )}
              </div>

              {/* Checkbox list */}
              <div className="max-h-36 overflow-y-auto border border-[#E2E8E3] rounded-md divide-y divide-[#E2E8E3] bg-white">
                {hdvList.length === 0 ? (
                  <div className="p-3 text-xs text-[#66736A] text-center">Chưa có HDV đang hoạt động</div>
                ) : (
                  hdvList.map((h) => {
                    const isChecked = newSlotGuideIds.includes(h.id);
                    return (
                      <label
                        key={h.id}
                        className="flex items-center justify-between p-2.5 hover:bg-[#F7FAF7] cursor-pointer text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setNewSlotGuideIds((prev) =>
                                isChecked ? prev.filter((id) => id !== h.id) : [...prev, h.id]
                              );
                            }}
                            className="w-4 h-4 text-[#166534] rounded border-[#CBD5E1] focus:ring-[#166534]"
                          />
                          <span className="font-semibold text-[#17201A]">{h.name}</span>
                        </div>
                        <span className="text-[11px] text-[#66736A] bg-[#F3F4F6] px-2 py-0.5 rounded">
                          {h.level}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E2E8E3]">
              <Button variant="secondary" size="sm" onClick={() => setShowAddSlot(false)}>
                Hủy
              </Button>
              <Button variant="primary" size="sm" onClick={handleAddSlot} icon={<Plus className="w-4 h-4" />}>
                Lưu Đợt Lịch
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* 3. EDIT TOUR MODAL */}
      {editingTour && (
        <Modal
          isOpen={!!editingTour}
          onClose={() => setEditingTour(null)}
          title={`Chỉnh Sửa Tuyến Tour: ${editingTour.name}`}
          maxWidth="max-w-2xl"
        >
          <div className="space-y-3.5">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <Input
                  label="Tên Tuyến Tour *"
                  value={editTourName}
                  onChange={(e) => setEditTourName(e.target.value)}
                />
              </div>
              <Select
                label="Biểu tượng (Icon)"
                value={editTourIcon}
                onChange={(e) => setEditTourIcon(e.target.value)}
              >
                <option value="⛰️">Núi ⛰️</option>
                <option value="🌸">Hoa 🌸</option>
                <option value="🏍️">Xe máy 🏍️</option>
                <option value="🏕️">Cắm trại 🏕️</option>
                <option value="🛶">Thuyền 🛶</option>
                <option value="🌲">Rừng thông 🌲</option>
                <option value="🏖️">Biển đảo 🏖️</option>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Loại Tour"
                value={editTourType}
                onChange={(e) => setEditTourType(e.target.value)}
              >
                <option value="Trekking">Trekking Leo núi</option>
                <option value="Khám phá">Khám phá Trải nghiệm</option>
                <option value="Team building">Team building Doanh nghiệp</option>
                <option value="Nghỉ dưỡng">Nghỉ dưỡng Thư giãn</option>
                <option value="Xe máy">Phượt Xe Máy</option>
              </Select>

              <Input
                label="Địa Điểm *"
                value={editTourLoc}
                onChange={(e) => setEditTourLoc(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <MoneyInput
                label="Giá gốc (VNĐ) *"
                value={editTourPrice}
                onChange={(_, num) => setEditTourPrice(String(num))}
              />
              <MoneyInput
                label="Giá xe theo combo (VNĐ)"
                value={editTourComboPrice}
                onChange={(_, num) => setEditTourComboPrice(String(num))}
              />
              <MoneyInput
                label="Giá huy chương (VNĐ)"
                value={editTourMedalPrice}
                onChange={(_, num) => setEditTourMedalPrice(String(num))}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Số Chỗ Tối Đa *"
                type="number"
                value={editTourMax}
                onChange={(e) => setEditTourMax(e.target.value)}
              />
              <Select
                label="Trạng Thái Tuyến Tour"
                value={editTourStatus}
                onChange={(e) => setEditTourStatus(e.target.value as any)}
              >
                <option value="upcoming">Đang mở bán</option>
                <option value="done">Đã hoàn thành</option>
              </Select>
            </div>

            {/* Cover image selection */}
            <div className="p-3.5 bg-[#F7FAF7] border border-[#E2E8E3] rounded-lg space-y-2">
              <label className="text-xs font-semibold text-[#17201A]">
                Ảnh Bìa Tuyến Tour
              </label>
              <div className="grid grid-cols-4 gap-2">
                {DESTINATION_PRESETS.map((preset) => {
                  const isSelected = editTourImage === preset.image;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setEditTourImage(preset.image)}
                      className={`relative aspect-[4/3] rounded-md overflow-hidden border-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#166534] ring-2 ring-[#22C55E]/40'
                          : 'border-[#E2E8E3] hover:border-[#166534]/50'
                      }`}
                    >
                      <img src={preset.image} alt={preset.name} className="w-full h-full object-cover" />
                      {isSelected && (
                        <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#166534] text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E2E8E3]">
              <Button variant="secondary" size="sm" onClick={() => setEditingTour(null)}>
                Hủy
              </Button>
              <Button variant="primary" size="sm" onClick={handleSaveEditTour} icon={<Check className="w-4 h-4" />}>
                Lưu Thay Đổi
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* 4. EDIT SCHEDULE SLOT MODAL */}
      {editingSlot && (
        <Modal
          isOpen={!!editingSlot}
          onClose={() => setEditingSlot(null)}
          title={`Chỉnh Sửa Đợt Lịch Khởi Hành: ${editingSlot.slot.label}`}
          maxWidth="max-w-lg"
        >
          <div className="space-y-3.5">
            <Input
              label="Tên / Nhãn Đợt Lịch *"
              value={editSlotLabel}
              onChange={(e) => setEditSlotLabel(e.target.value)}
            />

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Ngày Khởi Hành"
                type="date"
                value={editSlotStartDate}
                onChange={(e) => setEditSlotStartDate(e.target.value)}
              />
              <Input
                label="Ngày Kết Thúc"
                type="date"
                value={editSlotEndDate}
                onChange={(e) => setEditSlotEndDate(e.target.value)}
              />
            </div>

            <Input
              label="Số Chỗ Tối Đa (Max Pax) *"
              type="number"
              value={editSlotMax}
              onChange={(e) => setEditSlotMax(e.target.value)}
            />

            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Loại xe đưa đón / Slot ô tô *"
                value={editSlotCarType}
                onChange={(e) => {
                  const val = e.target.value;
                  setEditSlotCarType(val);
                  if (val === '4 chỗ') setEditSlotCarSlots('4');
                  else if (val === '7 chỗ') setEditSlotCarSlots('7');
                  else if (val === '9 chỗ Limousine') setEditSlotCarSlots('9');
                  else if (val === '16 chỗ') setEditSlotCarSlots('16');
                  else if (val === '29 chỗ') setEditSlotCarSlots('29');
                  else if (val === '45 chỗ') setEditSlotCarSlots('45');
                  else if (val === 'Không dùng xe') setEditSlotCarSlots('0');
                }}
              >
                <option value="16 chỗ">Xe 16 chỗ (16 ghế)</option>
                <option value="29 chỗ">Xe 29 chỗ (29 ghế)</option>
                <option value="45 chỗ">Xe 45 chỗ (45 ghế)</option>
                <option value="9 chỗ Limousine">Xe 9 chỗ Limousine (9 ghế)</option>
                <option value="7 chỗ">Xe 7 chỗ (7 ghế)</option>
                <option value="4 chỗ">Xe 4 chỗ (4 ghế)</option>
                <option value="Không dùng xe">Không dùng xe / Tự lái (0 slot)</option>
                <option value="Tùy chỉnh">Tùy chỉnh số ghế</option>
              </Select>
              <Input
                label="Số slot ô tô tối đa *"
                type="number"
                value={editSlotCarSlots}
                onChange={(e) => setEditSlotCarSlots(e.target.value)}
              />
            </div>

            <div>
              <Select
                label="Trạng Thái Đợt Lịch"
                value={editSlotStatus}
                onChange={(e) => setEditSlotStatus(e.target.value as any)}
              >
                <option value="upcoming">Đang mở bán</option>
                <option value="done">Đã hoàn thành</option>
              </Select>
            </div>

            {/* Multi-Select HDV */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201A] block">
                Phân công Hướng dẫn viên (Có thể chọn nhiều HDV) *
              </label>

              {/* Selected Badges */}
              <div className="flex flex-wrap gap-1.5 min-h-[36px] p-2 bg-[#F7FAF7] border border-[#E2E8E3] rounded-md">
                {editSlotGuideIds.length === 0 ? (
                  <span className="text-xs text-[#66736A] italic py-0.5">Chưa chọn HDV nào</span>
                ) : (
                  editSlotGuideIds.map((id) => {
                    const hdv = hdvList.find((h) => h.id === id);
                    if (!hdv) return null;
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#DCFCE7] text-[#166534] border border-[#22C55E]/40 shadow-xs"
                      >
                        <span>{hdv.name}</span>
                        <span className="text-[10.5px] opacity-80 font-normal">({hdv.level})</span>
                        <button
                          type="button"
                          onClick={() => setEditSlotGuideIds((prev) => prev.filter((gid) => gid !== id))}
                          className="hover:text-red-700 font-bold ml-0.5 text-sm leading-none"
                          title="Bỏ chọn"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })
                )}
              </div>

              {/* Checkbox list */}
              <div className="max-h-36 overflow-y-auto border border-[#E2E8E3] rounded-md divide-y divide-[#E2E8E3] bg-white">
                {hdvList.length === 0 ? (
                  <div className="p-3 text-xs text-[#66736A] text-center">Chưa có HDV đang hoạt động</div>
                ) : (
                  hdvList.map((h) => {
                    const isChecked = editSlotGuideIds.includes(h.id);
                    return (
                      <label
                        key={h.id}
                        className="flex items-center justify-between p-2.5 hover:bg-[#F7FAF7] cursor-pointer text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setEditSlotGuideIds((prev) =>
                                isChecked ? prev.filter((id) => id !== h.id) : [...prev, h.id]
                              );
                            }}
                            className="w-4 h-4 text-[#166534] rounded border-[#CBD5E1] focus:ring-[#166534]"
                          />
                          <span className="font-semibold text-[#17201A]">{h.name}</span>
                        </div>
                        <span className="text-[11px] text-[#66736A] bg-[#F3F4F6] px-2 py-0.5 rounded">
                          {h.level}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E2E8E3]">
              <Button variant="secondary" size="sm" onClick={() => setEditingSlot(null)}>
                Hủy
              </Button>
              <Button variant="primary" size="sm" onClick={handleSaveEditSlot} icon={<Check className="w-4 h-4" />}>
                Lưu Đợt Lịch
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* 5. ADD CUSTOMER MODAL */}
      <Modal
        isOpen={showAddCust}
        onClose={() => {
          setShowAddCust(false);
          setFormError(null);
        }}
        title="Thêm Khách Hàng Vào Đợt Lịch"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3.5">
          {formError && (
            <div className="p-2.5 bg-[#FEE2E2] border border-[#EF4444]/30 rounded-md text-xs text-[#DC2626] font-medium">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Họ và tên *"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              required
            />
            <Input
              label="Số CCCD / Passport *"
              value={custCitizenId}
              onChange={(e) => setCustCitizenId(e.target.value)}
              required
            />
            <Input
              label="Ngày sinh *"
              value={custDob}
              onChange={(e) => setCustDob(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Số điện thoại *"
              value={custPhone}
              onChange={(e) => setCustPhone(e.target.value)}
              required
            />
            <Input
              label="Email"
              type="email"
              value={custEmail}
              onChange={(e) => setCustEmail(e.target.value)}
            />
            {(() => {
              const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
              const bPrice = Number(currentSlot?.base_price || activeTour?.base_price || activeTour?.price || 2500000);
              const cPrice = Number(currentSlot?.combo_price || activeTour?.combo_price || 0);
              return (
                <Select
                  label="Phương tiện *"
                  value={custTransport}
                  onChange={(e) => handleTransportChange(e.target.value as any)}
                >
                  <option value="Combo (Có xe đưa đón)">
                    Combo (Có xe đưa đón) - {formatVNĐ(cPrice > 0 ? cPrice : bPrice)}/khách
                  </option>
                  <option value="Tự di chuyển">
                    Tự di chuyển (Giá gốc) - {formatVNĐ(bPrice)}/khách
                  </option>
                </Select>
              );
            })()}
          </div>

          {/* Seats and Paid Amount */}
          {(() => {
            const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
            const { total: calcTotal } = calculateBookingTotal(custTransport, custSeats, custHasMedal, custMedalQty, currentSlot, activeTour);

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Số chỗ *"
                  type="number"
                  min="1"
                  value={custSeats}
                  onChange={(e) => handleSeatsChange(e.target.value)}
                  onBlur={() => {
                    if (!custSeats || parseInt(custSeats, 10) < 1) handleSeatsChange('1');
                  }}
                />
                <MoneyInput
                  label="Số tiền khách đã trả (VNĐ)"
                  value={custPaidAmount}
                  onChange={(val, num) => {
                    setCustPaidAmount(val);
                    if (num >= calcTotal && calcTotal > 0) {
                      setCustPay('Đã đủ');
                    } else if (num > 0) {
                      setCustPay('Đã cọc');
                    } else {
                      setCustPay('Chưa TT');
                    }
                  }}
                  totalAmount={calcTotal}
                />
              </div>
            );
          })()}

          {/* Chứng từ cọc & Ghi chú */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Khối Chứng từ cọc */}
            <div className="p-3 bg-[#F7FAF7] border border-[#E2E8E3] rounded-lg space-y-2 flex flex-col justify-between">
              <DepositBillsManager
                key={showAddCust ? 'add-cust-bills-open' : 'add-cust-bills-closed'}
                onChange={(bills) => {
                  setCustBills(bills);
                  setCustDepositBill(bills[0]?.file_path || '');
                }}
                onUploadingChange={setIsUploading}
              />
            </div>

            {/* Khối Ghi chú */}
            <div className="space-y-1.5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#17201A]">Ghi chú</label>
                <span className={`text-[11px] tabular-nums ${(custNote?.length || 0) > 900 ? 'text-amber-600 font-semibold' : 'text-[#66736A]'}`}>
                  {(custNote?.length || 0)}/1000
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={1000}
                value={custNote}
                onChange={(e) => setCustNote(e.target.value)}
                placeholder="Ghi chú"
                className="w-full h-full min-h-[72px] text-xs rounded-lg border border-[#E2E8E3] p-2.5 focus:border-[#166534] focus:ring-1 focus:ring-[#166534] outline-none transition-all placeholder:text-[#9CA3AF] resize-y"
              />
            </div>
          </div>

          {/* Medal */}
          <div className="p-3 bg-[#F9FAF9] border border-[#E2E8E3] rounded-lg space-y-2.5">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#17201A]">
              <input
                type="checkbox"
                checked={custHasMedal}
                onChange={(e) => handleMedalToggle(e.target.checked)}
                className="rounded text-[#166534] focus:ring-[#166534] w-4 h-4"
              />
              <span>Yêu cầu huy chương</span>
            </label>

            {custHasMedal && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <Input
                    label="Số lượng huy chương *"
                    type="number"
                    min="1"
                    value={custMedalQty}
                    onChange={(e) => handleMedalQtyChange(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-3">
                  {(parseInt(custMedalQty, 10) || 1) <= 1 ? (
                    <Input
                      label="Nội dung khắc tên"
                      placeholder="Nhập tên khắc huy chương"
                      value={custMedalEngravings[0] || ''}
                      onChange={(e) => handleMedalEngravingChange(0, e.target.value)}
                    />
                  ) : (
                    Array.from({ length: Math.max(1, parseInt(custMedalQty, 10) || 1) }).map((_, idx) => (
                      <Input
                        key={idx}
                        label={`Nội dung khắc huy chương ${idx + 1}`}
                        placeholder={`Khắc tên huy chương ${idx + 1}`}
                        value={custMedalEngravings[idx] || ''}
                        onChange={(e) => handleMedalEngravingChange(idx, e.target.value)}
                      />
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Price Breakdown Box - At Bottom */}
          {activeTour && (() => {
            const currentSlot = activeTour.slots.find((s) => s.id === activeSlot) || activeTour.slots[0];
            const {
              packageTotal,
              medalTotal,
              total: totalPrice,
            } = calculateBookingTotal(custTransport, custSeats, custHasMedal, custMedalQty, currentSlot, activeTour);
            const isCombo = custTransport === 'Combo (Có xe đưa đón)';
            const deposit50 = Math.round(totalPrice * 0.5);

            const carSlots = currentSlot?.car_slots || 16;
            const currentCarPax = currentSlot?.booked_car_pax || 0;
            const seatsNum = Math.max(1, parseInt(custSeats, 10) || 1);
            const isCarOverbooked = isCombo && (currentCarPax + seatsNum > carSlots);

            return (
              <div className="space-y-2">
                {isCarOverbooked && (
                  <div className="p-2.5 bg-[#FEF2F2] border border-[#EF4444]/40 rounded-lg text-xs font-semibold text-[#B91C1C] flex items-center gap-2">
                    <span>⚠️</span>
                    <span>
                      Cảnh báo: Số lượng khách combo vượt quá sức chứa xe ô tô ({currentCarPax + seatsNum}/{carSlots} slot ô tô)!
                    </span>
                  </div>
                )}

                <div className="p-3 bg-[#F0FDF4] border border-[#22C55E]/30 rounded-lg space-y-1.5 text-xs text-[#166534]">
                  <div className="flex justify-between items-center">
                    <span className="text-[#66736A]">
                      {isCombo ? 'Gói Combo:' : 'Gói Tự di chuyển:'}
                    </span>
                    <span className="font-semibold tabular-nums">{formatVNĐ(packageTotal)}</span>
                  </div>
                  {custHasMedal && (
                    <div className="flex justify-between items-center text-[#15803D]">
                      <span>+ Huy chương:</span>
                      <span className="font-semibold tabular-nums">+ {formatVNĐ(medalTotal)}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-[#22C55E]/30 flex justify-between items-center font-bold text-sm text-[#166534]">
                    <span>Tổng tiền:</span>
                    <span className="text-base tabular-nums">{formatVNĐ(totalPrice)}</span>
                  </div>
                  <div className="text-[11px] text-[#15803D] flex justify-between items-center pt-0.5">
                    <span>Tiền cọc 50%:</span>
                    <span className="font-bold tabular-nums">{formatVNĐ(deposit50)}</span>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="flex items-center gap-2 justify-end pt-2 border-t border-[#E2E8E3]">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setShowAddCust(false);
                setFormError(null);
              }}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isUploading}
              onClick={handleAddCustomer}
              icon={<CheckCircle2 className="w-4 h-4" />}
            >
              {isUploading ? 'Đang tải ảnh bill...' : 'Xác Nhận Thêm Khách'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* 5B. EDIT CUSTOMER MODAL */}
      <Modal
        isOpen={!!editingCust}
        onClose={() => {
          setEditingCust(null);
          setEditFormError(null);
        }}
        title="Chỉnh Sửa Thông Tin Khách Hàng"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3.5">
          {editFormError && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#EF4444]/40 rounded-lg text-xs font-semibold text-[#B91C1C] flex items-center justify-between">
              <span>{editFormError}</span>
              <button
                type="button"
                onClick={() => setEditFormError(null)}
                className="text-[#EF4444] font-bold text-sm leading-none"
              >
                ×
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Họ và tên *"
              value={editCustName}
              onChange={(e) => {
                setEditCustName(e.target.value);
                if (editFormError) setEditFormError(null);
              }}
              required
            />
            <Input
              label="Số CCCD / Passport"
              placeholder={editingCust?.citizen_id ? `Đang lưu: ${editingCust.citizen_id}` : 'Nhập 12 số CCCD'}
              value={editCustCitizenId}
              onChange={(e) => setEditCustCitizenId(e.target.value)}
            />
            <Input
              label="Ngày sinh"
              value={editCustDob}
              onChange={(e) => setEditCustDob(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Số điện thoại *"
              value={editCustPhone}
              onChange={(e) => {
                setEditCustPhone(e.target.value);
                if (editFormError) setEditFormError(null);
              }}
              required
            />
            <Input
              label="Email"
              type="email"
              value={editCustEmail}
              onChange={(e) => setEditCustEmail(e.target.value)}
            />
            {(() => {
              const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
              const bPrice = Number(currentSlot?.base_price || activeTour?.base_price || activeTour?.price || 2500000);
              const cPrice = Number(currentSlot?.combo_price || activeTour?.combo_price || 0);
              return (
                <Select
                  label="Phương tiện *"
                  value={editCustTransport}
                  onChange={(e) => handleEditTransportChange(e.target.value as any)}
                >
                  <option value="Combo (Có xe đưa đón)">
                    Combo (Có xe đưa đón) - {formatVNĐ(cPrice > 0 ? cPrice : bPrice)}/khách
                  </option>
                  <option value="Tự di chuyển">
                    Tự di chuyển (Giá gốc) - {formatVNĐ(bPrice)}/khách
                  </option>
                </Select>
              );
            })()}
          </div>

          {/* Seats and Paid Amount */}
          {(() => {
            const currentSlot = activeTour?.slots.find((s) => s.id === activeSlot) || activeTour?.slots[0];
            const { total: calcTotal } = calculateBookingTotal(editCustTransport, editCustSeats, editCustHasMedal, editCustMedalQty, currentSlot, activeTour);

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Số chỗ *"
                  type="number"
                  min="1"
                  value={editCustSeats}
                  onChange={(e) => handleEditSeatsChange(e.target.value)}
                  onBlur={() => {
                    if (!editCustSeats || parseInt(editCustSeats, 10) < 1) handleEditSeatsChange('1');
                  }}
                />
                <MoneyInput
                  label="Số tiền khách đã trả (VNĐ)"
                  value={editCustPaidAmount}
                  onChange={(val, num) => {
                    setEditCustPaidAmount(val);
                    if (num >= calcTotal && calcTotal > 0) {
                      setEditCustPay('Đã đủ');
                    } else if (num > 0) {
                      setEditCustPay('Đã cọc');
                    } else {
                      setEditCustPay('Chưa TT');
                    }
                  }}
                  totalAmount={calcTotal}
                />
              </div>
            );
          })()}

          {/* Chứng từ cọc & Ghi chú */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Khối Chứng từ cọc */}
            <div className="p-3 bg-[#F7FAF7] border border-[#E2E8E3] rounded-lg space-y-2 flex flex-col justify-between">
              <DepositBillsManager
                key={`edit-cust-bills-${editingCust?.booking_id || editingCust?.cid || 'none'}`}
                existingBills={editingCust?.bills}
                legacyBillUrl={editingCust?.deposit_bill}
                onChange={(bills) => {
                  setEditCustBills(bills);
                  setEditCustDepositBill(bills[0]?.file_path || '');
                }}
                onUploadingChange={setIsEditUploading}
                onDeleteExistingBill={async (billId) => {
                  try {
                    const bookingId = editingCust?.booking_id || editingCust?.cid;
                    if (!bookingId) return false;
                    await bookingsApi.removeBill(bookingId, billId);
                    toast.success('Đã xóa chứng từ cọc thành công!');
                    setEditingCust((prev) => {
                      if (!prev) return prev;
                      const nextBills = (prev.bills || []).filter((b) => b.id !== billId);
                      return {
                        ...prev,
                        bills: nextBills,
                        deposit_bill: nextBills[0]?.file_path || '',
                        deposit_bills: nextBills.map((b) => b.file_path),
                      };
                    });
                    await fetchTours();
                    return true;
                  } catch (err: any) {
                    toast.error(err.response?.data?.message || 'Lỗi khi xóa chứng từ cọc.');
                    return false;
                  }
                }}
              />
            </div>

            {/* Khối Ghi chú */}
            <div className="space-y-1.5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#17201A]">Ghi chú</label>
                <span className={`text-[11px] tabular-nums ${(editCustNote?.length || 0) > 900 ? 'text-amber-600 font-semibold' : 'text-[#66736A]'}`}>
                  {(editCustNote?.length || 0)}/1000
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={1000}
                value={editCustNote}
                onChange={(e) => setEditCustNote(e.target.value)}
                placeholder="Ghi chú"
                className="w-full h-full min-h-[72px] text-xs rounded-lg border border-[#E2E8E3] p-2.5 focus:border-[#166534] focus:ring-1 focus:ring-[#166534] outline-none transition-all placeholder:text-[#9CA3AF] resize-y"
              />
            </div>
          </div>

          {/* Medal */}
          <div className="p-3 bg-[#F9FAF9] border border-[#E2E8E3] rounded-lg space-y-2.5">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#17201A]">
              <input
                type="checkbox"
                checked={editCustHasMedal}
                onChange={(e) => handleEditMedalToggle(e.target.checked)}
                className="rounded text-[#166534] focus:ring-[#166534] w-4 h-4"
              />
              <span>Yêu cầu huy chương</span>
            </label>

            {editCustHasMedal && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <Input
                    label="Số lượng huy chương *"
                    type="number"
                    min="1"
                    value={editCustMedalQty}
                    onChange={(e) => handleMedalQtyChange(e.target.value, true)}
                    required
                  />
                </div>
                <div className="space-y-3">
                  {(parseInt(editCustMedalQty, 10) || 1) <= 1 ? (
                    <Input
                      label="Nội dung khắc tên"
                      placeholder="Nhập tên khắc huy chương"
                      value={editCustMedalEngravings[0] || ''}
                      onChange={(e) => handleMedalEngravingChange(0, e.target.value, true)}
                    />
                  ) : (
                    Array.from({ length: Math.max(1, parseInt(editCustMedalQty, 10) || 1) }).map((_, idx) => (
                      <Input
                        key={idx}
                        label={`Nội dung khắc huy chương ${idx + 1}`}
                        placeholder={`Khắc tên huy chương ${idx + 1}`}
                        value={editCustMedalEngravings[idx] || ''}
                        onChange={(e) => handleMedalEngravingChange(idx, e.target.value, true)}
                      />
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Price Breakdown Box - At Bottom */}
          {activeTour && (() => {
            const currentSlot = activeTour.slots.find((s) => s.id === activeSlot) || activeTour.slots[0];
            const {
              packageTotal,
              medalTotal,
              total: totalPrice,
            } = calculateBookingTotal(editCustTransport, editCustSeats, editCustHasMedal, editCustMedalQty, currentSlot, activeTour);
            const isCombo = editCustTransport === 'Combo (Có xe đưa đón)';
            const deposit50 = Math.round(totalPrice * 0.5);

            const carSlots = currentSlot?.car_slots || 16;
            const currentCarPax = currentSlot?.booked_car_pax || 0;
            const seatsNum = Math.max(1, parseInt(editCustSeats, 10) || 1);
            const isCarOverbooked = isCombo && (currentCarPax + seatsNum > carSlots);

            return (
              <div className="space-y-2">
                {isCarOverbooked && (
                  <div className="p-2.5 bg-[#FEF2F2] border border-[#EF4444]/40 rounded-lg text-xs font-semibold text-[#B91C1C] flex items-center gap-2">
                    <span>⚠️</span>
                    <span>
                      Cảnh báo: Số lượng khách combo vượt quá sức chứa xe ô tô ({currentCarPax + seatsNum}/{carSlots} slot ô tô)!
                    </span>
                  </div>
                )}

                <div className="p-3 bg-[#F0FDF4] border border-[#22C55E]/30 rounded-lg space-y-1.5 text-xs text-[#166534]">
                  <div className="flex justify-between items-center">
                    <span className="text-[#66736A]">
                      {isCombo ? 'Gói Combo:' : 'Gói Tự di chuyển:'}
                    </span>
                    <span className="font-semibold tabular-nums">{formatVNĐ(packageTotal)}</span>
                  </div>
                  {editCustHasMedal && (
                    <div className="flex justify-between items-center text-[#15803D]">
                      <span>+ Huy chương:</span>
                      <span className="font-semibold tabular-nums">+ {formatVNĐ(medalTotal)}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-[#22C55E]/30 flex justify-between items-center font-bold text-sm text-[#166534]">
                    <span>Tổng tiền:</span>
                    <span className="text-base tabular-nums">{formatVNĐ(totalPrice)}</span>
                  </div>
                  <div className="text-[11px] text-[#15803D] flex justify-between items-center pt-0.5">
                    <span>Tiền cọc 50%:</span>
                    <span className="font-bold tabular-nums">{formatVNĐ(deposit50)}</span>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="flex items-center gap-2 justify-end pt-2 border-t border-[#E2E8E3]">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditingCust(null);
                setEditFormError(null);
              }}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isEditUploading}
              onClick={handleSaveEditCust}
              icon={<CheckCircle2 className="w-4 h-4" />}
            >
              {isEditUploading ? 'Đang tải ảnh bill...' : 'Lưu Thay Đổi'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* 6. BILL PREVIEW MODAL */}
      <BillViewerModal
        isOpen={Boolean(viewingBillModal)}
        onClose={() => setViewingBillModal(null)}
        bills={viewingBillModal?.bills}
        customerName={viewingBillModal?.name}
      />

      {/* 7. NOTE VIEWER MODAL */}
      <NoteViewerModal
        isOpen={!!viewingNote}
        onClose={() => setViewingNote(null)}
        customerName={viewingNote?.name}
        note={viewingNote?.note}
      />
    </div>
  );
}

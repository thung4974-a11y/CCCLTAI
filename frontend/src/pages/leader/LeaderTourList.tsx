import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ, formatWithDots, parseDotsToNumber } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { TourCard } from '../../components/ui/TourCard';
import { BillViewerModal } from '../../components/ui/BillViewerModal';
import { DepositBillsManager, SavedBillItem } from '../../components/ui/DepositBillsManager';
import { NoteViewerModal } from '../../components/ui/NoteViewerModal';
import { Input, Select } from '../../components/ui/Input';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { ScheduleMonthNavigator, ScheduleEmptyFilterState, TourEmptyMonthState } from '../../components/ui/ScheduleMonthFilterBar';
import {
  filterSchedulesByMonth,
  getVietnamDateInfo,
  doesSlotContainDate,
  getTourScheduleInfo,
  validateCapacity,
  validateEditCapacity,
} from '../../utils/scheduleFilter.util';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { exportCustomerList } from '../../utils/excelExport';
import { isSaleLeaderView } from '../../utils/leaderColumn.util';
import {
  calculateBookingPayment,
  calculateScheduleRevenue,
  getActiveSchedulePax,
  getActiveScheduleCarPax,
} from '../../utils/bookingPayment';
import { getCommissionPolicy } from '../../constants/policy';
import { uploadApi, toursApi, bookingsApi } from '../../lib/api';
import { useRealtimeRefresh } from '../../lib/realtimeSync';
import {
  CheckCircle2,
  UploadCloud,
  Download,
  Plus,
  Search,
  Edit,
  Trash2,
  FileText,
  Users,
  ArrowLeft,
  ArrowRight,
  Calendar,
  ExternalLink,
  Loader2,
  Receipt,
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
  can_edit?: boolean;
}

export interface SlotItem {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  startDateRaw?: string;
  endDateRaw?: string;
  status: 'upcoming' | 'done';
  maxPax?: number;
  bookedPax?: number;
  car_slots?: number;
  car_type?: string;
  booked_car_pax?: number;
  price?: number;
  base_price?: number;
  combo_price?: number;
  medal_price?: number;
  sale_breakdown?: any[];
  custs: CustomerRecord[];
}

interface TourWithSlots {
  id: number;
  name: string;
  icon: string;
  loc: string;
  price: number;
  base_price?: number;
  combo_price?: number;
  medal_price?: number;
  maxPax: number;
  teamPax: number;
  car_slots?: number;
  car_type?: string;
  booked_car_pax?: number;
  status: 'upcoming' | 'done';
  date: string;
  endDate: string;
  myRev: number;
  image?: string;
  slots: SlotItem[];
}

const TOURS_DATA: TourWithSlots[] = [];

export default function LeaderTourList() {
  const { user } = useAuth();
  const { toast, confirm } = useToast();
  const [tours, setTours] = useState<TourWithSlots[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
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

  const [activeTour, setActiveTour] = useState<TourWithSlots | null>(null);
  const [activeSlot, setActiveSlot] = useState<string | null>(null);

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
  const [showAddCust, setShowAddCust] = useState(false);
  const [editingCust, setEditingCust] = useState<CustomerRecord | null>(null);
  const [viewingBillModal, setViewingBillModal] = useState<{ bills: any[]; name: string } | null>(null);
  const [viewingNote, setViewingNote] = useState<{ name: string; note: string } | null>(null);

  const fetchTours = async () => {
    try {
      setLoading(true);
      setApiError(null);
      const res = await toursApi.list();
      const serverTours = res.data?.data;
      if (Array.isArray(serverTours)) {
        const tourMap = new Map<string, TourWithSlots>();
        for (const row of serverTours) {
          const formatD = (dStr: string) => {
            if (!dStr) return '20/06';
            const parts = dStr.split('-');
            return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
          };

          const normKey = (row.name || '').trim().toLowerCase();

          if (!tourMap.has(normKey)) {
            tourMap.set(normKey, {
              id: row.id,
              name: row.name,
              icon: row.icon || '',
              loc: row.location || 'Hà Giang',
              price: Number(row.base_price) || 2500000,
              base_price: Number(row.base_price) || 2500000,
              combo_price: Number(row.combo_price) || 0,
              medal_price: Number(row.medal_price) || 0,
              maxPax: row.max_pax || 20,
              teamPax: 0,
              car_slots: row.car_slots || 16,
              car_type: row.car_type || '16 chỗ',
              booked_car_pax: Number(row.booked_car_pax) || 0,
              status: row.status === 'completed' || row.status === 'done' ? 'done' : 'upcoming',
              date: formatD(row.start_date),
              endDate: formatD(row.end_date),
              myRev: 0,
              image: row.cover_image || row.image || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80',
              slots: [],
            });
          }

          const currentTour = tourMap.get(normKey)!;
          const scheduleCusts = Array.isArray(row.custs) ? row.custs : [];
          const slotId = String(row.schedule_id || row.id);

          if (!currentTour.slots.some(s => s.id === slotId)) {
            const slotIndex = currentTour.slots.length + 1;
            const fallbackLabel = slotIndex === 1
              ? (row.schedule_label || `Lịch khởi hành (${formatD(row.start_date)})`)
              : (row.schedule_label || `Lịch khởi hành đợt ${slotIndex} (${formatD(row.start_date)})`);

            currentTour.slots.push({
              id: slotId,
              label: fallbackLabel,
              startDate: formatD(row.start_date),
              endDate: formatD(row.end_date),
              startDateRaw: row.start_date || '',
              endDateRaw: row.end_date || '',
              status: row.status === 'completed' || row.status === 'done' ? 'done' : 'upcoming',
              maxPax: row.max_pax || currentTour.maxPax || 20,
              bookedPax: row.booked_pax !== undefined && row.booked_pax !== null ? Number(row.booked_pax) : getActiveSchedulePax(scheduleCusts),
              car_slots: row.car_slots || 16,
              car_type: row.car_type || '16 chỗ',
              booked_car_pax: row.booked_car_pax !== undefined && row.booked_car_pax !== null ? Number(row.booked_car_pax) : getActiveScheduleCarPax(scheduleCusts),
              price: Number(row.base_price) || currentTour.price,
              base_price: Number(row.base_price) || currentTour.base_price || 2500000,
              combo_price: Number(row.combo_price) || currentTour.combo_price || 0,
              medal_price: Number(row.medal_price) || currentTour.medal_price || 0,
              sale_breakdown: row.sale_breakdown || row.cost_breakdown?.sale_breakdown || [],
              custs: scheduleCusts,
            });
          }
        }

        const tourList = Array.from(tourMap.values()).map(t => {
          const totalRev = t.slots.reduce(
            (slotSum, slot) => slotSum + calculateScheduleRevenue(slot.custs, {
              base_price: slot.base_price || t.base_price || t.price,
              combo_price: slot.combo_price || t.combo_price,
              medal_price: slot.medal_price || t.medal_price,
            }).paidRevenue,
            0
          );
          const totalPax = t.slots.reduce(
            (slotSum, slot) => slotSum + getActiveSchedulePax(slot.custs),
            0
          );
          const totalCarPax = t.slots.reduce(
            (slotSum, slot) => slotSum + (slot.booked_car_pax !== undefined ? slot.booked_car_pax : getActiveScheduleCarPax(slot.custs)),
            0
          );
          const totalCarSlots = t.slots.reduce((slotSum, slot) => slotSum + (slot.car_slots || 16), 0);
          return { ...t, myRev: totalRev, teamPax: totalPax, booked_car_pax: totalCarPax, car_slots: totalCarSlots };
        });

        setTours(tourList);

        if (activeTour) {
          const updatedActive = tourList.find(t => t.name.trim().toLowerCase() === activeTour.name.trim().toLowerCase());
          if (updatedActive) setActiveTour(updatedActive);
        }
      }
    } catch (err: any) {
      console.warn("Leader tours fetch note:", err);
      setApiError({
        message: err.response?.data?.error || err.message || 'Không thể tải danh sách tour Leader.',
        code: err.response?.status ? 'HTTP ' + err.response.status : undefined
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTours();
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

  // Form states for customer fields (Add)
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

  // Form states for customer fields (Edit)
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

  const totalMyPax = tours.reduce(
    (acc, t) => acc + t.slots.reduce((sSum, s) => sSum + s.custs.reduce((cSum, c) => cSum + c.seats, 0), 0),
    0
  );
  const totalMyRev = tours.reduce((acc, t) => acc + t.myRev, 0);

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
    const currentPax = Math.max(getActiveSchedulePax(custs), currentSlot?.bookedPax ?? 0);
    const maxPax = currentSlot?.maxPax || activeTour.maxPax || 20;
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
      await bookingsApi.create({
        tour_schedule_id: parseInt(activeSlot, 10),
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

      toast.success('Đã thêm khách hàng và lưu đơn đặt chỗ vào Database thành công!');
      await fetchTours();
      setShowAddCust(false);

      // Reset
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
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Lỗi khi lưu khách hàng vào Database.');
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
    const maxPax = currentSlot?.maxPax || activeTour.maxPax || 20;
    const custs = currentSlot?.custs || [];
    const currentPaxTotal = Math.max(getActiveSchedulePax(custs), currentSlot?.bookedPax ?? 0);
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
      base_price: currentSlot?.base_price || activeTour?.base_price || activeTour?.price,
      combo_price: currentSlot?.combo_price || activeTour?.combo_price,
      medal_price: currentSlot?.medal_price || activeTour?.medal_price,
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
          toast.success('Đã xóa khách hàng khỏi Database!');
          await fetchTours();
        } catch (err: any) {
          toast.error(err.response?.data?.message || 'Lỗi khi xóa khách hàng.');
        }
      },
    });
  };

  const isImageUrl = (url?: string | null) => {
    if (!url) return false;
    return (
      url.startsWith('http') ||
      url.startsWith('/uploads') ||
      /\.(jpg|jpeg|png|webp|gif)$/i.test(url)
    );
  };

  // TIER 3: SLOT LEVEL (Customer List)
  if (activeTour && activeSlot) {
    const currentSlot = activeTour.slots.find((s) => s.id === activeSlot) || activeTour.slots[0];
    const custs = currentSlot.custs;
    const mySeats = getActiveSchedulePax(custs);
    const isCompleted = currentSlot.status === 'done';

    const basePrice = Number(currentSlot.base_price || currentSlot.price || activeTour.base_price || activeTour.price || 0);
    const comboPrice = Number(currentSlot.combo_price || activeTour.combo_price || 0);
    const medalPrice = Number(currentSlot.medal_price || activeTour.medal_price || 0);

    const myRevSummary = calculateScheduleRevenue(custs, {
      base_price: basePrice,
      combo_price: comboPrice,
      medal_price: medalPrice,
    });
    const myPaidRevenue = myRevSummary.paidRevenue;
    const myRemainingRevenue = myRevSummary.remainingRevenue;

    const myOwnCusts = custs.filter((c) => !c.creator_id || c.creator_id === user?.id);
    const myOwnPaidRevenue = calculateScheduleRevenue(myOwnCusts, {
      base_price: basePrice,
      combo_price: comboPrice,
      medal_price: medalPrice,
    }).paidRevenue;
    const leaderPolicy = getCommissionPolicy({ level: user?.level, role: user?.role });
    const myBreakdown = (currentSlot.sale_breakdown || []).find((b: any) => b.userId === user?.id);
    const myTourCommission = myBreakdown
      ? myBreakdown.totalCommission
      : (leaderPolicy.valid ? Math.round(myOwnPaidRevenue * leaderPolicy.personalRate) : 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
          <div className="flex items-center gap-3">
            <Button size="sm" variant="secondary" onClick={handleBackToSlots} icon={<ArrowLeft className="w-4 h-4" />}>
              Quay lại lịch
            </Button>
            <div>
              <h1 className="text-xl font-bold text-[#17201A] tracking-tight">
                {activeTour.name} — {currentSlot.label}
              </h1>
              <p className="text-xs text-[#66736A] mt-0.5">
                Khởi hành: <strong>{currentSlot.startDate} → {currentSlot.endDate}</strong> · Trạng thái:{' '}
                <span className={isCompleted ? 'text-[#66736A] font-semibold' : 'text-[#166534] font-semibold'}>
                  {isCompleted ? 'Đã hoàn thành' : 'Đang mở bán'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant={isCompleted ? 'gray' : 'green'} size="md">
              {isCompleted ? 'Tour Đã Hoàn Thành' : 'Đang Mở Bán'}
            </Badge>
          </div>
        </div>

        {/* METRICS */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
          <MetricCard
            label="Khách của bạn (Leader)"
            value={`${mySeats} chỗ`}
            variant="green"
          />
          <MetricCard
            label="Slot ô tô đã đặt"
            value={`${currentSlot.booked_car_pax || 0}/${currentSlot.car_slots || 16} chỗ`}
            variant={(currentSlot.booked_car_pax || 0) >= (currentSlot.car_slots || 16) ? 'amber' : 'green'}
          />
          <MetricCard
            label="Doanh thu mang về"
            value={formatVNĐ(myPaidRevenue)}
            subtext={`Còn phải thu: ${formatVNĐ(myRemainingRevenue)}`}
            variant="default"
          />
          <MetricCard
            label="Hoa hồng từ tour"
            value={formatVNĐ(myTourCommission)}
            subtext={myBreakdown?.teamCommission > 0 ? `Cá nhân ${formatVNĐ(myBreakdown.personalCommission)} + Đội ${formatVNĐ(myBreakdown.teamCommission)}` : (leaderPolicy.valid ? `Tính trên ${formatVNĐ(myOwnPaidRevenue)} đã thu` : undefined)}
            variant="amber"
          />
        </div>

        <Card
          title={`Danh sách khách hàng của bạn (${mySeats} chỗ)`}
          action={
            <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
              {custs.length > 0 && (
                <Button
                  size="sm"
                  variant={isCompleted ? 'primary' : 'secondary'}
                  className="flex-1 sm:flex-initial"
                  onClick={() =>
                    exportCustomerList(custs, `${activeTour.name}_${currentSlot.label}`, {
                      isAdminOrOps: false,
                      slotContext: {
                        base_price: currentSlot.base_price || activeTour.base_price || activeTour.price,
                        combo_price: currentSlot.combo_price || activeTour.combo_price,
                        medal_price: currentSlot.medal_price || activeTour.medal_price,
                      },
                    })
                  }
                  icon={<Download className="w-4 h-4" />}
                >
                  Xuất Excel danh sách đoàn
                </Button>
              )}
              {!isCompleted && (
                <Button
                  size="sm"
                  variant="primary"
                  className="flex-1 sm:flex-initial"
                  onClick={() => {
                    const totalSeats = Math.max(getActiveSchedulePax(custs), currentSlot?.bookedPax ?? 0);
                    const maxPax = currentSlot?.maxPax || activeTour.maxPax || 20;
                    if (totalSeats >= maxPax) {
                      toast.error('Tour đã đủ số lượng khách, không thể thêm khách mới!');
                      return;
                    }
                    setFormError(null);
                    const bPrice = Number(currentSlot.base_price || activeTour.base_price || activeTour.price || 2500000);
                    const cPrice = Number(currentSlot.combo_price || activeTour.combo_price || 0);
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
                    setCustSeats('1');
                    setCustPaidAmount(formatWithDots(initPrice));
                    setCustPay('Đã đủ');
                    setShowAddCust(true);
                  }}
                  icon={<Plus className="w-4 h-4" />}
                >
                  + Thêm khách mới
                </Button>
              )}
            </div>
          }
        >
          {custs.length === 0 ? (
            <div className="text-center py-10 text-[#66736A] bg-[#F7FAF7] rounded-md border border-dashed border-[#E2E8E3]">
              <Users className="w-8 h-8 text-[#66736A]/50 mx-auto mb-2" />
              <p className="text-xs font-medium">Chưa có khách nào trong đoàn này.</p>
              {!isCompleted && (
                <p className="text-[11px] text-[#66736A] mt-0.5">Bấm "+ Thêm khách mới" để ghi nhận đơn hàng.</p>
              )}
            </div>
          ) : (
            <div className="rounded-md border border-[#E2E8E3] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[960px]">
                  <thead>
                    <tr className="bg-[#ECFDF5] border-b border-[#E2E8E3] text-[#166534]">
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap w-12 text-center">STT</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[140px]">Tên khách hàng</th>
                      {isSaleLeaderView(user, custs[0]) ? (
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
                      {!isCompleted && (
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap min-w-[80px] text-right">Thao tác</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E3] bg-white">
                    {custs.map((c, idx) => {
                      const paymentInfo = calculateBookingPayment(c, {
                        base_price: currentSlot.base_price || activeTour.base_price || activeTour.price,
                        combo_price: currentSlot.combo_price || activeTour.combo_price,
                        medal_price: currentSlot.medal_price || activeTour.medal_price,
                      });
                      const isLeaderView = isSaleLeaderView(user, custs[0]);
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
                        {isLeaderView ? (
                          <td className="py-2.5 px-3 whitespace-nowrap font-medium text-[#17201A]">
                            {c.creator_name ? c.creator_name : (c.creator_id && user?.id === c.creator_id ? (user?.full_name || '—') : '—')}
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
                        {!isCompleted && (
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {(() => {
                              const canEdit = c.can_edit ?? (user?.role === 'founder' || user?.role === 'operations' || (c.creator_id && user?.id === c.creator_id));
                              if (canEdit) {
                                return (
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
                                        <Button
                                          size="xs"
                                          variant="secondary"
                                          onClick={() => handleOpenEditCust(c)}
                                          icon={<Edit className="w-3 h-3" />}
                                        >
                                          Sửa
                                        </Button>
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
                                    <Button
                                      size="xs"
                                      variant="danger"
                                      onClick={() => handleDeleteCust(c)}
                                      icon={<Trash2 className="w-3 h-3" />}
                                    >
                                      Xóa
                                    </Button>
                                  </div>
                                );
                              }
                              return (
                                <span
                                  className="text-[11px] text-[#66736A] bg-[#F3F4F6] px-2 py-0.5 rounded font-medium border border-[#E5E7EB]"
                                  title={c.creator_name ? `Do ${c.creator_name} thêm` : 'Chỉ người tạo mới được sửa'}
                                >
                                  Chỉ xem {c.creator_name ? `(${c.creator_name})` : ''}
                                </span>
                              );
                            })()}
                          </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>

        {/* ADD CUSTOMER MODAL */}
        <Modal
          isOpen={showAddCust}
          onClose={() => {
            setShowAddCust(false);
            setFormError(null);
          }}
          title="Thêm Khách Hàng Vào Tour"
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
                onChange={(e) => {
                  setCustName(e.target.value);
                  if (formError) setFormError(null);
                }}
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
                onChange={(e) => {
                  setCustPhone(e.target.value);
                  if (formError) setFormError(null);
                }}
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

            {custTransport === 'Combo (Có xe đưa đón)' && (
              <div className="p-2.5 bg-[#EFF6FF] border border-[#3B82F6]/30 rounded-md text-xs text-[#1D4ED8] flex items-center justify-between">
                <span>
                  🚐 Slot ô tô ({currentSlot.car_type || '16 chỗ'}): Đã đặt <strong>{currentSlot.booked_car_pax || 0}/{currentSlot.car_slots || 16} chỗ</strong>
                  {((currentSlot.booked_car_pax || 0) + (parseInt(custSeats, 10) || 1)) > (currentSlot.car_slots || 16) && (
                    <span className="ml-1 text-[#DC2626] font-bold">⚠️ Vượt quá số ghế xe!</span>
                  )}
                </span>
                <span className="font-semibold text-[11px] bg-[#DBEAFE] px-2 py-0.5 rounded">
                  Còn {(currentSlot.car_slots || 16) - (currentSlot.booked_car_pax || 0)} chỗ trống
                </span>
              </div>
            )}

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

              return (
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

        {/* EDIT CUSTOMER MODAL */}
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

            {editCustTransport === 'Combo (Có xe đưa đón)' && (
              <div className="p-2.5 bg-[#EFF6FF] border border-[#3B82F6]/30 rounded-md text-xs text-[#1D4ED8] flex items-center justify-between">
                <span>
                  🚐 Slot ô tô ({currentSlot.car_type || '16 chỗ'}): Đã đặt <strong>{currentSlot.booked_car_pax || 0}/{currentSlot.car_slots || 16} chỗ</strong>
                  {((currentSlot.booked_car_pax || 0) + (parseInt(editCustSeats, 10) || 1) - (editingCust?.transport === 'Combo (Có xe đưa đón)' ? editingCust.seats : 0)) > (currentSlot.car_slots || 16) && (
                    <span className="ml-1 text-[#DC2626] font-bold">⚠️ Vượt quá số ghế xe!</span>
                  )}
                </span>
                <span className="font-semibold text-[11px] bg-[#DBEAFE] px-2 py-0.5 rounded">
                  Còn {(currentSlot.car_slots || 16) - (currentSlot.booked_car_pax || 0)} chỗ trống
                </span>
              </div>
            )}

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

              return (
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

        {/* BILL PREVIEW MODAL - FULL INTERACTIVE VIEWER */}
        <BillViewerModal
          isOpen={Boolean(viewingBillModal)}
          onClose={() => setViewingBillModal(null)}
          bills={viewingBillModal?.bills}
          customerName={viewingBillModal?.name}
        />

        {/* NOTE VIEWER MODAL */}
        <NoteViewerModal
          isOpen={!!viewingNote}
          onClose={() => setViewingNote(null)}
          customerName={viewingNote?.name}
          note={viewingNote?.note}
        />
      </div>
    );
  }

  // TIER 2: SCHEDULE LIST
  if (activeTour && !activeSlot) {
    const filteredSlots = filterSchedulesByMonth(activeTour.slots, monthFilter);

    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-[#E2E8E3]">
          <Button size="sm" variant="secondary" onClick={handleBackToCatalog} icon={<ArrowLeft className="w-4 h-4" />}>
            Quay lại danh sách Tour
          </Button>
          <div>
            <h1 className="text-xl font-bold text-[#17201A] tracking-tight">
              {activeTour.name}
            </h1>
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

        {filteredSlots.length === 0 ? (
          <ScheduleEmptyFilterState />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filteredSlots.map((slot) => {
              const seats = slot.custs.reduce((sum, c) => sum + c.seats, 0);
              const isHighlighted = !!selectedDate && doesSlotContainDate(slot, selectedDate);
              return (
                <div
                  key={slot.id}
                  data-highlighted-slot={isHighlighted ? "true" : undefined}
                  className={`rounded-xl transition-all ${
                    isHighlighted ? 'ring-2 ring-[#166534] bg-[#F0FDF4]/70 border border-[#166534]' : ''
                  }`}
                >
                <Card hoverable className={isHighlighted ? 'bg-transparent border-transparent shadow-none' : ''}>
                  <div className="flex justify-between items-start mb-3">
                    <span className="text-base font-semibold text-[#17201A]">{slot.label}</span>
                    <Badge variant={slot.status === 'done' ? 'gray' : 'success'} dot size="sm">
                      {slot.status === 'done' ? 'Đã hoàn thành' : 'Đang mở bán'}
                    </Badge>
                  </div>
                  <div className="text-xs text-[#66736A] space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-[#166534]" />
                      <span>
                        Khởi hành: <strong className="text-[#17201A]">{slot.startDate} → {slot.endDate}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#166534]" />
                      <span>
                        Khách của bạn: <strong className="text-[#166534] font-semibold">{seats} chỗ</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm">🚐</span>
                      <span>
                        Slot ô tô: <strong className="text-[#17201A]">{slot.booked_car_pax || 0}/{slot.car_slots || 16} chỗ</strong> ({slot.car_type || '16 chỗ'})
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-[#E2E8E3] flex justify-end">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleSelectSlot(slot.id)}
                      icon={<ArrowRight className="w-4 h-4" />}
                    >
                      Xem danh sách khách
                    </Button>
                  </div>
                </Card>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // TIER 1: OVERVIEW
  const monthFilteredTours = tours.filter((t) => {
    if (monthFilter === 'tat-ca') return true;
    const { hasSlotsInMonth } = getTourScheduleInfo(t, monthFilter);
    return hasSlotsInMonth;
  });

  const filteredTours = monthFilteredTours.filter((t) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.trim().toLowerCase();
    const tourCode = ((t as any).code || `T${String(t.id).padStart(3, '0')}`).toLowerCase();
    return tourCode.includes(q) || String(t.id) === q || t.name.toLowerCase().includes(q) || t.loc.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#17201A] tracking-tight">
            Danh mục Tour & Quản lý Đặt chỗ (Leader Sale)
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="success" size="md">Tổng khách: {totalMyPax} chỗ</Badge>
          <Badge variant="warning" size="md">Doanh số cá nhân: ${formatVNĐ(totalMyRev)}</Badge>
        </div>
      </div>

      {/* Month Navigator Bar for Tour List */}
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
              placeholder="Tìm theo mã (T001), tên tour, địa điểm..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F7FAF7] border border-[#E2E8E3] rounded-md text-[#17201A] placeholder:text-[#66736A]/70 focus:outline-none focus:border-[#166534] focus:bg-white transition-all"
            />
          </div>
        </div>
      </div>

      {monthFilteredTours.length === 0 ? (
        <TourEmptyMonthState onShowAll={handleToggleAll} />
      ) : filteredTours.length === 0 ? (
        <div className="py-8 text-center text-sm font-medium text-[#66736A] bg-white border border-[#E2E8E3] rounded-xl shadow-xs">
          Không tìm thấy tour phù hợp
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTours.map((t) => {
            const mySeats = t.slots.reduce((sum, s) => sum + s.custs.reduce((cSum, c) => cSum + c.seats, 0), 0);
            const { countLabel } = getTourScheduleInfo(t, monthFilter);

            return (
              <TourCard
                key={t.id}
                id={t.id}
                code={(t as any).code}
                title={t.name}
                location={t.loc}
                startDate={t.date}
                bookedPax={t.teamPax}
                maxPax={t.maxPax}
                carSlots={t.car_slots}
                bookedCarPax={t.booked_car_pax}
                carType={t.car_type}
                price={t.price}
                image={t.image}
                scheduleCountLabel={countLabel}
                status={t.status === 'done' ? 'done' : 'open'}
                statusLabel={t.status === 'done' ? 'Đã hoàn thành' : countLabel}
                mySeats={mySeats}
                onManage={() => handleSelectTour(t)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

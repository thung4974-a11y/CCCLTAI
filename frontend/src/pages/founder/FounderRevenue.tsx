import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { exportRevenueReport, exportCompletedToursReport } from '../../utils/excelExport';
import {
  splitAndGroupRevenueTours,
  extractVietnamDateOnly,
  formatToVietnameseDate,
} from '../../utils/dateFilter.util';
import { toursApi } from '../../lib/api';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import {
  DollarSign,
  TrendingUp,
  CreditCard,
  Download,
  Calendar,
  MapPin,
  Users,
  Search,
  FileSpreadsheet,
  Save,
  CheckCircle2,
  Clock,
  Sparkles,
  Receipt,
  Utensils,
  Package,
  Award,
  ShieldCheck,
  Truck,
  UserCheck,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export interface TourRevItem {
  id: number;
  schedule_id?: number;
  name: string;
  icon: string;
  loc: string;
  date: string;
  start_date?: string;
  end_date?: string;
  pax: number;
  max: number;
  price: number;
  revenue: number;
  paid_revenue: number;
  expected_revenue: number;
  remaining_revenue: number;
  cost: number;
  profit: number;
  status: 'done' | 'upcoming';
  is_done: boolean;
  guide: string;
  cost_food: number;
  cost_equipment: number;
  cost_medal: number;
  cost_insurance: number;
  cost_transport: number;
  cost_guide: number;
  cost_sale: number;
  sale_breakdown?: any[];
  costs_saved?: boolean;
  costs_saved_at?: string | null;
}

export default function FounderRevenue() {
  const { user } = useAuth();
  const isOps = (user?.role || '').toLowerCase() === 'operations';
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, true));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [tours, setTours] = useState<TourRevItem[]>([]);
  const [selectedTour, setSelectedTour] = useState<TourRevItem | null>(null);
  const [showSaleBreakdown, setShowSaleBreakdown] = useState(false);
  const [isSavingCosts, setIsSavingCosts] = useState(false);

  const updateMonth = (newYm: string) => {
    setCurrentYm(newYm);
    saveFinanceMonthSession(newYm);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (newYm === 'tat-ca') {
        next.set('thang', 'tat-ca');
      } else {
        next.set('thang', newYm);
      }
      return next;
    }, { replace: true });
  };

  const handleToggleAll = () => {
    if (currentYm === 'tat-ca') {
      const vn = getVietnamDateInfo();
      updateMonth(vn.currentYm);
    } else {
      updateMonth('tat-ca');
    }
  };

  const handleResetToday = () => {
    setSelectedDate(null);
    const vn = getVietnamDateInfo();
    updateMonth(vn.currentYm);
  };

  // Form edit state for admin cost categories (pure numbers)
  const [editFood, setEditFood] = useState<number>(0);
  const [editEquipment, setEditEquipment] = useState<number>(0);
  const [editMedal, setEditMedal] = useState<number>(0);
  const [editInsurance, setEditInsurance] = useState<number>(0);
  const [editTransport, setEditTransport] = useState<number>(0);
  const [editGuide, setEditGuide] = useState<number>(0);

  // Dot formatting helpers for currency inputs
  const formatWithDots = (val: string | number) => {
    if (val === undefined || val === null || val === '') return '0';
    const clean = String(val).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    if (!clean) return '0';
    return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };

  const parseDotsToNumber = (val: string) => {
    const clean = String(val).replace(/\D/g, '');
    return parseInt(clean, 10) || 0;
  };

  const fetchTours = async () => {
    try {
      const res = await toursApi.list();
      const serverTours = res.data?.data;
      if (Array.isArray(serverTours)) {
        const formatD = (dStr: string) => {
          if (!dStr) return '';
          if (dStr.includes('/')) return dStr;
          const parts = dStr.split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
        };

        const mapped: TourRevItem[] = serverTours.map((row: any) => {
          const breakdown = row.cost_breakdown || {};
          const isCompleted = row.status === 'completed' || row.status === 'done' || row.is_done;

          return {
            id: row.id,
            schedule_id: row.schedule_id || row.id,
            name: row.name || 'Tour Khám Phá',
            icon: row.icon || '⛰️',
            loc: row.location || 'Miền Bắc',
            date: formatD(row.start_date),
            start_date: row.start_date || '',
            end_date: row.end_date || '',
            pax: row.booked_pax !== undefined && row.booked_pax !== null
              ? Number(row.booked_pax)
              : (Array.isArray(row.custs) ? row.custs.length : 0),
            max: Number(row.max_pax) || 20,
            price: Number(row.base_price) || 2500000,
            revenue: row.paid_revenue !== undefined && row.paid_revenue !== null
              ? Number(row.paid_revenue)
              : (row.revenue !== undefined && row.revenue !== null ? Number(row.revenue) : 0),
            paid_revenue: row.paid_revenue !== undefined && row.paid_revenue !== null
              ? Number(row.paid_revenue)
              : (row.revenue !== undefined && row.revenue !== null ? Number(row.revenue) : 0),
            expected_revenue: row.expected_revenue !== undefined && row.expected_revenue !== null
              ? Number(row.expected_revenue)
              : (breakdown.expected_revenue !== undefined && breakdown.expected_revenue !== null
                ? Number(breakdown.expected_revenue)
                : (row.revenue !== undefined && row.revenue !== null ? Number(row.revenue) : 0)),
            remaining_revenue: row.remaining_revenue !== undefined && row.remaining_revenue !== null
              ? Number(row.remaining_revenue)
              : (breakdown.remaining_revenue !== undefined && breakdown.remaining_revenue !== null
                ? Number(breakdown.remaining_revenue)
                : 0),
            cost: Number(row.cost) || Number(breakdown.total_cost) || 0,
            profit: row.profit !== undefined && row.profit !== null ? Number(row.profit) : ((Number(row.paid_revenue ?? row.revenue) || 0) - (Number(row.cost) || 0)),
            status: isCompleted ? 'done' : 'upcoming',
            is_done: isCompleted,
            guide: row.guide_name || 'Chưa phân công',
            cost_food: Number(breakdown.food) || Number(row.cost_food) || 0,
            cost_equipment: Number(breakdown.equipment) || Number(row.cost_equipment) || 0,
            cost_medal: Number(breakdown.medal) || Number(row.cost_medal) || 0,
            cost_insurance: Number(breakdown.insurance) || Number(row.cost_insurance) || 0,
            cost_transport: Number(breakdown.transport) || Number(row.cost_transport) || 0,
            cost_guide: Number(breakdown.guide) || Number(row.cost_guide) || 0,
            cost_sale: Number(breakdown.sale) || Number(row.cost_sale) || 0,
            sale_breakdown: breakdown.sale_breakdown || row.sale_breakdown || [],
            costs_saved: Boolean(row.costs_saved),
            costs_saved_at: row.costs_saved_at || null,
          };
        });
        setTours(mapped);
      }
    } catch (e) {
      console.warn('Revenue tours fetch error:', e);
    }
  };

  useEffect(() => {
    fetchTours();
  }, []);

  const handleOpenDetail = (tour: TourRevItem) => {
    setSelectedTour(tour);
    setShowSaleBreakdown(false);
    setEditFood(Number(tour.cost_food) || 0);
    setEditEquipment(Number(tour.cost_equipment) || 0);
    setEditMedal(Number(tour.cost_medal) || 0);
    setEditInsurance(Number(tour.cost_insurance) || 0);
    setEditTransport(Number(tour.cost_transport) || 0);
    setEditGuide(Number(tour.cost_guide) || 0);
  };

  const handleSaveCosts = async () => {
    if (!selectedTour) return;
    try {
      setIsSavingCosts(true);
      const foodNum = editFood || 0;
      const equipNum = editEquipment || 0;
      const medalNum = editMedal || 0;
      const insNum = editInsurance || 0;
      const transNum = editTransport || 0;
      const guideNum = editGuide || 0;

      const scheduleId = selectedTour.schedule_id || selectedTour.id;
      await toursApi.updateScheduleCosts(scheduleId, {
        cost_food: foodNum,
        cost_equipment: equipNum,
        cost_medal: medalNum,
        cost_insurance: insNum,
        cost_transport: transNum,
        cost_guide_custom: guideNum,
      });

      const updatedTotalCost = foodNum + equipNum + medalNum + insNum + transNum + guideNum + (selectedTour.cost_sale || 0);
      const updatedProfit = selectedTour.revenue - updatedTotalCost;

      const updatedTour: TourRevItem = {
        ...selectedTour,
        cost_food: foodNum,
        cost_equipment: equipNum,
        cost_medal: medalNum,
        cost_insurance: insNum,
        cost_transport: transNum,
        cost_guide: guideNum,
        cost: updatedTotalCost,
        profit: updatedProfit,
        costs_saved: true,
        costs_saved_at: new Date().toISOString(),
      };

      setSelectedTour(updatedTour);
      setTours((prev) => prev.map((t) => (t.id === updatedTour.id && (t.schedule_id === updatedTour.schedule_id || !t.schedule_id) ? updatedTour : t)));

      toast.success('Đã lưu chi phí thực tế cho tour thành công!');
      fetchTours();
    } catch (err: any) {
      console.error('Save costs error:', err);
      toast.error(err.response?.data?.message || 'Có lỗi xảy ra khi lưu chi phí.');
    } finally {
      setIsSavingCosts(false);
    }
  };

  const monthTours = useMemo(() => {
    if (currentYm === 'tat-ca') return tours;
    return tours.filter((t) => {
      const ymd = extractVietnamDateOnly(t.start_date || t.date);
      return ymd && ymd.substring(0, 7) === currentYm;
    });
  }, [tours, currentYm]);

  useEffect(() => {
    if (selectedDate) {
      const el = document.getElementById(`tour-date-group-${selectedDate}`) || document.getElementById(`tour-date-group-costed-${selectedDate}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [selectedDate, currentYm]);

  const {
    filteredTours,
    uncostedGroups,
    costedGroups,
    totalCount,
    uncostedCount,
    costedCount,
  } = splitAndGroupRevenueTours(monthTours, null);

  // Top metric cards: company totals across displayed month tours (Option A: paid_amount basis)
  const totalRev = monthTours.reduce((sum, t) => sum + t.revenue, 0);
  const totalExpected = monthTours.reduce((sum, t) => sum + t.expected_revenue, 0);
  const totalRemaining = monthTours.reduce((sum, t) => sum + t.remaining_revenue, 0);
  const totalCost = monthTours.reduce((sum, t) => sum + t.cost, 0);
  const totalProfit = totalRev - totalCost;

  // Live preview totals in Modal (pure derived values, never overwriting input state)
  const previewFood = editFood || 0;
  const previewEquip = editEquipment || 0;
  const previewMedal = editMedal || 0;
  const previewIns = editInsurance || 0;
  const previewTrans = editTransport || 0;
  const previewGuide = selectedTour?.is_done ? (editGuide || 0) : (selectedTour?.cost_guide || 0);
  const previewSale = selectedTour?.cost_sale || 0;

  const modalTotalCost = selectedTour?.is_done
    ? (previewFood + previewEquip + previewMedal + previewIns + previewTrans + previewGuide + previewSale)
    : (selectedTour?.cost || 0);
  const modalProfit = selectedTour ? (selectedTour.revenue - modalTotalCost) : 0;

  const exportSuffix = currentYm === 'tat-ca' ? 'TatCa' : currentYm.replace('-', '_');
  const monthTitle = currentYm === 'tat-ca'
    ? 'TẤT CẢ CÁC THÁNG'
    : `THÁNG ${currentYm.split('-')[1]}/${currentYm.split('-')[0]}`;

  const handleExportCompletedChronological = () => {
    const completed = monthTours.filter((t) => t.is_done);
    if (completed.length === 0) {
      toast.warning('Chưa có tour nào ở trạng thái hoàn thành để xuất báo cáo.');
      return;
    }
    // Sort chronologically (earliest start_date first)
    const sorted = [...completed].sort((a, b) => {
      const dateA = a.start_date || a.date || '';
      const dateB = b.start_date || b.date || '';
      return dateA.localeCompare(dateB);
    });
    exportCompletedToursReport(
      sorted,
      `BaoCao_Tour_Hoan_Thanh_${exportSuffix}`,
      { isOperations: isOps, title: `BÁO CÁO TOUR HOÀN THÀNH - ${monthTitle}` }
    );
    toast.success(`Đã xuất báo cáo ${sorted.length} tour đã hoàn thành!`);
  };

  const handleExportRevenue = () => {
    exportRevenueReport(
      monthTours,
      { isOperations: isOps, title: `BÁO CÁO TỔNG KẾT TOUR - ${monthTitle}` },
      `BaoCao_Tour_${exportSuffix}`
    );
    toast.success(`Đã xuất báo cáo tổng kết tour (${monthTours.length} tour)!`);
  };

  const renderTourRow = (t: TourRevItem) => (
    <tr
      key={`${t.id}-${t.schedule_id}`}
      onClick={() => handleOpenDetail(t)}
      className="hover:bg-[#F7FAF7] cursor-pointer transition-colors"
    >
      <td className="py-3 px-4 font-semibold text-[#17201A]">
        <div className="flex items-center gap-2">
          <span className="text-base">{t.icon}</span>
          <div>
            <div>{t.name}</div>
            <div className="text-[11px] text-[#66736A] font-normal">
              {t.loc} · HDV: {t.guide}
            </div>
          </div>
        </div>
      </td>
      <td className="py-3 px-4 text-[#66736A] tabular-nums font-medium">
        {t.date}
      </td>
      <td className="py-3 px-4 font-medium text-[#17201A] tabular-nums">
        {t.pax}/{t.max} khách
      </td>
      <td className="py-3 px-4 font-bold text-[#17201A] tabular-nums">
        <div>{formatVNĐ(t.revenue)}</div>
        {t.remaining_revenue > 0 && (
          <div className="text-[10.5px] font-medium text-[#DC2626] mt-0.5">
            Còn thu: {formatVNĐ(t.remaining_revenue)}
          </div>
        )}
      </td>
      <td className="py-3 px-4 text-[#92400E] font-semibold tabular-nums">
        {formatVNĐ(t.cost)}
      </td>
      {!isOps && (
        <td className={`py-3 px-4 font-bold tabular-nums ${t.profit >= 0 ? 'text-[#166534]' : 'text-[#DC2626]'}`}>
          {formatVNĐ(t.profit)}
        </td>
      )}
      <td className="py-3 px-4">
        <Badge variant={t.is_done ? 'gray' : 'success'} dot size="xs">
          {t.is_done ? 'Đã hoàn thành' : 'Sắp tới'}
        </Badge>
      </td>
      <td className="py-3 px-4 text-right">
        <Button
          size="xs"
          variant="secondary"
          onClick={(e) => {
            e.stopPropagation();
            handleOpenDetail(t);
          }}
        >
          Xem
        </Button>
      </td>
    </tr>
  );

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#17201A] tracking-tight">
            Tổng Kết Tour & Báo Cáo Tài Chính
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Button
            variant="secondary"
            size="md"
            className="w-full sm:w-auto"
            onClick={handleExportCompletedChronological}
            icon={<Download className="w-4 h-4" />}
          >
            Xuất Excel Tour Hoàn Thành (Theo Thời Gian)
          </Button>
          <Button
            variant="primary"
            size="md"
            className="w-full sm:w-auto"
            onClick={handleExportRevenue}
            icon={<FileSpreadsheet className="w-4 h-4" />}
          >
            Xuất Excel Tổng Kết
          </Button>
        </div>
      </div>

      {/* MONTH NAVIGATOR */}
      <ScheduleMonthNavigator
        currentYm={currentYm}
        onChangeMonth={updateMonth}
        selectedDate={selectedDate}
        onSelectDate={(d) => setSelectedDate(d)}
        onResetToday={handleResetToday}
        onToggleAll={handleToggleAll}
        showAllButton={true}
      />

      {/* TOP METRICS */}
      <div className={`grid grid-cols-1 ${isOps ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3 sm:gap-4`}>
        <MetricCard
          label="Tổng doanh thu đã thu"
          value={formatVNĐ(totalRev)}
          subtext={
            totalRemaining > 0
              ? `Tổng đơn: ${formatVNĐ(totalExpected)} · Còn thu: ${formatVNĐ(totalRemaining)}`
              : `Tổng đơn: ${formatVNĐ(totalExpected)}`
          }
          icon={<DollarSign className="w-5 h-5" />}
          variant="green"
        />
        <MetricCard
          label="Tổng chi phí vận hành bóc tách"
          value={formatVNĐ(totalCost)}
          icon={<CreditCard className="w-5 h-5" />}
          variant="amber"
        />
        {!isOps && (
          <MetricCard
            label="Lợi nhuận ròng thực tế (Net Profit)"
            value={formatVNĐ(totalProfit)}
            subtext="Tính theo doanh thu đã thu − tổng chi phí"
            icon={<TrendingUp className="w-5 h-5" />}
            variant={totalProfit >= 0 ? 'green' : 'red'}
          />
        )}
      </div>

      {/* REVENUE DATA TABLE */}
      <div className="bg-white border border-[#E2E8E3] rounded-lg shadow-sm overflow-hidden">
        {/* Toolbar */}
        <div className="p-3 sm:p-3.5 border-b border-[#E2E8E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#F7FAF7]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-[#66736A]">
              Hiển thị <strong>{monthTours.length}</strong> tour
            </span>
            {selectedDate && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#166534] bg-[#DCFCE7] px-2.5 py-1 rounded-md font-medium border border-[#22C55E]/30">
                Đang cuộn tới ngày: {formatToVietnameseDate(selectedDate)}
                <button
                  type="button"
                  onClick={() => setSelectedDate(null)}
                  className="hover:text-red-600 font-bold ml-1 text-sm leading-none"
                  title="Bỏ chọn ngày"
                >
                  ×
                </button>
              </span>
            )}
          </div>
        </div>

        {/* Mobile Swipe Hint */}
        <div className="sm:hidden bg-[#ECFDF5] px-3 py-1 text-[11px] text-[#166534] font-medium text-center border-b border-[#E2E8E3]">
          Vuốt ngang bảng để xem đầy đủ cột
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#ECFDF5] border-b border-[#E2E8E3] text-[#166534]">
                <th className="py-3 px-4 font-semibold">Tên Tuyến Tour</th>
                <th className="py-3 px-4 font-semibold">Ngày Khởi Hành</th>
                <th className="py-3 px-4 font-semibold">Số Khách</th>
                <th className="py-3 px-4 font-semibold">Doanh Thu (Đã Thu)</th>
                <th className="py-3 px-4 font-semibold">Chi Phí</th>
                {!isOps && <th className="py-3 px-4 font-semibold">Lợi Nhuận</th>}
                <th className="py-3 px-4 font-semibold">Trạng Thái</th>
                <th className="py-3 px-4 font-semibold text-right">Chi Tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E3] bg-white">
              {monthTours.length === 0 ? (
                <tr>
                  <td colSpan={isOps ? 7 : 8} className="py-12 text-center text-xs text-[#66736A]">
                    {currentYm === 'tat-ca' ? 'Không có dữ liệu tour nào.' : 'Không có tour nào khởi hành trong tháng này.'}
                  </td>
                </tr>
              ) : (
                <>
                  {/* PHẦN 1: TOUR CHƯA NHẬP CHI PHÍ (SẮP XẾP THEO NGÀY TỪ SỚM ĐẾN MUỘN) */}
                  {uncostedGroups.map((group) => {
                    const isTarget = group.dateKey === selectedDate;
                    return (
                      <React.Fragment key={`uncosted-group-${group.dateKey}`}>
                        <tr
                          id={`tour-date-group-${group.dateKey}`}
                          className={`border-t-2 border-b transition-colors ${
                            isTarget
                              ? 'bg-[#DCFCE7] border-[#166534] ring-2 ring-[#166534]'
                              : 'bg-[#F0FDF4] border-[#BBF7D0]'
                          }`}
                        >
                          <td colSpan={isOps ? 7 : 8} className="py-2.5 px-4 text-xs font-bold text-[#166534]">
                            <div className="flex items-center gap-2">
                              <Calendar className="w-4 h-4 text-[#166534]" />
                              <span>{group.displayHeader}</span>
                              {isTarget && (
                                <span className="text-[10px] bg-[#166534] text-white px-2 py-0.5 rounded-full font-semibold">
                                  Ngày đang chọn
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                        {group.tours.map(renderTourRow)}
                      </React.Fragment>
                    );
                  })}

                  {/* PHẦN 2: TOUR ĐÃ NHẬP CHI PHÍ (Ở CUỐI CÙNG, TIÊU ĐỀ PHẦN RÕ RÀNG) */}
                  {costedGroups.length > 0 && (
                    <>
                      <tr className="bg-[#F8FAFC] border-t-4 border-b-2 border-[#CBD5E1]">
                        <td colSpan={isOps ? 7 : 8} className="py-3 px-4 text-xs font-bold text-[#334155] uppercase tracking-wider">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 text-[#166534]" />
                              <span className="text-[#0F172A]">ĐÃ NHẬP CHI PHÍ ({costedCount} tour)</span>
                            </div>
                            <span className="text-[11px] font-normal text-[#64748B] normal-case">
                              Các tour đã chốt và lưu chi phí thực tế vào hệ thống
                            </span>
                          </div>
                        </td>
                      </tr>
                      {costedGroups.map((group) => {
                        const isTarget = group.dateKey === selectedDate;
                        return (
                          <React.Fragment key={`costed-group-${group.dateKey}`}>
                            <tr
                              id={`tour-date-group-costed-${group.dateKey}`}
                              className={`border-t border-b transition-colors ${
                                isTarget
                                  ? 'bg-[#DCFCE7] border-[#166534] ring-2 ring-[#166534]'
                                  : 'bg-[#F1F5F9] border-[#E2E8F0]'
                              }`}
                            >
                              <td colSpan={isOps ? 7 : 8} className="py-2 px-4 text-xs font-semibold text-[#475569]">
                                <div className="flex items-center gap-2">
                                  <Calendar className="w-3.5 h-3.5 text-[#64748B]" />
                                  <span>{group.displayHeader}</span>
                                  <span className="text-[10px] bg-[#E2E8F0] text-[#475569] px-1.5 py-0.5 rounded font-medium">Đã lưu chi phí</span>
                                  {isTarget && (
                                    <span className="text-[10px] bg-[#166534] text-white px-2 py-0.5 rounded-full font-semibold">
                                      Ngày đang chọn
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {group.tours.map(renderTourRow)}
                          </React.Fragment>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CHI TIẾT 8 HẠNG MỤC TỔNG KẾT TOUR */}
      {selectedTour && (
        <Modal
          isOpen={!!selectedTour}
          onClose={() => setSelectedTour(null)}
          title={`Tổng Kết Chi Phí & Doanh Thu: ${selectedTour.name}`}
          maxWidth={showSaleBreakdown ? 'max-w-4xl' : 'max-w-2xl'}
        >
          <div className="space-y-4">
            {/* Tour Info Badges */}
            <div className="flex gap-2 flex-wrap pb-3 border-b border-[#E2E8E3]">
              <span className="text-xs px-2.5 py-1 rounded-md bg-[#F7FAF7] text-[#17201A] border border-[#E2E8E3] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#166534]" />
                Khởi hành: <strong>{selectedTour.date}</strong>
              </span>
              <span className="text-xs px-2.5 py-1 rounded-md bg-[#F7FAF7] text-[#17201A] border border-[#E2E8E3] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#166534]" />
                {selectedTour.loc}
              </span>
              <span className="text-xs px-2.5 py-1 rounded-md bg-[#F7FAF7] text-[#17201A] border border-[#E2E8E3] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#166534]" />
                HDV: <strong>{selectedTour.guide}</strong>
              </span>
              <Badge variant={selectedTour.is_done ? 'gray' : 'success'} dot size="sm">
                {selectedTour.is_done ? 'Đã hoàn thành' : 'Sắp diễn ra'}
              </Badge>
            </div>

            {/* Metric Cards */}
            <div className={`grid ${isOps ? 'grid-cols-2' : 'grid-cols-3'} gap-3`}>
              <MetricCard
                label="Doanh Thu Đã Thu"
                value={formatVNĐ(selectedTour.revenue)}
                subtext={`${selectedTour.pax} khách tham gia`}
                variant="green"
              />
              <MetricCard
                label="Tổng Chi Phí"
                value={formatVNĐ(modalTotalCost)}
                variant="amber"
              />
              {!isOps && (
                <MetricCard
                  label="Lợi Nhuận Ròng"
                  value={formatVNĐ(modalProfit)}
                  variant={modalProfit >= 0 ? 'green' : 'red'}
                />
              )}
            </div>

            {/* Đối soát Tổng giá trị đơn / Đã thu / Còn phải thu */}
            <div className="grid grid-cols-3 gap-2.5 p-3 bg-[#F7FAF7] border border-[#E2E8E3] rounded-lg text-xs">
              <div>
                <span className="text-[11px] text-[#66736A] block">Tổng giá trị đơn</span>
                <span className="font-semibold text-[#17201A] tabular-nums">
                  {formatVNĐ(selectedTour.expected_revenue)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#166534] block">Đã thu thực tế</span>
                <span className="font-bold text-[#166534] tabular-nums">
                  {formatVNĐ(selectedTour.revenue)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#66736A] block">Còn phải thu</span>
                <span className={`font-bold tabular-nums ${selectedTour.remaining_revenue > 0 ? 'text-[#DC2626]' : 'text-[#166534]'}`}>
                  {formatVNĐ(selectedTour.remaining_revenue)}
                </span>
              </div>
            </div>

            {/* BẢNG 8 HẠNG MỤC CHI PHÍ CHI TIẾT */}
            <div className="bg-[#F7FAF7] border border-[#E2E8E3] rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#17201A] uppercase tracking-wide flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-[#166534]" />
                  <span>Bảng Bóc Tách 8 Hạng Mục Chi Phí & Vận Hành</span>
                </div>
                <div className="text-xs font-semibold text-[#166534] bg-[#DCFCE7] px-2.5 py-0.5 rounded">
                  Tổng: {formatVNĐ(modalTotalCost)}
                </div>
              </div>

              {!selectedTour.is_done && (
                <div className="p-2.5 bg-[#FEF3C7] border border-[#FDE68A] rounded-md text-[11.5px] text-[#92400E] flex items-center gap-2">
                  <Clock className="w-4 h-4 shrink-0 text-[#D97706]" />
                  <span>
                    Tour đang trong trạng thái sắp diễn ra. Admin sẽ nhập chi phí thực tế (Ăn uống, Vật dụng, Huy chương, Đi lại, Bảo hiểm) sau khi tour hoàn thành.
                  </span>
                </div>
              )}

              <div className="divide-y divide-[#E2E8E3] text-xs bg-white rounded-md border border-[#E2E8E3] overflow-hidden">
                {/* 1. Số lượng khách */}
                <div className="flex items-center justify-between p-3 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#166534]" />
                    <span className="font-semibold text-[#17201A]">1. Số lượng khách</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#166534] bg-[#DCFCE7] px-2.5 py-0.5 rounded text-xs">
                      {selectedTour.pax} khách
                    </span>
                    <span className="text-[11px] text-[#66736A]">/ {selectedTour.max} chỗ tối đa</span>
                  </div>
                </div>

                {/* 2. Ăn uống */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 gap-2 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <Utensils className="w-4 h-4 text-[#D97706]" />
                    <div>
                      <div className="font-medium text-[#17201A]">2. Ăn uống</div>
                      <div className="text-[10.5px] text-[#66736A]">Chi phí thực đơn & ẩm thực địa phương</div>
                    </div>
                  </div>
                  {selectedTour.is_done ? (
                    <div className="w-full sm:w-48 flex items-center justify-end gap-1.5">
                      <MoneyInput
                        value={editFood}
                        onChange={(_, val) => setEditFood(val)}
                        placeholder="0"
                        className="text-right font-semibold text-xs py-1"
                      />
                      <span className="text-xs text-[#66736A] font-semibold shrink-0">VNĐ</span>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#17201A] tabular-nums">
                      {formatVNĐ(selectedTour.cost_food)}
                    </span>
                  )}
                </div>

                {/* 3. Vật dụng */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 gap-2 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#2563EB]" />
                    <div>
                      <div className="font-medium text-[#17201A]">3. Vật dụng</div>
                      <div className="text-[10.5px] text-[#66736A]">Dụng cụ trekking, porter, lều trại, y tế</div>
                    </div>
                  </div>
                  {selectedTour.is_done ? (
                    <div className="w-full sm:w-48 flex items-center justify-end gap-1.5">
                      <MoneyInput
                        value={editEquipment}
                        onChange={(_, val) => setEditEquipment(val)}
                        placeholder="0"
                        className="text-right font-semibold text-xs py-1"
                      />
                      <span className="text-xs text-[#66736A] font-semibold shrink-0">VNĐ</span>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#17201A] tabular-nums">
                      {formatVNĐ(selectedTour.cost_equipment)}
                    </span>
                  )}
                </div>

                {/* 4. Huy chương */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 gap-2 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#D97706]" />
                    <div>
                      <div className="font-medium text-[#17201A]">4. Huy chương</div>
                      <div className="text-[10.5px] text-[#66736A]">Huy chương hoàn thành tuyến & khắc tên</div>
                    </div>
                  </div>
                  {selectedTour.is_done ? (
                    <div className="w-full sm:w-48 flex items-center justify-end gap-1.5">
                      <MoneyInput
                        value={editMedal}
                        onChange={(_, val) => setEditMedal(val)}
                        placeholder="0"
                        className="text-right font-semibold text-xs py-1"
                      />
                      <span className="text-xs text-[#66736A] font-semibold shrink-0">VNĐ</span>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#17201A] tabular-nums">
                      {formatVNĐ(selectedTour.cost_medal)}
                    </span>
                  )}
                </div>

                {/* 5. Bảo hiểm */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 gap-2 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#166534]" />
                    <div>
                      <div className="font-medium text-[#17201A]">5. Bảo hiểm</div>
                      <div className="text-[10.5px] text-[#66736A]">Bảo hiểm du lịch mạo hiểm & cứu hộ</div>
                    </div>
                  </div>
                  {selectedTour.is_done ? (
                    <div className="w-full sm:w-48 flex items-center justify-end gap-1.5">
                      <MoneyInput
                        value={editInsurance}
                        onChange={(_, val) => setEditInsurance(val)}
                        placeholder="0"
                        className="text-right font-semibold text-xs py-1"
                      />
                      <span className="text-xs text-[#66736A] font-semibold shrink-0">VNĐ</span>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#17201A] tabular-nums">
                      {formatVNĐ(selectedTour.cost_insurance)}
                    </span>
                  )}
                </div>

                {/* 6. Đi lại */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 gap-2 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#4F46E5]" />
                    <div>
                      <div className="font-medium text-[#17201A]">6. Đi lại</div>
                      <div className="text-[10.5px] text-[#66736A]">Xe ô tô du lịch đưa đón & trung chuyển</div>
                    </div>
                  </div>
                  {selectedTour.is_done ? (
                    <div className="w-full sm:w-48 flex items-center justify-end gap-1.5">
                      <MoneyInput
                        value={editTransport}
                        onChange={(_, val) => setEditTransport(val)}
                        placeholder="0"
                        className="text-right font-semibold text-xs py-1"
                      />
                      <span className="text-xs text-[#66736A] font-semibold shrink-0">VNĐ</span>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#17201A] tabular-nums">
                      {formatVNĐ(selectedTour.cost_transport)}
                    </span>
                  )}
                </div>

                {/* 7. Hướng dẫn viên */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 gap-2 hover:bg-[#F9FAF9]">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#059669]" />
                    <div>
                      <div className="font-semibold text-[#17201A]">7. Hướng dẫn viên</div>
                      <div className="text-[10.5px] text-[#66736A]">
                        Công tác phí các HDV điều khiển tour ({selectedTour.guide})
                      </div>
                    </div>
                  </div>
                  {selectedTour.is_done ? (
                    <div className="w-full sm:w-48 flex items-center justify-end gap-1.5">
                      <MoneyInput
                        value={editGuide}
                        onChange={(_, val) => setEditGuide(val)}
                        placeholder="0"
                        className="text-right font-semibold text-xs py-1"
                      />
                      <span className="text-xs text-[#66736A] font-semibold shrink-0">VNĐ</span>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#17201A] tabular-nums">
                      {formatVNĐ(selectedTour.cost_guide)}
                    </span>
                  )}
                </div>

                {/* 8. Sale (Tự động tính) */}
                <div className="p-3 hover:bg-[#F9FAF9] transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-[#D97706]" />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-[#17201A]">8. Sale</span>
                          <span className="text-[10px] px-1.5 py-0.5 bg-[#FEF3C7] text-[#92400E] font-semibold rounded">
                            Tự động tính
                          </span>
                          {selectedTour.sale_breakdown && selectedTour.sale_breakdown.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowSaleBreakdown(!showSaleBreakdown)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#0D7A5F] hover:text-[#0A5D48] font-medium bg-[#E8F5F1] hover:bg-[#D5EFE7] px-2 py-0.5 rounded transition-colors"
                            >
                              <span>{showSaleBreakdown ? 'Ẩn bảng chi tiết' : `Xem chi tiết (${selectedTour.sale_breakdown.length} người)`}</span>
                              {showSaleBreakdown ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                          )}
                        </div>
                        <div className="text-[10.5px] text-[#66736A]">
                          Tổng hoa hồng chi trả cho các chuyên viên Sale (bao gồm hoa hồng cá nhân và hoa hồng đội nhóm của trưởng nhóm)
                        </div>
                      </div>
                    </div>
                    <span className="font-bold text-[#17201A] tabular-nums text-sm shrink-0">
                      {formatVNĐ(previewSale)}
                    </span>
                  </div>

                  {/* BẢNG CHI TIẾT HOA HỒNG TỪNG NHÂN SỰ TRONG TOUR */}
                  {showSaleBreakdown && selectedTour.sale_breakdown && selectedTour.sale_breakdown.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-[#E8ECE9] space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#17201A]">
                        <span>Bảng phân bổ chi tiết hoa hồng Sale theo tour:</span>
                        <span className="text-[11px] text-[#66736A] font-normal">
                          {selectedTour.sale_breakdown.length} nhân sự tham gia
                        </span>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-[#E2E8E3] bg-white">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="bg-[#F8FAF9] text-[#4A5568] border-b border-[#E2E8E3]">
                              <th className="py-2 px-2.5 font-semibold">Nhân sự</th>
                              <th className="py-2 px-2 font-semibold">Cấp bậc</th>
                              <th className="py-2 px-2 font-semibold">Đội nhóm</th>
                              <th className="py-2 px-2 text-right font-semibold">DT đã thu (cá nhân)</th>
                              <th className="py-2 px-2 text-right font-semibold">HH cá nhân</th>
                              <th className="py-2 px-2 text-right font-semibold">DT đã thu (nhóm)</th>
                              <th className="py-2 px-2 text-right font-semibold">HH đội nhóm</th>
                              <th className="py-2 px-2.5 text-right font-bold text-[#0D7A5F]">Tổng hoa hồng</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F0F2F0]">
                            {selectedTour.sale_breakdown.map((r: any) => (
                              <tr key={r.userId} className="hover:bg-[#F9FAF9]">
                                <td className="py-2 px-2.5 font-medium text-[#17201A]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>{r.name}</span>
                                    {r.isLeader && (
                                      <span className="text-[9.5px] px-1 py-0.2 bg-[#FEF3C7] text-[#92400E] font-medium rounded">
                                        Trưởng nhóm
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2 px-2 text-[#4A5568] whitespace-nowrap">
                                  {r.rankName || r.level || '—'}
                                </td>
                                <td className="py-2 px-2 text-[#4A5568] whitespace-nowrap">
                                  {r.teamName || '—'}
                                </td>
                                <td className="py-2 px-2 text-right tabular-nums text-[#17201A]">
                                  {r.personalRevenue > 0 ? formatVNĐ(r.personalRevenue) : '0đ'}
                                </td>
                                <td className="py-2 px-2 text-right tabular-nums text-[#17201A]">
                                  {r.personalCommission > 0 ? (
                                    <span>
                                      {formatVNĐ(r.personalCommission)}
                                      <span className="text-[10px] text-[#66736A] ml-1">({r.personalRatePercent})</span>
                                    </span>
                                  ) : '0đ'}
                                </td>
                                <td className="py-2 px-2 text-right tabular-nums text-[#17201A]">
                                  {r.teamRevenueEligible > 0 ? formatVNĐ(r.teamRevenueEligible) : '—'}
                                </td>
                                <td className="py-2 px-2 text-right tabular-nums text-[#17201A]">
                                  {r.teamCommission > 0 ? (
                                    <span className="text-[#D97706] font-medium">
                                      {formatVNĐ(r.teamCommission)}
                                      <span className="text-[10px] text-[#66736A] ml-1">({r.teamRatePercent})</span>
                                    </span>
                                  ) : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-bold tabular-nums text-[#0D7A5F]">
                                  {formatVNĐ(r.totalCommission)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-[#F8FAF9] font-bold text-[#17201A] border-t border-[#E2E8E3]">
                              <td colSpan={3} className="py-2 px-2.5 text-left text-[11px]">
                                Tổng cộng ({selectedTour.sale_breakdown.length} nhân sự):
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums text-[11px]">
                                {formatVNĐ(selectedTour.sale_breakdown.reduce((s: number, r: any) => s + (r.personalRevenue || 0), 0))}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums text-[11px]">
                                {formatVNĐ(selectedTour.sale_breakdown.reduce((s: number, r: any) => s + (r.personalCommission || 0), 0))}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums text-[11px]">
                                {formatVNĐ(selectedTour.sale_breakdown.reduce((s: number, r: any) => s + (r.teamRevenueEligible || 0), 0))}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums text-[11px] text-[#D97706]">
                                {formatVNĐ(selectedTour.sale_breakdown.reduce((s: number, r: any) => s + (r.teamCommission || 0), 0))}
                              </td>
                              <td className="py-2 px-2.5 text-right tabular-nums text-xs text-[#0D7A5F]">
                                {formatVNĐ(previewSale)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-col sm:flex-row justify-between items-center pt-3 border-t border-[#E2E8E3] gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  exportCompletedToursReport(
                    [selectedTour],
                    `TourOS_Tong_Ket_${selectedTour.name.replace(/\s+/g, '_')}`,
                    { isOperations: isOps }
                  )
                }
                icon={<Download className="w-3.5 h-3.5" />}
              >
                Xuất Excel Tour Này
              </Button>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <Button size="sm" variant="secondary" onClick={() => setSelectedTour(null)}>
                  Đóng
                </Button>
                {selectedTour.is_done && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleSaveCosts}
                    disabled={isSavingCosts}
                    icon={<Save className="w-3.5 h-3.5" />}
                  >
                    {isSavingCosts ? 'Đang lưu...' : 'Lưu Chi Phí Thực Tế'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

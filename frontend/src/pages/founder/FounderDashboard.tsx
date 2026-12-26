import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { MetricCard } from '../../components/ui/MetricCard';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { RevenueBarChart, BarData } from '../../components/ui/RevenueBarChart';
import { TourCalendar, CalendarTour, isTourRunningOnDay, getVietnamTodayString } from '../../components/ui/TourCalendar';
import { DashboardMonthNavigator } from '../../components/ui/DashboardMonthNavigator';
import { BusinessAnalyticsBlock } from '../../components/dashboard/BusinessAnalyticsBlock';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { exportRevenueReport, exportCustomerList, exportToursList } from '../../utils/excelExport';
import { dashboardApi } from '../../lib/api';
import {
  TrendingUp,
  DollarSign,
  Users,
  Compass,
  Calendar,
  ShieldCheck,
  Award,
  ArrowUpRight,
  PieChart,
  UserPlus,
  CreditCard,
  MapPin,
  Clock,
  Sparkles,
  FileCheck,
  CheckCircle2,
  Download,
} from 'lucide-react';

interface TourDetailModalData {
  id: number;
  schedule_id?: number;
  name: string;
  icon: string;
  date: string;
  endDate: string;
  rawStartDate?: string;
  rawEndDate?: string;
  loc: string;
  guide: string;
  pax: number;
  maxPax: number;
  price: number;
  paidRevenue?: number;
  remainingRevenue?: number;
  revenue?: number;
  cost?: number;
  status: string;
  customers: Array<{ name: string; phone: string; seats: number; pay: string }>;
  [key: string]: any;
}

export default function FounderDashboard() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isOperations = user?.role === 'operations';
  const [currentTime, setCurrentTime] = useState('');
  const [selectedTour, setSelectedTour] = useState<TourDetailModalData | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<{ message: string; code?: string } | null>(null);

  // Month navigation & URL state
  const [searchParams, setSearchParams] = useSearchParams();
  const vnNow = getVietnamDateInfo();
  const thangParam = searchParams.get('thang');
  const namParam = searchParams.get('nam');

  const isYearMode = thangParam === 'ca-nam';
  let selectedYear = vnNow.year;
  let selectedMonth = vnNow.month;

  if (isYearMode) {
    selectedYear = namParam ? parseInt(namParam, 10) : vnNow.year;
    if (isNaN(selectedYear)) selectedYear = vnNow.year;
  } else if (thangParam && /^\d{4}-\d{2}$/.test(thangParam)) {
    const [yStr, mStr] = thangParam.split('-');
    const py = parseInt(yStr, 10);
    const pm = parseInt(mStr, 10);
    if (!isNaN(py) && !isNaN(pm) && pm >= 1 && pm <= 12) {
      selectedYear = py;
      selectedMonth = pm;
    }
  }

  const calendarMonth = selectedMonth;
  const calendarYear = selectedYear;
  const currentDay = parseInt(vnNow.todayStr.split('-')[2], 10) || 1;
  const [selectedDay, setSelectedDay] = useState<number>(currentDay);

  // Live Database Metrics State
  const [metrics, setMetrics] = useState({
    revenue: 0,
    cost: 0,
    profit: 0,
    profitMargin: '0.0',
    totalCustomers: 0,
    totalPax: 0,
    totalTours: 0,
    activeTours: 0,
    revolvingFund: 0,
    totalEmployees: 1,
    avgKpi: 100,
    prevMonthRevenue: 0,
    yearRevenue: 0,
    expectedRevenue: 0,
    paidRevenue: 0,
    debtPrevious: 0,
    debtInPeriod: 0,
    debtTotal: 0,
  });

  const [monthRevData, setMonthRevData] = useState<BarData[]>([
    { label: 'T1', value: 0, displayValue: '' },
    { label: 'T2', value: 0, displayValue: '' },
    { label: 'T3', value: 0, displayValue: '' },
    { label: 'T4', value: 0, displayValue: '' },
    { label: 'T5', value: 0, displayValue: '' },
    { label: 'T6', value: 0, displayValue: '' },
    { label: 'T7', value: 0, displayValue: '' },
    { label: 'T8', value: 0, displayValue: '' },
    { label: 'T9', value: 0, displayValue: '' },
    { label: 'T10', value: 0, displayValue: '' },
    { label: 'T11', value: 0, displayValue: '' },
    { label: 'T12', value: 0, displayValue: '' },
  ]);

  const [upcomingTours, setUpcomingTours] = useState<any[]>([]);
  const [currentTourPage, setCurrentTourPage] = useState(1);
  const TOURS_PER_PAGE = 5;

  useEffect(() => {
    setCurrentTourPage(1);
  }, [upcomingTours]);

  const totalUpcomingTours = upcomingTours.length;
  const totalUpcomingPages = Math.ceil(totalUpcomingTours / TOURS_PER_PAGE);
  const paginatedUpcomingTours = upcomingTours.slice(
    (currentTourPage - 1) * TOURS_PER_PAGE,
    currentTourPage * TOURS_PER_PAGE
  );

  const getPaginationRange = (current: number, total: number) => {
    if (total <= 5) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    if (current <= 3) {
      return [1, 2, 3, 4, '...', total];
    }
    if (current >= total - 2) {
      return [1, '...', total - 3, total - 2, total - 1, total];
    }
    return [1, '...', current - 1, current, current + 1, '...', total];
  };
  const [calendarTours, setCalendarTours] = useState<CalendarTour[]>([]);

  // Handlers for month navigation
  const handleMonthChange = (ym: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('thang', ym);
    params.delete('nam');
    setSearchParams(params);
  };

  const handleSelectCurrentMonth = () => {
    const params = new URLSearchParams(searchParams);
    params.set('thang', `${vnNow.year}-${String(vnNow.month).padStart(2, '0')}`);
    params.delete('nam');
    setSearchParams(params);
  };

  const handleToggleYearMode = () => {
    const params = new URLSearchParams(searchParams);
    if (isYearMode) {
      params.set('thang', `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`);
      params.delete('nam');
    } else {
      params.set('thang', 'ca-nam');
      params.set('nam', String(selectedYear));
    }
    setSearchParams(params);
  };

  // Fetch Live Database Metrics by selected month / year
  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      setApiError(null);
      const queryParams: any = {
        year: selectedYear,
      };
      if (isYearMode) {
        queryParams.mode = 'year';
        queryParams.month = 'ca-nam';
      } else {
        queryParams.mode = 'month';
        queryParams.month = selectedMonth;
      }
      const res = await dashboardApi.getFounderOverview(queryParams);
      if (res.data?.data) {
        const d = res.data.data;
        if (d.metrics) {
          setMetrics(d.metrics);
        }
        if (Array.isArray(d.monthRevData)) {
          setMonthRevData(d.monthRevData);
        }
        if (Array.isArray(d.upcomingTours)) {
          setUpcomingTours(d.upcomingTours);
        }
        if (Array.isArray(d.calendarTours)) {
          setCalendarTours(d.calendarTours);
        }
      }
    } catch (err: any) {
      console.warn('Dashboard fetch error:', err);
      const errorMsg = err.response?.data?.error || err.message || 'Không thể kết nối đến máy chủ.';
      const errorCode = err.response?.data?.errorCode || (err.response?.status ? `HTTP ${err.response.status}` : 'ERR_NETWORK');
      setApiError({ message: errorMsg, code: errorCode });
      toast.error(`Lỗi tải Dashboard: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [selectedYear, selectedMonth, isYearMode]);

  useEffect(() => {
    const updateTime = () => {
      setCurrentTime(
        new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 30000);
    return () => clearInterval(timer);
  }, []);

  const formatM = (num: number) => formatVNĐ(num);

  const todayStr = getVietnamTodayString();

  // Filter tours running on the selected day from calendarTours (all tours of the month)
  const toursOnSelectedDay: TourDetailModalData[] = (calendarTours as any[]).filter((t) =>
    isTourRunningOnDay(t, selectedDay, calendarMonth, calendarYear)
  );

  const handlePrevMonth = () => {
    let newM = calendarMonth - 1;
    let newY = calendarYear;
    if (newM < 1) {
      newM = 12;
      newY -= 1;
    }
    handleMonthChange(`${newY}-${String(newM).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    let newM = calendarMonth + 1;
    let newY = calendarYear;
    if (newM > 12) {
      newM = 1;
      newY += 1;
    }
    handleMonthChange(`${newY}-${String(newM).padStart(2, '0')}`);
  };

  // Real comparison calculation for revenue vs previous month
  const prevMonthRev = metrics.prevMonthRevenue || 0;
  const hasValidPrevComparison = !isYearMode && prevMonthRev > 0;
  const revDiffPercent = hasValidPrevComparison
    ? (((metrics.revenue - prevMonthRev) / prevMonthRev) * 100).toFixed(1)
    : null;

  return (
    <div className="space-y-6">
      {/* HEADER SECTION */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-[#17201A] tracking-tight">
              Bảng Điều Hành Trung Tâm
            </h1>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#166534] border border-[#22C55E]/30">
              <span className="w-1.5 h-1.5 rounded-full bg-[#166534] animate-pulse" />
              Live DB
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <div className="text-xs font-semibold text-[#17201A]">
              Hà Nội · {currentTime || '10:00'}
            </div>
            <div className="text-[11px] text-[#66736A]">
              {new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}
            </div>
          </div>
          {!isOperations && (
            <Button
              size="sm"
              variant="primary"
              icon={<Download className="w-4 h-4" />}
              onClick={() =>
                exportRevenueReport(
                  monthRevData,
                  {
                    isOperations,
                    receivablesSummary: {
                      periodLabel: isYearMode ? `Năm ${selectedYear}` : `Tháng ${selectedMonth}/${selectedYear}`,
                      expectedRevenue: metrics.expectedRevenue || 0,
                      paidRevenue: metrics.paidRevenue || 0,
                      debtPrevious: metrics.debtPrevious || 0,
                      debtInPeriod: metrics.debtInPeriod || 0,
                      debtTotal: metrics.debtTotal || 0,
                    },
                  },
                  isYearMode
                    ? `TourOS_Bao_Cao_Doanh_Thu_Nam_${selectedYear}`
                    : `TourOS_Bao_Cao_Doanh_Thu_Thang_${selectedMonth}_${selectedYear}`
                )
              }
            >
              Xuất Báo Cáo
            </Button>
          )}
        </div>
      </div>

      {/* MONTH NAVIGATOR (DIRECTLY BELOW HEADER) */}
      <DashboardMonthNavigator
        currentYm={isYearMode ? 'ca-nam' : `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        isYearMode={isYearMode}
        onChangeMonth={handleMonthChange}
        onSelectCurrentMonth={handleSelectCurrentMonth}
        onToggleYearMode={handleToggleYearMode}
      />

      {apiError && (
        <ErrorState
          title="Không thể tải dữ liệu Dashboard Founder"
          message={apiError.message}
          errorCode={apiError.code}
          onRetry={fetchDashboardData}
        />
      )}

      {!isOperations && (
        <>
          {/* METRIC GRID 1 (4 PRIMARY FINANCIAL CARDS) */}
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <MetricCard
              label="Doanh thu thực tế"
              value={formatM(metrics.revenue)}
              trend={revDiffPercent !== null ? (Number(revDiffPercent) >= 0 ? 'up' : 'down') : (metrics.revenue > 0 ? 'up' : 'neutral')}
              trendValue={revDiffPercent !== null ? `${Number(revDiffPercent) >= 0 ? '+' : ''}${revDiffPercent}%` : undefined}
              icon={<DollarSign className="w-5 h-5" />}
              variant="green"
            />
            <MetricCard
              label="Tổng chi phí"
              value={formatM(metrics.cost)}
              icon={<CreditCard className="w-5 h-5" />}
              variant="default"
            />
            <MetricCard
              label="Lợi nhuận ròng"
              value={formatM(metrics.profit)}
              subtext={metrics.profitMargin === '—' ? 'Tỷ suất —' : `Tỷ suất ${metrics.profitMargin}%`}
              trend={metrics.profitMargin === '—' ? 'neutral' : (Number(metrics.profitMargin) >= 0 ? 'up' : 'down')}
              trendValue={metrics.profitMargin === '—' ? '—' : `${metrics.profitMargin}%`}
              icon={<TrendingUp className="w-5 h-5" />}
              variant={metrics.profit >= 0 ? 'green' : 'red'}
              valueClassName={metrics.profit < 0 ? 'text-[#DC2626]' : undefined}
            />
            <MetricCard
              label="Tổng số khách hàng"
              value={`${metrics.totalCustomers} khách`}
              icon={<Users className="w-5 h-5" />}
              variant="amber"
            />
          </div>

          {/* METRIC GRID 2 (4 SECONDARY KPI CARDS) */}
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <MetricCard
              label="Tour khai thác"
              value={`${metrics.totalTours} tour`}
              subtext={`${metrics.activeTours} đang chạy · ${Math.max(0, metrics.totalTours - metrics.activeTours)} hoàn thành`}
              icon={<Compass className="w-5 h-5" />}
              variant="green"
            />
            <MetricCard
              label="Quỹ xoay vòng 20%"
              value={formatM(metrics.revolvingFund)}
              icon={<ShieldCheck className="w-5 h-5" />}
              variant="amber"
            />
            <MetricCard
              label="Tổng nhân sự"
              value={`${metrics.totalEmployees} người`}
              icon={<Users className="w-5 h-5" />}
              variant="blue"
            />
            <MetricCard
              label="Tổng lượt khách"
              value={`${metrics.totalPax || metrics.totalCustomers} khách`}
              icon={<Award className="w-5 h-5" />}
              variant="green"
            />
          </div>

          {/* METRIC GRID 3 (RECEIVABLES & EXPECTED REVENUE) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
            <MetricCard
              label="Doanh thu dự kiến"
              value={formatM(metrics.expectedRevenue || 0)}
              subtext={`Đã thu ${formatVNĐ(metrics.paidRevenue || 0)}`}
              icon={<TrendingUp className="w-5 h-5" />}
              variant="green"
            />
            <MetricCard
              label="Dư nợ"
              value={formatM(metrics.debtTotal || 0)}
              valueClassName="text-[#DC2626]"
              subtext={`Kỳ trước ${formatVNĐ(metrics.debtPrevious || 0)} · Phát sinh ${formatVNĐ(metrics.debtInPeriod || 0)}`}
              icon={<CreditCard className="w-5 h-5" />}
              variant="red"
            />
          </div>
        </>
      )}

      {/* BUSINESS ANALYTICS BLOCK (FOUNDER ONLY) */}
      {!isOperations && (
        <BusinessAnalyticsBlock
          topMonth={isYearMode ? 'ca-nam' : `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
          topYear={selectedYear}
        />
      )}

      {/* TWO COLUMNS: 12-MONTH REVENUE & UPCOMING TOURS */}
      <div className={`grid grid-cols-1 ${!isOperations ? 'lg:grid-cols-2' : ''} gap-6 items-stretch`}>
        {!isOperations && (
          <Card
            className="h-full flex flex-col"
            title="Doanh thu theo tháng (M)"
          >
            <div className="flex-1 flex flex-col justify-between pt-2">
              <RevenueBarChart
                data={monthRevData}
                height={200}
                selectedMonthNum={!isYearMode ? selectedMonth : undefined}
                onSelectMonth={(m) => handleMonthChange(`${selectedYear}-${String(m).padStart(2, '0')}`)}
              />

              {/* Financial Quick Summary */}
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#E2E8E3] text-center">
                <div className="bg-[#F8FAF8] rounded-md p-2">
                  <span className="text-[11px] text-[#66736A] block">Tổng doanh thu năm</span>
                  <span className="text-xs font-bold text-[#166534] tabular-nums">
                    {formatVNĐ(metrics.yearRevenue || metrics.revenue)}
                  </span>
                </div>
                <div className="bg-[#F8FAF8] rounded-md p-2">
                  <span className="text-[11px] text-[#66736A] block">Tháng đạt đỉnh</span>
                  <span className="text-xs font-bold text-[#17201A]">
                    {(() => {
                      const maxMonth = [...monthRevData].sort((a, b) => b.value - a.value)[0];
                      return maxMonth && maxMonth.value > 0 ? `${maxMonth.label} (${maxMonth.value}M)` : 'Chưa có';
                    })()}
                  </span>
                </div>
                <div className="bg-[#F8FAF8] rounded-md p-2">
                  <span className="text-[11px] text-[#66736A] block">Tháng hiện tại</span>
                  <span className="text-xs font-bold text-[#166534]">
                    {(() => {
                      const cur = monthRevData.find((m) => m.isCurrent);
                      return cur ? `${cur.label} (${cur.displayValue || `${cur.value}M`})` : `T${vnNow.month}`;
                    })()}
                  </span>
                </div>
              </div>
            </div>
          </Card>
        )}

        <Card
          className="h-full flex flex-col"
          title={isYearMode ? `Tour năm ${selectedYear}` : `Tour tháng ${selectedMonth}/${selectedYear}`}
          action={
            <Button
              size="xs"
              variant="secondary"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() =>
                exportToursList(
                  upcomingTours,
                  { isOperations },
                  isYearMode
                    ? `TourOS_Danh_Sach_Tour_Nam_${selectedYear}`
                    : `TourOS_Danh_Sach_Tour_Thang_${selectedMonth}_${selectedYear}`
                )
              }
            >
              Xuất Excel ({upcomingTours.length})
            </Button>
          }
        >
          <div className="flex-1 flex flex-col justify-between">
            {/* TOURS LIST: 5 PER PAGE */}
            <div className="space-y-2.5 min-h-[340px]">
              {paginatedUpcomingTours.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#66736A]">
                  Không có tour
                </div>
              ) : (
                paginatedUpcomingTours.map((t) => (
                  <div
                    key={t.schedule_id || `${t.id}-${t.date}-${t.schedule_label || ''}`}
                    onClick={() => setSelectedTour(t)}
                    className="flex items-center justify-between p-2.5 sm:p-3 rounded-lg border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F7FAF7] transition-all cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-md bg-[#DCFCE7] text-[#166534] flex flex-col items-center justify-center font-bold leading-none border border-[#22C55E]/30 shrink-0">
                        <span className="text-[10px] uppercase">
                          {t.date && typeof t.date === 'string' && t.date.includes('/') ? `T${t.date.split('/')[1]}` : `T${calendarMonth}`}
                        </span>
                        <span className="text-sm">
                          {t.date && typeof t.date === 'string' && t.date.includes('/') ? t.date.split('/')[0] : (t.date || '--')}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-semibold text-xs sm:text-sm text-[#17201A] group-hover:text-[#166534] transition-colors truncate max-w-[200px] sm:max-w-[280px]">
                          {t.name}
                          {t.schedule_label ? (
                            <span className="text-[11px] font-normal text-[#66736A] ml-1.5">
                              ({t.schedule_label})
                            </span>
                          ) : null}
                        </h4>
                        <p className="text-[11px] sm:text-xs text-[#66736A] mt-0.5 truncate">
                          {t.loc} · {t.pax}/{t.maxPax} khách
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {!isOperations ? (
                        <div className="text-xs font-bold text-[#166534]">
                          {formatVNĐ(t.paidRevenue !== undefined ? t.paidRevenue : (t.revenue !== undefined ? t.revenue : (t.pax * t.price)))}
                        </div>
                      ) : null}
                      <Badge variant="success" size="xs">
                        {t.status === 'done' || t.status === 'completed' ? 'Đã hoàn thành' : 'Đang mở bán'}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* PAGINATION CONTROLS */}
            {totalUpcomingPages > 1 && (
              <div className="mt-4 pt-3 border-t border-[#E2E8E3] flex items-center justify-between flex-wrap gap-2 text-xs text-[#66736A]">
                <div>
                  Trang <span className="font-semibold text-[#17201A]">{currentTourPage}</span> / {totalUpcomingPages} · {totalUpcomingTours} tour
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={currentTourPage === 1}
                    onClick={() => setCurrentTourPage((p) => Math.max(1, p - 1))}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                      currentTourPage === 1
                        ? 'text-[#A0AABA] bg-[#F2F4F2] cursor-not-allowed'
                        : 'text-[#17201A] bg-white border border-[#E2E8E3] hover:bg-[#F7FAF7] hover:border-[#166534]'
                    }`}
                  >
                    Trước
                  </button>

                  {getPaginationRange(currentTourPage, totalUpcomingPages).map((p, idx) => {
                    if (p === '...') {
                      return (
                        <span key={`dots-${idx}`} className="px-1 text-[#66736A]">
                          ...
                        </span>
                      );
                    }
                    const pageNum = p as number;
                    const isActive = pageNum === currentTourPage;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentTourPage(pageNum)}
                        className={`min-w-[28px] h-7 px-1.5 rounded text-xs font-medium transition-all ${
                          isActive
                            ? 'bg-[#166534] text-white shadow-xs'
                            : 'text-[#17201A] bg-white border border-[#E2E8E3] hover:bg-[#F7FAF7] hover:border-[#166534]'
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={currentTourPage === totalUpcomingPages}
                    onClick={() => setCurrentTourPage((p) => Math.min(totalUpcomingPages, p + 1))}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                      currentTourPage === totalUpcomingPages
                        ? 'text-[#A0AABA] bg-[#F2F4F2] cursor-not-allowed'
                        : 'text-[#17201A] bg-white border border-[#E2E8E3] hover:bg-[#F7FAF7] hover:border-[#166534]'
                    }`}
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* TOUR CALENDAR & DAILY TOURS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT: INTERACTIVE TOUR CALENDAR */}
        <div className="lg:col-span-6">
          <Card
            title={`Lịch Khởi Hành Tour Tháng ${calendarMonth}/${calendarYear}`}
          >
            <TourCalendar
              month={calendarMonth}
              year={calendarYear}
              tours={calendarTours}
              selectedDay={selectedDay}
              onSelectDay={(day) => setSelectedDay(day)}
              onPrevMonth={handlePrevMonth}
              onNextMonth={handleNextMonth}
            />
          </Card>
        </div>

        {/* RIGHT: TOURS RUNNING ON SELECTED DAY */}
        <div className="lg:col-span-6">
          <Card
            title={`Lịch Trình Ngày ${selectedDay < 10 ? '0' + selectedDay : selectedDay}/${calendarMonth < 10 ? '0' + calendarMonth : calendarMonth}/${calendarYear}`}
            subtitle={`${toursOnSelectedDay.length} tour trong ngày`}
          >
            {toursOnSelectedDay.length === 0 ? (
              <div className="py-12 px-4 text-center text-[#66736A] flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-full bg-[#F5F4F0] flex items-center justify-center text-[#8F8F8A] mb-3">
                  <Calendar className="w-6 h-6" />
                </div>
                <h4 className="font-semibold text-sm text-[#17201A]">
                  {calendarTours.length === 0 ? 'Không có tour trong tháng này' : 'Không có tour nào trong ngày này'}
                </h4>
                <p className="text-xs text-[#8F8F8A] mt-1 max-w-xs">
                  {calendarTours.length === 0
                    ? `Tháng ${calendarMonth}/${calendarYear} chưa có lịch trình tour nào.`
                    : `Ngày ${selectedDay}/${calendarMonth} chưa có lịch trình tour khởi hành hoặc dẫn đoàn.`}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {toursOnSelectedDay.map((t) => {
                  const isCompleted = t.status === 'done' || t.status === 'completed' || (t.rawEndDate && t.rawEndDate < todayStr) || (!t.rawEndDate && t.rawStartDate && t.rawStartDate < todayStr);
                  return (
                    <div
                      key={t.schedule_id || t.id}
                      onClick={() => setSelectedTour(t)}
                      className="p-3.5 rounded-lg border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F7FAF7] transition-all cursor-pointer group shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-[#17201A] group-hover:text-[#166534] transition-colors">
                              {t.name}
                            </span>
                            {t.schedule_label ? (
                              <span className="text-xs font-normal text-[#66736A]">
                                ({t.schedule_label})
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-[#66736A] flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3.5 h-3.5 text-[#8F8F8A]" />
                            <span>{t.loc}</span>
                          </div>
                        </div>
                        <Badge variant={isCompleted ? 'neutral' : 'success'} size="xs">
                          {isCompleted ? 'Đã hoàn thành' : 'Đang mở bán'}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2 border-t border-[#F0EFEA] text-[#66736A]">
                        <span>HDV: <strong className="text-[#17201A]">{t.guide}</strong></span>
                        <span>Khách: <strong className="text-[#17201A]">{t.pax}/{t.maxPax}</strong></span>
                        {!isOperations && (
                          <span>Doanh thu: <strong className="text-[#166534]">{formatVNĐ(t.paidRevenue !== undefined ? t.paidRevenue : (t.revenue !== undefined ? t.revenue : (t.pax * t.price)))}</strong></span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* TOUR DETAIL MODAL */}
      {selectedTour && (
        <Modal
          isOpen={!!selectedTour}
          onClose={() => setSelectedTour(null)}
          title={
            <div>
              <div className="text-base font-bold text-[#17201A]">{selectedTour.name}</div>
              <div className="text-xs text-[#66736A] font-normal">
                Chi tiết lịch khởi hành · {selectedTour.schedule_label || selectedTour.date}
              </div>
            </div>
          }
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-[#F8FAF8] rounded-lg">
                <span className="text-[11px] text-[#66736A] block">Thời gian</span>
                <span className="text-xs font-semibold text-[#17201A]">
                  {selectedTour.date}{selectedTour.endDate && selectedTour.endDate !== selectedTour.date ? ` - ${selectedTour.endDate}` : ''}
                </span>
              </div>
              <div className="p-3 bg-[#F8FAF8] rounded-lg">
                <span className="text-[11px] text-[#66736A] block">Địa điểm</span>
                <span className="text-xs font-semibold text-[#17201A]">{selectedTour.loc}</span>
              </div>
              <div className="p-3 bg-[#F8FAF8] rounded-lg">
                <span className="text-[11px] text-[#66736A] block">Số khách</span>
                <span className="text-xs font-semibold text-[#17201A]">{selectedTour.pax}/{selectedTour.maxPax} chỗ</span>
              </div>
              <div className="p-3 bg-[#F8FAF8] rounded-lg">
                <span className="text-[11px] text-[#66736A] block">HDV phụ trách</span>
                <span className="text-xs font-semibold text-[#17201A]">{selectedTour.guide}</span>
              </div>
            </div>

            {!isOperations && (
              <div className="grid grid-cols-3 gap-3 p-3 bg-[#DCFCE7]/30 border border-[#22C55E]/20 rounded-lg">
                <div>
                  <span className="text-[11px] text-[#166534] block">Đã thanh toán</span>
                  <span className="text-sm font-bold text-[#166534]">
                    {formatVNĐ(selectedTour.paidRevenue || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#66736A] block">Còn phải thu</span>
                  <span className="text-sm font-semibold text-[#17201A]">
                    {formatVNĐ(selectedTour.remainingRevenue || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#66736A] block">Tổng hợp đồng</span>
                  <span className="text-sm font-semibold text-[#17201A]">
                    {formatVNĐ(selectedTour.totalContractRevenue || selectedTour.paidRevenue || 0)}
                  </span>
                </div>
              </div>
            )}

            {/* CUSTOMER LIST */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold text-[#17201A] uppercase tracking-wider">
                  Danh sách khách hàng ({selectedTour.customers?.length || 0})
                </h4>
                {selectedTour.customers && selectedTour.customers.length > 0 && (
                  <Button
                    size="xs"
                    variant="secondary"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => exportCustomerList(selectedTour.customers, selectedTour.name)}
                  >
                    Xuất danh sách
                  </Button>
                )}
              </div>

              {(!selectedTour.customers || selectedTour.customers.length === 0) ? (
                <div className="py-6 text-center text-xs text-[#66736A] bg-[#F8FAF8] rounded-lg">
                  Chưa có thông tin khách hàng cụ thể cho lịch trình này.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto rounded-lg border border-[#E2E8E3]">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F8FAF8] text-[#66736A] border-b border-[#E2E8E3] sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-left">Họ và tên</th>
                        <th className="py-2 px-3 text-left">Số điện thoại</th>
                        <th className="py-2 px-3 text-center">Số chỗ</th>
                        <th className="py-2 px-3 text-right">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E3]">
                      {selectedTour.customers.map((c, idx) => (
                        <tr key={idx} className="hover:bg-[#F7FAF7]">
                          <td className="py-2 px-3 font-medium text-[#17201A]">{c.name}</td>
                          <td className="py-2 px-3 text-[#66736A] font-mono">
                            {isOperations ? <PIIMaskedField maskedValue={c.phone} /> : c.phone}
                          </td>
                          <td className="py-2 px-3 text-center">{c.seats}</td>
                          <td className="py-2 px-3 text-right">
                            <Badge variant={c.pay === 'Đã thanh toán' ? 'success' : 'amber'} size="xs">
                              {c.pay}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { RevenueBarChart, BarData } from '../../components/ui/RevenueBarChart';
import { TourCalendar, CalendarTour, isTourRunningOnDay, getVietnamTodayString } from '../../components/ui/TourCalendar';
import { DashboardMonthNavigator } from '../../components/ui/DashboardMonthNavigator';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { useAuth } from '../../context/AuthContext';
import { dashboardApi } from '../../lib/api';
import { Calendar } from 'lucide-react';
import { getCommissionPolicy } from '../../constants/policy';

export default function LeaderSaleDashboard() {
  const { user } = useAuth();
  const leaderPolicy = getCommissionPolicy(user?.level);
  const [activeLeaderboardTab, setActiveLeaderboardTab] = useState<'individual' | 'team'>('individual');
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<{ message: string; code?: string } | null>(null);
  const [selectedTour, setSelectedTour] = useState<any | null>(null);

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

  const [metrics, setMetrics] = useState({
    myRev: 0,
    myCommission: 0,
    teamRev: 0,
    teamCommission: 0,
    totalIncome: 0,
    deals: 0,
    totalPax: 0,
    kpi: 100,
    teamSize: 1,
    expectedRevenue: 0,
    paidRevenue: 0,
    debtPrevious: 0,
    debtInPeriod: 0,
    debtTotal: 0,
  });

  const [barData, setBarData] = useState<BarData[]>([]);
  const [upcomingTours, setUpcomingTours] = useState<any[]>([]);
  const [calendarTours, setCalendarTours] = useState<CalendarTour[]>([]);
  const [individualLeaderboard, setIndividualLeaderboard] = useState<any[]>([]);
  const [teamLeaderboard, setTeamLeaderboard] = useState<any[]>([]);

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
      const res = await dashboardApi.getLeaderSaleOverview(queryParams);
      const d = res.data?.data;
      if (d) {
        if (d.metrics) setMetrics(d.metrics);
        if (Array.isArray(d.barData)) setBarData(d.barData);
        if (Array.isArray(d.upcomingTours)) setUpcomingTours(d.upcomingTours);
        if (Array.isArray(d.calendarTours)) setCalendarTours(d.calendarTours);
        if (Array.isArray(d.individualLeaderboard)) setIndividualLeaderboard(d.individualLeaderboard);
        if (Array.isArray(d.teamLeaderboard)) setTeamLeaderboard(d.teamLeaderboard);
      }
    } catch (e: any) {
      console.warn('Leader sale dashboard API error:', e);
      const errorMsg = e.response?.data?.error || e.message || 'Không thể kết nối đến máy chủ.';
      const errorCode = e.response?.data?.errorCode || (e.response?.status ? `HTTP ${e.response.status}` : 'ERR_NETWORK');
      setApiError({ message: errorMsg, code: errorCode });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [user, selectedYear, selectedMonth, isYearMode]);

  const todayStr = getVietnamTodayString();

  // Filter tours running on the selected day from calendarTours (all tours of the month)
  const toursOnSelectedDay = calendarTours.filter((t) =>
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

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#E2E8E3]">
        <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
          Dashboard — {user?.full_name || 'Trưởng Ban Sale'}
        </h1>
        <p className="text-xs sm:text-sm text-[#66736A] mt-0.5">
          {user?.level || 'Trưởng ban Sale'} · {user?.department || 'Ban Sale'}
        </p>
      </div>

      {/* MONTH NAVIGATOR */}
      <DashboardMonthNavigator
        currentYm={isYearMode ? 'ca-nam' : `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        isYearMode={isYearMode}
        onChangeMonth={handleMonthChange}
        onSelectCurrentMonth={handleSelectCurrentMonth}
        onToggleYearMode={handleToggleYearMode}
      />

      {!leaderPolicy && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          ⚠️ Cảnh báo: Cấp bậc hiện tại [{user?.level || 'Chưa rõ'}] chưa thuộc bảng chuẩn 10 bậc Ban Sale. Hoa hồng tạm tính là 0đ cho đến khi Founder chuẩn hóa cấp bậc.
        </div>
      )}

      {apiError && (
        <ErrorState
          title="Không thể tải dữ liệu Dashboard Trưởng ban Sale"
          message={apiError.message}
          errorCode={apiError.code}
          onRetry={fetchDashboardData}
        />
      )}

      {/* METRIC GRID 1 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <MetricCard
          label={`Doanh thu của tôi (${isYearMode ? `Năm ${selectedYear}` : `T${selectedMonth}`})`}
          value={formatVNĐ(metrics.myRev)}
          subtext={`từ ${metrics.deals} đơn đặt chỗ`}
          trend={metrics.myRev > 0 ? 'up' : 'neutral'}
          variant="green"
        />
        <MetricCard
          label="Hoa hồng cá nhân"
          value={formatVNĐ(metrics.myCommission)}
          subtext={leaderPolicy ? `Doanh số trực tiếp (${(leaderPolicy.personalRate * 100).toFixed(leaderPolicy.personalRate * 100 % 1 === 0 ? 0 : 1)}%)` : 'Doanh số trực tiếp'}
          trend={metrics.myCommission > 0 ? 'up' : 'neutral'}
          variant="amber"
        />
        <MetricCard
          label="Doanh thu cả đội"
          value={formatVNĐ(metrics.teamRev)}
          subtext={leaderPolicy ? `Hoa hồng đội (${(leaderPolicy.teamRate * 100).toFixed(leaderPolicy.teamRate * 100 % 1 === 0 ? 0 : 1)}%): ${formatVNĐ(metrics.teamCommission)}` : `Hoa hồng đội: ${formatVNĐ(metrics.teamCommission)}`}
          variant="blue"
        />
        <MetricCard
          label="Khách hàng mang về"
          value={`${metrics.totalPax} chỗ`}
          subtext={isYearMode ? `Năm ${selectedYear}` : `Tháng ${calendarMonth}/${calendarYear}`}
          variant="red"
        />
      </div>

      {/* METRIC GRID 2 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <MetricCard
          label="Thu nhập tháng (Tạm tính)"
          value={formatVNĐ(metrics.totalIncome)}
          subtext={leaderPolicy ? `Lương cứng + ${(leaderPolicy.personalRate * 100).toFixed(leaderPolicy.personalRate * 100 % 1 === 0 ? 0 : 1)}% cá nhân + ${(leaderPolicy.teamRate * 100).toFixed(leaderPolicy.teamRate * 100 % 1 === 0 ? 0 : 1)}% team` : 'Lương cứng + Hoa hồng'}
          trend="up"
          variant="green"
        />
        <MetricCard
          label="Tổng số đơn chốt"
          value={`${metrics.deals || 0} đơn`}
          trend="up"
          variant="amber"
        />
        <MetricCard
          label="Quy mô đội ngũ"
          value={`${metrics.teamSize} người`}
          variant="blue"
        />
      </div>

      {/* METRIC GRID 3: DOANH THU DỰ KIẾN & DƯ NỢ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <MetricCard
          label="Doanh thu dự kiến"
          value={formatVNĐ(metrics.expectedRevenue || 0)}
          subtext={`Đã thu ${formatVNĐ(metrics.paidRevenue || 0)}`}
          variant="green"
        />
        <MetricCard
          label="Dư nợ"
          value={formatVNĐ(metrics.debtTotal || 0)}
          valueClassName="text-[#DC2626]"
          subtext={`Kỳ trước ${formatVNĐ(metrics.debtPrevious || 0)} · Phát sinh ${formatVNĐ(metrics.debtInPeriod || 0)}`}
          variant="red"
        />
      </div>

      {/* TWO COLUMNS: PERSONAL REVENUE & UPCOMING TOURS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title={`Doanh thu từng tour (${isYearMode ? `Năm ${selectedYear}` : `Tháng ${calendarMonth}/${calendarYear}`})`} className="mb-0">
          {barData.length === 0 ? (
            <div className="text-center py-8 text-[#8f8f8a] text-xs">
              Chưa có doanh thu phát sinh từ các tour trong khoảng thời gian này.
            </div>
          ) : (
            <RevenueBarChart data={barData} height={90} />
          )}
        </Card>

        <Card title={isYearMode ? `Tour năm ${selectedYear}` : `Tour tháng ${calendarMonth}/${calendarYear}`} className="mb-0">
          {upcomingTours.length === 0 ? (
            <div className="text-center py-8 text-[#8f8f8a] text-xs">
              Không có tour
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8E3]">
              {upcomingTours.slice(0, 5).map((t, idx) => (
                <div key={idx} className="flex items-center justify-between py-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-[#17201A] truncate">{t.name}</div>
                    <div className="text-[11.5px] text-[#66736A] mt-0.5">
                      Thời gian: {t.date} → {t.endDate} · {t.pax || 0}/{t.maxPax || 20} khách
                    </div>
                  </div>
                  <Badge variant="green">{formatVNĐ(t.price)}</Badge>
                </div>
              ))}
            </div>
          )}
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
                        <div className="flex items-center gap-2">
                          <span className="text-lg">{t.icon || '🌲'}</span>
                          <h4 className="font-semibold text-sm text-[#17201A] group-hover:text-[#166534] transition-colors">
                            {t.name}
                          </h4>
                        </div>
                        <Badge variant={isCompleted ? 'gray' : 'success'} size="xs">
                          {isCompleted ? 'Đã hoàn thành' : 'Đang mở bán'}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-[#66736A] pt-2 border-t border-[#E2E8E3]/60">
                        <div>
                          <span className="block text-[10.5px] text-[#8F8F8A]">Lịch trình:</span>
                          <strong className="text-[#17201A] font-medium">{t.date} → {t.endDate}</strong>
                        </div>
                        <div>
                          <span className="block text-[10.5px] text-[#8F8F8A]">Điểm đến:</span>
                          <strong className="text-[#17201A] font-medium truncate block">{t.loc}</strong>
                        </div>
                        <div>
                          <span className="block text-[10.5px] text-[#8F8F8A]">HDV phụ trách:</span>
                          <strong className="text-[#166534] font-medium truncate block">{t.guide || 'Chưa phân công'}</strong>
                        </div>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-[#E2E8E3]/40 flex items-center justify-between text-xs">
                        <span className="text-[#66736A]">
                          Đã đặt: <strong className="text-[#17201A] font-semibold">{t.pax}/{t.maxPax} khách</strong>
                        </span>
                        <span className="font-bold text-[#166534]">
                          {formatVNĐ(t.paidRevenue !== undefined ? t.paidRevenue : (t.revenue !== undefined ? t.revenue : ((t.pax || 0) * (t.price || 0))))}
                        </span>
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
          title={`Chi tiết Tour: ${selectedTour.name}`}
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F7FAF7] p-3 rounded-lg border border-[#E2E8E3]">
              <div>
                <span className="text-xs text-[#66736A] block">Khởi hành</span>
                <span className="text-xs font-bold text-[#17201A]">{selectedTour.date} → {selectedTour.endDate}</span>
              </div>
              <div>
                <span className="text-xs text-[#66736A] block">Địa điểm</span>
                <span className="text-xs font-bold text-[#17201A]">{selectedTour.loc}</span>
              </div>
              <div>
                <span className="text-xs text-[#66736A] block">Số lượng khách</span>
                <span className="text-xs font-bold text-[#166534]">{selectedTour.pax}/{selectedTour.maxPax} chỗ</span>
              </div>
              <div>
                <span className="text-xs text-[#66736A] block">HDV phụ trách</span>
                <span className="text-xs font-bold text-[#17201A]">{selectedTour.guide}</span>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-sm text-[#17201A] mb-2">
                Danh sách khách đặt chỗ ({selectedTour.customers?.length || 0})
              </h4>

              {(!selectedTour.customers || selectedTour.customers.length === 0) ? (
                <div className="p-4 bg-[#F5F4F0] rounded-lg text-center text-xs text-[#66736A]">
                  Chưa có khách đặt chỗ cho tour này.
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E2E8E3] rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7FAF7] text-[#66736A] border-b border-[#E2E8E3]">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Tên khách hàng</th>
                        <th className="py-2 px-3 font-semibold">Số điện thoại</th>
                        <th className="py-2 px-3 font-semibold text-center">Số chỗ</th>
                        <th className="py-2 px-3 font-semibold text-right">Trạng thái cọc</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E3]">
                      {selectedTour.customers.map((c: any, idx: number) => (
                        <tr key={idx} className="hover:bg-[#F7FAF7]">
                          <td className="py-2 px-3 font-medium text-[#17201A]">{c.name}</td>
                          <td className="py-2 px-3 text-[#66736A]">{c.phone}</td>
                          <td className="py-2 px-3 text-center font-bold">{c.seats}</td>
                          <td className="py-2 px-3 text-right">
                            <Badge variant={c.pay === 'Đã đủ' ? 'success' : c.pay === 'Đã cọc' ? 'amber' : 'gray'} size="xs">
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

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8E3]">
              <Button onClick={() => setSelectedTour(null)}>Đóng</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── LEADERBOARD WITH TABS (INDIVIDUAL & TEAM) ── */}
      <Card
        title={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 w-full">
            <div>
              <div className="font-bold text-[15px] sm:text-base text-[#17201A]">
                {activeLeaderboardTab === 'individual'
                  ? 'Bảng Xếp Hạng Doanh Thu Cá Nhân'
                  : 'Bảng Xếp Hạng Doanh Thu Đội Nhóm'}
              </div>
              <div className="text-[11px] sm:text-xs text-[#66736A] font-normal mt-0.5">
                Thi đua toàn công ty {isYearMode ? `Năm ${selectedYear}` : `Tháng ${calendarMonth}/${calendarYear}`}
              </div>
            </div>

            {/* TAB SELECTOR PILL */}
            <div className="inline-flex p-1 bg-[#F0FDF4] border border-[#22C55E]/20 rounded-lg shrink-0">
              <button
                onClick={() => setActiveLeaderboardTab('individual')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  activeLeaderboardTab === 'individual'
                    ? 'bg-[#166534] text-white shadow-xs'
                    : 'text-[#66736A] hover:text-[#166534] hover:bg-[#DCFCE7]/50'
                }`}
              >
                Cá nhân
              </button>
              <button
                onClick={() => setActiveLeaderboardTab('team')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  activeLeaderboardTab === 'team'
                    ? 'bg-[#166534] text-white shadow-xs'
                    : 'text-[#66736A] hover:text-[#166534] hover:bg-[#DCFCE7]/50'
                }`}
              >
                Đội nhóm
              </button>
            </div>
          </div>
        }
      >
        {/* TAB 1: BẢNG XẾP HẠNG DOANH THU CÁ NHÂN */}
        {activeLeaderboardTab === 'individual' ? (
          <div className="overflow-x-auto">
            {individualLeaderboard.length === 0 ? (
              <div className="text-center py-6 text-[#8f8f8a] text-xs">
                Chưa có dữ liệu thi đua trong khoảng thời gian này.
              </div>
            ) : (
              <table className="w-full text-left text-xs sm:text-[13px] border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E3] bg-[#F7FAF7] text-[#66736A]">
                    <th className="py-2.5 px-3 font-semibold w-16">Hạng</th>
                    <th className="py-2.5 px-3 font-semibold">Chuyên viên Sale</th>
                    <th className="py-2.5 px-3 font-semibold">Đội nhóm</th>
                    <th className="py-2.5 px-3 font-semibold">Cấp bậc</th>
                    <th className="py-2.5 px-3 font-semibold">Doanh thu</th>
                    <th className="py-2.5 px-3 font-semibold">Số đơn</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Vinh danh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E3] bg-white">
                  {individualLeaderboard.map((item) => (
                    <tr
                      key={item.rank}
                      className={`hover:bg-[#F7FAF7] transition-colors ${
                        item.isMe ? 'bg-[#ECFDF5]/80 font-semibold' : ''
                      }`}
                    >
                      <td className="py-3 px-3">
                        <span className="font-sans text-[15px] font-bold text-[#166534]">
                          #{item.rank}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${item.color}`}
                          >
                            {item.av}
                          </div>
                          <div>
                            <div className="font-semibold text-[#17201A] flex items-center gap-1.5">
                              <span>{item.name}</span>
                              {item.isMe && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] bg-[#166534] text-white font-bold">
                                  Tôi
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[#66736A]">{item.team}</td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded text-[11px] bg-[#F7FAF7] border border-[#E2E8E3] text-[#17201A] font-medium">
                          {item.role}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-bold text-[#166534] text-sm tabular-nums">
                        {item.rev}
                      </td>
                      <td className="py-3 px-3 tabular-nums font-medium text-[#17201A]">
                        {item.deals} đơn
                      </td>
                      <td className="py-3 px-3 text-right">
                        <Badge variant={item.badge} size="xs">
                          {item.titleBadge}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="text-center py-6 text-[#8f8f8a] text-xs">
            Bảng thi đua đội nhóm sẽ cập nhật khi có từ 2 đội nhóm hoạt động.
          </div>
        )}
      </Card>
    </div>
  );
}

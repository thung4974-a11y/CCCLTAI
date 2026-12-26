import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { TourCalendar, CalendarTour, isTourRunningOnDay, getVietnamTodayString } from '../../components/ui/TourCalendar';
import { DashboardMonthNavigator } from '../../components/ui/DashboardMonthNavigator';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { useAuth } from '../../context/AuthContext';
import { dashboardApi, costsApi } from '../../lib/api';
import { Calendar } from 'lucide-react';

export default function HDVDashboard() {
  const { user } = useAuth();
  const userName = user?.full_name || 'Hướng Dẫn Viên';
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
    baseSalary: 0,
    tourAllowance: 0,
    totalIncome: 0,
    toursDone: 0,
    kpi: 100,
  });

  const [upcomingTours, setUpcomingTours] = useState<any[]>([]);
  const [calendarTours, setCalendarTours] = useState<CalendarTour[]>([]);
  const [reportedCosts, setReportedCosts] = useState<any[]>([]);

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

  const fetchData = async () => {
    try {
      setLoading(true);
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

      const [dashRes, costsRes] = await Promise.all([
        dashboardApi.getHDVOverview(queryParams),
        costsApi.list(),
      ]);

      if (dashRes.data?.data) {
        const d = dashRes.data.data;
        if (d.metrics) setMetrics(d.metrics);
        if (Array.isArray(d.upcomingTours)) setUpcomingTours(d.upcomingTours);
        if (Array.isArray(d.calendarTours)) setCalendarTours(d.calendarTours);
      }

      if (Array.isArray(costsRes.data?.data)) {
        const myCosts = costsRes.data.data
          .filter((c: any) => c.recorded_by === user?.id || !c.recorded_by)
          .map((c: any) => ({
            item: c.note || c.category || 'Chi phí phát sinh',
            date: c.incurred_date ? c.incurred_date.split('-').slice(1).join('/') : '10/06',
            amt: formatVNĐ(c.amount),
            status: c.status,
          }));
        setReportedCosts(myCosts);
      }
    } catch (e: any) {
      console.warn('HDV Dashboard fetch error:', e);
      setApiError({
        message: e.response?.data?.error || e.message || 'Không thể tải dữ liệu Dashboard Hướng Dẫn Viên.',
        code: e.response?.status ? 'HTTP ' + e.response.status : undefined,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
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

  if (apiError && !loading) {
    return (
      <div className="space-y-6">
        <div className="pb-4 border-b border-[#E2E8E3]">
          <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
            Dashboard — {userName}
          </h1>
          <p className="text-xs sm:text-sm text-[#66736A] mt-0.5">
            {user?.level || 'HDV Senior'} · {user?.department || 'Ban HDV'}
          </p>
        </div>
        <ErrorState
          title="Không thể tải dữ liệu Dashboard Hướng Dẫn Viên"
          message={apiError.message}
          errorCode={apiError.code}
          onRetry={() => {
            setApiError(null);
            fetchData();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#E2E8E3]">
        <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
          Dashboard — {userName}
        </h1>
        <p className="text-xs sm:text-sm text-[#66736A] mt-0.5">
          {user?.level || 'HDV Senior'} · {user?.department || 'Ban HDV'}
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

      {/* METRIC GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <MetricCard
          label="Tour đã dẫn"
          value={`${metrics.toursDone} tour`}
          subtext={isYearMode ? `Năm ${selectedYear}` : `Tháng ${calendarMonth}/${calendarYear}`}
          trend="up"
          variant="green"
        />
        <MetricCard
          label="Phụ cấp tour & thưởng"
          value={formatVNĐ(metrics.tourAllowance)}
          trend="up"
          variant="amber"
        />
        <MetricCard
          label={`Thu nhập (${isYearMode ? `Năm ${selectedYear}` : `T${selectedMonth}`})`}
          value={formatVNĐ(metrics.totalIncome)}
          trend="up"
          variant="green"
        />
      </div>

      {/* TWO COLUMNS: UPCOMING TOURS & RECENT OPERATIONAL LOGS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title={isYearMode ? `Tour năm ${selectedYear} (Được phân công)` : `Tour tháng ${calendarMonth}/${calendarYear} (Được phân công)`} className="mb-0">
          {upcomingTours.length === 0 ? (
            <div className="text-center py-6 text-xs text-[#8f8f8a]">
              Không có tour
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8E3]">
              {upcomingTours.slice(0, 5).map((t, idx) => (
                <div key={idx} className="flex items-center gap-3 py-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#DCFCE7] text-[#166534] flex items-center justify-center text-sm font-bold shrink-0">
                    {t.icon || '🌲'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-[#17201A] truncate">{t.name}</div>
                    <div className="text-[11.5px] text-[#66736A] mt-0.5">
                      {t.date} → {t.endDate} · {t.loc}
                    </div>
                  </div>
                  <Badge variant="blue">{t.pax || 0}/{t.maxPax || 20} khách</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Chi phí tour đã gửi báo cáo" className="mb-0">
          {reportedCosts.length === 0 ? (
            <div className="text-center py-6 text-xs text-[#8f8f8a]">
              Chưa có khoản chi phí nào được báo cáo.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8E3] text-xs">
              {reportedCosts.map((c, idx) => (
                <div key={idx} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold text-[#17201A]">{c.item}</div>
                    <div className="text-[11px] text-[#66736A]">Ngày {c.date}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-[#17201A]">{c.amt}</div>
                    <Badge variant={c.status === 'approved' ? 'green' : c.status === 'rejected' ? 'red' : 'amber'}>
                      {c.status === 'approved' ? 'Đã duyệt' : c.status === 'rejected' ? 'Từ chối' : 'Chờ duyệt'}
                    </Badge>
                  </div>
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
    </div>
  );
}

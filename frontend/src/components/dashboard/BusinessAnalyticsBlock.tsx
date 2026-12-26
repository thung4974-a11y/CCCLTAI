import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { dashboardApi } from '../../lib/api';
import {
  getVietnamTodayString,
  getDaysDiff,
  getGranularity,
  getQuickPeriodDates,
  detectActiveQuickPeriod,
  QuickPeriodKey,
} from '../../utils/analyticsDate.util';
import {
  Calendar,
  Filter,
  Users,
  Compass,
  AlertCircle,
  RefreshCw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  TrendingUp,
} from 'lucide-react';

interface BucketItem {
  key: string;
  endKey?: string;
  label: string;
  revenue: number;
  cost?: number;
  profit?: number;
  pax: number;
  deals: number;
}

interface TopTourItem {
  tour_id: number;
  name: string;
  revenue: number;
  pax: number;
  deals: number;
}

interface StaffItem {
  user_id: number | null;
  user_name: string;
  role: string | null;
  level: string | null;
  deals: number;
  pax: number;
  revenue: number;
  commission: number;
  ratio: number;
}

interface StaffSummary {
  deals: number;
  pax: number;
  revenue: number;
  commission: number;
}

interface FilterOptions {
  tours: Array<{ id: number; name: string }>;
  staff: Array<{ id: number; name: string; role: string }>;
}

interface AnalyticsData {
  granularity: 'ngay' | 'tuan' | 'thang';
  diffDays: number;
  tu: string;
  den: string;
  hasCost: boolean;
  buckets: BucketItem[];
  summary: {
    totalRevenue: number;
    totalCost: number | null;
    totalProfit: number | null;
    totalPax: number;
    totalDeals: number;
  };
  topTours: TopTourItem[];
  staffTable: StaffItem[];
  staffSummary: StaffSummary;
  filterOptions?: FilterOptions;
}

interface BusinessAnalyticsBlockProps {
  topMonth?: string; // e.g. "2026-11" or "ca-nam"
  topYear?: number;
}

export const BusinessAnalyticsBlock: React.FC<BusinessAnalyticsBlockProps> = ({
  topMonth,
  topYear,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const todayStr = useMemo(() => getVietnamTodayString(), []);

  // Determine initial dates from URL query params or top month sync
  const initialTu = searchParams.get('tu');
  const initialDen = searchParams.get('den');
  const initialTour = searchParams.get('tour') || '';
  const initialNv = searchParams.get('nv') || '';

  const defaultMonthRange = useMemo(() => {
    if (topMonth === 'ca-nam') {
      const y = topYear || parseInt(todayStr.split('-')[0], 10);
      return { tu: `${y}-01-01`, den: `${y}-12-31` };
    }
    if (topMonth && /^\d{4}-\d{2}$/.test(topMonth)) {
      const [yStr, mStr] = topMonth.split('-');
      const y = parseInt(yStr, 10);
      const m = parseInt(mStr, 10);
      const firstDay = `${yStr}-${mStr}-01`;
      const lastDayNum = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const lastDay = `${yStr}-${mStr}-${String(lastDayNum).padStart(2, '0')}`;
      return { tu: firstDay, den: lastDay };
    }
    return getQuickPeriodDates('thang-nay', todayStr);
  }, [topMonth, topYear, todayStr]);

  const [tu, setTu] = useState<string>(initialTu || defaultMonthRange.tu);
  const [den, setDen] = useState<string>(initialDen || defaultMonthRange.den);
  const [selectedTour, setSelectedTour] = useState<string>(initialTour);
  const [selectedNv, setSelectedNv] = useState<string>(initialNv);
  const [activeQuickPeriod, setActiveQuickPeriod] = useState<QuickPeriodKey>(() =>
    detectActiveQuickPeriod(initialTu || defaultMonthRange.tu, initialDen || defaultMonthRange.den, todayStr)
  );

  // Sync when topMonth / topYear prop changes
  const prevTopMonthRef = useRef<string | undefined>(topMonth);
  useEffect(() => {
    if (prevTopMonthRef.current !== topMonth) {
      prevTopMonthRef.current = topMonth;
      const newRange = defaultMonthRange;
      setTu(newRange.tu);
      setDen(newRange.den);
      setActiveQuickPeriod(detectActiveQuickPeriod(newRange.tu, newRange.den, todayStr));
      updateUrlParams(newRange.tu, newRange.den, selectedTour, selectedNv);
    }
  }, [topMonth, defaultMonthRange, todayStr, selectedTour, selectedNv]);

  // Update URL search parameters without adding history entries
  const updateUrlParams = (newTu: string, newDen: string, tourId: string, nvId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (newTu) nextParams.set('tu', newTu);
    else nextParams.delete('tu');

    if (newDen) nextParams.set('den', newDen);
    else nextParams.delete('den');

    if (tourId && tourId !== 'tat-ca') nextParams.set('tour', tourId);
    else nextParams.delete('tour');

    if (nvId && nvId !== 'tat-ca') nextParams.set('nv', nvId);
    else nextParams.delete('nv');

    setSearchParams(nextParams, { replace: true });
  };

  // State
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({ tours: [], staff: [] });

  // Sorting state for Staff Table
  const [sortField, setSortField] = useState<'revenue' | 'commission' | 'deals' | 'pax' | 'user_name'>('revenue');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  // Validation
  const isValidDateRange = useMemo(() => {
    if (!tu || !den) return false;
    return tu <= den;
  }, [tu, den]);

  const diffDays = useMemo(() => {
    if (!isValidDateRange) return 0;
    return getDaysDiff(tu, den);
  }, [tu, den, isValidDateRange]);

  const isExceedingMaxDays = diffDays > 400;

  // Handle Quick Button Click
  const handleQuickPeriodClick = (key: QuickPeriodKey) => {
    setActiveQuickPeriod(key);
    if (key !== 'tuy-chon') {
      const range = getQuickPeriodDates(key, todayStr);
      setTu(range.tu);
      setDen(range.den);
      updateUrlParams(range.tu, range.den, selectedTour, selectedNv);
    }
  };

  // Handle Date Input Changes
  const handleTuChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setTu(val);
    setActiveQuickPeriod('tuy-chon');
    if (val && den && val <= den && getDaysDiff(val, den) <= 400) {
      updateUrlParams(val, den, selectedTour, selectedNv);
    }
  };

  const handleDenChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setDen(val);
    setActiveQuickPeriod('tuy-chon');
    if (tu && val && tu <= val && getDaysDiff(tu, val) <= 400) {
      updateUrlParams(tu, val, selectedTour, selectedNv);
    }
  };

  const handleTourChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedTour(val);
    updateUrlParams(tu, den, val, selectedNv);
  };

  const handleNvChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedNv(val);
    updateUrlParams(tu, den, selectedTour, val);
  };

  // Fetch API data
  const fetchAnalytics = async () => {
    if (!isValidDateRange || isExceedingMaxDays) {
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const params: Record<string, any> = { tu, den };
      if (selectedTour && selectedTour !== 'tat-ca') params.tour = selectedTour;
      if (selectedNv && selectedNv !== 'tat-ca') params.nv = selectedNv;

      const res = await dashboardApi.getAnalytics(params);
      if (res?.data?.success) {
        setData(res.data.data);
        if (res.data.data.filterOptions) {
          setFilterOptions(res.data.data.filterOptions);
        }
      } else {
        setErrorMsg(res?.data?.message || 'Không thể tải dữ liệu phân tích.');
      }
    } catch (err: any) {
      if (err?.response?.status === 403) {
        setErrorMsg('Bạn không có quyền xem thông tin phân tích.');
      } else {
        setErrorMsg(err?.response?.data?.message || err?.message || 'Lỗi kết nối máy chủ.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isValidDateRange && !isExceedingMaxDays) {
      fetchAnalytics();
    }
  }, [tu, den, selectedTour, selectedNv, isValidDateRange, isExceedingMaxDays]);

  // Sorted Staff List
  const sortedStaffList = useMemo(() => {
    if (!data?.staffTable) return [];
    return [...data.staffTable].sort((a, b) => {
      let valA: any = a[sortField];
      let valB: any = b[sortField];
      if (sortField === 'user_name') {
        valA = a.user_name || '';
        valB = b.user_name || '';
        return sortAsc ? valA.localeCompare(valB, 'vi') : valB.localeCompare(valA, 'vi');
      }
      valA = Number(valA) || 0;
      valB = Number(valB) || 0;
      return sortAsc ? valA - valB : valB - valA;
    });
  }, [data?.staffTable, sortField, sortAsc]);

  const handleSortClick = (field: 'revenue' | 'commission' | 'deals' | 'pax' | 'user_name') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false); // default descending
    }
  };

  // Granularity Title
  const granularityText = useMemo(() => {
    const gran = data?.granularity || getGranularity(tu, den);
    if (gran === 'ngay') return 'theo ngày';
    if (gran === 'tuan') return 'theo tuần';
    return 'theo tháng';
  }, [data?.granularity, tu, den]);

  // Format Helper for M/K in Chart Y-Axis
  const formatCompactNumber = (val: number): string => {
    if (Math.abs(val) >= 1000000) {
      const inM = val / 1000000;
      return `${Number.isInteger(inM) ? inM : inM.toFixed(1)}M`;
    }
    if (Math.abs(val) >= 1000) {
      const inK = val / 1000;
      return `${Number.isInteger(inK) ? inK : inK.toFixed(0)}K`;
    }
    return String(Math.round(val));
  };

  return (
    <div className="bg-white rounded-xl border border-[#E2E8E3] shadow-xs overflow-hidden mb-6">
      {/* HEADER & FILTER BAR */}
      <div className="p-4 sm:p-5 border-b border-[#E2E8E3] bg-[#F7FAF7]/60">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#DCFCE7] flex items-center justify-center text-[#166534]">
              <TrendingUp className="w-5 h-5" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[#17201A]">Phân tích kinh doanh</h2>
          </div>

          {/* QUICK PERIOD SELECTOR BUTTONS */}
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
            {[
              { key: 'hom-nay', label: 'Hôm nay' },
              { key: 'tuan-nay', label: 'Tuần này' },
              { key: 'thang-nay', label: 'Tháng này' },
              { key: 'quy-nay', label: 'Quý này' },
              { key: 'nam-nay', label: 'Năm nay' },
              { key: 'tuy-chon', label: 'Tùy chọn' },
            ].map((btn) => {
              const isActive = activeQuickPeriod === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleQuickPeriodClick(btn.key as QuickPeriodKey)}
                  className={`px-2.5 py-1.5 sm:px-3 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#166534] text-white shadow-2xs font-semibold'
                      : 'bg-white text-[#374151] border border-[#E2E8E3] hover:bg-[#F0FDF4] hover:text-[#166534]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* INPUTS ROW: DATE PICKERS & DROPDOWNS */}
        <div className="mt-3.5 pt-3 border-t border-[#E2E8E3]/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {/* FROM DATE */}
          <div>
            <div className="relative">
              <input
                type="date"
                value={tu}
                onChange={handleTuChange}
                className="w-full text-xs sm:text-sm bg-white border border-[#E2E8E3] rounded-lg px-2.5 py-1.5 text-[#17201A] focus:outline-none focus:ring-1 focus:ring-[#166534] focus:border-[#166534]"
              />
            </div>
          </div>

          {/* TO DATE */}
          <div>
            <div className="relative">
              <input
                type="date"
                value={den}
                onChange={handleDenChange}
                className="w-full text-xs sm:text-sm bg-white border border-[#E2E8E3] rounded-lg px-2.5 py-1.5 text-[#17201A] focus:outline-none focus:ring-1 focus:ring-[#166534] focus:border-[#166534]"
              />
            </div>
          </div>

          {/* TOUR DROPDOWN */}
          <div>
            <select
              value={selectedTour}
              onChange={handleTourChange}
              className="w-full text-xs sm:text-sm bg-white border border-[#E2E8E3] rounded-lg px-2.5 py-1.5 text-[#17201A] focus:outline-none focus:ring-1 focus:ring-[#166534] focus:border-[#166534]"
            >
              <option value="">Tất cả tour</option>
              {filterOptions.tours.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* STAFF DROPDOWN */}
          <div>
            <select
              value={selectedNv}
              onChange={handleNvChange}
              className="w-full text-xs sm:text-sm bg-white border border-[#E2E8E3] rounded-lg px-2.5 py-1.5 text-[#17201A] focus:outline-none focus:ring-1 focus:ring-[#166534] focus:border-[#166534]"
            >
              <option value="">Tất cả nhân sự</option>
              {filterOptions.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* VALIDATION WARNING MESSAGES */}
        {!isValidDateRange && (
          <div className="mt-2 text-xs font-semibold text-rose-600 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Khoảng ngày không hợp lệ</span>
          </div>
        )}
        {isValidDateRange && isExceedingMaxDays && (
          <div className="mt-2 text-xs font-semibold text-amber-600 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Tối đa 400 ngày</span>
          </div>
        )}
      </div>

      {/* BODY CONTENT */}
      <div className="p-4 sm:p-5">
        {/* LOADING STATE */}
        {loading && (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#166534]">
            <RefreshCw className="w-8 h-8 animate-spin text-[#166534]" />
          </div>
        )}

        {/* ERROR STATE */}
        {!loading && errorMsg && (
          <div className="p-6 text-center border border-rose-200 bg-rose-50 rounded-xl my-4">
            <div className="text-sm font-semibold text-rose-700 mb-3">{errorMsg}</div>
            <button
              type="button"
              onClick={fetchAnalytics}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#166534] text-white text-xs sm:text-sm font-medium rounded-lg hover:bg-[#14532D] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Thử lại</span>
            </button>
          </div>
        )}

        {/* DATA LOADED SUCCESSFULLY */}
        {!loading && !errorMsg && data && (
          <div className="space-y-6 sm:space-y-8">
            {/* COMPONENT 1: CHART REVENUE, COST, PROFIT */}
            <div className="border border-[#E2E8E3] rounded-xl p-4 sm:p-5 bg-white">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <h3 className="text-sm sm:text-base font-bold text-[#17201A]">
                  {data.hasCost
                    ? `Doanh thu, chi phí, lợi nhuận ${granularityText}`
                    : `Doanh thu ${granularityText}`}
                </h3>

                {/* LEGEND */}
                <div className="flex items-center gap-3 sm:gap-4 text-xs font-medium">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-[#166534]" />
                    <span className="text-[#374151]">Doanh thu</span>
                  </div>
                  {data.hasCost && (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-[#F97316]" />
                        <span className="text-[#374151]">Chi phí</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-[#2563EB]" />
                        <span className="w-2 h-2 rounded-full bg-[#2563EB] -ml-2.5" />
                        <span className="text-[#374151]">Lợi nhuận</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* CHART 1 SVG */}
              {data.buckets.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#66736A]">Không có dữ liệu</div>
              ) : (
                <TimeseriesFinancialChart
                  buckets={data.buckets}
                  hasCost={data.hasCost}
                  formatCompact={formatCompactNumber}
                />
              )}
            </div>

            {/* TWO COLUMNS: GUEST COUNT CHART & TOP TOURS */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              {/* COMPONENT 2: GUEST COUNT OVER TIME */}
              <div className="border border-[#E2E8E3] rounded-xl p-4 sm:p-5 bg-white flex flex-col justify-between">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#17201A] mb-4">
                    Lượng khách theo thời gian
                  </h3>
                  {data.buckets.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#66736A]">Không có dữ liệu</div>
                  ) : (
                    <TimeseriesPaxChart buckets={data.buckets} />
                  )}
                </div>
              </div>

              {/* COMPONENT 3: TOP TOURS BY REVENUE */}
              <div className="border border-[#E2E8E3] rounded-xl p-4 sm:p-5 bg-white flex flex-col justify-between">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#17201A] mb-4">
                    Top tour theo doanh thu
                  </h3>
                  {data.topTours.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#66736A]">Không có dữ liệu</div>
                  ) : (
                    <TopToursList topTours={data.topTours} />
                  )}
                </div>
              </div>
            </div>

            {/* COMPONENT 4: STAFF BREAKDOWN TABLE */}
            <div className="border border-[#E2E8E3] rounded-xl p-4 sm:p-5 bg-white">
              <h3 className="text-sm sm:text-base font-bold text-[#17201A] mb-4">
                Chi tiết theo nhân sự
              </h3>
              {data.staffTable.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#66736A]">Không có dữ liệu</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm text-left">
                    <thead>
                      <tr className="border-b border-[#E2E8E3] bg-[#F7FAF7] text-[#4B5563]">
                        <th
                          className="py-2.5 px-3 font-semibold cursor-pointer select-none hover:text-[#166534]"
                          onClick={() => handleSortClick('user_name')}
                        >
                          <div className="flex items-center gap-1">
                            <span>Nhân sự</span>
                            {sortField === 'user_name' ? (
                              sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-gray-400" />
                            )}
                          </div>
                        </th>
                        <th
                          className="py-2.5 px-3 font-semibold text-center cursor-pointer select-none hover:text-[#166534]"
                          onClick={() => handleSortClick('deals')}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Booking</span>
                            {sortField === 'deals' ? (
                              sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-gray-400" />
                            )}
                          </div>
                        </th>
                        <th
                          className="py-2.5 px-3 font-semibold text-center cursor-pointer select-none hover:text-[#166534]"
                          onClick={() => handleSortClick('pax')}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Khách</span>
                            {sortField === 'pax' ? (
                              sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-gray-400" />
                            )}
                          </div>
                        </th>
                        <th
                          className="py-2.5 px-3 font-semibold text-right cursor-pointer select-none hover:text-[#166534]"
                          onClick={() => handleSortClick('revenue')}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>Doanh thu</span>
                            {sortField === 'revenue' ? (
                              sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-gray-400" />
                            )}
                          </div>
                        </th>
                        <th
                          className="py-2.5 px-3 font-semibold text-right cursor-pointer select-none hover:text-[#166534]"
                          onClick={() => handleSortClick('commission')}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>Hoa hồng tạm tính</span>
                            {sortField === 'commission' ? (
                              sortAsc ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-gray-400" />
                            )}
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E3]">
                      {sortedStaffList.map((st, idx) => (
                        <tr key={idx} className="hover:bg-[#F9FAFB] transition-colors">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#17201A]">{st.user_name}</div>
                            {/* MINI PROPORTION PROGRESS BAR */}
                            <div className="w-24 sm:w-32 bg-gray-100 rounded-full h-1.5 mt-1 overflow-hidden">
                              <div
                                className="bg-[#166534] h-full rounded-full transition-all duration-300"
                                style={{ width: `${Math.max(4, Math.round(st.ratio * 100))}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center text-[#374151] font-medium">
                            {st.deals}
                          </td>
                          <td className="py-2.5 px-3 text-center text-[#374151] font-medium">
                            {st.pax}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-[#166534] tabular-nums">
                            {formatVNĐ(st.revenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#2563EB] tabular-nums">
                            {formatVNĐ(st.commission)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#166534] bg-[#F7FAF7] font-bold text-[#17201A]">
                        <td className="py-3 px-3">Tổng</td>
                        <td className="py-3 px-3 text-center tabular-nums">
                          {data.staffSummary.deals}
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums">
                          {data.staffSummary.pax}
                        </td>
                        <td className="py-3 px-3 text-right text-[#166534] tabular-nums">
                          {formatVNĐ(data.staffSummary.revenue)}
                        </td>
                        <td className="py-3 px-3 text-right text-[#2563EB] tabular-nums">
                          {formatVNĐ(data.staffSummary.commission)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* =========================================================================================
   SUBCOMPONENT 1: PURE SVG TIMESERIES FINANCIAL CHART (DUAL BAR + LINE)
========================================================================================= */
interface FinancialChartProps {
  buckets: BucketItem[];
  hasCost: boolean;
  formatCompact: (val: number) => string;
}

const TimeseriesFinancialChart: React.FC<FinancialChartProps> = ({
  buckets,
  hasCost,
  formatCompact,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 800;
  const height = 240;
  const padLeft = 60;
  const padRight = 30;
  const padTop = 30;
  const padBottom = 35;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  // Max value calculation for Y axis
  const maxVal = useMemo(() => {
    let max = 0;
    for (const b of buckets) {
      if (b.revenue > max) max = b.revenue;
      if (hasCost && (b.cost || 0) > max) max = b.cost || 0;
    }
    return max > 0 ? max : 1000000;
  }, [buckets, hasCost]);

  // Minimum value (can be negative profit)
  const minVal = useMemo(() => {
    if (!hasCost) return 0;
    let min = 0;
    for (const b of buckets) {
      if (b.profit !== undefined && b.profit < min) {
        min = b.profit;
      }
    }
    return min;
  }, [buckets, hasCost]);

  const valueRange = maxVal - Math.min(0, minVal);
  const getY = (val: number) => {
    const ratio = (val - Math.min(0, minVal)) / valueRange;
    return padTop + chartH - ratio * chartH;
  };

  const zeroY = getY(0);
  const bucketW = chartW / Math.max(1, buckets.length);

  // Profit points for SVG line
  const profitPoints = useMemo(() => {
    if (!hasCost) return '';
    return buckets
      .map((b, i) => {
        const cx = padLeft + i * bucketW + bucketW / 2;
        const cy = getY(b.profit || 0);
        return `${cx},${cy}`;
      })
      .join(' ');
  }, [buckets, hasCost, bucketW, zeroY]);

  // Y-axis ticks (4 ticks)
  const yTicks = [
    maxVal,
    Math.round(maxVal * 0.66),
    Math.round(maxVal * 0.33),
    0,
  ];
  if (minVal < 0) {
    yTicks.push(minVal);
  }

  // Label display step (avoid cluttering when 45+ daily points)
  const labelStep = buckets.length > 25 ? Math.ceil(buckets.length / 15) : 1;

  const hoveredBucket = hoveredIdx !== null ? buckets[hoveredIdx] : null;

  return (
    <div className="relative w-full overflow-hidden select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        style={{ minHeight: '200px' }}
      >
        {/* HORIZONTAL GRID LINES & TICKS */}
        {yTicks.map((val, idx) => {
          const y = getY(val);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#E2E8E3"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="text-[10px] fill-[#6B7280] font-medium"
              >
                {formatCompact(val)}
              </text>
            </g>
          );
        })}

        {/* BARS */}
        {buckets.map((b, i) => {
          const xCenter = padLeft + i * bucketW + bucketW / 2;
          const maxBarW = hasCost ? Math.min(18, Math.max(3, (bucketW - 4) / 2)) : Math.min(28, Math.max(4, bucketW - 4));

          const revH = Math.max(0, (b.revenue / valueRange) * chartH);
          const costH = hasCost ? Math.max(0, ((b.cost || 0) / valueRange) * chartH) : 0;

          const revX = hasCost ? xCenter - maxBarW - 1 : xCenter - maxBarW / 2;
          const costX = xCenter + 1;

          const isHovered = hoveredIdx === i;

          return (
            <g
              key={i}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* HOVER HIGHLIGHT BACKGROUND STRIP */}
              {isHovered && (
                <rect
                  x={padLeft + i * bucketW}
                  y={padTop}
                  width={bucketW}
                  height={chartH}
                  fill="#F0FDF4"
                  opacity={0.6}
                />
              )}

              {/* REVENUE BAR */}
              <rect
                x={revX}
                y={zeroY - revH}
                width={maxBarW}
                height={Math.max(2, revH)}
                rx="2"
                fill={isHovered ? '#15803D' : '#166534'}
                className="transition-all duration-200"
              />

              {/* COST BAR */}
              {hasCost && (
                <rect
                  x={costX}
                  y={zeroY - costH}
                  width={maxBarW}
                  height={Math.max(2, costH)}
                  rx="2"
                  fill={isHovered ? '#EA580C' : '#F97316'}
                  className="transition-all duration-200"
                />
              )}

              {/* X AXIS LABEL */}
              {(i % labelStep === 0 || i === buckets.length - 1) && (
                <text
                  x={xCenter}
                  y={height - 10}
                  textAnchor="middle"
                  className={`text-[10px] font-medium ${
                    isHovered ? 'fill-[#166534] font-bold' : 'fill-[#6B7280]'
                  }`}
                >
                  {b.label}
                </text>
              )}
            </g>
          );
        })}

        {/* PROFIT LINE & DOTS */}
        {hasCost && profitPoints && (
          <>
            <polyline
              points={profitPoints}
              fill="none"
              stroke="#2563EB"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {buckets.map((b, i) => {
              const cx = padLeft + i * bucketW + bucketW / 2;
              const cy = getY(b.profit || 0);
              const isHovered = hoveredIdx === i;
              return (
                <circle
                  key={i}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : 3}
                  fill="#2563EB"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  className="cursor-pointer transition-all duration-150"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              );
            })}
          </>
        )}
      </svg>

      {/* FLOATING HOVER TOOLTIP */}
      {hoveredBucket && (
        <div className="absolute top-2 right-4 bg-gray-900/95 text-white px-3 py-2 rounded-lg text-xs shadow-lg pointer-events-none z-10 space-y-1">
          <div className="font-bold border-b border-gray-700 pb-1">
            {hoveredBucket.endKey ? `${hoveredBucket.label} - ${hoveredBucket.endKey}` : hoveredBucket.label}
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-emerald-400">Doanh thu:</span>
            <span className="font-semibold tabular-nums">{formatVNĐ(hoveredBucket.revenue)}</span>
          </div>
          {hasCost && (
            <>
              <div className="flex items-center justify-between gap-4">
                <span className="text-orange-400">Chi phí:</span>
                <span className="font-semibold tabular-nums">{formatVNĐ(hoveredBucket.cost || 0)}</span>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-gray-700/60 pt-1">
                <span className="text-blue-400">Lợi nhuận:</span>
                <span className="font-semibold tabular-nums">{formatVNĐ(hoveredBucket.profit || 0)}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

/* =========================================================================================
   SUBCOMPONENT 2: PURE SVG TIMESERIES GUEST COUNT CHART (LINE & FILLED AREA)
========================================================================================= */
interface PaxChartProps {
  buckets: BucketItem[];
}

const TimeseriesPaxChart: React.FC<PaxChartProps> = ({ buckets }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 450;
  const height = 180;
  const padLeft = 40;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 30;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxPax = useMemo(() => {
    let max = 0;
    for (const b of buckets) {
      if (b.pax > max) max = b.pax;
    }
    return max > 0 ? max : 10;
  }, [buckets]);

  const getY = (pax: number) => {
    const ratio = pax / maxPax;
    return padTop + chartH - ratio * chartH;
  };

  const bucketW = chartW / Math.max(1, buckets.length);

  // Line points
  const points = buckets.map((b, i) => {
    const cx = padLeft + i * bucketW + bucketW / 2;
    const cy = getY(b.pax);
    return { cx, cy, pax: b.pax, label: b.label };
  });

  const polylineStr = points.map((p) => `${p.cx},${p.cy}`).join(' ');

  // Area Path (closed below at zero)
  const areaPath = points.length > 0
    ? `M ${points[0].cx},${padTop + chartH} L ${polylineStr} L ${points[points.length - 1].cx},${padTop + chartH} Z`
    : '';

  const labelStep = buckets.length > 20 ? Math.ceil(buckets.length / 10) : 1;
  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="relative w-full overflow-hidden select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        style={{ minHeight: '160px' }}
      >
        <defs>
          <linearGradient id="paxAreaGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#166534" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#166534" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* GRID LINES */}
        {[maxPax, Math.round(maxPax / 2), 0].map((val, idx) => {
          const y = getY(val);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#E2E8E3"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                className="text-[9px] fill-[#6B7280] font-medium"
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* FILLED AREA */}
        {areaPath && <path d={areaPath} fill="url(#paxAreaGradient)" />}

        {/* LINE */}
        {polylineStr && (
          <polyline
            points={polylineStr}
            fill="none"
            stroke="#166534"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* DOTS & LABELS */}
        {points.map((p, i) => {
          const isHovered = hoveredIdx === i;
          return (
            <g
              key={i}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <circle
                cx={p.cx}
                cy={p.cy}
                r={isHovered ? 5 : 3}
                fill="#166534"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                className="transition-all duration-150"
              />
              {(i % labelStep === 0 || i === points.length - 1) && (
                <text
                  x={p.cx}
                  y={height - 8}
                  textAnchor="middle"
                  className={`text-[9px] font-medium ${
                    isHovered ? 'fill-[#166534] font-bold' : 'fill-[#6B7280]'
                  }`}
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* HOVER TOOLTIP */}
      {hoveredPoint && (
        <div className="absolute top-2 right-4 bg-gray-900/95 text-white px-2.5 py-1.5 rounded-lg text-xs shadow pointer-events-none z-10 flex items-center gap-2">
          <span>{hoveredPoint.label}:</span>
          <span className="font-bold text-emerald-400">{hoveredPoint.pax} khách</span>
        </div>
      )}
    </div>
  );
};

/* =========================================================================================
   SUBCOMPONENT 3: TOP TOURS BY REVENUE HORIZONTAL BARS
========================================================================================= */
interface TopToursListProps {
  topTours: TopTourItem[];
}

const TopToursList: React.FC<TopToursListProps> = ({ topTours }) => {
  const maxRevenue = useMemo(() => {
    return Math.max(...topTours.map((t) => t.revenue), 1);
  }, [topTours]);

  return (
    <div className="space-y-3 pt-1">
      {topTours.map((t, idx) => {
        const percent = Math.max(4, Math.round((t.revenue / maxRevenue) * 100));
        return (
          <div key={idx} className="group cursor-default">
            <div className="flex items-center justify-between text-xs sm:text-sm font-semibold mb-1">
              <div className="flex items-center gap-2 truncate">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                    idx === 0
                      ? 'bg-amber-100 text-amber-800'
                      : idx === 1
                      ? 'bg-gray-200 text-gray-700'
                      : idx === 2
                      ? 'bg-amber-700/20 text-amber-900'
                      : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  {idx + 1}
                </span>
                <span className="text-[#17201A] truncate group-hover:text-[#166534] transition-colors">
                  {t.name}
                </span>
              </div>
              <div className="text-right shrink-0 ml-2">
                <span className="text-[#166534] font-bold tabular-nums">
                  {formatVNĐ(t.revenue)}
                </span>
              </div>
            </div>

            {/* PROGRESS BAR & SUBTITLE */}
            <div className="flex items-center gap-2">
              <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-[#166534] h-full rounded-full transition-all duration-300"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="text-[11px] text-[#6B7280] font-medium shrink-0">
                {t.pax} khách · {t.deals} booking
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

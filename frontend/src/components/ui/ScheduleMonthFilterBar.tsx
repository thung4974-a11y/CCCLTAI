import React from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  getVietnamDateInfo,
  getPreviousMonthYm,
  getNextMonthYm,
  formatMonthYearDisplay,
} from '../../utils/scheduleFilter.util';

export interface ScheduleMonthNavigatorProps {
  currentYm: string; // 'YYYY-MM' or 'tat-ca'
  onChangeMonth: (ym: string) => void;
  selectedDate: string | null; // 'YYYY-MM-DD' or null
  onSelectDate: (dateYmd: string | null) => void;
  onResetToday: () => void;
  onToggleAll?: () => void;
  showAllButton?: boolean;
  className?: string;
}

export const ScheduleMonthNavigator: React.FC<ScheduleMonthNavigatorProps> = ({
  currentYm,
  onChangeMonth,
  selectedDate,
  onSelectDate,
  onResetToday,
  onToggleAll,
  showAllButton = true,
  className = '',
}) => {
  const vnInfo = getVietnamDateInfo();
  const todayIso = vnInfo.todayStr; // 'YYYY-MM-DD'
  const isAllMonths = currentYm === 'tat-ca';

  // Determine active date displayed in Row 1
  const activeDateIso = selectedDate || todayIso;
  const isSelectedDifferent = !!selectedDate && selectedDate !== todayIso;

  // Format to dd/mm/yyyy
  const formatDmy = (isoStr: string) => {
    if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
    const [y, m, d] = isoStr.split('-');
    return `${d}/${m}/${y}`;
  };

  const displayDateText = formatDmy(activeDateIso);

  const handlePrev = () => {
    const base = isAllMonths ? vnInfo.currentYm : currentYm;
    const prev = getPreviousMonthYm(base);
    onChangeMonth(prev);
  };

  const handleNext = () => {
    const base = isAllMonths ? vnInfo.currentYm : currentYm;
    const next = getNextMonthYm(base);
    onChangeMonth(next);
  };

  const handleDateInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedVal = e.target.value; // 'YYYY-MM-DD'
    if (pickedVal) {
      onSelectDate(pickedVal);
      const pickedYm = pickedVal.substring(0, 7);
      if (pickedYm && pickedYm !== currentYm) {
        onChangeMonth(pickedYm);
      }
    }
  };

  const handleResetToday = () => {
    onResetToday();
    if (currentYm !== vnInfo.currentYm && currentYm !== 'tat-ca') {
      onChangeMonth(vnInfo.currentYm);
    }
  };

  return (
    <div
      className={`bg-white border border-[#E2E8E3] rounded-xl p-3 sm:p-4 shadow-xs space-y-3 transition-all ${className}`}
    >
      {/* Hàng 1: nhãn "Hôm nay:" và ô chọn ngày dd/mm/yyyy với biểu tượng lịch bên phải */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#17201A]">
            {isSelectedDifferent ? 'Ngày chọn:' : 'Hôm nay:'}
          </span>
          <div className="relative inline-flex items-center bg-white border border-[#E2E8E3] rounded-lg px-2.5 py-1.5 shadow-xs hover:border-[#166534] focus-within:ring-2 focus-within:ring-[#166534]/20 focus-within:border-[#166534] transition-colors cursor-pointer">
            <span className="text-xs font-medium text-[#17201A] mr-2 select-none">
              {displayDateText}
            </span>
            <Calendar className="w-4 h-4 text-[#166534] shrink-0 pointer-events-none" />
            <input
              type="date"
              value={activeDateIso}
              onChange={handleDateInput}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              aria-label={isSelectedDifferent ? 'Chọn ngày khác' : 'Chọn ngày'}
            />
          </div>
          {isSelectedDifferent && (
            <button
              type="button"
              onClick={handleResetToday}
              className="text-xs px-2.5 py-1 rounded-md bg-[#DCFCE7] text-[#166534] hover:bg-[#BBF7D0] font-medium transition-colors border border-[#22C55E]/30 cursor-pointer shadow-xs active:scale-95"
            >
              Hôm nay
            </button>
          )}
        </div>
      </div>

      {/* Hàng 2 (căn giữa): nút tròn ◀, chữ đậm "Tháng MM/YYYY", nút tròn ▶, nút "Tất cả" */}
      <div className="flex items-center justify-center gap-2.5 sm:gap-4 relative pt-0.5">
        <button
          type="button"
          onClick={handlePrev}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-white border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4] text-[#17201A] transition-colors shadow-xs cursor-pointer active:scale-95 shrink-0"
          title="Tháng trước"
          aria-label="Tháng trước"
        >
          <ChevronLeft className="w-5 h-5 text-[#166534]" />
        </button>

        <span className="text-base sm:text-lg font-bold text-[#17201A] min-w-[130px] sm:min-w-[160px] text-center select-none tracking-tight">
          {isAllMonths ? 'Tất cả các tháng' : formatMonthYearDisplay(currentYm)}
        </span>

        <button
          type="button"
          onClick={handleNext}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-white border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4] text-[#17201A] transition-colors shadow-xs cursor-pointer active:scale-95 shrink-0"
          title="Tháng sau"
          aria-label="Tháng sau"
        >
          <ChevronRight className="w-5 h-5 text-[#166534]" />
        </button>

        {showAllButton && onToggleAll && (
          <button
            type="button"
            onClick={onToggleAll}
            className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors shadow-xs cursor-pointer active:scale-95 ${
              isAllMonths
                ? 'bg-[#166534] text-white border border-[#166534]'
                : 'bg-white text-[#17201A] border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4]'
            }`}
          >
            Tất cả
          </button>
        )}
      </div>
    </div>
  );
};

// Backwards compatibility alias
export const ScheduleMonthFilterBar = ScheduleMonthNavigator;

export const ScheduleEmptyFilterState: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <div
      className={`py-8 text-center text-sm font-medium text-[#66736A] bg-white border border-[#E2E8E3] rounded-xl shadow-xs ${className}`}
    >
      Không có lịch
    </div>
  );
};

export const TourEmptyMonthState: React.FC<{ onShowAll?: () => void; className?: string }> = ({
  onShowAll,
  className = '',
}) => {
  return (
    <div
      className={`py-8 text-center text-sm font-medium text-[#66736A] bg-white border border-[#E2E8E3] rounded-xl shadow-xs flex flex-col items-center justify-center gap-3 ${className}`}
    >
      <span>Không có tour</span>
      {onShowAll && (
        <button
          type="button"
          onClick={onShowAll}
          className="text-xs px-3 py-1.5 rounded-lg font-semibold bg-white text-[#17201A] border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4] transition-colors shadow-xs cursor-pointer active:scale-95"
        >
          Tất cả
        </button>
      )}
    </div>
  );
};

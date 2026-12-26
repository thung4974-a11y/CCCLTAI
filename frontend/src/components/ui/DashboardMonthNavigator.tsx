import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  getVietnamDateInfo,
  getPreviousMonthYm,
  getNextMonthYm,
  formatMonthYearDisplay,
} from '../../utils/scheduleFilter.util';

export interface DashboardMonthNavigatorProps {
  currentYm: string; // 'YYYY-MM' or 'ca-nam'
  selectedYear: number;
  selectedMonth: number;
  isYearMode: boolean;
  onChangeMonth: (ym: string) => void;
  onSelectCurrentMonth: () => void;
  onToggleYearMode: () => void;
  className?: string;
}

export const DashboardMonthNavigator: React.FC<DashboardMonthNavigatorProps> = ({
  currentYm,
  selectedYear,
  selectedMonth,
  isYearMode,
  onChangeMonth,
  onSelectCurrentMonth,
  onToggleYearMode,
  className = '',
}) => {
  const vnInfo = getVietnamDateInfo();
  const isCurrentMonth = !isYearMode && selectedYear === vnInfo.year && selectedMonth === vnInfo.month;

  const handlePrev = () => {
    if (isYearMode) {
      // Từ chế độ "Cả năm" bấm ◀ thì quay về chế độ theo tháng (lấy tháng 10 của năm đó hoặc tháng trước hiện tại)
      const baseMonth = selectedYear === vnInfo.year ? vnInfo.month : 12;
      const prev = getPreviousMonthYm(`${selectedYear}-${String(baseMonth).padStart(2, '0')}`);
      onChangeMonth(prev);
    } else {
      const prev = getPreviousMonthYm(currentYm);
      onChangeMonth(prev);
    }
  };

  const handleNext = () => {
    if (isYearMode) {
      // Từ chế độ "Cả năm" bấm ▶ thì quay về chế độ theo tháng
      const baseMonth = selectedYear === vnInfo.year ? vnInfo.month : 1;
      const next = getNextMonthYm(`${selectedYear}-${String(baseMonth).padStart(2, '0')}`);
      onChangeMonth(next);
    } else {
      const next = getNextMonthYm(currentYm);
      onChangeMonth(next);
    }
  };

  const displayText = isYearMode
    ? `Cả năm ${selectedYear}`
    : formatMonthYearDisplay(currentYm);

  return (
    <div
      className={`bg-white border border-[#E2E8E3] rounded-xl p-3 sm:p-3.5 shadow-xs transition-all ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* KHỐI NÚT ◀ CHỮ THÁNG ▶ (CĂN GIỮA / NỔI BẬT) */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={handlePrev}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-white border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4] text-[#17201A] transition-colors shadow-xs cursor-pointer active:scale-95 shrink-0"
            title="Tháng trước"
            aria-label="Tháng trước"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5 text-[#166534]" />
          </button>

          <span className="text-sm sm:text-base font-bold text-[#17201A] min-w-[120px] sm:min-w-[140px] text-center select-none tracking-tight">
            {displayText}
          </span>

          <button
            type="button"
            onClick={handleNext}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-white border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4] text-[#17201A] transition-colors shadow-xs cursor-pointer active:scale-95 shrink-0"
            title="Tháng sau"
            aria-label="Tháng sau"
          >
            <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 text-[#166534]" />
          </button>
        </div>

        {/* CÁC NÚT NHỎ ĐIỀU HƯỚNG BỔ SỢ: "Tháng này" và "Cả năm" */}
        <div className="flex items-center gap-2">
          {!isCurrentMonth && (
            <button
              type="button"
              onClick={onSelectCurrentMonth}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-[#DCFCE7] text-[#166534] hover:bg-[#BBF7D0] font-semibold transition-colors border border-[#22C55E]/30 cursor-pointer shadow-xs active:scale-95"
            >
              Tháng này
            </button>
          )}

          <button
            type="button"
            onClick={onToggleYearMode}
            className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors shadow-xs cursor-pointer active:scale-95 ${
              isYearMode
                ? 'bg-[#166534] text-white border border-[#166534]'
                : 'bg-white text-[#17201A] border border-[#E2E8E3] hover:border-[#166534] hover:bg-[#F0FDF4]'
            }`}
          >
            Cả năm
          </button>
        </div>
      </div>
    </div>
  );
};

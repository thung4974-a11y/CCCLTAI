import React, { useState, useRef, useEffect } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X, RotateCcw } from 'lucide-react';
import { extractVietnamDateOnly, formatToVietnameseDate } from '../../utils/dateFilter.util';

export interface DatePickerProps {
  value: string | null; // Normalized 'YYYY-MM-DD' or null
  onChange: (val: string | null) => void;
  placeholder?: string;
  className?: string;
  highlightDates?: string[]; // Array of 'YYYY-MM-DD' that have tours
}

export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  placeholder = 'Chọn ngày khởi hành (dd/mm/yyyy)...',
  className = '',
  highlightDates = [],
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Determine initial calendar month and year based on value or current date (Vietnam time)
  const initialDate = value ? new Date(value) : new Date();
  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth() + 1); // 1-12

  // Update calendar view when value changes from outside
  useEffect(() => {
    if (value) {
      const ymd = extractVietnamDateOnly(value);
      if (ymd) {
        const [y, m] = ymd.split('-').map(Number);
        setViewYear(y);
        setViewMonth(m);
      }
    }
  }, [value]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Navigation handlers
  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setViewYear(parseInt(e.target.value, 10));
  };

  const handleMonthChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setViewMonth(parseInt(e.target.value, 10));
  };

  // Calendar Math: Week starts on Monday (T2)
  // Day 0 in JS is Sunday. If day === 0 -> col 6. If day > 0 -> col (day - 1).
  const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
  const firstDayRaw = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0..6
  const mondayOffset = firstDayRaw === 0 ? 6 : firstDayRaw - 1; // 0..6

  const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  // Current today string in Vietnam time
  const todayYmd = extractVietnamDateOnly(new Date());

  const handleSelectDay = (day: number) => {
    const dateStr = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    onChange(dateStr);
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(null);
  };

  const handleJumpToday = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (todayYmd) {
      onChange(todayYmd);
      const [y, m] = todayYmd.split('-').map(Number);
      setViewYear(y);
      setViewMonth(m);
    }
    setIsOpen(false);
  };

  const formattedDisplay = value ? formatToVietnameseDate(value) : '';

  // Generate Year options (e.g. from 2024 to 2030)
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 7 }, (_, i) => currentYear - 2 + i);

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      {/* TRIGGER INPUT BOX */}
      <div
        onClick={() => setIsOpen((prev) => !prev)}
        className={`flex items-center justify-between gap-2 px-3 py-2 sm:py-1.5 text-xs bg-white border rounded-md cursor-pointer select-none transition-all shadow-sm ${
          isOpen ? 'border-[#166534] ring-1 ring-[#166534]' : 'border-[#E2E8E3] hover:border-[#166534]/70'
        } ${value ? 'bg-[#F0FDF4] border-[#166534]/50' : ''}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <CalendarIcon className={`w-4 h-4 flex-shrink-0 ${value ? 'text-[#166534]' : 'text-[#66736A]'}`} />
          {value ? (
            <span className="font-bold text-[#166534] tabular-nums tracking-wide">
              {formattedDisplay}
            </span>
          ) : (
            <span className="text-[#66736A]/80 truncate">{placeholder}</span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={handleClear}
              title="Xóa chọn ngày (Xem tất cả)"
              className="p-1 text-[#66736A] hover:text-[#DC2626] hover:bg-black/5 rounded-full transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* DROPDOWN CALENDAR */}
      {isOpen && (
        <div className="absolute left-0 mt-1.5 z-50 w-72 sm:w-80 p-3 bg-white border border-[#E2E8E3] rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-100">
          {/* Header Controls */}
          <div className="flex items-center justify-between pb-2.5 border-b border-[#E2E8E3] mb-2">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1 text-[#66736A] hover:text-[#17201A] hover:bg-[#F2F7F4] rounded-md transition-colors"
              title="Tháng trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Month & Year Selectors */}
            <div className="flex items-center gap-1.5">
              <select
                value={viewMonth}
                onChange={handleMonthChange}
                onClick={(e) => e.stopPropagation()}
                className="text-xs font-semibold text-[#17201A] bg-transparent hover:bg-[#F2F7F4] p-1 rounded cursor-pointer outline-none border border-transparent focus:border-[#166534]"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>

              <select
                value={viewYear}
                onChange={handleYearChange}
                onClick={(e) => e.stopPropagation()}
                className="text-xs font-semibold text-[#17201A] bg-transparent hover:bg-[#F2F7F4] p-1 rounded cursor-pointer outline-none border border-transparent focus:border-[#166534]"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1 text-[#66736A] hover:text-[#17201A] hover:bg-[#F2F7F4] rounded-md transition-colors"
              title="Tháng sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Row (Starts from Monday) */}
          <div className="grid grid-cols-7 gap-1 text-center mb-1">
            {weekdays.map((wd, i) => (
              <span
                key={wd}
                className={`text-[11px] font-semibold py-1 select-none ${
                  i === 6 ? 'text-red-500' : 'text-[#66736A]'
                }`}
              >
                {wd}
              </span>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1">
            {/* Empty offset days */}
            {Array.from({ length: mondayOffset }).map((_, i) => (
              <div key={`offset-${i}`} className="h-8" />
            ))}

            {/* Days in Month */}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dateKey = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const isSelected = value === dateKey;
              const isToday = todayYmd === dateKey;
              const hasTours = highlightDates.includes(dateKey);

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`h-8 w-full rounded-md text-xs font-medium flex flex-col items-center justify-center transition-all relative ${
                    isSelected
                      ? 'bg-[#166534] text-white font-bold shadow-sm'
                      : isToday
                      ? 'bg-[#E8F2EE] text-[#166534] font-bold border border-[#166534]/40 hover:bg-[#D5E8E0]'
                      : 'text-[#17201A] hover:bg-[#F2F7F4]'
                  }`}
                >
                  <span>{day}</span>
                  {hasTours && !isSelected && (
                    <span className="w-1 h-1 rounded-full bg-[#166534] absolute bottom-1" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Footer Actions */}
          <div className="mt-3 pt-2.5 border-t border-[#E2E8E3] flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleJumpToday}
              className="text-[#166534] hover:underline font-semibold flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Hôm nay</span>
            </button>

            {value && (
              <button
                type="button"
                onClick={handleClear}
                className="text-[#DC2626] hover:underline font-medium"
              >
                Xem tất cả tour
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

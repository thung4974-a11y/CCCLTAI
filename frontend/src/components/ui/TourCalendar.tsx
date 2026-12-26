import React from 'react';
import { ChevronLeft, ChevronRight, Compass } from 'lucide-react';

export interface CalendarTour {
  id: number;
  schedule_id?: number;
  name: string;
  day: number;
  month?: number;
  year?: number;
  loc?: string;
  date?: string;
  endDate?: string;
  rawStartDate?: string;
  rawEndDate?: string;
  pax?: number;
  maxPax?: number;
  price?: number;
  guide?: string;
  status?: string;
  paidRevenue?: number;
  remainingRevenue?: number;
  revenue?: number;
  totalContractRevenue?: number;
  icon?: string;
  image?: string | null;
  customers?: any[];
  [key: string]: any;
}

/**
 * Universal date string in Asia/Ho_Chi_Minh timezone (YYYY-MM-DD)
 */
export function getVietnamTodayString(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

/**
 * Universal multi-day tour check across day, month, year
 */
export function isTourRunningOnDay(
  t: CalendarTour,
  day: number,
  month: number,
  year: number
): boolean {
  if (t.rawStartDate && typeof t.rawStartDate === 'string') {
    const startStr = t.rawStartDate.split('T')[0];
    const endStr = (t.rawEndDate && typeof t.rawEndDate === 'string' ? t.rawEndDate : t.rawStartDate).split('T')[0];
    const checkStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return checkStr >= startStr && checkStr <= endStr;
  }

  let startDay = t.day || 0;
  let startMonth = t.month || month;
  let endDay = startDay;
  let endMonth = startMonth;

  if (t.date && typeof t.date === 'string') {
    if (t.date.includes('-')) {
      const p = t.date.split('T')[0].split('-');
      if (p.length === 3) {
        const checkStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const endStr = t.endDate && typeof t.endDate === 'string' ? t.endDate.split('T')[0] : t.date.split('T')[0];
        return checkStr >= t.date.split('T')[0] && checkStr <= endStr;
      }
    } else if (t.date.includes('/')) {
      const p = t.date.split('/');
      startDay = parseInt(p[0], 10) || 0;
      startMonth = parseInt(p[1], 10) || month;
    }
  }

  if (t.endDate && typeof t.endDate === 'string' && t.endDate.includes('/')) {
    const p = t.endDate.split('/');
    endDay = parseInt(p[0], 10) || startDay;
    endMonth = parseInt(p[1], 10) || startMonth;
  }

  if (startMonth === month && endMonth === month) {
    return day >= startDay && day <= endDay;
  } else if (startMonth === month && endMonth > month) {
    return day >= startDay;
  } else if (startMonth < month && endMonth === month) {
    return day <= endDay;
  } else if (startMonth < month && endMonth > month) {
    return true;
  }
  return false;
}

interface TourCalendarProps {
  month?: number;
  year?: number;
  tours?: CalendarTour[];
  selectedDay?: number | null;
  onSelectDay?: (day: number) => void;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
}

export const TourCalendar: React.FC<TourCalendarProps> = ({
  month = new Date().getMonth() + 1,
  year = new Date().getFullYear(),
  tours = [],
  selectedDay = null,
  onSelectDay,
  onPrevMonth,
  onNextMonth,
}) => {
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDayOffset = new Date(year, month - 1, 1).getDay();
  const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  // Current Vietnam Date
  const todayStr = getVietnamTodayString();

  // Map tours to specific days of this month using universal date checker
  const tourDaysMap = new Map<number, CalendarTour[]>();
  for (let d = 1; d <= daysInMonth; d++) {
    const dayTours = tours.filter((t) => isTourRunningOnDay(t, d, month, year));
    if (dayTours.length > 0) {
      tourDaysMap.set(d, dayTours);
    }
  }

  const cells = [];
  for (let i = 0; i < firstDayOffset; i++) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(d);
  }

  const monthlyTourCount = new Set(Array.from(tourDaysMap.values()).flat().map((t) => t.schedule_id || t.id)).size;

  return (
    <div className="w-full select-none">
      {/* HEADER WITH MONTH NAVIGATION */}
      <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#E2E8E3]">
        <div className="flex items-center gap-2">
          <span className="font-sans text-[16px] font-semibold text-[#17201A]">
            Tháng {month} / {year}
          </span>
          <span className="text-[11.5px] px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#166534] font-medium">
            {monthlyTourCount} tour trong tháng
          </span>
        </div>

        {(onPrevMonth || onNextMonth) && (
          <div className="flex items-center gap-1">
            {onPrevMonth && (
              <button
                type="button"
                onClick={onPrevMonth}
                className="p-1 rounded hover:bg-[#F5F4F0] text-[#66736A] hover:text-[#17201A] transition-colors"
                title="Tháng trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {onNextMonth && (
              <button
                type="button"
                onClick={onNextMonth}
                className="p-1 rounded hover:bg-[#F5F4F0] text-[#66736A] hover:text-[#17201A] transition-colors"
                title="Tháng sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* WEEKDAY LABELS */}
      <div className="grid grid-cols-7 gap-1 text-center mb-1">
        {weekdays.map((w, idx) => (
          <div
            key={idx}
            className={`text-[11px] font-bold uppercase py-1 ${
              idx === 0 ? 'text-red-500' : 'text-[#66736A]'
            }`}
          >
            {w}
          </div>
        ))}
      </div>

      {/* DAYS GRID */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {cells.map((day, idx) => {
          if (!day) {
            return <div key={`empty-${idx}`} className="h-10 rounded-md" />;
          }

          const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const isPast = dayStr < todayStr;
          const isToday = dayStr === todayStr;
          const dayTours = tourDaysMap.get(day) || [];
          const hasTour = dayTours.length > 0;
          const isSelected = selectedDay === day;

          let cellClass = 'h-10 rounded-md flex flex-col items-center justify-center relative transition-all cursor-pointer text-xs ';

          if (isSelected) {
            cellClass += 'bg-[#166534] text-white font-bold ring-2 ring-[#166534]/50 shadow-sm ';
            if (isToday) {
              cellClass += 'border-2 border-white ';
            }
          } else if (hasTour) {
            if (isPast) {
              // Past day with tours: lighter highlight
              cellClass += 'bg-[#F0FDF4] border border-[#86EFAC]/70 text-[#15803D] font-medium hover:bg-[#DCFCE7] shadow-2xs ';
            } else {
              // Future/today with tours: standard highlight
              cellClass += 'bg-[#DCFCE7] border border-[#22C55E]/50 text-[#166534] font-bold hover:bg-[#BBF7D0] shadow-2xs ';
            }
            if (isToday) {
              cellClass += 'border-2 border-[#166534] ';
            }
          } else if (isToday) {
            // Today with no tour: outline border
            cellClass += 'bg-[#F0FDF4] border-2 border-[#166534] text-[#166534] font-bold hover:bg-[#E2E8E3] ';
          } else {
            cellClass += 'hover:bg-[#F5F4F0] text-[#17201A] ';
          }

          return (
            <div
              key={`day-${day}`}
              onClick={() => onSelectDay && onSelectDay(day)}
              className={cellClass}
              title={
                hasTour
                  ? `Ngày ${day}/${month}: ${dayTours.map((t) => t.name).join(', ')}`
                  : `Ngày ${day}/${month}/${year}`
              }
            >
              <span>{day}</span>
              {hasTour && (
                <div className="flex items-center gap-0.5 mt-0.5">
                  <div
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected
                        ? 'bg-white'
                        : isPast
                        ? 'bg-[#86EFAC]'
                        : 'bg-[#166534]'
                    }`}
                  />
                  {dayTours.length > 1 && (
                    <span
                      className={`text-[9px] leading-none ${
                        isSelected
                          ? 'text-white'
                          : isPast
                          ? 'text-[#15803D]'
                          : 'text-[#166534]'
                      }`}
                    >
                      +{dayTours.length - 1}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* EMPTY MONTH MESSAGE */}
      {monthlyTourCount === 0 && (
        <div className="mt-3 p-2 text-center text-xs text-[#8F8F8A] bg-[#F5F4F0] rounded-md border border-[#E2E8E3]">
          Không có tour trong tháng này
        </div>
      )}

      {/* FOOTER LEGEND */}
      <div className="mt-3 pt-2.5 border-t border-[#E2E8E3] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#66736A]">
        <div className="flex items-center flex-wrap gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#DCFCE7] border border-[#22C55E]/50 inline-block" />
            <span>Tour sắp tới</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F0FDF4] border border-[#86EFAC]/70 inline-block" />
            <span>Tour đã qua</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#166534] inline-block" />
            <span>Đang chọn</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-white border-2 border-[#166534] inline-block" />
            <span>Hôm nay</span>
          </div>
        </div>
      </div>
    </div>
  );
};

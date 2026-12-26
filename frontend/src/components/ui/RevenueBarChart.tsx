import React from 'react';

export interface BarData {
  label: string;
  value: number;
  rawValue?: number;
  displayValue?: string;
  isCurrent?: boolean;
  isSelected?: boolean;
  monthNum?: number;
}

interface RevenueBarChartProps {
  data: BarData[];
  height?: number;
  selectedMonthNum?: number;
  onSelectMonth?: (monthNum: number) => void;
}

export const RevenueBarChart: React.FC<RevenueBarChartProps> = ({
  data,
  height = 100,
  selectedMonthNum,
  onSelectMonth,
}) => {
  const currentMonthNum = new Date().getMonth() + 1;
  const currentLabel = `T${currentMonthNum}`;
  const maxValue = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="w-full flex flex-col justify-end">
      <div
        className="flex items-end justify-between gap-1.5 sm:gap-2 pt-4 pb-1 border-b border-[#E2E8E3]"
        style={{ height: `${height + 28}px` }}
      >
        {data.map((item, idx) => {
          const mNum = item.monthNum || idx + 1;
          const heightPercent = Math.round((item.value / maxValue) * 100);
          const isHighest = item.value === maxValue && maxValue > 0;
          const isCurrent = item.isCurrent ?? (item.label === currentLabel);
          const isSelected = item.isSelected ?? (selectedMonthNum === mNum);

          return (
            <div
              key={idx}
              onClick={() => onSelectMonth && onSelectMonth(mNum)}
              className="flex-1 flex flex-col items-center justify-end h-full group relative cursor-pointer"
              title={item.displayValue ? `${item.label}: ${item.displayValue}` : `${item.label}: ${item.value}M`}
            >
              {/* DISPLAY VALUE ON TOP */}
              {item.displayValue && (
                <span className={`text-[11px] font-semibold mb-1 tabular-nums transition-transform duration-200 group-hover:-translate-y-0.5 whitespace-nowrap ${
                  isSelected ? 'text-[#166534] font-bold scale-105' : 'text-[#166534]'
                }`}>
                  {item.displayValue}
                </span>
              )}
              {/* BAR */}
              <div
                className={`w-full max-w-[28px] rounded-t-sm transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  isSelected
                    ? 'bg-[#166534] ring-2 ring-[#22C55E] shadow-sm'
                    : isHighest
                    ? 'bg-[#15803D] shadow-xs'
                    : isCurrent
                    ? 'bg-[#22C55E] ring-2 ring-[#166534]/30 shadow-xs'
                    : 'bg-[#DCFCE7] group-hover:bg-[#22C55E]/60'
                }`}
                style={{ height: `${Math.max(item.value > 0 ? 8 : 4, heightPercent)}%` }}
              />
            </div>
          );
        })}
      </div>

      {/* LABELS */}
      <div className="flex justify-between gap-1.5 sm:gap-2 mt-2">
        {data.map((item, idx) => {
          const mNum = item.monthNum || idx + 1;
          const isCurrent = item.isCurrent ?? (item.label === currentLabel);
          const isSelected = item.isSelected ?? (selectedMonthNum === mNum);

          return (
            <div
              key={idx}
              onClick={() => onSelectMonth && onSelectMonth(mNum)}
              className={`flex-1 text-center text-xs transition-colors cursor-pointer ${
                isSelected
                  ? 'font-bold text-[#166534] bg-[#DCFCE7] rounded px-0.5 py-0.5 shadow-2xs'
                  : isCurrent
                  ? 'font-bold text-[#166534]'
                  : 'font-medium text-[#66736A] hover:text-[#17201A]'
              }`}
            >
              <div>{item.label}</div>
              {isCurrent && !isSelected && (
                <span className="block mx-auto mt-0.5 w-1.5 h-1.5 rounded-full bg-[#166534]" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

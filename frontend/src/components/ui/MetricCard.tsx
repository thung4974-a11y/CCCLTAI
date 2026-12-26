import React from 'react';

interface MetricCardProps {
 label: string;
 value: string | number;
 subtext?: string;
 trend?: 'up' | 'down' | 'neutral';
 trendValue?: string;
 icon?: React.ReactNode;
 variant?: 'green' | 'amber' | 'blue' | 'red' | 'default';
 className?: string;
 valueClassName?: string;
}

export const MetricCard: React.FC<MetricCardProps> = ({
 label,
 value,
 subtext,
 trend,
 trendValue,
 icon,
 variant = 'default',
 className = '',
 valueClassName = '',
}) => {
 const getIconContainerStyle = () => {
 switch (variant) {
 case 'amber':
 return 'bg-[#FEF3C7] text-[#92400E]';
 case 'blue':
 return 'bg-[#E0F2FE] text-[#0369A1]';
 case 'red':
 return 'bg-[#FEE2E2] text-[#991B1B]';
 case 'green':
 case 'default':
 default:
 return 'bg-[#ECFDF5] text-[#166534]';
 }
 };

 return (
 <div
 className={`bg-white rounded-lg p-5 border border-[#E2E8E3] shadow-sm transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:shadow-md hover:-translate-y-0.5 hover:border-[#22C55E]/40 ${className}`}
 >
 <div className="flex items-center justify-between gap-3 mb-2.5">
 <span className="text-xs font-semibold uppercase tracking-wider text-[#66736A]">
 {label}
 </span>
 {icon && (
 <div className={`p-2 rounded-md shrink-0 flex items-center justify-center ${getIconContainerStyle()}`}>
 {icon}
 </div>
 )}
 </div>

 <div className={`text-2xl sm:text-3xl font-bold tracking-tight tabular-nums leading-none my-1 ${valueClassName || 'text-[#17201A]'}`}>
 {value}
 </div>

 {(subtext || trendValue) && (
 <div className="flex items-center gap-2 mt-3 text-xs text-[#66736A]">
 {trendValue && (
 <span
 className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm font-semibold text-[11px] tabular-nums ${
 trend === 'up'
 ? 'bg-[#DCFCE7] text-[#166534]'
 : trend === 'down'
 ? 'bg-[#FEE2E2] text-[#991B1B]'
 : 'bg-[#F1F3F1] text-[#66736A]'
 }`}
 >
 {trend === 'up' && ''}
 {trend === 'down' && ''}
 {trendValue}
 </span>
 )}
 {subtext && <span className="truncate">{subtext}</span>}
 </div>
 )}
 </div>
 );
};

import React from 'react';

interface ProgressBarProps {
 percent: number;
 height?: number;
 variant?: 'green' | 'amber' | 'blue' | 'red';
 className?: string;
 showLabel?: boolean;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
 percent,
 height = 6,
 variant = 'green',
 className = '',
 showLabel = false,
}) => {
 const clampedPercent = Math.min(100, Math.max(0, percent));

 const getBarColor = () => {
 switch (variant) {
 case 'amber':
 return 'bg-[#F5A524]';
 case 'blue':
 return 'bg-[#3B82F6]';
 case 'red':
 return 'bg-[#EF4444]';
 case 'green':
 default:
 return 'bg-[#166534]';
 }
 };

 return (
 <div className={`w-full ${className}`}>
 {showLabel && (
 <div className="flex justify-between text-xs text-[#66736A] mb-1 font-medium tabular-nums">
 <span>Tiến độ</span>
 <span>{clampedPercent}%</span>
 </div>
 )}
 <div
 className="w-full bg-[#ECFDF5] rounded-full overflow-hidden border border-[#DCFCE7]/60"style={{ height: `${height}px` }}
 >
 <div
 className={`h-full rounded-full transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${getBarColor()}`}
 style={{ width: `${clampedPercent}%` }}
 />
 </div>
 </div>
 );
};

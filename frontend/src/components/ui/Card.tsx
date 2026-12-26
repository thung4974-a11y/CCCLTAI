import React from 'react';

interface CardProps {
 title?: React.ReactNode;
 subtitle?: string;
 action?: React.ReactNode;
 children: React.ReactNode;
 className?: string;
 headerBorder?: boolean;
 hoverable?: boolean;
 onClick?: () =>void;
}

export const Card: React.FC<CardProps> = ({
 title,
 subtitle,
 action,
 children,
 className = '',
 headerBorder = true,
 hoverable = false,
 onClick,
}) => {
 return (
 <div
 onClick={onClick}
 className={`bg-white rounded-lg p-5 sm:p-6 border border-[#E2E8E3] shadow-sm transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
 hoverable ? 'hover:shadow-md hover:-translate-y-0.5 hover:border-[#22C55E]/40 cursor-pointer' : ''
 } ${className}`}
 >
 {(title || subtitle || action) && (
 <div
 className={`flex items-start justify-between gap-3 ${
 headerBorder ? 'pb-3.5 mb-4 border-b border-[#E2E8E3]' : 'mb-3.5'
 }`}
 >
 <div>
 {title && (
 <h2 className="text-base sm:text-lg font-semibold text-[#17201A] tracking-tight">
 {title}
 </h2>
 )}
 {subtitle && (
 <p className="text-xs sm:text-sm text-[#66736A] mt-0.5 font-normal">
 {subtitle}
 </p>
 )}
 </div>
 {action && <div className="shrink-0">{action}</div>}
 </div>
 )}
 <div>{children}</div>
 </div>
 );
};

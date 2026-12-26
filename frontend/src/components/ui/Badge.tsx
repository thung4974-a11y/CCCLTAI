import React from 'react';

export type BadgeVariant = 'green' | 'success' | 'amber' | 'warning' | 'blue' | 'info' | 'red' | 'error' | 'neutral' | 'gray';

interface BadgeProps {
 variant?: BadgeVariant;
 children: React.ReactNode;
 className?: string;
 size?: 'xs' | 'sm' | 'md' | 'lg';
 dot?: boolean;
 icon?: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({
 variant = 'gray',
 children,
 className = '',
 size = 'md',
 dot = false,
 icon,
}) => {
 const getVariantStyles = () => {
 switch (variant) {
 case 'green':
 case 'success':
 return 'bg-[#DCFCE7] text-[#166534] border border-[#22C55E]/30';
 case 'amber':
 case 'warning':
 return 'bg-[#FEF3C7] text-[#92400E] border border-[#F5A524]/30';
 case 'blue':
 case 'info':
 return 'bg-[#E0F2FE] text-[#0369A1] border border-[#3B82F6]/30';
 case 'red':
 case 'error':
 return 'bg-[#FEE2E2] text-[#991B1B] border border-[#EF4444]/30';
 case 'neutral':
 return 'bg-[#F5F1E8] text-[#8A7F6B] border border-[#E8E1D4]';
 case 'gray':
 default:
 return 'bg-[#F1F3F1] text-[#66736A] border border-[#E2E8E3]';
 }
 };

 const getDotColor = () => {
 switch (variant) {
 case 'green':
 case 'success':
 return 'bg-[#166534]';
 case 'amber':
 case 'warning':
 return 'bg-[#D97706]';
 case 'blue':
 case 'info':
 return 'bg-[#0284C7]';
 case 'red':
 case 'error':
 return 'bg-[#DC2626]';
 case 'neutral':
 return 'bg-[#8A7F6B]';
 default:
 return 'bg-[#66736A]';
 }
 };

 const getSizeStyles = () => {
 switch (size) {
 case 'xs':
 return 'px-1.5 py-0.5 text-[10px] rounded-sm gap-1';
 case 'sm':
 return 'px-2 py-0.5 text-xs font-medium rounded-sm gap-1';
 case 'md':
 default:
 return 'px-2.5 py-1 text-xs font-medium rounded-sm gap-1.5';
 case 'lg':
 return 'px-3 py-1 text-sm font-medium rounded-md gap-1.5';
 }
 };

 return (
 <span
 className={`inline-flex items-center font-medium leading-none tracking-tight select-none ${getVariantStyles()} ${getSizeStyles()} ${className}`}
 >
 {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getDotColor()}`} />}
 {icon && <span className="shrink-0 flex items-center">{icon}</span>}
 <span>{children}</span>
 </span>
 );
};

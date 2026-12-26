import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
 variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'default';
 size?: 'xs' | 'sm' | 'md' | 'lg';
 children: React.ReactNode;
 icon?: React.ReactNode;
 loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
 variant = 'secondary',
 size = 'md',
 children,
 icon,
 loading = false,
 className = '',
 disabled,
 ...props
}) => {
 const getVariantStyles = () => {
 switch (variant) {
 case 'primary':
 return 'bg-[#166534] text-white hover:bg-[#14532D] shadow-xs active:bg-[#14532D] border border-transparent focus-visible:ring-2 focus-visible:ring-[#166534]/30';
 case 'danger':
 return 'bg-[#EF4444] text-white hover:bg-[#DC2626] shadow-xs active:bg-[#B91C1C] border border-transparent focus-visible:ring-2 focus-visible:ring-[#EF4444]/30';
 case 'ghost':
 return 'bg-transparent text-[#166534] hover:bg-[#ECFDF5] border border-transparent active:bg-[#DCFCE7]';
 case 'secondary':
 case 'default':
 default:
 return 'bg-white text-[#17201A] hover:bg-[#DCFCE7] hover:text-[#166534] hover:border-[#166534]/30 border border-[#E2E8E3] shadow-xs active:bg-[#DCFCE7]';
 }
 };

 const getSizeStyles = () => {
 switch (size) {
 case 'xs':
 return 'px-2.5 py-1 text-xs rounded-sm gap-1';
 case 'sm':
 return 'px-3 py-1.5 text-xs font-medium rounded-md gap-1.5';
 case 'md':
 return 'px-4 py-2 text-sm font-medium rounded-md gap-2';
 case 'lg':
 return 'px-5 py-2.5 text-base font-semibold rounded-lg gap-2.5';
 }
 };

 return (
 <button
 disabled={disabled || loading}
 className={`inline-flex items-center justify-center font-medium tracking-tight transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] select-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none ${getVariantStyles()} ${getSizeStyles()} ${className}`}
 {...props}
 >
 {loading ? (
 <svg className="animate-spin -ml-0.5 mr-1.5 h-4 w-4 text-current"fill="none"viewBox="0 0 24 24">
 <circle className="opacity-25"cx="12"cy="12"r="10"stroke="currentColor"strokeWidth="4"></circle>
 <path className="opacity-75"fill="currentColor"d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
 </svg>
 ) : icon ? (
 <span className="shrink-0 flex items-center justify-center">{icon}</span>
 ) : null}
 <span>{children}</span>
 </button>
 );
};

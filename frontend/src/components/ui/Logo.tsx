import React from 'react';
import logoImg from '../../assets/logo.jpg';

export interface LogoProps {
 size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
 showText?: boolean;
 className?: string;
 onClick?: () =>void;
}

export const Logo: React.FC<LogoProps> = ({
 size = 'md',
 showText = true,
 className = '',
 onClick,
}) => {
 const sizeClasses = {
 xs: 'w-6 h-6',
 sm: 'w-8 h-8',
 md: 'w-9 h-9',
 lg: 'w-12 h-12',
 xl: 'w-16 h-16 sm:w-20 sm:h-20',
 };

 return (
 <div
 onClick={onClick}
 className={`inline-flex items-center gap-2.5 select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
 >
 {/* Circular Logo Image Wrapper */}
 <div
 className={`${sizeClasses[size]} rounded-full overflow-hidden shrink-0 aspect-square shadow-xs ring-1 ring-[#166534]/20 bg-[#0D4A30] flex items-center justify-center`}
 >
 <img
 src={logoImg}
 alt="Mắt Xanh Việt Nam"className="w-full h-full object-cover rounded-full transition-transform duration-200 hover:scale-105"loading="eager"
 />
 </div>

 {/* Brand Name & Subtitle */}
 {showText && (
 <div className="flex flex-col text-left">
 <span className="font-bold text-base tracking-tight text-[#17201A] leading-none flex items-center gap-1">Tour<span className="text-[#166534]">OS</span>
 </span>
 <span className="text-[9.5px] sm:text-[10px] text-[#66736A] tracking-wider uppercase leading-none mt-1 font-semibold">Mắt Xanh Việt Nam
 </span>
 </div>
 )}
 </div>
 );
};
export default Logo;

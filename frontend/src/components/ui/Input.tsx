import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
 label?: string;
 error?: string;
 helperText?: string;
 icon?: React.ReactNode;
 suffix?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
 label,
 error,
 helperText,
 icon,
 suffix,
 className = '',
 disabled,
 ...props
}) => {
 return (
 <div className="space-y-1.5 w-full">
 {label && (
 <label className="block text-xs font-semibold text-[#17201A] tracking-tight">
 {label}
 </label>
 )}
 <div className="relative flex items-center">
 {icon && (
 <div className="absolute left-3 flex items-center pointer-events-none text-[#66736A]">
 {icon}
 </div>
 )}
 <input
 disabled={disabled}
 className={`w-full py-2.5 text-sm bg-white border border-[#E2E8E3] rounded-sm text-[#17201A] placeholder:text-[#66736A]/70 focus:outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/15 transition-all duration-150 disabled:bg-[#F1F3F1] disabled:text-[#66736A] disabled:cursor-not-allowed ${
 icon ? 'pl-9' : 'px-3'
 } ${suffix ? 'pr-9' : 'px-3'} ${
 error ? 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/15' : ''
 } ${className}`}
 {...props}
 />
 {suffix && (
 <div className="absolute right-3 flex items-center text-[#66736A]">
 {suffix}
 </div>
 )}
 </div>
 {error && (
 <p className="text-xs text-[#EF4444] flex items-center gap-1 font-medium">
 <svg className="w-3.5 h-3.5 shrink-0"fill="none"viewBox="0 0 24 24"stroke="currentColor">
 <path strokeLinecap="round"strokeLinejoin="round"strokeWidth="2"d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
 </svg>
 {error}
 </p>
 )}
 {helperText && !error && (
 <p className="text-xs text-[#66736A]">{helperText}</p>
 )}
 </div>
 );
};

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
 label?: string;
 error?: string;
 helperText?: string;
 children: React.ReactNode;
}

export const Select: React.FC<SelectProps> = ({
 label,
 error,
 helperText,
 children,
 className = '',
 disabled,
 ...props
}) => {
 return (
 <div className="space-y-1.5 w-full">
 {label && (
 <label className="block text-xs font-semibold text-[#17201A] tracking-tight">
 {label}
 </label>
 )}
 <select
 disabled={disabled}
 className={`w-full py-2.5 px-3 text-sm bg-white border border-[#E2E8E3] rounded-sm text-[#17201A] focus:outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/15 transition-all duration-150 disabled:bg-[#F1F3F1] disabled:text-[#66736A] disabled:cursor-not-allowed ${
 error ? 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/15' : ''
 } ${className}`}
 {...props}
 >
 {children}
 </select>
 {error && (
 <p className="text-xs text-[#EF4444] flex items-center gap-1 font-medium">
 <svg className="w-3.5 h-3.5 shrink-0"fill="none"viewBox="0 0 24 24"stroke="currentColor">
 <path strokeLinecap="round"strokeLinejoin="round"strokeWidth="2"d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
 </svg>
 {error}
 </p>
 )}
 {helperText && !error && (
 <p className="text-xs text-[#66736A]">{helperText}</p>
 )}
 </div>
 );
};

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
 label?: string;
 error?: string;
 helperText?: string;
}

export const Textarea: React.FC<TextareaProps> = ({
 label,
 error,
 helperText,
 className = '',
 rows = 3,
 disabled,
 ...props
}) => {
 return (
 <div className="space-y-1.5 w-full">
 {label && (
 <label className="block text-xs font-semibold text-[#17201A] tracking-tight">
 {label}
 </label>
 )}
 <textarea
 rows={rows}
 disabled={disabled}
 className={`w-full py-2 px-3 text-sm bg-white border border-[#E2E8E3] rounded-sm text-[#17201A] placeholder:text-[#66736A]/70 focus:outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/15 transition-all duration-150 disabled:bg-[#F1F3F1] disabled:text-[#66736A] disabled:cursor-not-allowed ${
 error ? 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/15' : ''
 } ${className}`}
 {...props}
 />
 {error && (
 <p className="text-xs text-[#EF4444] flex items-center gap-1 font-medium">
 <svg className="w-3.5 h-3.5 shrink-0"fill="none"viewBox="0 0 24 24"stroke="currentColor">
 <path strokeLinecap="round"strokeLinejoin="round"strokeWidth="2"d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
 </svg>
 {error}
 </p>
 )}
 {helperText && !error && (
 <p className="text-xs text-[#66736A]">{helperText}</p>
 )}
 </div>
 );
};

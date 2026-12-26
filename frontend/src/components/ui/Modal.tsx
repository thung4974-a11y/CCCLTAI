import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
 isOpen: boolean;
 onClose: () =>void;
 title?: React.ReactNode;
 children: React.ReactNode;
 footer?: React.ReactNode;
 maxWidth?: string;
 description?: string;
}

export const Modal: React.FC<ModalProps> = ({
 isOpen,
 onClose,
 title,
 description,
 children,
 footer,
 maxWidth = 'max-w-lg',
}) => {
 useEffect(() => {
 const handleKeyDown = (e: KeyboardEvent) => {
 if (e.key === 'Escape') onClose();
 };
 if (isOpen) {
 document.body.style.overflow = 'hidden';
 window.addEventListener('keydown', handleKeyDown);
 }
 return () => {
 document.body.style.overflow = '';
 window.removeEventListener('keydown', handleKeyDown);
 };
 }, [isOpen, onClose]);

 if (!isOpen) return null;

 return createPortal(
 <div
 className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"onClick={(e) => {
 if (e.target === e.currentTarget) onClose();
 }}
 >
 {/* DIALOG CARD flex column, max height 90vh */}
 <div
 className={`relative w-full ${maxWidth} bg-white rounded-2xl shadow-2xl border border-[#E2E8E3] flex flex-col max-h-[90vh] animate-modal-enter`}
 onClick={(e) =>e.stopPropagation()}
 >
 {/* STICKY HEADER */}
 {title && (
 <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8E3] shrink-0">
 <div className="pr-3 min-w-0">
 <h3 className="text-base sm:text-lg font-bold text-[#17201A]">
 {title}
 </h3>
 {description && (
 <p className="text-xs text-[#66736A] mt-0.5">{description}</p>
 )}
 </div>
 <button
 onClick={onClose}
 className="text-[#66736A] hover:text-[#17201A] p-1.5 rounded-md hover:bg-[#F3F4F6] transition-colors shrink-0 cursor-pointer"title="Đóng cửa sổ"aria-label="Đóng"
 >
 <svg className="w-5 h-5"fill="none"viewBox="0 0 24 24"stroke="currentColor"strokeWidth="2">
 <path strokeLinecap="round"strokeLinejoin="round"d="M6 18L18 6M6 6l12 12" />
 </svg>
 </button>
 </div>
 )}

 {/* SCROLLABLE BODY */}
 <div className="flex-1 overflow-y-auto min-h-0 px-5 py-4">
 {children}
 </div>

 {/* STICKY FOOTER */}
 {footer && (
 <div className="px-5 py-3 border-t border-[#E2E8E3] bg-[#F7FAF7] flex justify-end items-center gap-2 shrink-0 rounded-b-2xl">
 {footer}
 </div>
 )}
 </div>
 </div>,
 document.body
 );
};


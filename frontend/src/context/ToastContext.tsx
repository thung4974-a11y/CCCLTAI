import React, { createContext, useContext, useState, ReactNode } from 'react';
import { Button } from '../components/ui/Button';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
 id: number;
 message: string;
 type: ToastType;
}

interface ConfirmDialogState {
 isOpen: boolean;
 title: string;
 message: string;
 confirmText?: string;
 cancelText?: string;
 variant?: 'danger' | 'primary' | 'warning';
 onConfirm: () =>void;
 onCancel?: () =>void;
}

interface ToastContextValue {
 showToast: (message: string, type?: ToastType) =>void;
 toast: {
 success: (message: string) =>void;
 error: (message: string) =>void;
 warning: (message: string) =>void;
 info: (message: string) =>void;
 };
 confirm: (options: {
 title?: string;
 message: string;
 confirmText?: string;
 cancelText?: string;
 variant?: 'danger' | 'primary' | 'warning';
 onConfirm: () =>void;
 }) =>void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
 const [toasts, setToasts] = useState<ToastItem[]>([]);
 const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({
 isOpen: false,
 title: '',
 message: '',
 onConfirm: () => {},
 });

 const showToast = (message: string, type: ToastType = 'success') => {
 const id = Date.now() + Math.random();
 setToasts((prev) => [...prev, { id, message, type }]);

 setTimeout(() => {
 setToasts((prev) =>prev.filter((t) =>t.id !== id));
 }, 4000);
 };

 const removeToast = (id: number) => {
 setToasts((prev) =>prev.filter((t) =>t.id !== id));
 };

 const confirm = ({
 title = 'Xác nhận thao tác',
 message,
 confirmText = 'Đồng ý',
 cancelText = 'Hủy bỏ',
 variant = 'primary',
 onConfirm,
 }: {
 title?: string;
 message: string;
 confirmText?: string;
 cancelText?: string;
 variant?: 'danger' | 'primary' | 'warning';
 onConfirm: () =>void;
 }) => {
 setConfirmDialog({
 isOpen: true,
 title,
 message,
 confirmText,
 cancelText,
 variant,
 onConfirm: () => {
 setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
 onConfirm();
 },
 onCancel: () => {
 setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
 },
 });
 };

 const toast = {
 success: (msg: string) =>showToast(msg, 'success'),
 error: (msg: string) =>showToast(msg, 'error'),
 warning: (msg: string) =>showToast(msg, 'warning'),
 info: (msg: string) =>showToast(msg, 'info'),
 };

 return (
 <ToastContext.Provider value={{ showToast, toast, confirm }}>
 {children}

 {/* TOAST NOTIFICATIONS CONTAINER (TOP-RIGHT) */}
 <div className="fixed top-5 right-5 z-[10001] flex flex-col gap-2.5 max-w-[420px] pointer-events-none">
 {toasts.map((t) => {
 let bgClass = 'bg-white border-[#166a45] text-[#166a45]';

 if (t.type === 'error') {
 bgClass = 'bg-white border-[#b93030] text-[#b93030]';
 } else if (t.type === 'warning') {
 bgClass = 'bg-white border-[#b97318] text-[#b97318]';
 } else if (t.type === 'info') {
 bgClass = 'bg-white border-[#1a5fa8] text-[#1a5fa8]';
 }

 return (
 <div
 key={t.id}
 className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-[8px] border-l-4 border shadow-xl transition-all animate-fadeIn bg-white font-sans ${bgClass}`}
 >
 <div className="flex-1 text-[13px] font-medium text-[#18181a] leading-snug">
 {t.message}
 </div>
 <button
 type="button"
 onClick={() => removeToast(t.id)}
 className="text-[#8f8f8a] hover:text-[#18181a] text-[15px] font-bold leading-none shrink-0 cursor-pointer p-0.5"
 title="Đóng thông báo"
 >
 ×
 </button>
 </div>
 );
 })}
 </div>

 {/* BEAUTIFUL CONFIRMATION DIALOG MODAL */}
 {confirmDialog.isOpen && (
 <div className="fixed inset-0 z-[10002] flex items-center justify-center p-4">
 <div
 className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity"onClick={confirmDialog.onCancel}
 />
 <div className="relative bg-white rounded-[12px] border border-[#e4e3de] p-6 max-w-[440px] w-full shadow-xl z-10 animate-scaleUp font-sans">
 <div className="flex items-center gap-3 mb-3">
 <div
 className={`w-10 h-10 rounded-full flex items-center justify-center text-[18px] shrink-0 ${
 confirmDialog.variant === 'danger'
 ? 'bg-[#fde9e9] text-[#b93030]'
 : confirmDialog.variant === 'warning'
 ? 'bg-[#fef0db] text-[#b97318]'
 : 'bg-[#e6f4ee] text-[#166a45]'
 }`}
 >
 {confirmDialog.variant === 'danger'
 ? ''
 : confirmDialog.variant === 'warning'
 ? ''
 : ''}
 </div>
 <div>
 <h3 className="font-sans text-[18px] font-semibold text-[#18181a]">
 {confirmDialog.title}
 </h3>
 </div>
 </div>

 <p className="text-[13.5px] text-[#52524e] leading-relaxed mb-6">
 {confirmDialog.message}
 </p>

 <div className="flex justify-end gap-2.5">
 <Button size="sm"onClick={confirmDialog.onCancel}>
 {confirmDialog.cancelText}
 </Button>
 <Button
 size="sm"variant={confirmDialog.variant === 'danger' ? 'danger' : 'primary'}
 onClick={confirmDialog.onConfirm}
 >
 {confirmDialog.confirmText}
 </Button>
 </div>
 </div>
 </div>
 )}
 </ToastContext.Provider>
 );
};

export const useToast = () => {
 const context = useContext(ToastContext);
 if (!context) {
 throw new Error('useToast must be used within a ToastProvider');
 }
 return context;
};

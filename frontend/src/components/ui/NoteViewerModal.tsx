import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileText, Copy, Check } from 'lucide-react';
import { Button } from './Button';

export interface NoteViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerName?: string;
  note?: string | null;
}

export const NoteViewerModal: React.FC<NoteViewerModalProps> = ({
  isOpen,
  onClose,
  customerName,
  note,
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const content = (note || '').trim();

  const handleCopy = () => {
    if (content) {
      navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl border border-[#E2E8E3] animate-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E8E3] px-5 py-4 bg-[#F7FAF7]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E8F2EE] flex items-center justify-center text-[#0E4336]">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#17201A]">Ghi chú khách hàng</h3>
              {customerName && (
                <p className="text-xs text-[#66736A] truncate max-w-[280px]">
                  {customerName}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#66736A] hover:text-[#17201A] hover:bg-black/5 rounded-lg transition-colors"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body - Pure text (React escapes HTML automatically) */}
        <div className="p-5 overflow-y-auto flex-1">
          {content ? (
            <div className="bg-[#FAF9F5] border border-[#EBE8E0] rounded-xl p-4 text-sm text-[#17201A] leading-relaxed whitespace-pre-wrap break-words font-normal select-text">
              {content}
            </div>
          ) : (
            <div className="text-center py-8 text-xs text-[#66736A] italic">
              Không có ghi chú cho khách hàng này.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E2E8E3] px-5 py-3.5 bg-[#FDFCFB]">
          <span className="text-xs text-[#66736A]">
            {content ? `${content.length} ký tự` : ''}
          </span>
          <div className="flex items-center gap-2">
            {content && (
              <Button
                size="xs"
                variant="secondary"
                onClick={handleCopy}
                icon={copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              >
                {copied ? 'Đã sao chép' : 'Sao chép'}
              </Button>
            )}
            <Button
              size="xs"
              variant="primary"
              onClick={onClose}
            >
              Đóng
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

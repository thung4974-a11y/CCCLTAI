import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

export interface ErrorStateProps {
  title?: string;
  message?: string;
  errorCode?: string | number;
  onRetry?: () => void;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Không thể tải dữ liệu',
  message = 'Đã có lỗi xảy ra khi kết nối máy chủ. Vui lòng thử lại hoặc liên hệ quản trị viên.',
  errorCode,
  onRetry,
  className = '',
}) => {
  return (
    <div
      className={`p-6 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl text-[#991B1B] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${className}`}
    >
      <div className="flex items-start gap-3.5">
        <div className="p-2.5 bg-[#FEE2E2] rounded-lg text-[#DC2626] shrink-0 mt-0.5 sm:mt-0">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-[#991B1B]">{title}</h3>
            {errorCode && (
              <span className="text-[11px] font-mono px-2 py-0.5 bg-[#FEE2E2] border border-[#F87171] text-[#B91C1C] rounded font-semibold">
                Mã lỗi: {errorCode}
              </span>
            )}
          </div>
          <p className="text-xs text-[#7F1D1D] leading-relaxed max-w-xl">{message}</p>
        </div>
      </div>

      {onRetry && (
        <Button
          size="sm"
          variant="secondary"
          onClick={onRetry}
          className="shrink-0 bg-white hover:bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B] hover:text-[#7F1D1D] font-semibold"
          icon={<RotateCcw className="w-3.5 h-3.5" />}
        >
          Thử lại
        </Button>
      )}
    </div>
  );
};

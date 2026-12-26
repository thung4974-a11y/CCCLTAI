import React, { useState } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';
import { customersApi, employeesApi } from '../../lib/api';
import { Eye, AlertTriangle, Lock, Copy, Check } from 'lucide-react';

interface PIIMaskedFieldProps {
  customerId?: number | string;
  targetId?: number | string;
  targetType?: 'customer' | 'employee';
  maskedValue?: string | null;
  className?: string;
}

export const PIIMaskedField: React.FC<PIIMaskedFieldProps> = ({
  customerId,
  targetId,
  targetType = 'customer',
  maskedValue,
  className = '',
}) => {
  const [isRevealed, setIsRevealed] = useState(false);
  const [decryptedValue, setDecryptedValue] = useState<string | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const effectiveId = targetId !== undefined ? targetId : customerId;
  const rawValue = isRevealed && decryptedValue ? decryptedValue : (maskedValue || '');
  const hasValue = Boolean(rawValue && rawValue.trim() !== '' && rawValue !== 'Chưa cập nhật');
  const containsAsterisks = hasValue && rawValue.includes('*');

  const handleCopy = () => {
    if (!rawValue) return;
    navigator.clipboard.writeText(rawValue.trim());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleConfirmReveal = async () => {
    if (!effectiveId) {
      setRevealError('Thiếu ID đối tượng để giải mã.');
      return;
    }
    setLoading(true);
    setRevealError(null);
    try {
      const res = targetType === 'employee'
        ? await employeesApi.revealPII(effectiveId)
        : await customersApi.revealPII(effectiveId);

      const citizenId = res.data?.data?.citizen_id || res.data?.citizen_id;
      if (citizenId) {
        setDecryptedValue(citizenId);
        setIsRevealed(true);
        setShowConfirmModal(false);
      } else {
        setRevealError('Không tìm thấy dữ liệu CCCD đã giải mã từ máy chủ.');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Lỗi khi giải mã CCCD từ máy chủ hoặc không đủ quyền truy cập.';
      setRevealError(msg);
    } finally {
      setLoading(false);
    }
  };

  if (!hasValue && !isRevealed) {
    return <span className={`text-xs text-[#8f8f8a] italic ${className}`}>Chưa cập nhật</span>;
  }

  // If there are legacy asterisks and not yet revealed, show unmask button fallback
  if (containsAsterisks && !isRevealed) {
    return (
      <div className={`inline-flex items-center gap-1.5 ${className}`}>
        {revealError ? (
          <span className="text-xs text-[#EF4444] font-medium bg-[#FEE2E2] px-2 py-0.5 rounded-sm border border-[#EF4444]/20 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            {revealError}
          </span>
        ) : (
          <span className="font-mono text-xs text-[#17201A] font-medium bg-[#F7FAF7] px-2 py-0.5 rounded-sm border border-[#E2E8E3] tabular-nums tracking-wide">
            {rawValue}
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            setRevealError(null);
            setShowConfirmModal(true);
          }}
          className="text-xs text-[#166534] hover:text-[#14532D] hover:bg-[#ECFDF5] px-1.5 py-0.5 rounded-sm flex items-center gap-1 font-medium transition-colors cursor-pointer"
          title="Giải mã số CCCD đầy đủ"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Xem</span>
        </button>

        <Modal
          isOpen={showConfirmModal}
          onClose={() => setShowConfirmModal(false)}
          title={
            <div className="flex items-center gap-2 text-[#17201A]">
              <Lock className="w-5 h-5 text-[#166534]" />
              <span>Giải mã thông tin CCCD</span>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="p-3.5 bg-[#FEF3C7] border border-[#F5A524]/30 rounded-md text-xs text-[#92400E]">
              <div className="flex items-center gap-1.5 font-semibold text-sm mb-1">
                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" /> Giải mã số CCCD:
              </div>
              <p className="leading-relaxed text-[#17201A]">
                Hệ thống sẽ giải mã chuỗi CCCD từ khóa AES-256 để hiển thị toàn bộ cho bạn.
              </p>
            </div>

            {revealError && (
              <div className="p-2.5 bg-[#FEE2E2] border border-[#EF4444]/30 rounded-md text-[#EF4444] text-xs flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {revealError}
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E2E8E3]">
              <Button
                variant="secondary"
                size="sm"
                disabled={loading}
                onClick={() => setShowConfirmModal(false)}
              >
                Hủy bỏ
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={loading}
                loading={loading}
                onClick={handleConfirmReveal}
              >
                {loading ? 'Đang giải mã...' : 'Xác nhận xem đầy đủ'}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // Standard case: Display full CCCD directly without asterisks
  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <span className="font-mono text-xs text-[#17201A] font-semibold bg-[#F7FAF7] px-2 py-0.5 rounded-sm border border-[#E2E8E3] tabular-nums tracking-wide select-all">
        {rawValue}
      </span>
      <button
        type="button"
        onClick={handleCopy}
        title="Sao chép số CCCD"
        className="text-[#8f8f8a] hover:text-[#166534] hover:bg-[#ECFDF5] p-1 rounded-sm transition-colors cursor-pointer"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-[#166534]" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  );
};

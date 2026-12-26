import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  Minimize2,
  X,
  Download,
  Copy,
  Check,
  Receipt,
  FileText,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

export interface BillItemInfo {
  id?: number;
  file_path: string;
  original_name?: string;
  mime_type?: string;
  size?: number;
  sort_order?: number;
}

export interface BillViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  billUrl?: string | null;
  bills?: Array<string | BillItemInfo> | null;
  customerName?: string;
  initialIndex?: number;
}

export const BillViewerModal: React.FC<BillViewerModalProps> = ({
  isOpen,
  onClose,
  billUrl,
  bills,
  customerName,
  initialIndex = 0,
}) => {
  // Normalize input bills: prioritize `bills` array, then fallback to `billUrl`
  const billsList = useMemo(() => {
    let rawList: Array<string | BillItemInfo> = [];
    if (Array.isArray(bills) && bills.length > 0) {
      rawList = bills;
    } else if (billUrl) {
      rawList = [billUrl];
    }

    return rawList
      .map((item) => {
        const path = typeof item === 'string' ? item : item?.file_path;
        if (!path) return null;
        const trimmed = path.trim();
        if (!trimmed) return null;

        const originalName =
          typeof item === 'object' && item?.original_name
            ? item.original_name
            : trimmed.split('/').pop() || trimmed;

        const isPdf = /\.pdf$/i.test(trimmed);
        const isImage =
          trimmed.startsWith('http') ||
          trimmed.startsWith('blob:') ||
          trimmed.startsWith('/uploads') ||
          trimmed.startsWith('uploads') ||
          /\.(jpe?g|png|webp|gif)$/i.test(trimmed);

        // Normalize absolute /uploads/... URLs (e.g. www vs non-www or http vs https) to same-origin relative path
        const uploadsMatch = trimmed.match(/^https?:\/\/[^/]+(\/uploads\/.+)$/i);
        const fullUrl = uploadsMatch
          ? uploadsMatch[1]
          : (trimmed.startsWith('http') || trimmed.startsWith('blob:')
            ? trimmed
            : `${trimmed.startsWith('/') ? '' : '/'}${trimmed}`);

        return {
          url: fullUrl,
          rawPath: trimmed,
          fileName: originalName,
          isPdf,
          isImage,
        };
      })
      .filter(Boolean) as Array<{
      url: string;
      rawPath: string;
      fileName: string;
      isPdf: boolean;
      isImage: boolean;
    }>;
  }, [bills, billUrl]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  // Sync initialIndex when modal opens or bill list changes
  useEffect(() => {
    if (isOpen) {
      const validIndex =
        initialIndex && initialIndex >= 0 && initialIndex < billsList.length
          ? initialIndex
          : 0;
      setCurrentIndex(validIndex);
      setZoom(1);
      setRotation(0);
      setFailedUrls({});
    }
  }, [isOpen, initialIndex, billsList.length]);

  const totalBills = billsList.length;
  const currentBill = billsList[currentIndex] || billsList[0];

  // Navigation handlers: auto reset zoom and rotation
  const handlePrev = useCallback(() => {
    if (totalBills <= 1) return;
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : totalBills - 1));
    setZoom(1);
    setRotation(0);
  }, [totalBills]);

  const handleNext = useCallback(() => {
    if (totalBills <= 1) return;
    setCurrentIndex((prev) => (prev < totalBills - 1 ? prev + 1 : 0));
    setZoom(1);
    setRotation(0);
  }, [totalBills]);

  // Keyboard navigation: ArrowLeft / ArrowRight / Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handlePrev, handleNext, onClose]);

  // Touch swipe support on mobile devices
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      touchStartX.current = e.touches[0].clientX;
      touchStartY.current = e.touches[0].clientY;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    if (e.changedTouches.length === 1) {
      const diffX = e.changedTouches[0].clientX - touchStartX.current;
      const diffY = e.changedTouches[0].clientY - touchStartY.current;

      // Detect horizontal swipe with min distance 50px
      if (Math.abs(diffX) > 50 && Math.abs(diffY) < 100) {
        if (diffX < 0) {
          handleNext();
        } else {
          handlePrev();
        }
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  if (!isOpen || !currentBill) return null;

  const handleZoomIn = () => setZoom((prev) => Math.min(prev + 0.25, 3));
  const handleZoomOut = () => setZoom((prev) => Math.max(prev - 0.25, 0.5));
  const handleRotate = () => setRotation((prev) => (prev + 90) % 360);
  const handleReset = () => {
    setZoom(1);
    setRotation(0);
  };

  const handleCopyLink = () => {
    const copyUrl = currentBill.url.startsWith('http')
      ? currentBill.url
      : `${window.location.origin}${currentBill.url}`;
    navigator.clipboard.writeText(copyUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return createPortal(
    <div className="fixed inset-0 z-[10005] bg-black/75 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-fadeIn">
      {/* MODAL CARD */}
      <div
        className={`relative w-full ${
          isFullscreen ? 'max-w-full h-full' : 'max-w-4xl max-h-[92vh]'
        } bg-white rounded-2xl shadow-2xl border border-[#E2E8E3] flex flex-col overflow-hidden transition-all`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* TOP HEADER & TOOLBAR */}
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-5 py-3 border-b border-[#E2E8E3] bg-[#F7FAF7] shrink-0 gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm sm:text-base text-[#17201A]">
                Chứng Từ Hóa Đơn Chuyển Khoản
              </span>
              {customerName && (
                <span className="px-2 py-0.5 rounded text-[11px] bg-[#ECFDF5] text-[#166534] font-semibold border border-[#22C55E]/30">
                  {customerName}
                </span>
              )}
              {totalBills > 1 && (
                <span className="px-2 py-0.5 rounded text-[11px] bg-[#166534] text-white font-bold tabular-nums">
                  {currentIndex + 1}/{totalBills}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#66736A] truncate mt-0.5">
              Tệp: <span className="font-mono text-[#17201A]">{currentBill.fileName}</span>
            </p>
          </div>

          {/* CONTROLS TOOLBAR */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Multi-bill navigation buttons in header */}
            {totalBills > 1 && (
              <div className="flex items-center gap-1 bg-white px-1.5 py-0.5 rounded-lg border border-[#E2E8E3] mr-1">
                <button
                  type="button"
                  onClick={handlePrev}
                  className="p-1 rounded hover:bg-[#F3F4F6] text-[#17201A] transition-colors cursor-pointer"
                  title="Bill trước (◀ hoặc phím mũi tên Trái)"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold px-1 text-[#166534] tabular-nums select-none">
                  {currentIndex + 1}/{totalBills}
                </span>
                <button
                  type="button"
                  onClick={handleNext}
                  className="p-1 rounded hover:bg-[#F3F4F6] text-[#17201A] transition-colors cursor-pointer"
                  title="Bill sau (▶ hoặc phím mũi tên Phải)"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {currentBill.isImage && !currentBill.isPdf && (
              <>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  className="p-1.5 rounded-md hover:bg-white text-[#17201A] border border-transparent hover:border-[#E2E8E3] transition-all cursor-pointer text-xs flex items-center gap-1"
                  title="Phóng to (+)"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomOut}
                  className="p-1.5 rounded-md hover:bg-white text-[#17201A] border border-transparent hover:border-[#E2E8E3] transition-all cursor-pointer text-xs flex items-center gap-1"
                  title="Thu nhỏ (-)"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRotate}
                  className="p-1.5 rounded-md hover:bg-white text-[#17201A] border border-transparent hover:border-[#E2E8E3] transition-all cursor-pointer text-xs flex items-center gap-1"
                  title="Xoay 90 độ"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                {(zoom !== 1 || rotation !== 0) && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-2 py-1 rounded-md bg-white text-[#166534] border border-[#22C55E]/40 font-semibold text-xs transition-all cursor-pointer hover:bg-[#F0FDF4]"
                  >
                    100%
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsFullscreen(!isFullscreen)}
                  className="p-1.5 rounded-md hover:bg-white text-[#17201A] border border-transparent hover:border-[#E2E8E3] transition-all cursor-pointer"
                  title={isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md hover:bg-red-50 text-[#66736A] hover:text-red-600 transition-colors ml-1 cursor-pointer"
              title="Đóng (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* BODY: IMAGE VIEWER / PDF VIEWER */}
        <div className="relative flex-1 overflow-auto bg-[#0F172A]/5 p-3 sm:p-4 flex items-center justify-center min-h-[320px]">
          {/* FLOATING PREV / NEXT BUTTONS ON LEFT & RIGHT SIDES */}
          {totalBills > 1 && (
            <>
              <button
                type="button"
                onClick={handlePrev}
                className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#17201A] shadow-md hover:shadow-lg border border-[#E2E8E3] flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
                title="Chứng từ trước (◀)"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#17201A] shadow-md hover:shadow-lg border border-[#E2E8E3] flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
                title="Chứng từ tiếp theo (▶)"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {currentBill.isPdf ? (
            <iframe
              src={currentBill.url}
              className="w-full h-full min-h-[500px] rounded-lg border border-[#E2E8E3] bg-white shadow-xs"
              title={`Xem tệp PDF Hóa đơn: ${currentBill.fileName}`}
            />
          ) : currentBill.isImage ? (
            <div className="w-full h-full flex items-center justify-center overflow-hidden">
              {failedUrls[currentBill.url] ? (
                <div className="text-center py-8 text-[#66736A] bg-white p-6 rounded-xl border border-[#E2E8E3] shadow-xs max-w-md space-y-2">
                  <div className="w-12 h-12 rounded-full bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mx-auto font-bold text-lg">
                    !
                  </div>
                  <p className="text-sm font-semibold text-[#17201A] break-all">{currentBill.fileName}</p>
                  <p className="text-xs text-[#66736A]">
                    Chứng từ cọc hợp lệ đã được ghi nhận, nhưng không thể tải trực tiếp hình ảnh. Bạn có thể mở ảnh ở tab mới để kiểm tra.
                  </p>
                  <a
                    href={currentBill.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 mt-1 px-3 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] transition-colors"
                  >
                    Mở ảnh ở tab mới
                  </a>
                </div>
              ) : (
                <img
                  key={currentBill.url}
                  src={currentBill.url}
                  alt={`Hóa đơn chuyển khoản - ${currentBill.fileName}`}
                  style={{
                    transform: `scale(${zoom}) rotate(${rotation}deg)`,
                    transition: 'transform 0.2s ease-out',
                  }}
                  className="max-h-[72vh] max-w-full object-contain rounded-md shadow-md select-none cursor-grab active:cursor-grabbing"
                  onError={() => {
                    setFailedUrls((prev) => ({ ...prev, [currentBill.url]: true }));
                  }}
                />
              )}
            </div>
          ) : (
            <div className="text-center p-6 bg-white rounded-xl border border-[#E2E8E3] shadow-xs max-w-md mx-auto space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#DCFCE7] text-[#166534] flex items-center justify-center mx-auto">
                <Receipt className="w-7 h-7" />
              </div>
              <div className="font-semibold text-base text-[#17201A]">
                Chứng từ chuyển khoản hợp lệ
              </div>
              <div className="p-3 bg-[#F7FAF7] rounded-md text-xs text-[#17201A] font-mono border border-[#E2E8E3] break-all">
                {currentBill.url}
              </div>
              <p className="text-xs text-[#66736A]">
                Đã được hệ thống kế toán ghi nhận và xác thực giao dịch cọc.
              </p>
            </div>
          )}
        </div>

        {/* BOTTOM FOOTER */}
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-5 py-3 border-t border-[#E2E8E3] bg-[#F7FAF7] shrink-0 gap-2">
          {totalBills > 1 ? (
            <div className="text-xs text-[#66736A] flex items-center gap-1.5">
              <span>Đang xem</span>
              <span className="font-bold text-[#166534]">
                {currentIndex + 1} / {totalBills}
              </span>
              <span>chứng từ</span>
              <span className="text-[11px] text-[#9CA3AF] hidden sm:inline">
                (Phím ◀ ▶ hoặc vuốt màn hình để chuyển)
              </span>
            </div>
          ) : (
            <div className="text-xs text-[#66736A]">1 chứng từ đính kèm</div>
          )}

          <div className="flex items-center gap-2">
            {currentBill.isImage && (
              <>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E8E3] bg-white text-xs font-semibold text-[#17201A] hover:bg-[#F3F4F6] transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[#166534]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? 'Đã sao chép link' : 'Sao chép link'}</span>
                </button>
                <a
                  href={currentBill.url}
                  download={currentBill.fileName}
                  className="px-3 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] transition-colors inline-flex items-center gap-1.5 shadow-2xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải ảnh về máy</span>
                </a>
              </>
            )}
            {currentBill.isPdf && (
              <a
                href={currentBill.url}
                download={currentBill.fileName}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] transition-colors inline-flex items-center gap-1.5 shadow-2xs"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Mở / Tải tệp PDF</span>
              </a>
            )}
            <Button size="sm" variant="secondary" onClick={onClose}>
              Đóng
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

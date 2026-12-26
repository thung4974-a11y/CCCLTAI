import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  UploadCloud,
  X,
  FileText,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { uploadApi } from '../../lib/api';
import { compressBillFile } from '../../utils/imageCompressor';
import { BillViewerModal } from './BillViewerModal';

const MAX_BILLS_PER_BOOKING = 20;

const normalizeBillDisplayUrl = (rawPath: string): string => {
  const path = String(rawPath || '').trim();
  if (!path) return '';
  const uploadsMatch = path.match(/^https?:\/\/[^/]+(\/uploads\/.+)$/i);
  if (uploadsMatch) return uploadsMatch[1];
  if (path.startsWith('http') || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  return `${path.startsWith('/') ? '' : '/'}${path}`;
};

const buildExistingStagedBills = (
  existingBills?: SavedBillItem[],
  legacyBillUrl?: string | null
): StagedBill[] => {
  if (Array.isArray(existingBills) && existingBills.length > 0) {
    return existingBills
      .filter((b) => b && b.file_path && String(b.file_path).trim() !== '')
      .map((b, idx) => {
        const path = String(b.file_path).trim();
        const isPdf = /\.pdf$/i.test(path);
        const name = b.original_name || path.split('/').pop() || `Chứng từ #${idx + 1}`;
        const fullUrl = normalizeBillDisplayUrl(path);

        return {
          tempId: `saved-${b.id ?? idx}-${path}`,
          dbId: b.id,
          previewUrl: fullUrl,
          serverUrl: fullUrl,
          originalName: name,
          isPdf,
          isExisting: true,
          status: 'success',
          progress: 100,
        };
      });
  }

  if (legacyBillUrl && String(legacyBillUrl).trim() !== '') {
    const path = String(legacyBillUrl).trim();
    const isPdf = /\.pdf$/i.test(path);
    const name = path.split('/').pop() || 'Chứng từ cọc';
    const fullUrl = normalizeBillDisplayUrl(path);

    return [
      {
        tempId: `legacy-${path}`,
        previewUrl: fullUrl,
        serverUrl: fullUrl,
        originalName: name,
        isPdf,
        isExisting: true,
        status: 'success',
        progress: 100,
      },
    ];
  }

  return [];
};

export interface SavedBillItem {
  id?: number;
  file_path: string;
  original_name?: string;
  mime_type?: string;
  size?: number;
}

export interface StagedBill {
  tempId: string;
  dbId?: number;
  file?: File;
  previewUrl: string;
  originalName: string;
  isPdf: boolean;
  isExisting: boolean;
  status: 'pending' | 'uploading' | 'success' | 'error';
  progress: number;
  errorMessage?: string;
  serverUrl?: string;
}

export interface DepositBillsManagerProps {
  existingBills?: SavedBillItem[];
  legacyBillUrl?: string | null;
  onChange: (bills: SavedBillItem[]) => void;
  onUploadingChange?: (isUploading: boolean) => void;
  onDeleteExistingBill?: (billId: number) => Promise<boolean>;
  disabled?: boolean;
}

export const DepositBillsManager: React.FC<DepositBillsManagerProps> = ({
  existingBills,
  legacyBillUrl,
  onChange,
  onUploadingChange,
  onDeleteExistingBill,
  disabled = false,
}) => {
  const existingSignature = useMemo(() => {
    const listSig = Array.isArray(existingBills)
      ? existingBills
          .filter((b) => b && b.file_path)
          .map((b) => `${b.id ?? ''}:${normalizeBillDisplayUrl(b.file_path)}:${b.original_name || ''}`)
          .join('|')
      : '';
    const legacySig = legacyBillUrl ? normalizeBillDisplayUrl(String(legacyBillUrl)) : '';
    return `${listSig}||${legacySig}`;
  }, [existingBills, legacyBillUrl]);

  const [bills, setBills] = useState<StagedBill[]>(() =>
    buildExistingStagedBills(existingBills, legacyBillUrl)
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [previewBillUrl, setPreviewBillUrl] = useState<string | null>(null);
  const [previewBillsList, setPreviewBillsList] = useState<SavedBillItem[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  const onUploadingChangeRef = useRef(onUploadingChange);
  const lastSyncedSignatureRef = useRef<string>(existingSignature);
  const lastEmittedBillsSigRef = useRef<string | null>(null);
  const lastEmittedUploadingRef = useRef<boolean | null>(null);

  onChangeRef.current = onChange;
  onUploadingChangeRef.current = onUploadingChange;

  // Sync only when the actual content of existingBills/legacyBillUrl changes,
  // preserving any newly uploaded/in-flight bills (!isExisting).
  useEffect(() => {
    if (lastSyncedSignatureRef.current === existingSignature) {
      return;
    }
    lastSyncedSignatureRef.current = existingSignature;

    const nextExisting = buildExistingStagedBills(existingBills, legacyBillUrl);
    const existingUrlSet = new Set(nextExisting.map((b) => b.serverUrl).filter(Boolean));

    setBills((prev) => {
      const newlyStaged = prev.filter(
        (b) => !b.isExisting && (!b.serverUrl || !existingUrlSet.has(b.serverUrl))
      );
      return [...nextExisting, ...newlyStaged];
    });
  }, [existingSignature, existingBills, legacyBillUrl]);

  // Propagate valid bills and uploading status upward outside setState updaters
  useEffect(() => {
    const validBills: SavedBillItem[] = bills
      .filter((b) => b.status === 'success' && b.serverUrl)
      .map((b) => ({
        id: b.dbId,
        file_path: b.serverUrl!,
        original_name: b.originalName,
        mime_type: b.isPdf ? 'application/pdf' : 'image/jpeg',
      }));

    const validSig = JSON.stringify(validBills.map((b) => [b.id ?? null, b.file_path]));
    if (lastEmittedBillsSigRef.current !== null && lastEmittedBillsSigRef.current !== validSig) {
      onChangeRef.current(validBills);
    }
    lastEmittedBillsSigRef.current = validSig;

    const uploadingNow = bills.some((b) => b.status === 'uploading');
    if (lastEmittedUploadingRef.current !== uploadingNow) {
      lastEmittedUploadingRef.current = uploadingNow;
      onUploadingChangeRef.current?.(uploadingNow);
    }
  }, [bills]);

  // Reset parent uploading flag on unmount so submit buttons never get stuck disabled
  useEffect(() => {
    return () => {
      if (lastEmittedUploadingRef.current) {
        onUploadingChangeRef.current?.(false);
      }
    };
  }, []);

  const uploadSingleFile = async (stagedItem: StagedBill) => {
    if (!stagedItem.file) return;

    try {
      // 1. Client-side compression / validation
      const compressRes = await compressBillFile(stagedItem.file);

      // 2. Upload with individual progress
      const uploadRes = await uploadApi.uploadBillWithProgress(
        compressRes.file,
        (percent) => {
          setBills((prev) =>
            prev.map((item) =>
              item.tempId === stagedItem.tempId
                ? { ...item, progress: percent }
                : item
            )
          );
        }
      );

      const rawServerUrl = uploadRes.file?.relativePath || uploadRes.file?.url;
      if (uploadRes.success && rawServerUrl) {
        const normalizedUrl = normalizeBillDisplayUrl(rawServerUrl);
        setBills((prev) =>
          prev.map((item) =>
            item.tempId === stagedItem.tempId
              ? {
                  ...item,
                  status: 'success' as const,
                  progress: 100,
                  serverUrl: normalizedUrl,
                  originalName: uploadRes.file?.originalName || item.originalName,
                  errorMessage: undefined,
                }
              : item
          )
        );
      } else {
        throw new Error('Máy chủ không phản hồi URL tệp hợp lệ');
      }
    } catch (err: any) {
      const errorMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Lỗi tải lên tệp';
      setBills((prev) =>
        prev.map((item) =>
          item.tempId === stagedItem.tempId
            ? {
                ...item,
                status: 'error' as const,
                errorMessage: errorMsg,
              }
            : item
        )
      );
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = MAX_BILLS_PER_BOOKING - bills.length;
    if (remainingSlots <= 0) {
      alert(`Đã đạt tối đa ${MAX_BILLS_PER_BOOKING} chứng từ cọc cho khách này!`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      alert(`Chỉ có thể thêm tối đa ${remainingSlots} chứng từ nữa (tối đa ${MAX_BILLS_PER_BOOKING} chứng từ mỗi khách).`);
    }

    const newStagedList: StagedBill[] = filesToProcess.map((file) => {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      return {
        tempId: `staged-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        originalName: file.name,
        isPdf,
        isExisting: false,
        status: 'uploading',
        progress: 10,
      };
    });

    setBills((prev) => [...prev, ...newStagedList]);

    // Trigger individual uploads in parallel
    for (const item of newStagedList) {
      uploadSingleFile(item);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRetry = (item: StagedBill) => {
    setBills((prev) =>
      prev.map((b) =>
        b.tempId === item.tempId
          ? { ...b, status: 'uploading', progress: 10, errorMessage: undefined }
          : b
      )
    );
    uploadSingleFile(item);
  };

  const handleRemove = (item: StagedBill) => {
    if (item.isExisting && item.dbId) {
      // Require confirmation for saved DB bills
      setConfirmDeleteId(item.dbId);
      return;
    }

    // New unsaved or legacy-only bill: remove immediately
    if (!item.isExisting && item.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setBills((prev) => prev.filter((b) => b.tempId !== item.tempId));
  };

  const confirmDeleteSavedBill = async () => {
    if (!confirmDeleteId) return;

    setIsDeleting(true);
    try {
      if (onDeleteExistingBill) {
        const success = await onDeleteExistingBill(confirmDeleteId);
        if (!success) return;
      }

      setBills((prev) => prev.filter((b) => b.dbId !== confirmDeleteId));
      setConfirmDeleteId(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenPreview = (index: number) => {
    const list: SavedBillItem[] = bills
      .filter((b) => b.previewUrl || b.serverUrl)
      .map((b) => ({
        id: b.dbId,
        file_path: b.previewUrl || b.serverUrl!,
        original_name: b.originalName,
      }));

    setPreviewBillsList(list);
    setPreviewIndex(index);
    setPreviewBillUrl(list[index]?.file_path || null);
  };

  const uploadingCount = bills.filter((b) => b.status === 'uploading').length;
  const errorBills = bills.filter((b) => b.status === 'error');

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[#17201A] block">
          Chứng từ cọc
        </span>
        <span className="text-[11px] text-[#66736A] font-medium tabular-nums">
          {bills.length}/{MAX_BILLS_PER_BOOKING} bill
        </span>
      </div>

      {/* THUMBNAILS LIST */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {bills.map((item, idx) => (
          <div
            key={item.tempId}
            className={`relative group w-16 h-16 sm:w-20 sm:h-20 rounded-lg border overflow-hidden flex flex-col items-center justify-center bg-white shadow-2xs transition-all ${
              item.status === 'error'
                ? 'border-red-400 bg-red-50/50'
                : item.status === 'uploading'
                ? 'border-[#22C55E]/50 bg-[#F0FDF4]'
                : 'border-[#E2E8E3] hover:border-[#22C55E]'
            }`}
          >
            {/* THUMBNAIL CONTENT */}
            {item.isPdf ? (
              <button
                type="button"
                onClick={() => handleOpenPreview(idx)}
                className="w-full h-full flex flex-col items-center justify-center p-1 text-center cursor-pointer hover:bg-slate-50 transition-colors"
                title={`Bấm xem PDF: ${item.originalName}`}
              >
                <FileText className="w-6 h-6 sm:w-7 sm:h-7 text-red-500 mb-0.5" />
                <span className="text-[9px] sm:text-[10px] text-[#17201A] font-medium truncate w-full px-1">
                  {item.originalName}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenPreview(idx)}
                className="w-full h-full cursor-pointer relative"
                title={`Bấm phóng to xem: ${item.originalName}`}
              >
                <img
                  src={item.previewUrl}
                  alt={item.originalName}
                  className="w-full h-full object-cover select-none"
                />
              </button>
            )}

            {/* UPLOAD PROGRESS OVERLAY */}
            {item.status === 'uploading' && (
              <div className="absolute inset-0 bg-white/85 flex flex-col items-center justify-center p-1.5 z-10">
                <Loader2 className="w-4 h-4 text-[#166534] animate-spin mb-1" />
                <div className="w-full bg-[#E2E8E3] h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-[#166534] h-full transition-all duration-300 rounded-full"
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
                <span className="text-[9px] font-bold text-[#166534] mt-0.5 tabular-nums">
                  {item.progress}%
                </span>
              </div>
            )}

            {/* ERROR OVERLAY WITH RETRY BUTTON */}
            {item.status === 'error' && (
              <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center p-1 z-10 text-center">
                <AlertCircle className="w-4 h-4 text-red-600 mb-0.5" />
                <span className="text-[9px] text-red-600 font-semibold truncate max-w-full px-0.5" title={item.errorMessage}>
                  Lỗi
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRetry(item);
                  }}
                  className="mt-1 px-1.5 py-0.5 bg-red-600 hover:bg-red-700 text-white rounded text-[9px] font-medium flex items-center gap-0.5 cursor-pointer shadow-2xs"
                  title="Thử lại tải lên"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Thử lại</span>
                </button>
              </div>
            )}

            {/* SUCCESS BADGE */}
            {item.status === 'success' && (
              <div className="absolute bottom-1 right-1 pointer-events-none">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#166534] fill-white" />
              </div>
            )}

            {/* REMOVE BUTTON ('x') */}
            {!disabled && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemove(item);
                }}
                className="absolute top-1 right-1 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-black/60 hover:bg-red-600 text-white flex items-center justify-center transition-colors cursor-pointer z-20 shadow-xs"
                title="Bỏ chứng từ này"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}

        {/* ADD FILE BUTTON */}
        {!disabled && bills.length < MAX_BILLS_PER_BOOKING && (
          <label className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg border border-dashed border-[#166534]/60 bg-white hover:bg-[#F0FDF4] transition-all cursor-pointer flex flex-col items-center justify-center text-[#166534] gap-1 shrink-0 group">
            <UploadCloud className="w-5 h-5 sm:w-6 sm:h-6 group-hover:scale-110 transition-transform" />
            <span className="text-[10px] font-semibold text-center leading-tight px-1">
              {bills.length === 0 ? 'Chọn tệp' : 'Thêm bill'}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf"
              className="hidden"
              onChange={handleFileSelect}
            />
          </label>
        )}
      </div>

      {uploadingCount > 0 && (
        <p className="text-[11px] text-[#166534] font-medium flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Đang tải lên {uploadingCount} chứng từ, vui lòng đợi hoàn tất trước khi lưu...</span>
        </p>
      )}

      {errorBills.length > 0 && (
        <div className="p-2 rounded-lg bg-red-50 border border-red-200 space-y-1">
          {errorBills.map((errItem) => (
            <p key={errItem.tempId} className="text-[11px] text-red-700 leading-snug flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                <strong>{errItem.originalName}:</strong> {errItem.errorMessage || 'Tải lên thất bại'}
              </span>
            </p>
          ))}
        </div>
      )}

      {bills.length > 0 && uploadingCount === 0 && (
        <p className="text-[11px] text-[#66736A]">
          ✓ Đã chọn {bills.filter((b) => b.status === 'success').length}/{bills.length} chứng từ hợp lệ (tối đa {MAX_BILLS_PER_BOOKING} bill). Bấm vào ảnh để xem to.
        </p>
      )}

      {/* CONFIRM SOFT-DELETE MODAL */}
      {confirmDeleteId !== null && (
        <div className="fixed inset-0 z-[10020] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-[#E2E8E3]">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-[#17201A]">
                  Xác nhận xóa chứng từ cọc
                </h4>
                <p className="text-xs text-[#66736A] leading-relaxed">
                  Bạn có chắc chắn muốn xóa chứng từ này khỏi hệ thống? Thao tác này sẽ gỡ chứng từ khỏi đơn nhưng vẫn lưu vết kiểm toán và giữ tệp an toàn.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteId(null)}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8E3] text-xs font-semibold text-[#17201A] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDeleteSavedBill}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW BILL VIEWER MODAL */}
      {previewBillUrl && (
        <BillViewerModal
          isOpen={Boolean(previewBillUrl)}
          onClose={() => setPreviewBillUrl(null)}
          bills={previewBillsList}
          initialIndex={previewIndex}
        />
      )}
    </div>
  );
};

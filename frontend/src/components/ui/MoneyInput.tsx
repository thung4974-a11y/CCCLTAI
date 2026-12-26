import React, { useRef, useState, useEffect } from 'react';
import { formatWithDots, parseDotsToNumber, numberToVietnameseWords, formatVNĐ } from '../../utils/format';

export interface MoneyInputProps {
  id?: string;
  name?: string;
  label?: string;
  value: number | string;
  onChange: (formattedValue: string, numericValue: number) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  disabled?: boolean;
  totalAmount?: number;
  showQuickSelect?: boolean;
  showInWords?: boolean;
  error?: string;
  helperText?: string;
  autoFocus?: boolean;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLInputElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  maxDigits?: number;
  'aria-label'?: string;
}

export const MoneyInput: React.FC<MoneyInputProps> = ({
  id,
  name,
  label,
  value,
  onChange,
  placeholder = '0',
  className = '',
  inputClassName = '',
  disabled = false,
  totalAmount,
  showQuickSelect,
  showInWords,
  error,
  helperText,
  autoFocus,
  onFocus,
  onBlur,
  onKeyDown,
  maxDigits = 12,
  'aria-label': ariaLabel,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const isComposingRef = useRef<boolean>(false);
  const [isFocused, setIsFocused] = useState<boolean>(false);

  // Normalize prop value to pure integer number
  const numericVal = typeof value === 'number'
    ? (isNaN(value) ? 0 : Math.max(0, Math.round(value)))
    : parseDotsToNumber(value);

  // Draft string represents raw digits while typing (NO dots)
  const [draftDigits, setDraftDigits] = useState<string>(() =>
    numericVal > 0 ? String(numericVal) : ''
  );

  // Synchronize draftDigits when value prop changes externally (e.g. quick select or form reset)
  const prevNumericRef = useRef<number>(numericVal);
  useEffect(() => {
    if (prevNumericRef.current !== numericVal) {
      prevNumericRef.current = numericVal;
      if (!isFocused) {
        setDraftDigits(numericVal > 0 ? String(numericVal) : '');
      }
    }
  }, [numericVal, isFocused]);

  // Display value:
  // - While focused: show raw draftDigits (pure numbers, no dots)
  // - While blurred: show formatted value with thousand separator dots (e.g. "999.999" or empty placeholder)
  const displayValue = isFocused
    ? draftDigits
    : (numericVal > 0 ? formatWithDots(numericVal) : '');

  // Prevent mouse wheel scrolling from changing value
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  // FOCUS: Revert to raw digits and select all text
  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    const raw = numericVal > 0 ? String(numericVal) : '';
    setDraftDigits(raw);
    requestAnimationFrame(() => {
      inputRef.current?.select();
    });
    onFocus?.(e);
  };

  // BLUR: Strip leading zeroes, format with dots, report clean values
  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    let clean = draftDigits.replace(/\D/g, '').slice(0, maxDigits);
    if (clean.length > 1) {
      clean = clean.replace(/^0+(?=\d)/, '');
    }
    const num = clean ? parseInt(clean, 10) : 0;
    const formatted = num > 0 ? formatWithDots(num) : '';
    setDraftDigits(clean ? String(num) : '');
    onChange(formatted, num);
    onBlur?.(e);
  };

  // BEFOREINPUT: Block non-digits and prevent exceeding maxDigits (unless composing in IME)
  const handleBeforeInput = (e: any) => {
    // DO NOT intercept or block when IME is actively composing!
    if (isComposingRef.current) return;

    if (e.data) {
      // Reject any non-digit character
      if (/\D/.test(e.data)) {
        e.preventDefault();
        return;
      }

      // Check maxDigits limit
      const input = inputRef.current;
      const selStart = input?.selectionStart || 0;
      const selEnd = input?.selectionEnd || 0;
      const selectedLen = selEnd - selStart;
      const currentLen = draftDigits.length;

      if (currentLen - selectedLen + e.data.length > maxDigits) {
        e.preventDefault();
        return;
      }
    }
  };

  // COMPOSITION: Track Vietnamese Telex / IME composition
  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    isComposingRef.current = false;
    // Clean up any non-digit character after composition ends
    const raw = e.currentTarget.value;
    let clean = raw.replace(/\D/g, '').slice(0, maxDigits);
    setDraftDigits(clean);
    const num = clean ? parseInt(clean, 10) : 0;
    onChange(clean, num);
  };

  // CHANGE: Native browser input change (ONLY digits, no reformatting while focused)
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (isComposingRef.current) {
      setDraftDigits(raw);
      return;
    }

    let clean = raw.replace(/\D/g, '').slice(0, maxDigits);
    setDraftDigits(clean);
    const num = clean ? parseInt(clean, 10) : 0;
    onChange(clean, num);
  };

  // KEYDOWN: Enter blurs, ArrowUp/Down prevented, Backspace/Delete native
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      inputRef.current?.blur();
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
    }
    onKeyDown?.(e);
  };

  // PASTE: Extract digits only, replace selection or insert at cursor
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedText = e.clipboardData.getData('text');
    const pastedDigits = pastedText.replace(/\D/g, '');
    if (!pastedDigits) return;

    const input = inputRef.current;
    const start = input?.selectionStart || 0;
    const end = input?.selectionEnd || 0;
    const current = draftDigits;

    const before = current.slice(0, start);
    const after = current.slice(end);
    let combined = (before + pastedDigits + after).replace(/\D/g, '').slice(0, maxDigits);
    if (combined.length > 1) {
      combined = combined.replace(/^0+(?=\d)/, '');
    }

    setDraftDigits(combined);
    const num = combined ? parseInt(combined, 10) : 0;
    onChange(combined, num);

    requestAnimationFrame(() => {
      const newPos = Math.min(combined.length, start + pastedDigits.length);
      input?.setSelectionRange(newPos, newPos);
    });
  };

  // Quick Select Buttons
  const handleQuickSelect = (amount: number) => {
    const safeAmount = Math.max(0, Math.round(amount));
    const formatted = safeAmount > 0 ? formatWithDots(safeAmount) : '';
    setDraftDigits(safeAmount > 0 ? String(safeAmount) : '');
    onChange(formatted, safeAmount);
  };

  // Value in words for large customer payment inputs
  const currentNumForDisplay = isFocused ? (draftDigits ? parseInt(draftDigits, 10) : 0) : numericVal;
  const amountInWords = (showInWords || (totalAmount !== undefined && totalAmount > 0)) && currentNumForDisplay > 0
    ? numberToVietnameseWords(currentNumForDisplay)
    : null;

  const hasSpecialWrapper = Boolean(label || totalAmount !== undefined || error || helperText);

  const inputElement = (
    <input
      ref={inputRef}
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={ariaLabel || label || placeholder || 'Số tiền (VNĐ)'}
      placeholder={placeholder}
      value={displayValue}
      disabled={disabled}
      autoFocus={autoFocus}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onBeforeInput={handleBeforeInput}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      className={`w-full py-2.5 px-3 text-sm font-semibold tabular-nums bg-white border border-[#E2E8E3] rounded-sm text-[#17201A] placeholder:text-[#66736A]/70 focus:outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/15 transition-all duration-150 disabled:bg-[#F1F3F1] disabled:text-[#66736A] disabled:cursor-not-allowed ${
        error ? 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/15' : ''
      } ${hasSpecialWrapper ? inputClassName : className}`}
    />
  );

  // Compact mode (no special wrapper): render input + small preview line while focused
  if (!hasSpecialWrapper) {
    return (
      <div className="w-full">
        {inputElement}
        {isFocused && draftDigits && parseInt(draftDigits, 10) > 0 && (
          <div className="text-[11px] text-[#166534] font-semibold mt-0.5 text-right pointer-events-none select-none">
            {formatVNĐ(parseInt(draftDigits, 10))}
          </div>
        )}
      </div>
    );
  }

  // Full mode (with label, quick select, or words preview)
  return (
    <div className={`space-y-1.5 w-full ${className}`}>
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-[#17201A] tracking-tight">
          {label}
        </label>
      )}

      <div className="relative flex items-center">
        {inputElement}
        {currentNumForDisplay > 0 && totalAmount !== undefined && (
          <span className="absolute right-3 text-xs font-semibold text-[#66736A] pointer-events-none">
            VNĐ
          </span>
        )}
      </div>

      {/* Compact live preview while focused if not already showing in-words box */}
      {!amountInWords && isFocused && draftDigits && parseInt(draftDigits, 10) > 0 && (
        <div className="text-[11px] text-[#166534] font-semibold text-right pointer-events-none select-none">
          {formatVNĐ(parseInt(draftDigits, 10))}
        </div>
      )}

      {/* Real-time reading & format display for Customer Payment */}
      {amountInWords && (
        <div className="text-[11.5px] text-[#166534] bg-[#F0FDF4] px-2.5 py-1.5 rounded border border-[#22C55E]/30 font-medium space-y-0.5">
          <div className="flex items-center justify-between">
            <span>
              Định dạng chuẩn: <strong>{formatVNĐ(currentNumForDisplay)}</strong>
            </span>
          </div>
          <div className="italic text-[#15803D]">
            Bằng chữ: {amountInWords}
          </div>
        </div>
      )}

      {/* Quick Select Buttons & Status Indicator when totalAmount is provided */}
      {totalAmount !== undefined && (
        <div className="flex items-center justify-between gap-1 text-[11px] pt-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[#66736A]">Chọn nhanh:</span>
            {totalAmount > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleQuickSelect(totalAmount)}
                  className="text-[#166534] hover:underline font-semibold cursor-pointer"
                >
                  Đủ 100%
                </button>
                <span className="text-[#99A69D]">·</span>
                <button
                  type="button"
                  onClick={() => handleQuickSelect(Math.round(totalAmount * 0.5))}
                  className="text-[#D97706] hover:underline font-semibold cursor-pointer"
                >
                  Cọc 50%
                </button>
                <span className="text-[#99A69D]">·</span>
              </>
            )}
            <button
              type="button"
              onClick={() => handleQuickSelect(0)}
              className="text-[#66736A] hover:underline font-medium cursor-pointer"
            >
              Chưa trả
            </button>
          </div>

          {totalAmount > 0 && (
            <span
              className={`font-semibold shrink-0 ${
                currentNumForDisplay >= totalAmount
                  ? 'text-[#166534]'
                  : currentNumForDisplay > 0
                  ? 'text-[#D97706]'
                  : 'text-[#66736A]'
              }`}
            >
              {currentNumForDisplay >= totalAmount
                ? 'Đã trả đủ'
                : currentNumForDisplay > 0
                ? `Thiếu ${formatVNĐ(totalAmount - currentNumForDisplay)}`
                : 'Chưa TT'}
            </span>
          )}
        </div>
      )}

      {error && <p className="text-xs text-[#EF4444] font-medium">{error}</p>}
      {helperText && !error && <p className="text-xs text-[#66736A]">{helperText}</p>}
    </div>
  );
};

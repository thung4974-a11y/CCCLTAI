/**
 * Format currency to Vietnamese standard with dot thousands separator and 'VNĐ' suffix.
 * Example: 456987 -> '456.987 VNĐ', 0 -> '0 VNĐ'
 */
export const formatVNĐ = (val: number | string | undefined | null): string => {
  if (val === undefined || val === null || val === '') return '0 VNĐ';
  const num = typeof val === 'number' ? val : Number(String(val).replace(/[^0-9.-]+/g, '')) || 0;
  return `${Math.round(num).toLocaleString('vi-VN')} VNĐ`;
};

/**
 * Format string or number with dot thousands separator (no suffix).
 * Example: 456987 -> '456.987', '1234567' -> '1.234.567'
 */
export const formatWithDots = (val: number | string | undefined | null): string => {
  if (val === undefined || val === null || val === '') return '';
  const digits = String(val).replace(/\D/g, '');
  if (!digits) return '';
  const cleanDigits = digits.replace(/^0+(?=\d)/, '');
  return cleanDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

/**
 * Parse a dot-formatted number string to raw number.
 * Example: '1.234.567' -> 1234567
 */
export const parseDotsToNumber = (val: string | number | undefined | null): number => {
  if (val === undefined || val === null || val === '') return 0;
  const digits = String(val).replace(/\D/g, '');
  return parseInt(digits, 10) || 0;
};

/**
 * Convert number to Vietnamese text description (Bằng chữ).
 * Example: 999000 -> 'Chín trăm chín mươi chín nghìn đồng', 9999 -> 'Chín nghìn chín trăm chín mươi chín đồng'
 */
const NUM_WORDS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

function readThreeDigits(threeDigits: string, hasLeadingUnit: boolean): string {
  const [h, t, u] = threeDigits.split('').map(Number);
  let res = '';

  if (h !== 0 || hasLeadingUnit) {
    res += `${NUM_WORDS[h]} trăm `;
  }

  if (t === 0) {
    if (u !== 0 && (h !== 0 || hasLeadingUnit)) res += 'lẻ ';
  } else if (t === 1) {
    res += 'mười ';
  } else {
    res += `${NUM_WORDS[t]} mươi `;
  }

  if (u === 1) {
    res += t > 1 ? 'mốt' : 'một';
  } else if (u === 5) {
    res += t > 0 ? 'lăm' : 'năm';
  } else if (u !== 0) {
    res += NUM_WORDS[u];
  }

  return res.trim();
}

export const numberToVietnameseWords = (val: number | string | undefined | null): string => {
  const num = typeof val === 'number' ? Math.round(val) : parseDotsToNumber(val);
  if (!num || num <= 0) return '';
  if (num === 0) return 'Không đồng';

  const numStr = String(num);
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];
  const groups: string[] = [];

  for (let i = numStr.length; i > 0; i -= 3) {
    groups.unshift(numStr.slice(Math.max(0, i - 3), i));
  }

  let words = '';
  for (let i = 0; i < groups.length; i++) {
    const padded = groups[i].padStart(3, '0');
    const unitIndex = groups.length - 1 - i;
    const groupNum = parseInt(padded, 10);

    if (groupNum > 0) {
      const groupText = readThreeDigits(padded, i > 0);
      words += `${groupText} ${units[unitIndex]} `;
    }
  }

  words = words.trim().replace(/\s+/g, ' ');
  if (!words) return '';
  return words.charAt(0).toUpperCase() + words.slice(1) + ' đồng';
};


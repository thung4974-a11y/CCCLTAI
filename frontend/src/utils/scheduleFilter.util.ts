/**
 * TourOS - Schedule Month Filter & Navigation Utility (Frontend TypeScript)
 * Provides month-based schedule filtering and navigation according to Asia/Ho_Chi_Minh timezone.
 */

export interface VietnamDateInfo {
  todayStr: string;
  year: number;
  month: number;
  currentYm: string;
  firstDayOfMonth: string;
}

export interface SlotLike {
  id?: string | number;
  startDateRaw?: string;
  endDateRaw?: string;
  startDate?: string;
  endDate?: string;
  date?: string;
  start_date?: string;
  end_date?: string;
  [key: string]: any;
}

/**
 * Get current year, month, and date string in Asia/Ho_Chi_Minh timezone.
 */
export function getVietnamDateInfo(referenceDate: Date = new Date()): VietnamDateInfo {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayStr = formatter.format(referenceDate); // "YYYY-MM-DD"
  const [yearStr, monthStr] = todayStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const currentYm = `${yearStr}-${monthStr}`;
  const firstDayOfMonth = `${currentYm}-01`;

  return {
    todayStr,
    year,
    month,
    currentYm,
    firstDayOfMonth,
  };
}

/**
 * Extract ISO YYYY-MM-DD start and end date from a schedule slot object.
 */
export function extractSlotIsoDates(slot: SlotLike, defaultYear: number = 2026): { startIso: string; endIso: string } {
  if (!slot) return { startIso: '', endIso: '' };

  const parseToIso = (val: any): string => {
    if (!val) return '';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      return str.split('T')[0];
    }
    // Handle DD/MM/YYYY
    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmyMatch) {
      const d = dmyMatch[1].padStart(2, '0');
      const m = dmyMatch[2].padStart(2, '0');
      const y = dmyMatch[3];
      return `${y}-${m}-${d}`;
    }
    // Handle DD/MM
    const dmMatch = str.match(/^(\d{1,2})\/(\d{1,2})/);
    if (dmMatch) {
      const d = dmMatch[1].padStart(2, '0');
      const m = dmMatch[2].padStart(2, '0');
      return `${defaultYear}-${m}-${d}`;
    }
    return '';
  };

  const startIso = parseToIso(slot.startDateRaw || slot.start_date || slot.startDate || slot.date);
  let endIso = parseToIso(slot.endDateRaw || slot.end_date || slot.endDate);
  if (!endIso) {
    endIso = startIso;
  }
  return { startIso, endIso };
}

/**
 * Get start and end ISO dates for a given month 'YYYY-MM'
 */
export function getMonthRange(ym: string): { start: string; end: string; year: number; month: number } {
  const [yStr, mStr] = ym.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, '0')}`,
    year: y,
    month: m,
  };
}

/**
 * Check if a schedule's interval [startIso, endIso] intersects with a month [mStart, mEnd]
 */
export function doesSlotIntersectMonth(slot: SlotLike, ym: string, defaultYear?: number): boolean {
  const { startIso, endIso } = extractSlotIsoDates(slot, defaultYear);
  if (!startIso || !endIso) return false;
  const { start: mStart, end: mEnd } = getMonthRange(ym);
  return startIso <= mEnd && endIso >= mStart;
}

/**
 * Check if a schedule's interval [startIso, endIso] contains a specific date 'YYYY-MM-DD'
 */
export function doesSlotContainDate(slot: SlotLike, dateIso: string, defaultYear?: number): boolean {
  if (!dateIso) return false;
  const { startIso, endIso } = extractSlotIsoDates(slot, defaultYear);
  if (!startIso || !endIso) return false;
  return startIso <= dateIso && dateIso <= endIso;
}

/**
 * Get previous month 'YYYY-MM'
 */
export function getPreviousMonthYm(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

/**
 * Get next month 'YYYY-MM'
 */
export function getNextMonthYm(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

/**
 * Format 'YYYY-MM' into 'Tháng MM/YYYY'
 */
export function formatMonthYearDisplay(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return 'Tất cả các tháng';
  const [y, m] = ym.split('-');
  return `Tháng ${parseInt(m, 10)}/${y}`;
}

/**
 * Filter schedules according to mode:
 * - 'tat-ca': all slots
 * - 'YYYY-MM' (e.g. '2026-11'): slots intersecting with that specific month
 * - 'tu-thang-nay': fallback to current month
 */
export function filterSchedulesByMonth<T extends SlotLike>(
  slots: T[],
  mode?: string,
  refDate: Date = new Date()
): T[] {
  if (!Array.isArray(slots)) return [];
  const vnInfo = getVietnamDateInfo(refDate);

  if (mode === 'tat-ca') {
    return [...slots];
  }

  const targetYm = /^\d{4}-\d{2}$/.test(mode || '') ? (mode as string) : vnInfo.currentYm;
  const targetYear = parseInt(targetYm.split('-')[0], 10) || vnInfo.year;
  return slots.filter((slot) => doesSlotIntersectMonth(slot, targetYm, targetYear));
}

/**
 * Calculate the number of matching schedules for a tour in a given month mode
 */
export function getTourScheduleInfo(
  tour: { slots?: SlotLike[] } | null | undefined,
  monthMode?: string
): { count: number; countLabel: string; hasSlotsInMonth: boolean } {
  const slots = tour?.slots || [];
  if (!monthMode || monthMode === 'tat-ca') {
    const count = slots.length;
    return {
      count,
      countLabel: count > 0 ? `${count} đợt lịch` : 'Chưa có lịch',
      hasSlotsInMonth: true,
    };
  }

  const matchingSlots = slots.filter((slot) => doesSlotIntersectMonth(slot, monthMode));
  const count = matchingSlots.length;
  const monthNum = parseInt(monthMode.split('-')[1], 10) || 11;
  return {
    count,
    countLabel: `${count} đợt lịch T${monthNum}`,
    hasSlotsInMonth: count > 0,
  };
}

/**
 * Calculate next slot number N = max(existing numbers) + 1 to prevent duplicates like "Lịch đợt 6"
 */
export function calculateNextSlotNum(slots: SlotLike[] = []): number {
  let maxNum = 0;
  for (const s of slots) {
    const label = s.label || s.schedule_label || '';
    const match = label.match(/Lịch\s+đợt\s+(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
    const code = s.slot_code || '';
    const codeMatch = code.match(/slot_\d+_(\d+)_/);
    if (codeMatch) {
      const c = parseInt(codeMatch[1], 10);
      if (c > maxNum) maxNum = c;
    }
  }
  return Math.max(maxNum, slots.length) + 1;
}

/**
 * Get prefilled start/end date for a new schedule slot:
 * - todayStr if viewing current month or 'tat-ca'
 * - 'YYYY-MM-01' if viewing another month
 */
export function getDefaultSlotDate(monthMode?: string, refDate: Date = new Date()): string {
  const vn = getVietnamDateInfo(refDate);
  if (!monthMode || monthMode === 'tat-ca' || monthMode === vn.currentYm) {
    return vn.todayStr;
  }
  if (/^\d{4}-\d{2}$/.test(monthMode)) {
    return `${monthMode}-01`;
  }
  return vn.todayStr;
}

export interface CapacityCheckResult {
  allowed: boolean;
  message?: string;
  remainingSpots: number;
}

/**
 * Check tour schedule capacity before adding guests:
 * - If currentPax >= maxPax: blocked ("Tour đã đủ số lượng khách, không thể thêm khách mới!")
 * - If currentPax + seatsToAdd > maxPax: blocked ("Tour chỉ còn X chỗ trống, vui lòng điều chỉnh số lượng khách!")
 * - Otherwise: allowed
 */
export function validateCapacity({
  maxPax,
  currentPax,
  seatsToAdd,
}: {
  maxPax: number;
  currentPax: number;
  seatsToAdd: number;
}): CapacityCheckResult {
  const effectiveMax = Math.max(0, Number(maxPax) || 0);
  const effectiveCurrent = Math.max(0, Number(currentPax) || 0);
  const seats = Math.max(0, Number(seatsToAdd) || 0);

  if (effectiveCurrent >= effectiveMax) {
    return {
      allowed: false,
      message: 'Tour đã đủ số lượng khách, không thể thêm khách mới!',
      remainingSpots: 0,
    };
  }

  if (effectiveCurrent + seats > effectiveMax) {
    const remainingSpots = Math.max(0, effectiveMax - effectiveCurrent);
    return {
      allowed: false,
      message: `Tour chỉ còn ${remainingSpots} chỗ trống, vui lòng điều chỉnh số lượng khách!`,
      remainingSpots,
    };
  }

  return {
    allowed: true,
    remainingSpots: Math.max(0, effectiveMax - (effectiveCurrent + seats)),
  };
}

/**
 * Check tour schedule capacity before updating an existing customer/booking seats:
 * - If newSeats <= oldSeats: always allowed (decreases or keeps unchanged)
 * - If newSeats > oldSeats:
 *    - If currentTotalPax >= maxPax: blocked ("Tour đã đủ số lượng khách, không thể thêm khách mới!")
 *    - If currentTotalPax + (newSeats - oldSeats) > maxPax: blocked ("Tour chỉ còn X chỗ trống, vui lòng điều chỉnh số lượng khách!")
 */
export function validateEditCapacity({
  maxPax,
  currentPaxTotal,
  oldSeats,
  newSeats,
}: {
  maxPax: number;
  currentPaxTotal: number;
  oldSeats: number;
  newSeats: number;
}): CapacityCheckResult {
  const effectiveMax = Math.max(0, Number(maxPax) || 0);
  const effectiveCurrent = Math.max(0, Number(currentPaxTotal) || 0);
  const oldS = Math.max(1, Number(oldSeats) || 1);
  const newS = Math.max(1, Number(newSeats) || 1);

  if (newS <= oldS) {
    return {
      allowed: true,
      remainingSpots: Math.max(0, effectiveMax - (effectiveCurrent - (oldS - newS))),
    };
  }

  const seatsDelta = newS - oldS;

  if (effectiveCurrent >= effectiveMax) {
    return {
      allowed: false,
      message: 'Tour đã đủ số lượng khách, không thể thêm khách mới!',
      remainingSpots: 0,
    };
  }

  if (effectiveCurrent + seatsDelta > effectiveMax) {
    const remainingSpots = Math.max(0, effectiveMax - effectiveCurrent);
    return {
      allowed: false,
      message: remainingSpots === 0
        ? 'Tour đã đủ số lượng khách, không thể thêm khách mới!'
        : `Tour chỉ còn ${remainingSpots} chỗ trống, vui lòng điều chỉnh số lượng khách!`,
      remainingSpots,
    };
  }

  return {
    allowed: true,
    remainingSpots: Math.max(0, effectiveMax - (effectiveCurrent + seatsDelta)),
  };
}

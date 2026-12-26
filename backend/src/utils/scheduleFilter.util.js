/**
 * TourOS - Schedule Month Filter & Navigation Utility (Backend CommonJS)
 * Provides month-based schedule filtering and navigation according to Asia/Ho_Chi_Minh timezone.
 */

function getVietnamDateInfo(referenceDate = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayStr = formatter.format(referenceDate);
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

function extractSlotIsoDates(slot, defaultYear = 2026) {
  if (!slot) return { startIso: '', endIso: '' };

  const parseToIso = (val) => {
    if (!val) return '';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      return str.split('T')[0];
    }
    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmyMatch) {
      const d = dmyMatch[1].padStart(2, '0');
      const m = dmyMatch[2].padStart(2, '0');
      const y = dmyMatch[3];
      return `${y}-${m}-${d}`;
    }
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

function getMonthRange(ym) {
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

function doesSlotIntersectMonth(slot, ym, defaultYear) {
  const { startIso, endIso } = extractSlotIsoDates(slot, defaultYear);
  if (!startIso || !endIso) return false;
  const { start: mStart, end: mEnd } = getMonthRange(ym);
  return startIso <= mEnd && endIso >= mStart;
}

function doesSlotContainDate(slot, dateIso, defaultYear) {
  if (!dateIso) return false;
  const { startIso, endIso } = extractSlotIsoDates(slot, defaultYear);
  if (!startIso || !endIso) return false;
  return startIso <= dateIso && dateIso <= endIso;
}

function getPreviousMonthYm(ym) {
  const [yStr, mStr] = ym.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

function getNextMonthYm(ym) {
  const [yStr, mStr] = ym.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

function formatMonthYearDisplay(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym)) return 'Tất cả các tháng';
  const [y, m] = ym.split('-');
  return `Tháng ${parseInt(m, 10)}/${y}`;
}

function filterSchedulesByMonth(slots, mode, refDate = new Date()) {
  if (!Array.isArray(slots)) return [];
  const vnInfo = getVietnamDateInfo(refDate);

  if (mode === 'tat-ca') {
    return [...slots];
  }

  const targetYm = /^\d{4}-\d{2}$/.test(mode || '') ? mode : vnInfo.currentYm;
  const targetYear = parseInt(targetYm.split('-')[0], 10) || vnInfo.year;
  return slots.filter((slot) => doesSlotIntersectMonth(slot, targetYm, targetYear));
}

function getTourScheduleInfo(tour, monthMode) {
  const slots = (tour && tour.slots) || [];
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

function calculateNextSlotNum(slots = []) {
  let maxNum = 0;
  for (const s of slots) {
    const label = (s && (s.label || s.schedule_label)) || '';
    const match = label.match(/Lịch\s+đợt\s+(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
    const code = (s && s.slot_code) || '';
    const codeMatch = code.match(/slot_\d+_(\d+)_/);
    if (codeMatch) {
      const c = parseInt(codeMatch[1], 10);
      if (c > maxNum) maxNum = c;
    }
  }
  return Math.max(maxNum, slots.length) + 1;
}

function getDefaultSlotDate(monthMode, refDate = new Date()) {
  const vn = getVietnamDateInfo(refDate);
  if (!monthMode || monthMode === 'tat-ca' || monthMode === vn.currentYm) {
    return vn.todayStr;
  }
  if (/^\d{4}-\d{2}$/.test(monthMode)) {
    return `${monthMode}-01`;
  }
  return vn.todayStr;
}

function validateCapacity({ maxPax, currentPax, seatsToAdd }) {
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

function validateEditCapacity({ maxPax, currentPaxTotal, oldSeats, newSeats }) {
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

module.exports = {
  getVietnamDateInfo,
  extractSlotIsoDates,
  getMonthRange,
  doesSlotIntersectMonth,
  doesSlotContainDate,
  getPreviousMonthYm,
  getNextMonthYm,
  formatMonthYearDisplay,
  filterSchedulesByMonth,
  getTourScheduleInfo,
  calculateNextSlotNum,
  getDefaultSlotDate,
  validateCapacity,
  validateEditCapacity,
};

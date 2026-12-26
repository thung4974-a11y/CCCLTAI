/**
 * Date Filtering and Grouping Utilities for TourOS
 * Ensures accurate Asia/Ho_Chi_Minh timezone date handling and chronological sorting
 */

export function extractVietnamDateOnly(dateVal: any): string {
  if (!dateVal) return '';
  const str = String(dateVal).trim();
  // Match YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  // Match DD/MM/YYYY
  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const d = new Date(dateVal);
  if (!isNaN(d.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
    } catch (e) {
      const offsetMs = 7 * 60 * 60 * 1000;
      const vnTime = new Date(d.getTime() + offsetMs);
      return vnTime.toISOString().split('T')[0];
    }
  }
  return '';
}

export function formatToVietnameseDate(isoDateStr: string): string {
  const ymd = extractVietnamDateOnly(isoDateStr);
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function formatVietnameseGroupHeader(isoDateStr: string, tourCount: number): string {
  const ymd = extractVietnamDateOnly(isoDateStr);
  if (!ymd) return `Chưa xác định ngày · ${tourCount} tour`;
  const [year, month, day] = ymd.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayOfWeek = d.getUTCDay();
  const weekdayNames = [
    'Chủ Nhật',
    'Thứ Hai',
    'Thứ Ba',
    'Thứ Tư',
    'Thứ Năm',
    'Thứ Sáu',
    'Thứ Bảy',
  ];
  const weekday = weekdayNames[dayOfWeek];
  const formattedDate = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
  return `${weekday}, ${formattedDate} · ${tourCount} tour`;
}

export function isTourOnDate(tour: any, targetDateStr: string | null): boolean {
  if (!targetDateStr) return true;
  const targetYmd = extractVietnamDateOnly(targetDateStr);
  const tourYmd = extractVietnamDateOnly(tour.start_date || tour.date);
  return targetYmd === tourYmd;
}

export function sortToursByDateAndName<T extends { start_date?: string; date?: string; name: string }>(tours: T[]): T[] {
  return [...tours].sort((a, b) => {
    const dateA = extractVietnamDateOnly(a.start_date || a.date);
    const dateB = extractVietnamDateOnly(b.start_date || b.date);
    if (dateA !== dateB) {
      if (!dateA) return 1;
      if (!dateB) return -1;
      return dateA.localeCompare(dateB);
    }
    return (a.name || '').localeCompare(b.name || '', 'vi');
  });
}

export interface TourDateGroup<T> {
  dateKey: string;
  displayHeader: string;
  tours: T[];
}

export function groupToursByDate<T extends { start_date?: string; date?: string; name: string }>(tours: T[]): TourDateGroup<T>[] {
  const sorted = sortToursByDateAndName(tours);
  const groupsMap = new Map<string, T[]>();

  for (const t of sorted) {
    const dateKey = extractVietnamDateOnly(t.start_date || t.date) || 'unknown';
    if (!groupsMap.has(dateKey)) {
      groupsMap.set(dateKey, []);
    }
    groupsMap.get(dateKey)!.push(t);
  }

  const groups: TourDateGroup<T>[] = [];
  for (const [dateKey, items] of groupsMap.entries()) {
    items.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'));
    groups.push({
      dateKey,
      displayHeader: formatVietnameseGroupHeader(dateKey, items.length),
      tours: items,
    });
  }

  return groups;
}

export interface SplitRevenueToursResult<T> {
  filteredTours: T[];
  uncostedTours: T[];
  costedTours: T[];
  uncostedGroups: TourDateGroup<T>[];
  costedGroups: TourDateGroup<T>[];
  totalCount: number;
  uncostedCount: number;
  costedCount: number;
}

export function splitAndGroupRevenueTours<T extends { start_date?: string; date?: string; name: string; costs_saved?: boolean }>(
  tours: T[],
  selectedDate: string | null
): SplitRevenueToursResult<T> {
  // 1. Filter by selected date if provided
  const filtered = selectedDate
    ? tours.filter(t => isTourOnDate(t, selectedDate))
    : tours;

  // 2. Split into uncosted and costed tours
  const uncostedTours = filtered.filter(t => !t.costs_saved);
  const costedTours = filtered.filter(t => t.costs_saved);

  // 3. Group each by date (earliest to latest), sorted by name inside
  const uncostedGroups = groupToursByDate(uncostedTours);
  const costedGroups = groupToursByDate(costedTours);

  return {
    filteredTours: filtered,
    uncostedTours,
    costedTours,
    uncostedGroups,
    costedGroups,
    totalCount: filtered.length,
    uncostedCount: uncostedTours.length,
    costedCount: costedTours.length,
  };
}

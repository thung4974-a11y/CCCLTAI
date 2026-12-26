/**
 * TourOS - Business Analytics Date Utilities (Frontend)
 * Timezone: Asia/Ho_Chi_Minh
 */

export function getVietnamTodayString(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch (e) {
    const d = new Date();
    const vnTime = new Date(d.getTime() + 7 * 3600 * 1000);
    return vnTime.toISOString().split('T')[0];
  }
}

export function getDaysDiff(tuStr: string, denStr: string): number {
  if (!tuStr || !denStr) return 0;
  const d1 = new Date(tuStr + 'T00:00:00+07:00');
  const d2 = new Date(denStr + 'T00:00:00+07:00');
  return Math.round((d2.getTime() - d1.getTime()) / (24 * 3600 * 1000)) + 1;
}

export function getGranularity(tuStr: string, denStr: string): 'ngay' | 'tuan' | 'thang' {
  const days = getDaysDiff(tuStr, denStr);
  if (days <= 45) return 'ngay';
  if (days <= 120) return 'tuan';
  return 'thang';
}

export type QuickPeriodKey = 'hom-nay' | 'tuan-nay' | 'thang-nay' | 'quy-nay' | 'nam-nay' | 'tuy-chon';

export function getQuickPeriodDates(period: QuickPeriodKey, baseDateStr = getVietnamTodayString()): { tu: string; den: string } {
  const base = baseDateStr || getVietnamTodayString();
  const [y, m, d] = base.split('-').map(Number);
  const curDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

  if (period === 'hom-nay') {
    return { tu: base, den: base };
  }

  if (period === 'tuan-nay') {
    const dayOfWeek = curDate.getUTCDay(); // 0 = Sun, 1 = Mon
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(curDate);
    monday.setUTCDate(curDate.getUTCDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return {
      tu: monday.toISOString().split('T')[0],
      den: sunday.toISOString().split('T')[0],
    };
  }

  if (period === 'thang-nay') {
    const firstDay = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDayNum = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lastDay = `${y}-${String(m).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
    return { tu: firstDay, den: lastDay };
  }

  if (period === 'quy-nay') {
    const qIdx = Math.floor((m - 1) / 3);
    const startM = qIdx * 3 + 1;
    const endM = startM + 2;
    const firstDay = `${y}-${String(startM).padStart(2, '0')}-01`;
    const lastDayNum = new Date(Date.UTC(y, endM, 0)).getUTCDate();
    const lastDay = `${y}-${String(endM).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
    return { tu: firstDay, den: lastDay };
  }

  if (period === 'nam-nay') {
    return { tu: `${y}-01-01`, den: `${y}-12-31` };
  }

  return { tu: base, den: base };
}

export function detectActiveQuickPeriod(tu: string, den: string, baseDateStr = getVietnamTodayString()): QuickPeriodKey {
  const periods: QuickPeriodKey[] = ['hom-nay', 'tuan-nay', 'thang-nay', 'quy-nay', 'nam-nay'];
  for (const p of periods) {
    const range = getQuickPeriodDates(p, baseDateStr);
    if (range.tu === tu && range.den === den) {
      return p;
    }
  }
  return 'tuy-chon';
}

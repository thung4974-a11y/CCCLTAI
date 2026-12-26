import { getVietnamDateInfo } from './scheduleFilter.util';

const FINANCE_SESSION_KEY = 'touros_finance_month';

/**
 * Get initial month for financial pages:
 * 1. URL search param (?thang=...) takes top priority
 * 2. Shared sessionStorage across financial pages (Dashboard, /depts, /revenue, /salary)
 * 3. Default to current month (Asia/Ho_Chi_Minh)
 */
export function getInitialFinanceMonth(searchParams: URLSearchParams, allowAll = true): string {
  const vnInfo = getVietnamDateInfo();
  const urlThang = searchParams.get('thang');

  if (urlThang) {
    if (urlThang === 'tat-ca' && !allowAll) {
      return vnInfo.currentYm;
    }
    if (/^\d{4}-\d{2}$/.test(urlThang) || (urlThang === 'tat-ca' && allowAll)) {
      saveFinanceMonthSession(urlThang);
      return urlThang;
    }
  }

  if (typeof window !== 'undefined' && window.sessionStorage) {
    const saved = window.sessionStorage.getItem(FINANCE_SESSION_KEY);
    if (saved) {
      if (saved === 'tat-ca' && !allowAll) {
        return vnInfo.currentYm;
      }
      if (/^\d{4}-\d{2}$/.test(saved) || (saved === 'tat-ca' && allowAll)) {
        return saved;
      }
    }
  }

  return vnInfo.currentYm;
}

/**
 * Save active financial month to sessionStorage for seamless cross-page persistence
 */
export function saveFinanceMonthSession(month: string): void {
  if (typeof window !== 'undefined' && window.sessionStorage && month) {
    window.sessionStorage.setItem(FINANCE_SESSION_KEY, month);
  }
}

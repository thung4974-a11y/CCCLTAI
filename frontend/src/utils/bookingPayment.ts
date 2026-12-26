import { formatVNĐ, formatWithDots } from './format';

export interface SlotPriceContext {
  base_price?: number;
  combo_price?: number;
  medal_price?: number;
}

export interface BookingPaymentCalculation {
  total: number;
  paid: number;
  remaining: number;
  isCancelled: boolean;
  isForfeited: boolean;
  isFullyPaid: boolean;
  tableLabel: string;
  excelValue: string;
  formShortLabel: string;
}

export interface BookingCustomerItem {
  total_price?: number | string | null;
  total_amount?: number | string | null;
  paid_amount?: number | string | null;
  pay?: string | null;
  status?: string | null;
  booking_status?: string | null;
  transport?: string | null;
  seats?: number | string | null;
  has_medal?: boolean | null;
  medal_quantity?: number | string | null;
  [key: string]: any;
}

/**
 * Calculates remaining balance and formatted display labels for bookings.
 * Unified logic used across customer tables, edit modals, and excel exports.
 */
export function calculateBookingPayment(
  customer: BookingCustomerItem,
  context?: SlotPriceContext
): BookingPaymentCalculation {
  const isCancelled =
    customer.status === 'cancelled' ||
    customer.booking_status === 'cancelled' ||
    customer.pay === 'Đã hủy';

  const isForfeited =
    !isCancelled &&
    (customer.status === 'forfeited' ||
      customer.booking_status === 'forfeited' ||
      customer.pay === 'Bỏ cọc');

  // 1. Determine Total Amount
  let total = 0;
  const rawTotal =
    customer.total_price !== undefined && customer.total_price !== null
      ? Number(customer.total_price)
      : (customer.total_amount !== undefined && customer.total_amount !== null
          ? Number(customer.total_amount)
          : 0);

  if (!isNaN(rawTotal) && rawTotal > 0) {
    total = Math.round(rawTotal);
  } else if (context) {
    const isCombo = customer.transport === 'Combo (Có xe đưa đón)';
    const basePrice = Number(context.base_price) || 0;
    const comboPrice = Number(context.combo_price) || 0;
    const medalPrice = Number(context.medal_price) || 0;
    const packagePrice = isCombo && comboPrice > 0 ? comboPrice : basePrice;
    const seats = Math.max(1, Number(customer.seats) || 1);
    const medalQty = customer.has_medal ? Math.max(1, Number(customer.medal_quantity) || 1) : 0;
    total = Math.round(packagePrice * seats + medalQty * medalPrice);
  }

  // 2. Determine Paid Amount (strictly use paid_amount; never fall back 0 -> total)
  let paid = 0;
  if (customer.paid_amount !== undefined && customer.paid_amount !== null && customer.paid_amount !== '') {
    paid = Math.max(0, Math.round(Number(customer.paid_amount) || 0));
  } else if (customer.pay === 'Đã đủ') {
    paid = total;
  } else if (customer.pay === 'Đã cọc') {
    paid = Math.round(total * 0.5);
  }

  // 3. Determine Remaining Balance & Return
  if (isCancelled) {
    return {
      total,
      paid,
      remaining: 0,
      isCancelled: true,
      isForfeited: false,
      isFullyPaid: false,
      tableLabel: 'Đã hủy',
      excelValue: '0',
      formShortLabel: 'Đã hủy',
    };
  }

  if (isForfeited) {
    return {
      total,
      paid,
      remaining: 0,
      isCancelled: false,
      isForfeited: true,
      isFullyPaid: false,
      tableLabel: 'Bỏ cọc',
      excelValue: '0',
      formShortLabel: 'Bỏ cọc',
    };
  }

  // Prevent negative balance if customer overpaid
  const remaining = Math.max(0, total - paid);
  const isFullyPaid = remaining === 0;

  return {
    total,
    paid,
    remaining,
    isCancelled: false,
    isForfeited: false,
    isFullyPaid,
    tableLabel: isFullyPaid ? '0 VNĐ' : `Còn thiếu ${formatVNĐ(remaining)}`,
    excelValue: formatWithDots(remaining) || '0',
    formShortLabel: isFullyPaid ? 'Đã trả đủ' : (paid > 0 ? `Thiếu ${formatVNĐ(remaining)}` : 'Chưa TT'),
  };
}

export interface ScheduleRevenueCalculation {
  totalRevenue: number;
  paidRevenue: number;
  remainingRevenue: number;
  bookedPax: number;
}

/**
 * Calculates schedule revenue summary from a list of customers/bookings.
 * "Doanh thu tạm tính" = total paid_amount of non-cancelled bookings (including forfeited deposits retained).
 * "Còn phải thu" = total remaining of active bookings (excludes cancelled & forfeited).
 * "bookedPax" = seats occupied by active bookings (excludes cancelled & forfeited).
 */
export function calculateScheduleRevenue(
  customers: BookingCustomerItem[] = [],
  context?: SlotPriceContext
): ScheduleRevenueCalculation {
  let totalRevenue = 0;
  let paidRevenue = 0;
  let remainingRevenue = 0;
  let bookedPax = 0;

  if (Array.isArray(customers)) {
    for (const c of customers) {
      const calc = calculateBookingPayment(c, context);
      if (calc.isCancelled) continue;
      if (calc.isForfeited) {
        totalRevenue += calc.paid;
        paidRevenue += calc.paid;
        continue;
      }
      totalRevenue += calc.total;
      paidRevenue += calc.paid;
      remainingRevenue += calc.remaining;
      bookedPax += Math.max(1, Number(c.seats || 1));
    }
  }

  return {
    totalRevenue,
    paidRevenue,
    remainingRevenue,
    bookedPax,
  };
}

/**
 * Returns active occupied seats (excludes cancelled and forfeited bookings).
 */
export function getActiveSchedulePax(customers: BookingCustomerItem[] = []): number {
  if (!Array.isArray(customers)) return 0;
  return customers.reduce((sum, c) => {
    const isInactive =
      c.status === 'cancelled' ||
      c.booking_status === 'cancelled' ||
      c.pay === 'Đã hủy' ||
      c.status === 'forfeited' ||
      c.booking_status === 'forfeited' ||
      c.pay === 'Bỏ cọc';
    if (isInactive) return sum;
    return sum + Math.max(1, Number(c.seats || 1));
  }, 0);
}

/**
 * Returns active occupied car seats (Combo transport, excludes cancelled and forfeited).
 */
export function getActiveScheduleCarPax(customers: BookingCustomerItem[] = []): number {
  if (!Array.isArray(customers)) return 0;
  return customers.reduce((sum, c) => {
    const isInactive =
      c.status === 'cancelled' ||
      c.booking_status === 'cancelled' ||
      c.pay === 'Đã hủy' ||
      c.status === 'forfeited' ||
      c.booking_status === 'forfeited' ||
      c.pay === 'Bỏ cọc';
    if (isInactive || c.transport !== 'Combo (Có xe đưa đón)') return sum;
    return sum + Math.max(1, Number(c.seats || 1));
  }, 0);
}

/**
 * TourOS Excel / CSV Export Utility
 * Exports tabular data to Excel-compatible CSV with UTF-8 BOM encoding for flawless Vietnamese text rendering.
 */

import { calculateBookingPayment, SlotPriceContext } from './bookingPayment';

export interface ExportColumn<T> {
 header: string;
 key?: keyof T;
 format?: (item: T, index?: number) =>string | number;
}

/**
 * Sanitize text to prevent CSV/Excel formula injection.
 * If text begins with =, +, -, or @, prefix with a single quote (').
 */
export function sanitizeExcelText(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (!str.trim()) return '';
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function exportToCSV<T>(
 filename: string,
 data: T[],
 columns: ExportColumn<T>[],
 title?: string
) {
 if (!data || data.length === 0) {
 alert('Không có dữ liệu để xuất file.');
 return;
 }

 // 1. CSV Headers
 const headers = columns.map((c) => `"${c.header.replace(/"/g, '""')}"`).join(',');

 // 2. CSV Rows
 const rows = data.map((item, index) => {
 return columns
 .map((col) => {
 let val: any = '';
 if (col.format) {
 val = col.format(item, index);
 } else if (col.key) {
 val = item[col.key];
 }


 if (val === null || val === undefined) {
 val = '';
 } else if (Array.isArray(val)) {
 val = val.join('; ');
 }

 // Escape double quotes
 const str = String(val).replace(/"/g, '""');
 return `"${str}"`;
 })
 .join(',');
 });

 // 3. Add UTF-8 BOM (\uFEFF) so Excel on Windows recognizes Vietnamese diacritics
 const titlePrefix = title ? `"${title.replace(/"/g, '""')}"\r\n\r\n` : '';
 const csvContent = '\uFEFF' + titlePrefix + [headers, ...rows].join('\r\n');

 // 4. Trigger browser download
 const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
 const url = URL.createObjectURL(blob);
 const link = document.createElement('a');
 link.setAttribute('href', url);
 
 const dateStr = new Date().toISOString().slice(0, 10);
 const fullFilename = filename.endsWith('.csv') || filename.endsWith('.xlsx')
   ? filename
   : `${filename}_${dateStr}.csv`;
 link.setAttribute('download', fullFilename);
 document.body.appendChild(link);
 link.click();
 document.body.removeChild(link);
 URL.revokeObjectURL(url);
}

// PRECONFIGURED EXPORTERS 

export interface ExcelExportOptions {
  isOperations?: boolean;
  title?: string;
  receivablesSummary?: {
    periodLabel?: string;
    expectedRevenue: number;
    paidRevenue: number;
    debtPrevious: number;
    debtInPeriod: number;
    debtTotal: number;
  };
}

/**
 * Export Tour List
 */
export function exportToursList(tours: any[], options?: ExcelExportOptions, customFilename?: string) {
  const isOps = Boolean(options?.isOperations);
  const filename = customFilename || 'TourOS_Danh_Sach_Tuyen_Tour';
  const columns: ExportColumn<any>[] = [
    { header: 'Mã Tour', format: (t) => `#${t.id}` },
    { header: 'Tên Tuyến Tour', format: (t) => t.name },
    { header: 'Loại Tour', format: (t) => t.type || t.category || 'Trekking' },
    { header: 'Địa Điểm', format: (t) => t.loc || t.location || '' },
    { header: 'Ngày Khởi Hành', format: (t) => t.date || '' },
    { header: 'Ngày Kết Thúc', format: (t) => t.endDate || '' },
    { header: 'HDV Phụ Trách', format: (t) => Array.isArray(t.hdvs) ? t.hdvs.join(', ') : (t.guide || '') },
    { header: 'Số Chỗ Đã Đặt', format: (t) => t.totalPax ?? t.pax ?? t.bookedPax ?? 0 },
    { header: 'Số Chỗ Tối Đa', format: (t) => t.max || t.maxPax || 20 },
    { header: 'Tỷ Lệ Lấp Đầy (%)', format: (t) => `${Math.round(((t.totalPax ?? t.pax ?? 0) / (t.max || t.maxPax || 20)) * 100)}%` },
    ...(!isOps ? [
      { header: 'Đơn Giá (VNĐ)', format: (t: any) => Number(t.price || 0).toLocaleString('vi-VN') },
      { header: 'Doanh Thu Đã Thu (VNĐ)', format: (t: any) => (t.paidRevenue !== undefined ? Number(t.paidRevenue) : 0).toLocaleString('vi-VN') },
      { header: 'Tổng Giá Trị Đơn (VNĐ)', format: (t: any) => (t.expectedRevenue !== undefined ? Number(t.expectedRevenue) : (t.paidRevenue !== undefined ? Number(t.paidRevenue) : 0)).toLocaleString('vi-VN') },
      { header: 'Còn Phải Thu (VNĐ)', format: (t: any) => Number(t.remainingRevenue || 0).toLocaleString('vi-VN') },
      { header: 'Chi Phí Dự Kiến (VNĐ)', format: (t: any) => Number(t.cost || 0).toLocaleString('vi-VN') },
      { header: 'Lợi Nhuận Thực Thu (VNĐ)', format: (t: any) => ((t.paidRevenue !== undefined ? Number(t.paidRevenue) : 0) - Number(t.cost || 0)).toLocaleString('vi-VN') }
    ] : []),
    { header: 'Trạng Thái', format: (t) => t.status === 'done' || t.status === 'completed' ? 'Đã hoàn thành' : 'Đang mở bán' },
  ];
  exportToCSV(filename, tours, columns);
}

/**
 * Export Revenue & Profit Report
 */
export function exportRevenueReport(data: any[], options?: ExcelExportOptions, customFilename?: string) {
  const isOps = Boolean(options?.isOperations);
  const filename = customFilename || 'TourOS_Bao_Cao_Doanh_Thu';
  const title = options?.title || '';

  // Support 12-month bar chart dataset export
  if (Array.isArray(data) && data.length > 0 && (data[0].monthNum !== undefined || data[0].rawValue !== undefined)) {
    const rec = !isOps ? options?.receivablesSummary : undefined;
    const hasSelectedRow = data.some((r: any) => Boolean(r.isSelected));
    const exportRows = rec && !hasSelectedRow
      ? [
          ...data,
          {
            label: rec.periodLabel || 'Tổng kỳ đang chọn',
            rawValue: data.reduce((sum: number, r: any) => sum + Number(r.rawValue || 0), 0),
            isSummaryRow: true,
          },
        ]
      : data;

    const showRecOnRow = (r: any) => Boolean(rec && ((hasSelectedRow && r.isSelected) || (!hasSelectedRow && r.isSummaryRow)));

    const columns: ExportColumn<any>[] = [
      { header: 'Tháng', format: (r) => r.label || `T${r.monthNum}` },
      ...(!isOps ? [
        { header: 'Doanh Thu (VNĐ)', format: (r: any) => Number(r.rawValue || 0).toLocaleString('vi-VN') },
        { header: 'Doanh Thu (Triệu VNĐ)', format: (r: any) => r.value !== undefined ? r.value : (Number(r.rawValue || 0) / 1000000).toFixed(1) },
        ...(rec ? [
          { header: 'Doanh Thu Dự Kiến (VNĐ)', format: (r: any) => showRecOnRow(r) ? Number(rec.expectedRevenue || 0).toLocaleString('vi-VN') : '' },
          { header: 'Đã Thu (VNĐ)', format: (r: any) => showRecOnRow(r) ? Number(rec.paidRevenue || 0).toLocaleString('vi-VN') : '' },
          { header: 'Nợ Kỳ Trước (VNĐ)', format: (r: any) => showRecOnRow(r) ? Number(rec.debtPrevious || 0).toLocaleString('vi-VN') : '' },
          { header: 'Dư Nợ Phát Sinh (VNĐ)', format: (r: any) => showRecOnRow(r) ? Number(rec.debtInPeriod || 0).toLocaleString('vi-VN') : '' },
          { header: 'Dư Nợ Cuối Kỳ (VNĐ)', format: (r: any) => showRecOnRow(r) ? Number(rec.debtTotal || 0).toLocaleString('vi-VN') : '' },
        ] : []),
      ] : []),
      { header: 'Trạng Thái', format: (r) => r.isSummaryRow ? 'Tổng năm' : (r.isCurrent ? 'Tháng hiện tại' : (r.isSelected ? 'Đang chọn' : '')) },
    ];
    exportToCSV(filename, exportRows, columns, title);
    return;
  }

  const columns: ExportColumn<any>[] = [
    { header: 'Mã Tour', format: (t) => `#${t.id}` },
    { header: 'Tên Tuyến Tour', format: (t) => t.name },
    { header: 'Địa Điểm', format: (t) => t.loc || '' },
    { header: 'Ngày Khởi Hành', format: (t) => t.date || '' },
    { header: 'Số Lượng Khách', format: (t) => `${t.pax}/${t.max}` },
    ...(!isOps ? [
      { header: 'Doanh Thu Đã Thu (VNĐ)', format: (t: any) => Number(t.revenue ?? t.paid_revenue ?? 0).toLocaleString('vi-VN') },
      { header: 'Tổng Giá Trị Đơn (VNĐ)', format: (t: any) => Number(t.expected_revenue ?? t.revenue ?? 0).toLocaleString('vi-VN') },
      { header: 'Còn Phải Thu (VNĐ)', format: (t: any) => Number(t.remaining_revenue ?? 0).toLocaleString('vi-VN') },
      { header: 'Tổng Chi Phí (VNĐ)', format: (t: any) => Number(t.cost || 0).toLocaleString('vi-VN') },
      { header: 'Lợi Nhuận Ròng (VNĐ)', format: (t: any) => (t.profit !== undefined ? Number(t.profit) : (Number(t.revenue ?? 0) - Number(t.cost || 0))).toLocaleString('vi-VN') },
    ] : []),
    { header: 'HDV Phụ Trách', format: (t) => t.guide || (Array.isArray(t.hdvs) ? t.hdvs.join(', ') : '') },
    { header: 'Trạng Thái', format: (t) => t.status === 'done' || t.status === 'completed' || t.is_done ? 'Đã hoàn thành' : 'Sắp tới' },
  ];
  exportToCSV(filename, data, columns, title);
}

/**
 * Export Completed Tours Report (Full 8 Cost Breakdown & Chronological Order)
 */
export function exportCompletedToursReport(data: any[], customFilename?: string, options?: ExcelExportOptions) {
  const isOps = Boolean(options?.isOperations);
  const filename = customFilename || 'TourOS_Tong_Ket_Tour_Hoan_Thanh';
  const title = options?.title || '';
  const columns: ExportColumn<any>[] = [
    { header: 'Mã Tour', format: (t) => `#${t.id}${t.schedule_id ? `-${t.schedule_id}` : ''}` },
    { header: 'Tên Tuyến Tour', format: (t) => t.name },
    { header: 'Địa Điểm', format: (t) => t.loc || t.location || '' },
    { header: 'Ngày Khởi Hành', format: (t) => t.date || t.start_date || '' },
    { header: 'Ngày Kết Thúc', format: (t) => t.endDate || t.end_date || '' },
    { header: 'HDV Phụ Trách', format: (t) => t.guide || (Array.isArray(t.hdvs) ? t.hdvs.join(', ') : 'Chưa phân công') },
    { header: 'Số Lượng Khách', format: (t) => `${t.pax || 0}/${t.max || 20}` },
    { header: 'Doanh Thu Đã Thu (VNĐ)', format: (t) => Number(t.revenue ?? t.paid_revenue ?? 0).toLocaleString('vi-VN') },
    { header: 'Tổng Giá Trị Đơn (VNĐ)', format: (t) => Number(t.expected_revenue ?? t.revenue ?? 0).toLocaleString('vi-VN') },
    { header: 'Còn Phải Thu (VNĐ)', format: (t) => Number(t.remaining_revenue ?? 0).toLocaleString('vi-VN') },
    { header: 'Chi Phí Ăn Uống (VNĐ)', format: (t) => Number(t.cost_food || 0).toLocaleString('vi-VN') },
    { header: 'Chi Phí Vật Dụng (VNĐ)', format: (t) => Number(t.cost_equipment || 0).toLocaleString('vi-VN') },
    { header: 'Chi Phí Huy Chương (VNĐ)', format: (t) => Number(t.cost_medal || 0).toLocaleString('vi-VN') },
    { header: 'Chi Phí Bảo Hiểm (VNĐ)', format: (t) => Number(t.cost_insurance || 0).toLocaleString('vi-VN') },
    { header: 'Chi Phí Đi Lại (VNĐ)', format: (t) => Number(t.cost_transport || 0).toLocaleString('vi-VN') },
    { header: 'Thù Lao HDV (VNĐ)', format: (t) => Number(t.cost_guide || 0).toLocaleString('vi-VN') },
    { header: 'Hoa Hồng Sale (VNĐ)', format: (t) => Number(t.cost_sale || 0).toLocaleString('vi-VN') },
    { header: 'Tổng Chi Phí (VNĐ)', format: (t) => Number(t.cost || 0).toLocaleString('vi-VN') },
    ...(!isOps ? [{
      header: 'Lợi Nhuận Ròng (VNĐ)',
      format: (t: any) => Number(t.profit || 0).toLocaleString('vi-VN')
    }] : []),
    { header: 'Trạng Thái', format: (t) => t.is_done || t.status === 'done' || t.status === 'completed' ? 'Đã hoàn thành' : 'Sắp tới' },
  ];
  exportToCSV(filename, data, columns, title);
}

export interface CustomerExportOptions {
  isAdminOrOps?: boolean;
  slotContext?: SlotPriceContext;
}

/**
 * Format medal engraving names for Excel export:
 * - Returns ONLY names joined by "; " (e.g. "Thầy Hùng đẹp trai; Mía; NLPN 2026; CRISsspyPotato")
 * - Removes any "Có" / "Không" prefixes and parentheses
 * - Returns empty string ("") if no medal, medal is "Không", or all engraving names are empty
 * - Trims each name, filters out empty parts, preserves order, no trailing semicolon
 * - Applies Excel injection protection (prefix with ' if starts with =, +, -, @)
 */
export function formatMedalEngraving(c: any): string {
  if (!c) return '';
  // Check has_medal flag if present
  if (c.has_medal === false || c.has_medal === 0 || c.has_medal === '0' || c.has_medal === 'false') {
    return '';
  }

  const raw = c.medal_engraving ?? c.medal_names ?? '';
  let names: string[] = [];

  if (Array.isArray(raw)) {
    names = raw.map((item) => String(item ?? '').trim());
  } else if (typeof raw === 'string') {
    let text = raw.trim();
    if (!text) return '';

    // If string is JSON array, e.g. ["Name1", "Name2"]
    if (text.startsWith('[') && text.endsWith(']')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          names = parsed.map((item) => String(item ?? '').trim());
        }
      } catch {
        // Fall back to splitting
      }
    }

    if (names.length === 0) {
      // If legacy formatted as "Có (Name1; Name2)" or similar, strip "Có (" and ")"
      const matchParens = text.match(/^(?:có\s*)?\((.*)\)$/i);
      if (matchParens) {
        text = matchParens[1].trim();
      } else if (/^có\s*:\s*/i.test(text)) {
        text = text.replace(/^có\s*:\s*/i, '').trim();
      }

      // Split by semicolon or newline
      names = text.split(/;|\n|\r\n/);
    }
  } else {
    return '';
  }

  // Clean names: trim, remove empty, remove literal "không" / "khong" / "có"
  const cleanNames = names
    .map((name) => String(name).trim())
    .filter((name) => {
      if (!name) return false;
      const lower = name.toLowerCase();
      return lower !== 'không' && lower !== 'khong' && lower !== 'no' && lower !== 'none';
    });

  if (cleanNames.length === 0) {
    return '';
  }

  const joined = cleanNames.join('; ');
  return sanitizeExcelText(joined);
}

/**
 * Export Customer Booking List
 */
export function exportCustomerList(
  customers: any[],
  tourName?: string,
  optionsOrUnitPrice?: CustomerExportOptions | number
) {
  const options: CustomerExportOptions =
    typeof optionsOrUnitPrice === 'object' && optionsOrUnitPrice !== null
      ? optionsOrUnitPrice
      : {};
  const isAdminOrOps = Boolean(options.isAdminOrOps);

  const filename = tourName
    ? `TourOS_Danh_Sach_Khach_${tourName.replace(/\s+/g, '_')}`
    : 'TourOS_Danh_Sach_Khach_Hang';

  const columns: ExportColumn<any>[] = [
    { header: 'STT', format: (_, idx) => (idx !== undefined ? idx + 1 : 1) },
    { header: 'Mã Khách', format: (c) => `#${c.cid || c.id}` },
    { header: 'Họ và Tên Khách Hàng', format: (c) => c.name || c.full_name },
    { header: 'Số CCCD / Passport (12 số)', format: (c) => c.citizen_id || '' },
    { header: 'Ngày Sinh', format: (c) => c.dob || '' },
    { header: 'Số Điện Thoại', format: (c) => c.phone || '' },
    { header: 'Email', format: (c) => c.email || '' },
    { header: 'Phương Tiện Di Chuyển', format: (c) => c.transport || 'Combo (Có xe đưa đón)' },
    { header: 'Khắc Tên Huy Chương (Medal)', format: (c) => formatMedalEngraving(c) },
    { header: 'Số Chỗ Đặt', format: (c) => c.seats || 1 },
    ...(isAdminOrOps
      ? [
          {
            header: 'Sale Chốt',
            format: (c: any) => c.creator_name || '—',
          },
        ]
      : []),
    {
      header: 'Trạng Thái',
      format: (c: any) => {
        const st = String(c.status || c.booking_status || '').toLowerCase();
        if (st === 'forfeited' || c.pay === 'Bỏ cọc') return 'Bỏ cọc';
        if (st === 'cancelled' || c.pay === 'Đã hủy') return 'Đã hủy';
        return 'Bình thường';
      },
    },
    {
      header: 'Còn Phải Thu (VNĐ)',
      format: (c: any) => calculateBookingPayment(c, options.slotContext).excelValue,
    },
    {
      header: 'Bill Chuyển Khoản Cọc',
      format: (c: any) => {
        const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
        const formatSingleUrl = (val: any): string => {
          if (!val) return '';
          const raw = String(val).trim();
          if (!raw) return '';
          let fullUrl = raw;
          if (raw.startsWith('http://') || raw.startsWith('https://')) {
            fullUrl = raw;
          } else if (raw.startsWith('/')) {
            fullUrl = origin ? `${origin}${raw}` : raw;
          } else if (raw.startsWith('uploads/')) {
            fullUrl = origin ? `${origin}/${raw}` : `/${raw}`;
          }
          return sanitizeExcelText(fullUrl);
        };

        // Multiple bills array of objects
        if (Array.isArray(c.bills) && c.bills.length > 0) {
          const urls = c.bills
            .map((b: any) => formatSingleUrl(typeof b === 'string' ? b : b?.file_path))
            .filter(Boolean);
          if (urls.length > 0) return urls.join('; ');
        }

        // Multiple bills array of strings
        if (Array.isArray(c.deposit_bills) && c.deposit_bills.length > 0) {
          const urls = c.deposit_bills
            .map((b: any) => formatSingleUrl(b))
            .filter(Boolean);
          if (urls.length > 0) return urls.join('; ');
        }

        // Legacy single bill fallback
        const bill = c.deposit_bill || c.deposit_proof_url;
        return formatSingleUrl(bill);
      },
    },
    {
      header: 'Ghi Chú',
      format: (c: any) => sanitizeExcelText(c.note),
    },
  ];

  exportToCSV(filename, customers, columns);
}


/**
 * Export Payroll / Salary Report
 */
export function exportSalaryReport(salaries: any[]) {
  exportToCSV('TourOS_Bang_Luong_Nhan_Su', salaries, [
    { header: 'Mã Nhân Viên', format: (s) => `#${s.user_id || s.id}` },
    { header: 'Họ và Tên', format: (s) => s.name || s.full_name },
    { header: 'Phòng Ban', format: (s) => s.dept || s.department || '' },
    { header: 'Cấp Bậc (Level)', format: (s) => s.level || '' },
    { header: 'Lương Cứng (VNĐ)', format: (s) => Number(s.base !== undefined ? s.base : (s.base_salary !== undefined ? s.base_salary : s.salary || 0)).toLocaleString('vi-VN') },
    { header: 'Hoa Hồng & Phụ Cấp (VNĐ)', format: (s) => Number(s.comm !== undefined ? s.comm : (s.bonus !== undefined ? s.bonus : s.commission || 0)).toLocaleString('vi-VN') },
    { header: 'Định Mức / Tỷ Lệ', format: (s) => s.commission_rate || '' },
    { header: 'Thực Lĩnh (VNĐ)', format: (s) => Number(s.net !== undefined ? s.net : (s.net_salary !== undefined ? s.net_salary : ((s.base || s.salary || 0) + (s.comm || s.bonus || 0)))).toLocaleString('vi-VN') },
    { header: 'Doanh thu bán (VNĐ)', format: (s) => s.is_sale_dept === false || s.expected_revenue === null || s.expected_revenue === undefined ? '—' : Number(s.expected_revenue || 0).toLocaleString('vi-VN') },
    { header: 'Đã thu (VNĐ)', format: (s) => s.is_sale_dept === false || s.paid_revenue === null || s.paid_revenue === undefined ? '—' : Number(s.paid_revenue || 0).toLocaleString('vi-VN') },
    { header: 'Nợ kỳ trước (VNĐ)', format: (s) => s.is_sale_dept === false || s.debt_previous === null || s.debt_previous === undefined ? '—' : Number(s.debt_previous || 0).toLocaleString('vi-VN') },
    { header: 'Phát sinh (VNĐ)', format: (s) => s.is_sale_dept === false || s.debt_in_period === null || s.debt_in_period === undefined ? '—' : Number(s.debt_in_period || 0).toLocaleString('vi-VN') },
    { header: 'Dư nợ cuối kỳ (VNĐ)', format: (s) => s.is_sale_dept === false || s.debt_total === null || s.debt_total === undefined ? '—' : Number(s.debt_total || 0).toLocaleString('vi-VN') },
    { header: 'Trạng Thái', format: (s) => s.is_inactive_summary ? 'Đã nghỉ' : (s.status === 'paid' ? 'Đã chi trả' : ((s.status === 'approved' || s.isApproved) ? 'Đã duyệt' : 'Chờ duyệt')) },
  ]);
}

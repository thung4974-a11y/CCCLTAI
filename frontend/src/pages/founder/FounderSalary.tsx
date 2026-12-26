import React, { useState, useEffect } from 'react';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useEmployees, Employee } from '../../context/EmployeeContext';
import { exportSalaryReport } from '../../utils/excelExport';
import { Download } from 'lucide-react';
import { payrollApi } from '../../lib/api';
import { useSearchParams } from 'react-router-dom';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo, formatMonthYearDisplay } from '../../utils/scheduleFilter.util';

export default function FounderSalary() {
  const { toast, confirm } = useToast();
  const { user } = useAuth();
  const isFounder = user?.role === 'founder' || (user?.role as string) === 'admin';
  const { employees } = useEmployees();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, false));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const vnInfo = getVietnamDateInfo();
  const isFutureMonth = currentYm > vnInfo.currentYm;
  const monthDisplay = formatMonthYearDisplay(currentYm);

  const [payrollList, setPayrollList] = useState<any[]>([]);
  const [filterDept, setFilterDept] = useState('');
  const [selectedSlip, setSelectedSlip] = useState<any | null>(null);
  const [receivablesStaff, setReceivablesStaff] = useState<any | null>(null);
  const [receivableOrders, setReceivableOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [ordersPage, setOrdersPage] = useState(1);
  const ORDERS_PER_PAGE = 10;

  const updateMonth = (newYm: string) => {
    if (newYm === 'tat-ca') return;
    setCurrentYm(newYm);
    saveFinanceMonthSession(newYm);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('thang', newYm);
      return next;
    }, { replace: true });
  };

  const handleResetToday = () => {
    setSelectedDate(null);
    updateMonth(vnInfo.currentYm);
  };

  const fetchPayroll = async (period = currentYm) => {
    try {
      const res = await payrollApi.list(period);
      const records = res.data?.data;
      if (Array.isArray(records)) {
        setPayrollList(records);
      }
    } catch (e) {
      console.warn('API payroll fallback:', e);
    }
  };

  const handleOpenReceivableOrders = async (staff: any) => {
    if (!isFounder) return;
    setReceivablesStaff(staff);
    setReceivableOrders([]);
    setOrdersPage(1);
    try {
      setLoadingOrders(true);
      const targetId = staff.is_inactive_summary ? 'inactive-sale-summary' : (staff.user_id || staff.id);
      const res = await payrollApi.getReceivableOrders(targetId, currentYm);
      const orders = res.data?.data?.orders;
      if (Array.isArray(orders)) {
        setReceivableOrders(orders);
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Không thể tải danh sách đơn công nợ.');
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    fetchPayroll(currentYm);
  }, [currentYm]);

  const handleApprove = async (staff: any) => {
    if (isFutureMonth) {
      toast.error(`Không thể phê duyệt bảng lương cho kỳ tương lai (${monthDisplay}).`);
      return;
    }
    confirm({
      title: `Phê duyệt phiếu lương ${monthDisplay}`,
      message: `Bạn có chắc chắn muốn duyệt phiếu lương ${monthDisplay} cho nhân sự ${staff.name}?`,
      confirmText: 'Xác nhận duyệt',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await payrollApi.approveRecord(staff.user_id || staff.id, currentYm);
          toast.success(`Đã phê duyệt phiếu lương ${monthDisplay} cho ${staff.name}!`);
          await fetchPayroll(currentYm);
        } catch (e: any) {
          console.warn("Backend payroll approve record note:", e);
          toast.error(e.response?.data?.message || 'Có lỗi khi phê duyệt phiếu lương.');
        }
      },
    });
  };

  const handleApproveAll = () => {
    if (isFutureMonth) {
      toast.error(`Không thể phê duyệt bảng lương cho kỳ tương lai (${monthDisplay}).`);
      return;
    }
    confirm({
      title: `Phê duyệt toàn bộ bảng lương ${monthDisplay}`,
      message: `Bạn có chắc chắn muốn phê duyệt tất cả bảng lương ${monthDisplay} cho toàn bộ nhân sự không?`,
      confirmText: 'Xác nhận duyệt tất cả',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await payrollApi.approveAll(currentYm);
          toast.success(`Đã phê duyệt thành công toàn bộ bảng lương ${monthDisplay}!`);
          await fetchPayroll(currentYm);
        } catch (e: any) {
          console.warn("Backend payroll approve all note:", e);
          toast.error(e.response?.data?.message || 'Có lỗi khi phê duyệt toàn bộ bảng lương.');
        }
      },
    });
  };

  // Lookup map for CCCD, phone, avatar
  const empMap = new Map(employees.map((e) => [e.id, e]));

  // Founder chỉ dùng để điều khiển hệ thống, không thuộc ban nào, không nhận lương nhân viên, không tính vào bảng lương
  const fallbackEmployees = employees.filter(
    (e) => e.id !== 1 && e.dept !== 'Điều Hành' && e.dept !== '—' && !e.level?.toLowerCase().includes('founder') && e.tier !== 'Cấp 3' && e.tier !== '—'
  );

  const staffItems = payrollList.length > 0
    ? payrollList
        .filter((p) => p.user_id !== 1 && p.dept !== 'Điều Hành' && p.dept !== '—' && !p.level?.toLowerCase().includes('founder'))
        .map((p) => {
          const empInfo = empMap.get(p.user_id) || empMap.get(p.id);
          const isApproved = p.status === 'approved' || p.status === 'paid';
          return {
            id: p.user_id || p.id,
            user_id: p.user_id || p.id,
            name: p.name || empInfo?.name || 'Nhân sự',
            role: p.role || empInfo?.role || '',
            level: p.level || empInfo?.level || '',
            dept: p.dept || empInfo?.dept || 'Sale',
            tier: empInfo?.tier || (p.role?.includes('lead') || p.level?.toLowerCase().includes('leader') || p.level?.toLowerCase().includes('sl') ? 'Cấp 2' : 'Cấp 1'),
            av: p.av || empInfo?.av || 'NV',
            base: Number(p.base !== undefined ? p.base : empInfo?.salary) || 0,
            comm: Number(p.comm !== undefined ? p.comm : (p.commission_personal || 0) + (p.commission_team || 0) + (p.tour_allowance || 0)) || 0,
            net: Number(p.net !== undefined ? p.net : (p.base || 0) + (p.comm || 0)) || 0,
            status: p.status || 'draft',
            isApproved,
            is_inactive_summary: Boolean(p.is_inactive_summary),
            is_sale_dept: p.is_sale_dept !== undefined ? Boolean(p.is_sale_dept) : String(p.dept || empInfo?.dept || '').includes('Sale'),
            expected_revenue: p.expected_revenue ?? 0,
            paid_revenue: p.paid_revenue ?? 0,
            debt_previous: p.debt_previous ?? 0,
            debt_in_period: p.debt_in_period ?? 0,
            debt_total: p.debt_total ?? 0,
            commission_rate: p.commission_rate || empInfo?.commission_rate || '—',
            hasInvalidRank: empInfo?.hasInvalidRank || false,
            cccd: empInfo?.cccd || 'Chưa cập nhật',
            email: empInfo?.email || '',
            phone: empInfo?.phone || '',
          };
        })
    : fallbackEmployees.map((e) => ({
        id: e.id,
        user_id: e.id,
        name: e.name,
        role: e.role || '',
        level: e.level,
        dept: e.dept,
        tier: e.tier,
        av: e.av,
        base: e.salary,
        comm: e.bonus,
        net: e.salary + e.bonus,
        status: 'draft',
        isApproved: false,
        is_inactive_summary: false,
        is_sale_dept: String(e.dept || '').includes('Sale'),
        expected_revenue: 0,
        paid_revenue: 0,
        debt_previous: 0,
        debt_in_period: 0,
        debt_total: 0,
        commission_rate: e.commission_rate,
        hasInvalidRank: e.hasInvalidRank,
        cccd: e.cccd,
        email: e.email,
        phone: e.phone,
      }));

  const filteredEmployees = staffItems.filter(
    (s) => !filterDept || s.dept === filterDept || s.dept?.includes(filterDept)
  );

  const pendingCount = staffItems.filter((s) => !s.isApproved && !s.is_inactive_summary).length;
  const totalBase = staffItems.reduce((sum, s) => sum + s.base, 0);
  const totalBonus = staffItems.reduce((sum, s) => sum + s.comm, 0);
  const totalSaleExpected = filteredEmployees.reduce(
    (sum, s) => sum + (s.is_sale_dept ? (Number(s.expected_revenue) || 0) : 0),
    0
  );
  const totalSaleDebt = filteredEmployees.reduce(
    (sum, s) => sum + (s.is_sale_dept ? (Number(s.debt_total) || 0) : 0),
    0
  );

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between mb-[22px] gap-[8px]">
        <div>
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            Bảng Lương & Chi Trả Thu Nhập
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => exportSalaryReport(filteredEmployees)}
            icon={<Download className="w-4 h-4" />}
          >
            Xuất Excel ({filteredEmployees.length})
          </Button>
          <Button
            variant="primary"
            onClick={handleApproveAll}
            disabled={isFutureMonth}
            title={isFutureMonth ? 'Không thể duyệt bảng lương cho kỳ tương lai' : undefined}
          >
            Duyệt tất cả ({pendingCount} chưa duyệt)
          </Button>
        </div>
      </div>

      <ScheduleMonthNavigator
        currentYm={currentYm}
        onChangeMonth={updateMonth}
        selectedDate={selectedDate}
        onSelectDate={(d) => setSelectedDate(d)}
        onResetToday={handleResetToday}
        showAllButton={false}
      />

      {/* METRIC CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-[10px]">
        <MetricCard
          label="Tổng quỹ lương cứng"
          value={formatVNĐ(totalBase)}
          variant="green"
        />
        <MetricCard
          label="Tổng hoa hồng / Phụ cấp"
          value={formatVNĐ(totalBonus)}
          variant="amber"
        />
        <MetricCard
          label="Doanh thu Sale trong tháng"
          value={formatVNĐ(totalSaleExpected)}
          variant="green"
        />
        <MetricCard
          label="Tổng dư nợ khách (cuối kỳ)"
          value={formatVNĐ(totalSaleDebt)}
          valueClassName="text-[#DC2626]"
          variant="red"
        />
        <MetricCard
          label="Chờ Founder phê duyệt"
          value={`${pendingCount} nhân sự`}
          variant={pendingCount > 0 ? 'red' : 'green'}
        />
      </div>

      <Card
        title="Danh sách lương và thu nhập nhân sự"
        action={
          <div className="flex gap-[4px]">
            {['', 'Sale', 'HDV', 'Media', 'Vận hành'].map((d) => (
              <button
                key={d}
                onClick={() => setFilterDept(d)}
                className={`px-[8px] py-[3px] text-[11.5px] rounded ${
                  filterDept === d
                    ? 'bg-[#166a45] text-white'
                    : 'bg-[#f5f4f0] text-[#52524e] hover:bg-[#e4e3de]'
                }`}
              >
                {d === '' ? 'Tất cả ban' : `Ban ${d}`}
              </button>
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de] bg-[#fafaf8]">
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">NHÂN SỰ</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">BAN / BẬC</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">LƯƠNG CỨNG</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">HOA HỒNG / PHỤ CẤP</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">TỔNG THU NHẬP</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">DOANH THU BÁN</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">DƯ NỢ KHÁCH</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-center">TRẠNG THÁI</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">THAO TÁC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {filteredEmployees.map((s) => {
                const total = s.net;
                const isApproved = s.isApproved;
                const isInactiveSummary = Boolean(s.is_inactive_summary);
                return (
                  <tr key={s.id} className="hover:bg-[#f5f4f0]/50 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-[8px]">
                        <div className={`w-[30px] h-[30px] rounded-full text-white text-[11px] font-bold flex items-center justify-center ${isInactiveSummary ? 'bg-[#8f8f8a]' : 'bg-[#166a45]'}`}>
                          {s.av}
                        </div>
                        <div>
                          <div className="font-semibold text-[#18181a]">{s.name}</div>
                          {!isInactiveSummary && (
                            <div className="text-[11px] text-[#8f8f8a]">
                              <PIIMaskedField customerId={s.id} maskedValue={s.cccd} />
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[#18181a]">{s.level}</div>
                      <div className="text-[11px] text-[#8f8f8a]">
                        Ban {s.dept}{isInactiveSummary ? '' : ` · ${s.tier}`}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-medium text-[#18181a] tabular-nums">
                      {isInactiveSummary ? '—' : s.base.toLocaleString('vi-VN')}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {isInactiveSummary ? (
                        <span className="text-[#8f8f8a]">—</span>
                      ) : (
                        <>
                          <span className="font-medium text-[#166a45]">
                            +{s.comm.toLocaleString('vi-VN')}
                          </span>
                          <div className={`text-[10.5px] ${s.hasInvalidRank ? 'text-amber-700 font-semibold' : 'text-[#8f8f8a]'}`}>
                            {s.commission_rate}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-[#18181a] tabular-nums">
                      {isInactiveSummary ? '—' : total.toLocaleString('vi-VN')}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {!s.is_sale_dept ? (
                        <span className="text-[#8f8f8a]">—</span>
                      ) : (
                        <div>
                          <div className="font-semibold text-[#18181a]">
                            {Number(s.expected_revenue || 0).toLocaleString('vi-VN')}
                          </div>
                          <div className="text-[10.5px] text-[#66736A]">
                            Đã thu {Number(s.paid_revenue || 0).toLocaleString('vi-VN')}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {!s.is_sale_dept ? (
                        <span className="text-[#8f8f8a]">—</span>
                      ) : (
                        <div>
                          <div className="flex items-center justify-end gap-1.5">
                            <span className="font-bold text-[#DC2626]">
                              {Number(s.debt_total || 0).toLocaleString('vi-VN')}
                            </span>
                            {isFounder && Number(s.debt_total || 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenReceivableOrders(s)}
                                className="text-[11px] font-semibold text-[#166a45] hover:underline cursor-pointer"
                              >
                                Xem đơn
                              </button>
                            )}
                          </div>
                          <div className="text-[10.5px] text-[#8f8f8a]">
                            Nợ kỳ trước {Number(s.debt_previous || 0).toLocaleString('vi-VN')} · Phát sinh {Number(s.debt_in_period || 0).toLocaleString('vi-VN')}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      {isInactiveSummary ? (
                        <Badge variant="gray">Đã nghỉ</Badge>
                      ) : (
                        <Badge variant={isApproved ? 'green' : 'amber'}>
                          {isApproved ? 'Đã duyệt' : 'Chờ duyệt'}
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {isInactiveSummary ? (
                        <span className="text-[#8f8f8a]">—</span>
                      ) : (
                        <div className="flex justify-end gap-[6px]">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setSelectedSlip(s)}
                          >
                            Phiếu lương
                          </Button>
                          {!isApproved && (
                            <Button
                              size="xs"
                              variant="primary"
                              onClick={() => handleApprove(s)}
                              disabled={isFutureMonth}
                              title={isFutureMonth ? 'Không thể duyệt bảng lương cho kỳ tương lai' : undefined}
                            >
                              Duyệt
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* PAYSLIP MODAL */}
      {selectedSlip && (
        <Modal
          isOpen={!!selectedSlip}
          onClose={() => setSelectedSlip(null)}
          title={`Phiếu Lương ${selectedSlip.name}`}
          maxWidth="max-w-[500px]"
        >
          <div className="space-y-[12px]">
            <div className="p-[12px] bg-[#f5f4f0] rounded-[8px] space-y-[4px]">
              <div className="flex justify-between">
                <span className="text-[12px] text-[#8f8f8a]">Nhân viên:</span>
                <span className="font-semibold text-[#18181a]">{selectedSlip.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[12px] text-[#8f8f8a]">Vị trí & Cấp bậc:</span>
                <span className="font-medium text-[#18181a]">
                  {selectedSlip.level} ({selectedSlip.tier})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[12px] text-[#8f8f8a]">Phòng ban:</span>
                <span className="text-[#18181a]">Ban {selectedSlip.dept}</span>
              </div>
            </div>

            <div className="border border-[#e4e3de] rounded-[8px] p-[12px] space-y-[8px] text-[13px]">
              <div className="flex justify-between">
                <span>Lương cứng cố định:</span>
                <span className="font-semibold text-[#18181a]">
                  {selectedSlip.base.toLocaleString('vi-VN')}
                </span>
              </div>
              <div className="flex justify-between text-[#166a45]">
                <span>Hoa hồng & Phụ cấp ({selectedSlip.commission_rate}):</span>
                <span className="font-semibold">+{selectedSlip.comm.toLocaleString('vi-VN')}</span>
              </div>
              <div className="pt-[8px] border-t border-[#e4e3de] flex justify-between font-bold text-[14px]">
                <span>Tổng thực nhận:</span>
                <span className="text-[#166a45]">
                  {selectedSlip.net.toLocaleString('vi-VN')}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-[8px] pt-[6px]">
              {!selectedSlip.isApproved && (
                <Button
                  variant="primary"
                  onClick={() => {
                    handleApprove(selectedSlip.id);
                    setSelectedSlip(null);
                  }}
                >
                  Duyệt phiếu lương này
                </Button>
              )}
              <Button onClick={() => setSelectedSlip(null)}>Đóng</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* RECEIVABLE ORDERS MODAL (FOUNDER ONLY - NO PII) */}
      {isFounder && receivablesStaff && (
        <Modal
          isOpen={!!receivablesStaff}
          onClose={() => setReceivablesStaff(null)}
          title={`Đơn còn thiếu — ${receivablesStaff.name} (${monthDisplay})`}
          maxWidth="max-w-4xl"
        >
          <div className="space-y-3">
            {loadingOrders ? (
              <div className="py-10 text-center text-xs text-[#66736A]">Đang tải danh sách đơn...</div>
            ) : receivableOrders.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#66736A]">Không có đơn nào còn dư nợ.</div>
            ) : (
              <>
                <div className="overflow-x-auto border border-[#e4e3de] rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#fafaf8] border-b border-[#e4e3de] text-[#66736A]">
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Mã booking</th>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Tên khách</th>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Tuyến tour · Khởi hành</th>
                        <th className="py-2.5 px-3 font-semibold text-center whitespace-nowrap">Số chỗ</th>
                        <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Giá bán</th>
                        <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Đã thu</th>
                        <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Còn thiếu</th>
                        <th className="py-2.5 px-3 font-semibold text-center whitespace-nowrap">Kỳ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e4e3de] bg-white">
                      {receivableOrders
                        .slice((ordersPage - 1) * ORDERS_PER_PAGE, ordersPage * ORDERS_PER_PAGE)
                        .map((o) => {
                          const fmtDate = o.start_date
                            ? `${o.start_date.slice(8, 10)}/${o.start_date.slice(5, 7)}/${o.start_date.slice(0, 4)}`
                            : '';
                          return (
                            <tr key={o.booking_id} className="hover:bg-[#f5f4f0]/50">
                              <td className="py-2.5 px-3 font-mono font-medium text-[#18181a] whitespace-nowrap">
                                #{o.booking_id}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-[#18181a] whitespace-nowrap">
                                {o.customer_name}
                              </td>
                              <td className="py-2.5 px-3 text-[#52524e]">
                                <div className="font-medium text-[#18181a]">{o.tour_name}</div>
                                <div className="text-[11px] text-[#8f8f8a]">{fmtDate}</div>
                              </td>
                              <td className="py-2.5 px-3 text-center tabular-nums">{o.seats}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {formatVNĐ(o.sale_price)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-[#166a45]">
                                {formatVNĐ(o.paid_amount)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#DC2626]">
                                {formatVNĐ(o.remaining)}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <Badge variant={o.period_label === 'Kỳ trước' ? 'red' : 'amber'} size="xs">
                                  {o.period_label}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                {receivableOrders.length > ORDERS_PER_PAGE && (
                  <div className="flex items-center justify-between text-xs text-[#66736A] pt-1">
                    <span>
                      Trang {ordersPage}/{Math.ceil(receivableOrders.length / ORDERS_PER_PAGE)} ({receivableOrders.length} đơn)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={ordersPage === 1}
                        onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                      >
                        Trước
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={ordersPage >= Math.ceil(receivableOrders.length / ORDERS_PER_PAGE)}
                        onClick={() => setOrdersPage((p) => p + 1)}
                      >
                        Sau
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={() => setReceivablesStaff(null)}>Đóng</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

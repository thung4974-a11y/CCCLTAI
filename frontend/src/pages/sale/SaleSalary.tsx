import { formatVNĐ } from '../../utils/format';
import React, { useEffect, useState } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { useEmployees } from '../../context/EmployeeContext';
import { payrollApi } from '../../lib/api';
import { useSearchParams } from 'react-router-dom';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { DollarSign, Award, Calendar, CheckCircle2, ShieldCheck, FileSpreadsheet } from 'lucide-react';
import { exportSalaryReport } from '../../utils/excelExport';
import { getCommissionPolicy } from '../../constants/policy';

export default function SaleSalary() {
  const { user } = useAuth();
  const { employees, fetchEmployees } = useEmployees();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, false));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const vnInfo = getVietnamDateInfo();

  const [currentSalary, setCurrentSalary] = useState<any>(null);
  const [salaryHistory, setSalaryHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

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

  useEffect(() => {
    fetchEmployees();
    fetchSalaryData(currentYm);
  }, [currentYm]);

  const fetchSalaryData = async (period = currentYm) => {
    setLoading(true);
    try {
      const res = await payrollApi.mySalaries(period);
      if (res.data?.success && res.data?.data) {
        setCurrentSalary(res.data.data.currentMonth || null);
        setSalaryHistory(res.data.data.history || []);
      }
    } catch (e) {
      console.warn('Sale mySalaries error:', e);
    } finally {
      setLoading(false);
    }
  };

  const foundEmp = employees.find((e) => e.email === user?.email || e.id === user?.id);
  const empLevel = user?.level || foundEmp?.level || 'Sale 1';
  const salePolicy = getCommissionPolicy(empLevel);

  const currentEmp = foundEmp || {
    id: user?.id || 0,
    name: user?.full_name || 'Chuyên viên Sale',
    av: user?.avatar_initials || (user?.full_name ? user.full_name.trim().split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase() : 'SE'),
    cccd: user?.citizen_id_masked || 'Chưa cập nhật',
    dept: 'Sale' as const,
    department: user?.department || 'Ban Kinh Doanh',
    tier: 'Cấp 1' as const,
    level: empLevel,
    joined: user?.joined_date || 'Chưa cập nhật',
    status: 'active' as const,
    salary: ((user as any)?.custom_base_salary !== null && (user as any)?.custom_base_salary !== undefined) ? Number((user as any)?.custom_base_salary) : 0,
    commission_rate: salePolicy ? salePolicy.commissionLabel : '⚠️ Cấp bậc chưa hợp lệ',
    bonus: 0,
    kpi: 100,
    deals: 0,
    tours: 0,
    email: user?.email || 'Chưa cập nhật',
    phone: user?.phone || 'Chưa cập nhật',
    team: user?.department || 'Ban Sale',
    team_id: user?.team_id || null,
    team_name: user?.department || 'Ban Sale',
  };

  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYear = now.getFullYear();

  const isSale4or5 = salePolicy?.code === 's4' || salePolicy?.code === 's5';
  const baseSalary = currentSalary?.base_salary !== undefined ? currentSalary.base_salary : currentEmp.salary;
  const myCommission = currentSalary?.commission_personal !== undefined ? currentSalary.commission_personal : 0;
  const teamCommission = currentSalary?.commission_team !== undefined ? currentSalary.commission_team : 0;
  const teamRevenueTotal = currentSalary?.team_revenue_total !== undefined ? currentSalary.team_revenue_total : 0;
  const teamRevenueEligible = currentSalary?.team_revenue_eligible !== undefined ? currentSalary.team_revenue_eligible : 0;
  const teamNote = currentSalary?.team_note || (!currentSalary?.has_team ? 'Chưa có đội riêng' : '');
  const conflictWarning = currentSalary?.conflict_warning || null;
  const personalRevenue = currentSalary?.revenue || 0;
  const performanceBonus = currentSalary?.bonus || currentEmp.bonus || 0;
  const totalIncome = currentSalary?.net_salary !== undefined ? currentSalary.net_salary : (baseSalary + myCommission + teamCommission + performanceBonus);
  const curMonthStr = currentSalary?.month || `Tháng ${curMonth}/${curYear}`;

  const displayCCCD = currentEmp.cccd && currentEmp.cccd !== 'Chưa cập nhật'
    ? currentEmp.cccd
    : 'Chưa cập nhật';

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
              Bảng Lương & Hoa Hồng {currentEmp.name}
            </h1>
            <Badge variant="green" size="md">{currentEmp.level}</Badge>
          </div>
          <p className="text-xs sm:text-sm text-[#66736A] mt-0.5">
            Thu nhập cá nhân · Lương cứng {formatVNĐ(baseSalary)} + Hoa hồng {currentEmp.commission_rate}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="info" size="md">
            {currentEmp.department || 'Ban Kinh Doanh'} · {currentEmp.tier}
          </Badge>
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

      {/* CONFLICT WARNING FOR SALE 4/5 */}
      {conflictWarning && (
        <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-800 flex items-start gap-2">
          <span className="font-bold text-amber-600">⚠️</span>
          <span>{conflictWarning}</span>
        </div>
      )}

      {/* READONLY NOTICE */}
      <div className="flex items-center gap-2.5 p-3 bg-[#E0F2FE] border border-[#3B82F6]/30 rounded-lg text-xs text-[#0369A1]">
        <ShieldCheck className="w-4 h-4 shrink-0 text-[#0284C7]" />
        <span>Chế độ chỉ xem · Bảng lương được duyệt và quyết toán định kỳ bởi Founder & Kế toán vào ngày 25 hàng tháng.</span>
      </div>

      {!salePolicy?.valid && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          ⚠️ Cảnh báo: Cấp bậc hiện tại của bạn [{empLevel}] chưa thuộc bảng chuẩn 10 bậc Ban Sale. Hoa hồng tạm tính là 0đ cho đến khi Founder chuẩn hóa cấp bậc.
        </div>
      )}

      {/* SALARY HERO GRADIENT CARD */}
      <div className="bg-gradient-to-br from-[#166534] via-[#15803D] to-[#14532D] text-white p-5 sm:p-6 rounded-xl shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-white/5 rounded-full blur-2xl pointer-events-none" />
        <div className="relative z-10">
          <div className="text-white/80 text-xs font-medium uppercase tracking-wider">
            Thu Nhập {curMonthStr} (Tạm tính)
          </div>
          <div className="text-3xl sm:text-4xl font-extrabold tracking-tight my-2 tabular-nums">
            {formatVNĐ(totalIncome)}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/90">
            <Badge variant="neutral" size="xs">Dự kiến chi trả: 25/{String(curMonth).padStart(2, '0')}/{curYear}</Badge>
            <span>·</span>
            <span>Chuyển khoản qua ngân hàng đã đăng ký (CCCD: {displayCCCD})</span>
          </div>
        </div>
      </div>

      {/* TWO COLUMNS: DETAILS & HISTORY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title={`Chi Tiết Thu Nhập ${curMonthStr}`}>
          <div className="divide-y divide-[#E2E8E3] text-xs">
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Lương cứng cố định ({currentEmp.level}):</span>
              <span className="font-bold text-[#17201A] tabular-nums">{formatVNĐ(baseSalary)}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">
                {personalRevenue > 0
                  ? `Hoa hồng tour cá nhân ${salePolicy ? `(${(salePolicy.personalRate * 100).toFixed(salePolicy.personalRate * 100 % 1 === 0 ? 0 : 1)}%)` : ''} (Doanh số: ${formatVNĐ(personalRevenue)}):`
                  : `Hoa hồng tour cá nhân ${salePolicy ? `(${(salePolicy.personalRate * 100).toFixed(salePolicy.personalRate * 100 % 1 === 0 ? 0 : 1)}%)` : ''}:`}
              </span>
              <span className="font-bold text-[#166534] tabular-nums">+{formatVNĐ(myCommission)}</span>
            </div>

            {/* TEAM COMMISSION FOR SALE 4 & SALE 5 */}
            {isSale4or5 && (
              <>
                <div className="flex justify-between py-3 bg-[#F9FAF9] px-2 rounded">
                  <span className="text-[#66736A]">Doanh thu cả đội (tổng cá nhân + thành viên):</span>
                  <span className="font-semibold text-[#17201A] tabular-nums">{formatVNĐ(teamRevenueTotal)}</span>
                </div>
                <div className="flex justify-between py-3">
                  <div>
                    <span className="text-[#66736A] block">
                      Hoa hồng quản lý đội nhóm {salePolicy ? `(${(salePolicy.teamRate * 100).toFixed(1)}%)` : ''}:
                    </span>
                    {teamNote && (
                      <span className="text-[11px] text-[#166534] italic block">
                        Công thức: {teamNote}
                      </span>
                    )}
                  </div>
                  <span className="font-bold text-[#166534] tabular-nums">
                    {teamCommission > 0 ? `+${formatVNĐ(teamCommission)}` : (teamNote ? `0 đ (${teamNote})` : '0 đ')}
                  </span>
                </div>
              </>
            )}

            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Thưởng hiệu suất & chuyên cần:</span>
              <span className="font-bold text-[#166534] tabular-nums">+{formatVNĐ(performanceBonus)}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Khấu trừ bảo hiểm / Tạm ứng:</span>
              <span className="font-medium text-[#DC2626] tabular-nums">0 đ</span>
            </div>
            <div className="flex justify-between py-3.5 bg-[#DCFCE7]/40 px-3 rounded-lg mt-2 font-bold text-sm">
              <span className="text-[#17201A]">Tổng thực lĩnh:</span>
              <span className="text-[#166534] tabular-nums">{formatVNĐ(totalIncome)}</span>
            </div>
          </div>
        </Card>

        <Card title="Lịch Sử Thu Nhập Các Tháng Trước">
          {loading ? (
            <div className="py-8 text-center text-xs text-[#66736A]">Đang tải dữ liệu lịch sử...</div>
          ) : salaryHistory.length === 0 ? (
            <div className="py-8 text-center text-[#66736A]">
              <p className="text-sm font-medium">Chưa có lịch sử thu nhập các tháng trước</p>
              <p className="text-xs text-[#8F9E93] mt-1">Dữ liệu ghi nhận: 0 đ</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8E3] text-xs">
              {salaryHistory.map((r, idx) => (
                <div key={idx} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-bold text-[#17201A]">{r.month}</div>
                    <div className="text-[11px] text-[#66736A] mt-0.5">
                      Lương: {formatVNĐ(r.base)} · Hoa hồng: {formatVNĐ(r.comm)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-[#166534] tabular-nums text-sm">
                      {formatVNĐ(r.total)}
                    </div>
                    <Badge variant={r.status === 'Đã chi trả' ? 'success' : 'warning'} size="xs" className="mt-1">
                      {r.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

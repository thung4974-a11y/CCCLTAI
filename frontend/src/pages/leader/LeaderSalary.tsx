import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { useEmployees } from '../../context/EmployeeContext';
import { payrollApi } from '../../lib/api';
import { useSearchParams } from 'react-router-dom';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { formatVNĐ } from '../../utils/format';
import { ShieldCheck, DollarSign, Award, Users } from 'lucide-react';

import { useToast } from '../../context/ToastContext';
import { getCommissionPolicy } from '../../constants/policy';

export default function LeaderSalary() {
  const { user } = useAuth();
  const { employees, fetchEmployees } = useEmployees();
  const isHDV = user?.role === 'lead_hdv';
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, false));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const vnInfo = getVietnamDateInfo();

  const [currentMonthSalary, setCurrentMonthSalary] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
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
    fetchMySalary(currentYm);
  }, [currentYm]);

  const fetchMySalary = async (period = currentYm) => {
    setLoading(true);
    try {
      const res = await payrollApi.mySalaries(period);
      if (res.data?.success && res.data?.data) {
        setCurrentMonthSalary(res.data.data.currentMonth || null);
        setHistory(res.data.data.history || []);
      }
    } catch (e) {
      console.warn('Fetch my salary error:', e);
    } finally {
      setLoading(false);
    }
  };

  const foundEmp = employees.find((e) =>
    isHDV
      ? (e.email === user?.email || e.id === user?.id || e.level.includes('HDV Leader'))
      : (e.email === user?.email || e.id === user?.id || e.level.includes('Sale Leader') || e.level.includes('Sale'))
  );

  const leaderLevel = user?.level || foundEmp?.level || (isHDV ? 'HDV Leader' : 'Sale Leader 1');
  const leaderPolicy = !isHDV ? getCommissionPolicy(leaderLevel) : null;

  const currentLeader = foundEmp || {
    id: user?.id || 0,
    name: user?.full_name || 'Trưởng ban',
    salary: ((user as any)?.custom_base_salary !== null && (user as any)?.custom_base_salary !== undefined) ? Number((user as any)?.custom_base_salary) : 0,
    commission_rate: isHDV ? '350k/tour + phụ cấp lead' : (leaderPolicy ? leaderPolicy.commissionLabel : '⚠️ Cấp bậc chưa hợp lệ'),
    bonus: 0,
    level: leaderLevel,
  };

  const baseSalary = currentMonthSalary?.base_salary !== undefined ? currentMonthSalary.base_salary : currentLeader.salary;
  const myCommission = currentMonthSalary?.commission_personal !== undefined
    ? currentMonthSalary.commission_personal
    : (isHDV ? (currentMonthSalary?.tour_allowance || 0) : 0);
  const teamCommission = currentMonthSalary?.commission_team !== undefined ? currentMonthSalary.commission_team : 0;
  const totalIncome = currentMonthSalary?.net_salary !== undefined
    ? currentMonthSalary.net_salary
    : (baseSalary + myCommission + teamCommission);

  const teamSalaries = employees.filter(
    (e) => e.dept === (isHDV ? 'HDV' : 'Sale') && e.tier === 'Cấp 1'
  );

  const now = new Date();
  const curMonthStr = currentMonthSalary?.month || `Tháng ${now.getMonth() + 1}/${now.getFullYear()}`;
  const paymentDate = currentMonthSalary?.payment_date
    ? `Dự kiến thanh toán vào ngày 25/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`
    : `Dự kiến thanh toán vào ngày 25/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

  return (
    <div className="space-y-[18px]">
      <div className="mb-[22px]">
        <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
          Bảng lương & Thu nhập {currentLeader.name}
        </h1>
        <p className="text-[12.5px] text-[#8f8f8a] mt-[2px]">
          Thu nhập cá nhân Trưởng ban và thông tin bảng lương đội nhóm trực thuộc
        </p>
      </div>

      <ScheduleMonthNavigator
        currentYm={currentYm}
        onChangeMonth={updateMonth}
        selectedDate={selectedDate}
        onSelectDate={(d) => setSelectedDate(d)}
        onResetToday={handleResetToday}
        showAllButton={false}
      />

      <div className="flex items-center gap-[6px] p-[8px_12px] bg-[#e8f0fb] rounded-[6px] text-[12px] text-[#1a5fa8]">
        <ShieldCheck className="w-4 h-4 shrink-0 text-[#1a5fa8]" />
        <span>Chế độ chỉ xem · Mọi thay đổi và phê duyệt cuối cùng do Founder thực hiện vào kỳ lương định kỳ.</span>
      </div>

      {!isHDV && !leaderPolicy?.valid && (
        <div className="p-[10px_14px] bg-red-50 border border-red-200 rounded-[8px] text-[12.5px] text-red-700 flex items-center gap-2">
          <span>⚠️ Cảnh báo: Cấp bậc hiện tại của bạn [{leaderLevel}] chưa thuộc bảng chuẩn 10 bậc Ban Sale. Hoa hồng tạm tính là 0đ cho đến khi Founder chuẩn hóa cấp bậc.</span>
        </div>
      )}

      {/* SALARY SUMMARY GRADIENT CARD */}
      <div className="bg-gradient-to-br from-[#166a45] to-[#1e8a5a] text-white p-[22px] rounded-[10px] shadow-sm">
        <div className="text-white/80 text-[12px]">Lương {curMonthStr} (Tạm tính)</div>
        <div className="text-[32px] font-semibold tracking-[-1px] my-[6px] tabular-nums">
          {formatVNĐ(totalIncome)}
        </div>
        <div className="text-white/70 text-[12px]">{paymentDate}</div>
      </div>

      {/* TWO COLUMNS: DETAILS & HISTORY */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-[14px]">
        <Card title="Chi tiết thu nhập cá nhân" className="mb-0">
          <div className="divide-y divide-[#e4e3de] text-[13px]">
            <div className="flex justify-between py-[7px]">
              <span className="text-[#52524e]">Lương cứng ({currentLeader.level})</span>
              <span className="font-medium tabular-nums">{formatVNĐ(baseSalary)}</span>
            </div>
            <div className="flex justify-between py-[7px]">
              <span className="text-[#52524e]">
                {isHDV ? 'Phụ cấp dẫn tour' : `Hoa hồng cá nhân ${leaderPolicy ? `(${(leaderPolicy.personalRate * 100).toFixed(leaderPolicy.personalRate * 100 % 1 === 0 ? 0 : 1)}%)` : ''}`}
              </span>
              <span className="font-semibold text-[#166a45] tabular-nums">+{formatVNĐ(myCommission)}</span>
            </div>
            {!isHDV && (
              <div className="flex justify-between py-[7px]">
                <span className="text-[#52524e]">
                  Hoa hồng quản lý đội nhóm {leaderPolicy ? `(${(leaderPolicy.teamRate * 100).toFixed(leaderPolicy.teamRate * 100 % 1 === 0 ? 0 : 1)}%)` : ''}
                </span>
                <span className="font-semibold text-[#166a45] tabular-nums">+{formatVNĐ(teamCommission)}</span>
              </div>
            )}
            <div className="flex justify-between py-[7px]">
              <span className="text-[#52524e]">Khấu trừ</span>
              <span className="text-[#b93030]">0 đ</span>
            </div>
            <div className="flex justify-between py-[10px] font-semibold text-[15px]">
              <span>Tổng nhận</span>
              <span className="text-[#166a45] tabular-nums">{formatVNĐ(totalIncome)}</span>
            </div>
          </div>
        </Card>

        <Card title="Lịch sử thu nhập các tháng trước" className="mb-0">
          {loading ? (
            <div className="py-6 text-center text-[12.5px] text-[#8f8f8a]">Đang tải lịch sử...</div>
          ) : history.length === 0 ? (
            <div className="py-8 text-center text-[#8f8f8a]">
              <p className="text-[13px] font-medium">Chưa có lịch sử thu nhập các tháng trước</p>
              <p className="text-[12px] text-[#a0a09c] mt-1">Dữ liệu ghi nhận: 0 đ</p>
            </div>
          ) : (
            <div className="divide-y divide-[#e4e3de] text-[13px]">
              {history.map((r, idx) => (
                <div key={idx} className="flex justify-between items-center py-[8px]">
                  <div>
                    <span className="font-medium text-[#18181a] block">{r.month}</span>
                    <span className="text-[11px] text-[#8f8f8a]">Lương: {formatVNĐ(r.base)} · Hoa hồng: {formatVNĐ(r.comm)}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-[#166a45] block tabular-nums">{formatVNĐ(r.total)}</span>
                    <Badge variant={r.status === 'Đã chi trả' ? 'success' : 'warning'} size="xs">{r.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* TEAM SALARY TABLE */}
      <Card title="Lương đội của tôi">
        <table className="w-full text-left text-[13px] border-collapse">
          <thead>
            <tr className="border-b border-[#e4e3de]">
              <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Thành viên</th>
              <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Lương cứng</th>
              <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">
                Hoa hồng
              </th>
              <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Tổng nhận</th>
              <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e4e3de]">
            {teamSalaries.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[#8f8f8a]">
                  Chưa có thành viên nào trong đội nhóm
                </td>
              </tr>
            ) : (
              teamSalaries.map((m, idx) => (
                <tr key={idx} className="hover:bg-[#fafaf7]">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-[7px]">
                      <div className="w-[24px] h-[24px] rounded-full bg-[#e6f4ee] text-[#166a45] text-[9px] font-bold flex items-center justify-center shrink-0">
                        {m.av}
                      </div>
                      <span className="font-medium text-[#18181a]">{m.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 tabular-nums">{formatVNĐ(m.salary)}</td>
                  <td className="py-2.5 px-3 text-[#166a45] font-semibold tabular-nums">
                    +{formatVNĐ(m.bonus || 0)}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-[#18181a] tabular-nums">
                    {formatVNĐ(m.salary + (m.bonus || 0))}
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge variant="warning" size="xs">Chờ duyệt chi</Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="mt-[14px] p-[10px] bg-[#e6f4ee] rounded-[6px] text-[12px] text-[#166a45]">
          Lương thành viên được duyệt bởi Founder. Bạn có thể gửi đề xuất điều chỉnh nếu có phát sinh.
        </div>
      </Card>
    </div>
  );
}

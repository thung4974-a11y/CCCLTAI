import { formatVNĐ } from '../../utils/format';
import React, { useEffect, useState } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { useAuth } from '../../context/AuthContext';
import { useEmployees } from '../../context/EmployeeContext';
import { payrollApi } from '../../lib/api';
import { ShieldCheck, Award, Compass, Star } from 'lucide-react';

export default function HDVProfile() {
  const { user } = useAuth();
  const { employees, fetchEmployees } = useEmployees();
  const [currentSalary, setCurrentSalary] = useState<any>(null);

  useEffect(() => {
    fetchEmployees();
    fetchSalaryData();
  }, []);

  const fetchSalaryData = async () => {
    try {
      const res = await payrollApi.mySalaries();
      if (res.data?.success && res.data?.data) {
        setCurrentSalary(res.data.data.currentMonth || null);
      }
    } catch (e) {
      console.warn('HDV salary fetch note:', e);
    }
  };

  const foundEmp = employees.find((e) => e.email === user?.email || e.id === user?.id);
  const currentEmp = foundEmp || {
    id: user?.id || 0,
    name: user?.full_name || 'Hướng Dẫn Viên',
    av: user?.avatar_initials || (user?.full_name ? user.full_name.trim().split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase() : 'HD'),
    cccd: user?.citizen_id_masked || 'Chưa cập nhật',
    dept: 'HDV' as const,
    department: user?.department || 'Ban Hướng Dẫn',
    tier: 'Cấp 1' as const,
    level: user?.level || 'HDV Senior',
    joined: user?.joined_date || 'Chưa cập nhật',
    status: 'active' as const,
    salary: ((user as any)?.custom_base_salary !== null && (user as any)?.custom_base_salary !== undefined) ? Number((user as any)?.custom_base_salary) : 0,
    commission_rate: '250k/tour',
    bonus: 0,
    kpi: 100,
    deals: 0,
    tours: 0,
    email: user?.email || 'Chưa cập nhật',
    phone: user?.phone || 'Chưa cập nhật',
    team: user?.team_name || 'Chưa phân đội',
    team_id: user?.team_id || null,
    team_name: user?.team_name || 'Chưa phân đội',
  };

  const currentTeamName = currentEmp.team_name || currentEmp.team || user?.team_name || 'Chưa phân đội';
  const currentDeptName = currentEmp.department || (currentEmp.dept === 'HDV' ? 'Ban Hướng Dẫn' : 'Ban Kinh Doanh');

  const tourCount = currentSalary?.tours !== undefined ? currentSalary.tours : (currentEmp.tours || 0);
  const tourBonus = currentSalary?.tour_allowance !== undefined ? currentSalary.tour_allowance : currentEmp.bonus;
  const totalIncome = currentSalary?.net_salary !== undefined ? currentSalary.net_salary : (currentEmp.salary + tourBonus);
  const currentMonthLabel = currentSalary?.month || `Tháng ${new Date().getMonth() + 1}/${new Date().getFullYear()}`;

  return (
    <div className="space-y-6">
      {/* PROFILE HEADER CARD */}
      <div className="bg-white border border-[#E2E8E3] rounded-xl p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-[#FEF3C7] text-[#92400E] border-2 border-[#F5A524]/40 text-xl font-bold flex items-center justify-center shrink-0 shadow-xs">
              {currentEmp.av}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
                  {currentEmp.name}
                </h1>
                <Badge variant="green" size="md">{currentEmp.level}</Badge>
                <Badge variant="amber" size="md">{currentDeptName}</Badge>
              </div>
              <p className="text-xs sm:text-sm text-[#66736A] mt-1">
                Hướng Dẫn Viên Dẫn Đoàn Chuyên Nghiệp · {currentDeptName} ({currentTeamName}) · Ngày vào: {currentEmp.joined}
              </p>
              <div className="flex flex-wrap gap-4 text-xs text-[#66736A] mt-2">
                <span>📧 {currentEmp.email}</span>
                <span>📞 {currentEmp.phone}</span>
                <span className="flex items-center gap-1 text-[#166534] font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" /> Xác thực PII AES-256
                </span>
              </div>
            </div>
          </div>

          <div className="flex sm:flex-col items-end gap-2 w-full sm:w-auto justify-between sm:justify-center border-t sm:border-t-0 pt-3 sm:pt-0 border-[#E2E8E3]">
            <Badge variant="success" dot size="lg">Đang hoạt động</Badge>
            <span className="text-xs text-[#66736A] font-medium">Định mức: <strong>{currentEmp.commission_rate}</strong></span>
          </div>
        </div>
      </div>

      {/* TWO COLUMNS: INFO & MONTHLY SUMMARY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Thông tin cá nhân & Hợp đồng">
          <div className="divide-y divide-[#E2E8E3] text-xs">
            <div className="flex justify-between py-3 items-center">
              <span className="text-[#66736A]">Số Căn cước công dân (CCCD):</span>
              <span className="font-medium text-[#17201A]">
                <PIIMaskedField targetType="employee" customerId={currentEmp.id} maskedValue={currentEmp.cccd} />
              </span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Lương cứng cố định ({currentEmp.level}):</span>
              <span className="font-bold text-[#17201A] tabular-nums">{formatVNĐ(currentEmp.salary)} / tháng</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Định mức công tác phí dẫn tour:</span>
              <span className="font-bold text-[#166534]">{currentEmp.commission_rate}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Đội nhóm trực thuộc:</span>
              <span className="font-semibold text-[#17201A]">{currentTeamName}</span>
            </div>
          </div>
        </Card>

        <Card title={`Tổng kết hoạt động ${currentMonthLabel}`}>
          <div className="space-y-4">
            <div className="p-3 bg-[#F7FAF7] rounded-lg border border-[#E2E8E3]">
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-xs font-semibold text-[#17201A]">Tỷ lệ hoàn thành nhiệm vụ:</span>
                <span className="text-xs font-bold text-[#166534]">{currentEmp.kpi}%</span>
              </div>
              <ProgressBar percent={currentEmp.kpi} height={8} variant={currentEmp.kpi >= 100 ? 'green' : 'amber'} />
              <p className="text-[11px] text-[#66736A] mt-1.5">
                Đã dẫn {tourCount} đoàn tour hoàn thành an toàn
              </p>
            </div>

            <div className="divide-y divide-[#E2E8E3] text-xs">
              <div className="flex justify-between py-2.5">
                <span className="text-[#66736A]">Số tour được phân công & dẫn:</span>
                <span className="font-bold text-[#17201A]">{tourCount} đoàn tour</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-[#66736A]">Phụ cấp dẫn tour:</span>
                <span className="font-bold text-[#166534]">+{formatVNĐ(tourBonus)}</span>
              </div>
              <div className="flex justify-between py-3 bg-[#DCFCE7]/40 px-3 rounded-lg mt-2 font-bold text-sm">
                <span className="text-[#17201A]">Tổng thu nhập tạm tính:</span>
                <span className="text-[#166534] tabular-nums">
                  {formatVNĐ(totalIncome)}
                </span>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

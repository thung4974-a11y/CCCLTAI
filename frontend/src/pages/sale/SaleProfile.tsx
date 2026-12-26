import { formatVNĐ } from '../../utils/format';
import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { useAuth } from '../../context/AuthContext';
import { useEmployees, SALE_CAREER_POLICY } from '../../context/EmployeeContext';
import { getCommissionPolicy } from '../../constants/policy';
import { payrollApi } from '../../lib/api';
import { Award, TrendingUp, Calendar, ShieldCheck, DollarSign, Target, CheckCircle2, ChevronRight, Sparkles } from 'lucide-react';

export default function SaleProfile() {
  const { user } = useAuth();
  const { employees, fetchEmployees } = useEmployees();
  const [activeTab, setActiveTab] = useState<'info' | 'career' | 'history'>('info');
  const [salaryHistory, setSalaryHistory] = useState<any[]>([]);
  const [currentSalary, setCurrentSalary] = useState<any>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    fetchEmployees();
    fetchSalaryData();
  }, []);

  const fetchSalaryData = async () => {
    setLoadingHistory(true);
    try {
      const res = await payrollApi.mySalaries();
      if (res.data?.success && res.data?.data) {
        setCurrentSalary(res.data.data.currentMonth || null);
        setSalaryHistory(res.data.data.history || []);
      }
    } catch (e) {
      console.warn('Load salary data error:', e);
    } finally {
      setLoadingHistory(false);
    }
  };

  const foundEmp = employees.find((e) => e.email === user?.email || e.id === user?.id);
  const currentEmp = foundEmp || {
    id: user?.id || 0,
    name: user?.full_name || 'Chuyên viên Sale',
    av: user?.avatar_initials || (user?.full_name ? user.full_name.trim().split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase() : 'SE'),
    cccd: user?.citizen_id_masked || 'Chưa cập nhật',
    dept: 'Sale' as const,
    department: user?.department || 'Ban Kinh Doanh',
    tier: 'Cấp 1' as const,
    level: user?.level || 'Sale 1',
    joined: user?.joined_date || 'Chưa cập nhật',
    status: 'active' as const,
    salary: ((user as any)?.custom_base_salary !== null && (user as any)?.custom_base_salary !== undefined) ? Number((user as any)?.custom_base_salary) : 0,
    commission_rate: getCommissionPolicy(user?.level || 'Sale 1').commissionLabel,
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
  const currentDeptName = currentEmp.department || (currentEmp.dept === 'Sale' ? 'Ban Kinh Doanh' : 'Ban Hướng Dẫn');

  return (
    <div className="space-y-6">
      {/* PROFILE HEADER CARD */}
      <div className="bg-white border border-[#E2E8E3] rounded-xl p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-[#DCFCE7] text-[#166534] border-2 border-[#22C55E]/40 text-xl font-bold flex items-center justify-center shrink-0 shadow-xs">
              {currentEmp.av}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
                  {currentEmp.name}
                </h1>
                <Badge variant="green" size="md">{currentEmp.level}</Badge>
                <Badge variant="blue" size="md">{currentEmp.tier}</Badge>
              </div>
              <p className="text-xs sm:text-sm text-[#66736A] mt-1">
                Chuyên viên Tư vấn Tour · {currentDeptName} ({currentTeamName}) · Ngày vào: {currentEmp.joined}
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

        {/* NAVIGATION TABS */}
        <div className="flex items-center gap-2 mt-6 pt-4 border-t border-[#E2E8E3]">
          {[
            { id: 'info', label: 'Thông tin & Đãi ngộ' },
            { id: 'career', label: 'Lộ trình 10 Cấp Bậc Sale' },
            { id: 'history', label: 'Lịch sử Thu nhập' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === tab.id
                  ? 'bg-[#166534] text-white shadow-xs'
                  : 'text-[#66736A] hover:bg-[#F0F4F1] hover:text-[#17201A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: INFO & REWARD */}
      {activeTab === 'info' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Chế Độ Lương & Hợp Đồng">
            <div className="divide-y divide-[#E2E8E3] text-xs">
              <div className="flex justify-between py-3 items-center">
                <span className="text-[#66736A]">Số CCCD:</span>
                <span className="font-medium text-[#17201A]">
                  <PIIMaskedField targetType="employee" customerId={currentEmp.id} maskedValue={currentEmp.cccd} />
                </span>
              </div>
              <div className="flex justify-between py-3">
                <span className="text-[#66736A]">Lương cứng cố định:</span>
                <span className="font-bold text-[#17201A] tabular-nums">{formatVNĐ(currentEmp.salary)} / tháng</span>
              </div>
              <div className="flex justify-between py-3">
                <span className="text-[#66736A]">Tỷ lệ hoa hồng cá nhân:</span>
                <span className="font-bold text-[#166534]">{currentEmp.commission_rate}</span>
              </div>
              <div className="flex justify-between py-3">
                <span className="text-[#66736A]">Đội nhóm trực thuộc:</span>
                <span className="font-semibold text-[#17201A]">{currentTeamName}</span>
              </div>
              <div className="flex justify-between py-3">
                <span className="text-[#66736A]">Hình thức chi trả:</span>
                <span className="text-[#17201A]">Chuyển khoản định kỳ ngày 25 hàng tháng</span>
              </div>
            </div>
          </Card>

          <Card title="Chỉ Tiêu & Doanh Số Hiện Tại">
            <div className="space-y-4">
              <div className="p-3 bg-[#F7FAF7] rounded-lg border border-[#E2E8E3]">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-xs font-semibold text-[#17201A]">Tiến độ KPI tháng hiện tại:</span>
                  <span className="text-xs font-bold text-[#166534]">{currentEmp.kpi}%</span>
                </div>
                <ProgressBar percent={currentEmp.kpi} height={8} variant={currentEmp.kpi >= 100 ? 'green' : 'amber'} />
                <p className="text-[11px] text-[#66736A] mt-1.5">
                  Doanh số ghi nhận thực tế từ hệ thống đơn đặt chỗ (bookings)
                </p>
              </div>

              <div className="divide-y divide-[#E2E8E3] text-xs">
                <div className="flex justify-between py-2.5">
                  <span className="text-[#66736A]">Số đơn đặt chỗ (deals):</span>
                  <span className="font-bold text-[#17201A]">{currentSalary?.dealCount || currentEmp.deals || 0} đơn</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-[#66736A]">Doanh thu mang về:</span>
                  <span className="font-bold text-[#166534]">{formatVNĐ(currentSalary?.revenue || 0)}</span>
                </div>
                <div className="flex justify-between py-3 bg-[#DCFCE7]/40 px-3 rounded-lg mt-2 font-bold text-sm">
                  <span className="text-[#17201A]">Thu nhập tạm tính:</span>
                  <span className="text-[#166534] tabular-nums">
                    {formatVNĐ(currentSalary?.net_salary || currentEmp.salary)}
                  </span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 2: CAREER LADDER */}
      {activeTab === 'career' && (
        <Card title="Lộ Trình Thăng Tiến 10 Cấp Bậc (Sale Policy)">
          <div className="space-y-3">
            {SALE_CAREER_POLICY.map((rule, idx) => {
              const isCurrent = currentEmp.level === rule.position;
              return (
                <div
                  key={idx}
                  className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isCurrent
                      ? 'bg-[#DCFCE7]/30 border-[#22C55E] ring-1 ring-[#22C55E]'
                      : 'bg-white border-[#E2E8E3]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs ${
                      isCurrent ? 'bg-[#166534] text-white' : 'bg-[#F0F4F1] text-[#66736A]'
                    }`}>
                      {idx + 1}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-[#17201A]">{rule.position}</span>
                        {isCurrent && <Badge variant="green" size="xs">Cấp bậc hiện tại</Badge>}
                      </div>
                      <p className="text-xs text-[#66736A] mt-0.5">
                        Tỷ lệ hoa hồng: <strong>{rule.commission}</strong>
                      </p>
                    </div>
                  </div>
                  <div className="text-right sm:text-right text-xs text-[#66736A]">
                    <div>Chỉ tiêu: <strong>{rule.achieveCondition}</strong></div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* TAB 3: SALARY HISTORY */}
      {activeTab === 'history' && (
        <Card title="Lịch Sử Thu Nhập & Hoa Hồng Các Tháng">
          {loadingHistory ? (
            <div className="py-8 text-center text-xs text-[#66736A]">Đang tải dữ liệu lịch sử...</div>
          ) : salaryHistory.length === 0 ? (
            <div className="py-10 text-center text-[#66736A]">
              <p className="text-sm font-medium">Chưa có lịch sử thu nhập các tháng trước</p>
              <p className="text-xs text-[#8F9E93] mt-1">Dữ liệu ghi nhận: 0 đ</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8E3] text-xs">
              {salaryHistory.map((r, idx) => (
                <div key={idx} className="flex items-center justify-between py-3.5">
                  <div>
                    <div className="font-bold text-sm text-[#17201A]">{r.month}</div>
                    <div className="text-[#66736A] mt-0.5">
                      Lương cứng: {formatVNĐ(r.base)} · Hoa hồng: {formatVNĐ(r.comm)} · Thưởng: {formatVNĐ(r.bonus || 0)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-[#166534] text-sm tabular-nums">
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
      )}
    </div>
  );
}

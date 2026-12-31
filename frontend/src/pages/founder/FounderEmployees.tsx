import React, { useState, useEffect } from 'react';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Input, Select } from '../../components/ui/Input';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { useToast } from '../../context/ToastContext';

import { useEmployees, Employee, SALE_CAREER_POLICY, SALE_COMMISSION_POLICY } from '../../context/EmployeeContext';
import { teamsApi } from '../../lib/api';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';

const SALE_RANKS = SALE_COMMISSION_POLICY.map((p) => ({
  level: p.position,
  tier: p.tier,
  defaultComm: p.commission,
  achieve: p.achieveCondition,
  fail: p.failCondition,
  code: p.code,
}));

const HDV_RANKS = [
  { level: 'HDV Fresher', tier: 'Cấp 1' as const, defaultComm: '150k/tour' },
  { level: 'HDV Junior', tier: 'Cấp 1' as const, defaultComm: '200k/tour' },
  { level: 'HDV Senior', tier: 'Cấp 1' as const, defaultComm: '250k/tour' },
  { level: 'HDV Leader', tier: 'Cấp 2' as const, defaultComm: '300k/tour + phụ cấp lead' },
];

const MEDIA_RANKS = [
  { level: 'Media Fresher', tier: 'Cấp 1' as const, defaultComm: 'Phụ cấp bài viết' },
  { level: 'Media Junior', tier: 'Cấp 1' as const, defaultComm: 'Phụ cấp lượt xem' },
  { level: 'Media Senior', tier: 'Cấp 1' as const, defaultComm: 'Phụ cấp chuyển đổi' },
  { level: 'Media Leader', tier: 'Cấp 2' as const, defaultComm: 'Phụ cấp chiến dịch' },
];

const OPERATIONS_RANKS = [
  { level: 'Chuyên viên Vận hành', tier: 'Cấp 2' as const, defaultComm: 'Theo quy chế vận hành' },
];

export default function FounderEmployees() {
  const currentMonth = getVietnamDateInfo().month;
  const { toast, confirm } = useToast();
  const {
    employees,
    addEmployee,
    updateSalaryAndCommission,
    toggleStatus,
    deleteEmployee,
    proposals,
    approvePromotionProposal,
    fetchEmployees,
  } = useEmployees();

  const [availableTeams, setAvailableTeams] = useState<any[]>([]);
  const [filterDept, setFilterDept] = useState('');
  const [filterTier, setFilterTier] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [editSalaryEmp, setEditSalaryEmp] = useState<Employee | null>(null);
  const [showAddEmpModal, setShowAddEmpModal] = useState(false);
  const [showPolicyModal, setShowPolicyModal] = useState(false);

  // New Employee Form
  const [empName, setEmpName] = useState('');
  const [empCccd, setEmpCccd] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empDept, setEmpDept] = useState<'Sale' | 'HDV' | 'Media' | 'Vận hành'>('Sale');
  const [empTeamId, setEmpTeamId] = useState<string>('');
  const [empLevel, setEmpLevel] = useState('Sale 1');
  const [empSalary, setEmpSalary] = useState('0');
  const [empCommission, setEmpCommission] = useState('8% (cá nhân)');
  const [empPassword, setEmpPassword] = useState('123456');

  // Edit Salary & Commission Form
  const [targetLevel, setTargetLevel] = useState('');
  const [targetDept, setTargetDept] = useState<'Sale' | 'HDV' | 'Media' | 'Vận hành'>('Sale');
  const [targetTeamId, setTargetTeamId] = useState<string>('');
  const [targetSalary, setTargetSalary] = useState('');
  const [targetCommission, setTargetCommission] = useState('');

  const loadTeams = async () => {
    try {
      const res = await teamsApi.list();
      if (Array.isArray(res.data?.data)) {
        setAvailableTeams(res.data.data);
      }
    } catch (e) {
      console.warn('Failed to fetch teams:', e);
    }
  };

  useEffect(() => {
    loadTeams();
  }, []);

  const getAvailableRanks = (dept: 'Sale' | 'HDV' | 'Media' | 'Vận hành') => {
    if (dept === 'Sale') return SALE_RANKS;
    if (dept === 'HDV') return HDV_RANKS;
    if (dept === 'Vận hành') return OPERATIONS_RANKS;
    return MEDIA_RANKS;
  };

  const handleDeptChange = (newDept: 'Sale' | 'HDV' | 'Media' | 'Vận hành') => {
    setEmpDept(newDept);
    setEmpTeamId('');
    const ranks = getAvailableRanks(newDept);
    setEmpLevel(ranks[0].level);
    setEmpSalary('0');
    setEmpCommission(ranks[0].defaultComm);
  };

  const handleLevelChange = (newLevel: string) => {
    setEmpLevel(newLevel);
    const ranks = getAvailableRanks(empDept);
    const found = ranks.find((r) => r.level === newLevel);
    if (found) {
      setEmpSalary('0');
      setEmpCommission(found.defaultComm);
    }
  };

  const filteredEmployees = employees.filter((e) => {
    const isFounder = e.id === 1 || e.tier === '—' || e.level?.toLowerCase().includes('founder');
    const matchDept = !filterDept || (!isFounder && e.dept === filterDept);
    const matchTier = !filterTier || (!isFounder && e.tier === filterTier);
    const q = searchTerm.trim().toLowerCase();
    const empCode = ((e as any).employee_code || `NV${String(e.id).padStart(3, '0')}`).toLowerCase();
    const matchSearch =
      !q ||
      empCode.includes(q) ||
      String(e.id) === q ||
      e.name.toLowerCase().includes(q) ||
      e.email.toLowerCase().includes(q) ||
      e.cccd.includes(searchTerm.trim()) ||
      (e.team && e.team.toLowerCase().includes(q)) ||
      e.level.toLowerCase().includes(q);
    return matchDept && matchTier && matchSearch;
  });

  const handleCreateEmployee = async () => {
    if (!empName || !empCccd || !empEmail || !empPhone) {
      toast.warning('Vui lòng nhập đầy đủ Họ tên, Số CCCD, Email và Số điện thoại!');
      return;
    }
    const initials = empName
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const ranks = getAvailableRanks(empDept);
    const currentRank = ranks.find((r) => r.level === empLevel);
    const tier = currentRank ? currentRank.tier : 'Cấp 1';

    const salaryNum = empSalary !== '' ? parseInt(empSalary, 10) : 0;
    const teamNum = empTeamId ? parseInt(empTeamId, 10) : null;
    const selectedTeamObj = availableTeams.find((t) => t.id === teamNum);

    const newEmp: Employee = {
      id: Date.now(),
      name: empName.trim(),
      av: initials,
      cccd: empCccd.trim(),
      dept: empDept,
      department: `Ban ${empDept}`,
      tier: tier,
      level: empLevel,
      joined: new Date().toLocaleDateString('vi-VN'),
      status: 'active',
      salary: isNaN(salaryNum) ? 0 : salaryNum,
      commission_rate: empCommission || (currentRank ? currentRank.defaultComm : '8% (cá nhân)'),
      bonus: 0,
      kpi: 100,
      deals: 0,
      tours: 0,
      email: empEmail.trim().toLowerCase(),
      phone: empPhone.trim(),
      team: selectedTeamObj ? selectedTeamObj.name : 'Chưa phân nhóm',
      team_id: teamNum,
      team_name: selectedTeamObj ? selectedTeamObj.name : 'Chưa phân nhóm',
    };

    await addEmployee(newEmp, empPassword, teamNum);
    setShowAddEmpModal(false);
    setEmpName('');
    setEmpCccd('');
    setEmpEmail('');
    setEmpPhone('');
    setEmpTeamId('');
    setEmpSalary('0');
    setEmpPassword('123456');
    toast.success(`Đã tạo tài khoản nhân sự [${empName}] - ${empLevel} (${tier}) thành công!`);
  };

  const handleSaveSalaryAndCommission = async () => {
    if (!editSalaryEmp) return;

    const ranks = getAvailableRanks(targetDept);
    const currentRank = ranks.find((r) => r.level === targetLevel);
    const tier = currentRank ? currentRank.tier : editSalaryEmp.tier;

    const salaryNum = targetSalary !== '' ? parseInt(targetSalary, 10) : 0;
    const teamNum = targetTeamId ? parseInt(targetTeamId, 10) : null;

    await updateSalaryAndCommission(
      editSalaryEmp.id,
      targetLevel,
      tier,
      isNaN(salaryNum) ? 0 : salaryNum,
      targetCommission,
      teamNum,
      targetDept
    );

    toast.success(`Đã cập nhật mức lương, phòng ban & đội nhóm cho [${editSalaryEmp.name}]!`);
    setEditSalaryEmp(null);
  };

  const handleToggleStatus = (empId: number) => {
    toggleStatus(empId);
    toast.success('Đã cập nhật trạng thái làm việc của nhân sự!');
  };

  const handleDeleteEmployee = (emp: Employee) => {
    confirm({
      title: 'Xóa nhân sự',
      message: `Bạn có chắc chắn muốn xóa nhân sự "${emp.name}" (${emp.email}) khỏi hệ thống? Hành động này sẽ hủy phân nhóm, lịch hướng dẫn và gỡ bỏ hoàn toàn nhân sự.`,
      confirmText: 'Xác nhận xóa',
      cancelText: 'Hủy',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteEmployee(emp.id);
          toast.success(`Đã xóa nhân sự "${emp.name}" khỏi hệ thống thành công.`);
          if (selectedEmp?.id === emp.id) {
            setSelectedEmp(null);
          }
        } catch (err: any) {
          toast.error(err?.response?.data?.message || 'Có lỗi xảy ra khi xóa nhân sự.');
        }
      },
    });
  };

  const pendingProposals = proposals.filter((p) => p.status === 'pending');

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between mb-[22px] gap-[8px]">
        <div>
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            Quản trị Cơ cấu Nhân sự & Chế độ Lương / Hoa hồng
          </h1>
        </div>

        <div className="flex gap-[8px]">
          <Button variant="secondary" onClick={() => setShowPolicyModal(true)}>
            Quy chế Hoa Hồng Sale (10 Cấp)
          </Button>
          <Button variant="primary" onClick={() => setShowAddEmpModal(true)}>
            + Thêm nhân sự mới
          </Button>
        </div>
      </div>

      {/* BANNER PHIẾU ĐỀ XUẤT THĂNG CẤP TỪ LEADER */}
      {pendingProposals.length > 0 && (
        <div className="p-[14px_16px] bg-[#fff8e6] border border-[#b97318]/40 rounded-[10px] space-y-[10px]">
          <div className="flex items-center gap-[8px] font-semibold text-[13.5px] text-[#b97318]">
            <span>Có {pendingProposals.length} phiếu đề xuất thăng cấp từ Trưởng ban (Leader) đang chờ bạn phê duyệt:</span>
          </div>
          <div className="space-y-[8px]">
            {pendingProposals.map((prop) => (
              <div
                key={prop.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-[10px_12px] bg-white rounded-[8px] border border-[#e4e3de] gap-[8px]"
              >
                <div>
                  <span className="font-bold text-[#18181a]">{prop.empName}</span>{' '}
                  <span className="text-[#8f8f8a] text-[12px]">({prop.currentLevel})</span>{' '}
                  <span className="text-[#166a45] font-semibold">Đề xuất lên: {prop.proposedLevel}</span>
                  <div className="text-[11.5px] text-[#52524e] mt-[2px]">
                    Lý do: <em>"{prop.reason}"</em> · Đề xuất bởi: <strong>{prop.proposedBy}</strong> ({prop.date})
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => {
                    approvePromotionProposal(prop.id);
                    toast.success(`Đã phê duyệt thăng cấp cho [${prop.empName}] lên [${prop.proposedLevel}] thành công!`);
                  }}
                >
                  Duyệt thăng cấp ngay
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FILTER CONTROLS */}
      <div className="flex gap-[8px] items-center flex-wrap">
        <select
          value={filterDept}
          onChange={(e) => setFilterDept(e.target.value)}
          className="border border-[#e4e3de] rounded-[6px] px-[11px] py-[6px] text-[12.5px] text-[#18181a] bg-white font-sans outline-none focus:border-[#1e8a5a]"
        >
          <option value="">Tất cả ban ({employees.length})</option>
          <option value="Sale">Ban Sale</option>
          <option value="HDV">Ban HDV</option>
          <option value="Media">Ban Media</option>
          <option value="Vận hành">Ban Vận Hành</option>
        </select>

        <select
          value={filterTier}
          onChange={(e) => setFilterTier(e.target.value)}
          className="border border-[#e4e3de] rounded-[6px] px-[11px] py-[6px] text-[12.5px] text-[#18181a] bg-white font-sans outline-none focus:border-[#1e8a5a]"
        >
          <option value="">Tất cả cấp quyền</option>
          <option value="Cấp 2">Cấp 2 (Leader)</option>
          <option value="Cấp 1">Cấp 1 (Chuyên viên)</option>
        </select>

        <input
          type="text"
          placeholder="Tìm mã NV001, tên, email, CCCD..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="border border-[#e4e3de] rounded-[6px] px-[11px] py-[6px] text-[12.5px] text-[#18181a] bg-white font-sans outline-none focus:border-[#1e8a5a] min-w-[240px]"
        />
      </div>

      {/* EMPLOYEES TABLE */}
      <div className="bg-white border border-[#e4e3de] rounded-[10px] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de] bg-[#fafaf8]">
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">Nhân sự</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">Số CCCD</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">Phòng Ban</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">Đội Nhóm</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">Cấp Bậc & Quyền Hạn</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">Lương Cứng</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">Tỷ Lệ Hoa Hồng</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">Thực Nhận T{currentMonth}</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {filteredEmployees.map((e) => {
                const isFounder = e.id === 1 || e.tier === '—' || e.dept === '—' || e.level?.toLowerCase().includes('founder');
                return (
                <tr key={e.id} className={`hover:bg-[#f5f4f0]/50 transition-colors ${isFounder ? 'bg-[#fafafa]' : ''}`}>
                  {/* Nhân sự */}
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-[9px]">
                      <div className={`w-[30px] h-[30px] rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0 ${isFounder ? 'bg-[#18181a]' : 'bg-[#166a45]'}`}>
                        {e.av}
                      </div>
                      <div>
                        <div className="font-semibold text-[#18181a] flex items-center gap-[6px]">
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                            {(e as any).employee_code || `NV${String(e.id).padStart(3, '0')}`}
                          </span>
                          <span>{e.name}</span>
                          {e.status === 'leave' && (
                            <span className="text-[10px] px-1.5 py-0.2 bg-gray-200 text-gray-700 rounded font-normal">
                              Tạm nghỉ
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#8f8f8a]">{e.email}</div>
                      </div>
                    </div>
                  </td>

                  {/* CCCD Masked with Founder reveal */}
                  <td className="py-3 px-3">
                    <PIIMaskedField customerId={e.id} maskedValue={e.cccd} />
                  </td>

                  {/* Phòng ban: Founder không thuộc ban nào */}
                  <td className="py-3 px-3">
                    {isFounder ? (
                      <span className="text-[12px] text-[#8f8f8a] font-medium">—</span>
                    ) : (
                      <Badge variant={e.dept === 'Sale' ? 'blue' : e.dept === 'HDV' ? 'green' : 'amber'}>
                        Ban {e.dept}
                      </Badge>
                    )}
                  </td>

                  {/* Đội Nhóm: Founder không thuộc đội nào */}
                  <td className="py-3 px-3">
                    {isFounder ? (
                      <span className="text-[12px] text-[#8f8f8a] font-medium">—</span>
                    ) : (
                      <span className="inline-block text-[11.5px] font-semibold text-[#166534] bg-[#DCFCE7] px-2 py-0.5 rounded">
                        {e.team || e.team_name || 'Chưa nhóm'}
                      </span>
                    )}
                  </td>

                  {/* Cấp bậc & Quyền hạn: Founder là tài khoản điều khiển tối cao, không gán cấp */}
                  <td className="py-3 px-3">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-[#18181a]">{e.level}</span>
                        {e.hasInvalidRank && !isFounder && (
                          <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded font-semibold border border-red-200">
                            ⚠️ Cần gán cấp
                          </span>
                        )}
                      </div>
                      {isFounder ? (
                        <span className="text-[10.5px] text-[#8f8f8a]">Tài khoản điều khiển</span>
                      ) : (
                        <span className="text-[10.5px] text-[#8f8f8a]">{e.tier}</span>
                      )}
                    </div>
                  </td>

                  {/* Lương cứng: Founder không nhận lương nhân sự */}
                  <td className="py-3 px-3 text-right font-medium text-[#8f8f8a]">
                    {isFounder ? '—' : (
                      <span className="font-semibold text-[#18181a]">{formatVNĐ(e.salary)}</span>
                    )}
                  </td>

                  {/* Tỷ lệ hoa hồng: Founder không có hoa hồng */}
                  <td className="py-3 px-3">
                    {isFounder ? (
                      <span className="text-[12px] text-[#8f8f8a] font-medium">—</span>
                    ) : (
                      <span className={`font-medium ${e.hasInvalidRank && !isFounder ? 'text-amber-700 font-bold' : 'text-[#166a45]'}`}>
                        {e.commission_rate}
                      </span>
                    )}
                  </td>

                  {/* Thực nhận TM */}
                  <td className="py-3 px-3 text-right">
                    {isFounder ? (
                      <span className="text-[12px] text-[#8f8f8a] font-medium">—</span>
                    ) : (
                      <div>
                        <span className="font-bold text-[#18181a] block">
                          {formatVNĐ(e.salary + (e.bonus || 0))}
                        </span>
                        <span className="text-[10.5px] text-[#8f8f8a]">
                          (+{formatVNĐ(e.bonus || 0)} thưởng)
                        </span>
                      </div>
                    )}
                  </td>

                  {/* Thao tác */}
                  <td className="py-3 px-3 text-right">
                    <div className="flex justify-end gap-[4px]">
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setSelectedEmp(e)}
                      >
                        Xem
                      </Button>
                      {!isFounder && (
                        <Button
                          size="xs"
                          variant="primary"
                          onClick={() => {
                            setEditSalaryEmp(e);
                            setTargetLevel(e.level);
                            setTargetDept(e.dept as any);
                            setTargetTeamId(e.team_id ? e.team_id.toString() : '');
                            setTargetSalary(e.salary.toString());
                            setTargetCommission(e.commission_rate);
                          }}
                        >
                          Chỉnh Sửa
                        </Button>
                      )}
                      {!isFounder && (
                        <Button
                          size="xs"
                          variant="danger"
                          onClick={() => handleDeleteEmployee(e)}
                        >
                          Xóa
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL ĐIỀU CHỈNH LƯƠNG CỨNG, PHÒNG BAN & ĐỘI NHÓM (FOUNDER ONLY) */}
      {editSalaryEmp && (
        <Modal
          isOpen={!!editSalaryEmp}
          onClose={() => setEditSalaryEmp(null)}
          title={`Chỉnh Sửa Nhân Sự & Lương [${editSalaryEmp.name}]`}
          maxWidth="max-w-[580px]"
        >
          <div className="space-y-[12px]">
            <div className="p-[10px_12px] bg-[#f5f4f0] rounded-[6px] text-[12.5px] text-[#52524e] flex justify-between">
              <div className="flex items-center gap-2">
                <span>Email: <strong>{editSalaryEmp.email}</strong></span>
                <span>·</span>
                <span>CCCD: <PIIMaskedField targetType="employee" customerId={editSalaryEmp.id} maskedValue={editSalaryEmp.cccd} /></span>
              </div>
              <Badge variant={editSalaryEmp.tier === 'Cấp 2' ? 'green' : 'blue'}>
                {editSalaryEmp.tier}
              </Badge>
            </div>

            {/* Phòng ban & Đội nhóm */}
            <div className="grid grid-cols-2 gap-[10px]">
              <Select
                label="Phòng Ban *"
                value={targetDept}
                onChange={(e) => {
                  const newDept = e.target.value as 'Sale' | 'HDV' | 'Media' | 'Vận hành';
                  setTargetDept(newDept);
                  setTargetTeamId('');
                  const ranks = getAvailableRanks(newDept);
                  setTargetLevel(ranks[0].level);
                  setTargetCommission(ranks[0].defaultComm);
                }}
              >
                <option value="Sale">Ban Sale (Kinh doanh)</option>
                <option value="HDV">Ban HDV (Vận hành)</option>
                <option value="Media">Ban Media</option>
                <option value="Vận hành">Ban Vận Hành</option>
              </Select>

              <Select
                label="Đội nhóm phân công"
                value={targetTeamId}
                onChange={(e) => setTargetTeamId(e.target.value)}
              >
                <option value="">-- Chưa gán đội nhóm --</option>
                {availableTeams
                  .filter((t) => t.dept === targetDept)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} (Ban {t.dept})
                    </option>
                  ))}
              </Select>
            </div>

            {/* Chọn Cấp Bậc Mới */}
            <div>
              <label className="block text-[12px] font-medium text-[#18181a] mb-[4px]">
                Cấp bậc chức danh thăng tiến / bổ nhiệm *
              </label>
              <select
                value={targetLevel}
                onChange={(e) => {
                  const newL = e.target.value;
                  setTargetLevel(newL);
                  const ranks = getAvailableRanks(targetDept);
                  const found = ranks.find((r) => r.level === newL);
                  if (found) {
                    setTargetCommission(found.defaultComm);
                  }
                }}
                className="w-full border border-[#e4e3de] rounded-[6px] px-[11px] py-[7px] text-[13px] bg-white font-sans outline-none focus:border-[#1e8a5a]"
              >
                {getAvailableRanks(targetDept).map((r) => (
                  <option key={r.level} value={r.level}>
                    {r.level} ({r.tier}) - {r.defaultComm}
                  </option>
                ))}
              </select>
            </div>

            {/* Điều Chỉnh Lương Cứng & Hoa Hồng */}
            <div className="grid grid-cols-2 gap-[10px]">
              <MoneyInput
                label="Mức Lương Cứng (VNĐ) *"
                placeholder="0"
                value={targetSalary}
                onChange={(_, num) => setTargetSalary(String(num))}
              />
              <Input
                label="Tỷ lệ Hoa hồng / Định mức phụ cấp *"
                placeholder="Nhập tỷ lệ hoa hồng hoặc phụ cấp..."
                value={targetCommission}
                onChange={(e) => setTargetCommission(e.target.value)}
              />
            </div>

            <div className="p-[8px_12px] bg-[#e6f4ee] rounded-[6px] text-[11.5px] text-[#166a45]">
              <strong>Quy định:</strong> Bạn có thể điều chỉnh lương cứng về <strong>0đ</strong> hoặc mức bất kỳ theo thỏa thuận riêng với nhân sự.
            </div>

            <div className="flex justify-end gap-[8px] pt-[6px]">
              <Button variant="primary" onClick={handleSaveSalaryAndCommission}>
                Lưu Thay Đổi
              </Button>
              <Button onClick={() => setEditSalaryEmp(null)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL THÊM NHÂN SỰ MỚI (KÈM CCCD, PHÒNG BAN & ĐỘI NHÓM) */}
      <Modal
        isOpen={showAddEmpModal}
        onClose={() => setShowAddEmpModal(false)}
        title="Thêm Nhân Sự Mới Vào Hệ Thống"
        maxWidth="max-w-[580px]"
      >
        <div className="space-y-[12px]">
          {/* 1. HỌ TÊN & 2. CCCD */}
          <div className="grid grid-cols-2 gap-[10px]">
            <Input
              label="Họ và Tên Nhân Sự *"
              placeholder="Nhập họ và tên..."
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
              required
            />
            <Input
              label="Số CCCD (12 số) *"
              placeholder="Nhập số CCCD..."
              value={empCccd}
              onChange={(e) => setEmpCccd(e.target.value)}
              required
            />
          </div>

          {/* 3. EMAIL & 4. SỐ ĐIỆN THOẠI */}
          <div className="grid grid-cols-2 gap-[10px]">
            <Input
              label="Địa chỉ Email *"
              type="email"
              placeholder="Nhập địa chỉ email..."
              value={empEmail}
              onChange={(e) => setEmpEmail(e.target.value)}
              required
            />
            <Input
              label="Số điện thoại *"
              placeholder="Nhập số điện thoại..."
              value={empPhone}
              onChange={(e) => setEmpPhone(e.target.value)}
              required
            />
          </div>

          {/* 5. PHÒNG BAN & 6. ĐỘI NHÓM */}
          <div className="grid grid-cols-2 gap-[10px]">
            <Select
              label="Phòng Ban *"
              value={empDept}
              onChange={(e) => handleDeptChange(e.target.value as any)}
            >
              <option value="Sale">Ban Sale (Kinh doanh)</option>
              <option value="HDV">Ban HDV (Vận hành)</option>
              <option value="Media">Ban Media</option>
              <option value="Vận hành">Ban Vận Hành</option>
            </Select>

            <Select
              label="Đội nhóm phân công"
              value={empTeamId}
              onChange={(e) => setEmpTeamId(e.target.value)}
            >
              <option value="">-- Chưa phân đội nhóm --</option>
              {availableTeams
                .filter((t) => t.dept === empDept)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </Select>
          </div>

          {/* CẤP BẬC KHỞI ĐIỂM */}
          <div>
            <label className="block text-[12px] font-medium text-[#18181a] mb-[4px]">
              Cấp bậc khởi điểm *
            </label>
            <select
              value={empLevel}
              onChange={(e) => handleLevelChange(e.target.value)}
              className="w-full border border-[#e4e3de] rounded-[6px] px-[11px] py-[7px] text-[13px] bg-white font-sans outline-none focus:border-[#1e8a5a]"
            >
              {getAvailableRanks(empDept).map((r) => (
                <option key={r.level} value={r.level}>
                  {r.level} ({r.tier}) - {r.defaultComm}
                </option>
              ))}
            </select>
          </div>

          {/* 7. LƯƠNG CỨNG & 8. HOA HỒNG */}
          <div className="grid grid-cols-2 gap-[10px]">
            <MoneyInput
              label="Mức Lương Cứng Khởi Điểm (VNĐ) *"
              placeholder="0"
              value={empSalary}
              onChange={(_, num) => setEmpSalary(String(num))}
            />
            <Input
              label="Tỷ lệ Hoa hồng / Phụ cấp khởi điểm *"
              placeholder="Nhập tỷ lệ hoa hồng hoặc phụ cấp..."
              value={empCommission}
              onChange={(e) => setEmpCommission(e.target.value)}
              required
            />
          </div>

          {/* 9. MẬT KHẨU ĐĂNG NHẬP BAN ĐẦU */}
          <div>
            <Input
              label="Mật khẩu khởi tạo đăng nhập *"
              type="text"
              value={empPassword}
              onChange={(e) => setEmpPassword(e.target.value)}
              placeholder="123456"
              required
            />
          </div>

          <div className="p-[10px_12px] bg-[#e8f0fb] border border-[#1a5fa8]/20 rounded-[8px] text-[12px] text-[#1a5fa8] space-y-[2px]">
            <div className="font-semibold flex items-center gap-[4px]">
              <span>Thông tin cấp phát cho nhân viên:</span>
            </div>
            <div>
              Nhân viên sẽ sử dụng <strong>Địa chỉ Email</strong> ({empEmail || 'email@touros.vn'}) và <strong>Mật khẩu</strong> ({empPassword || '123456'}) để đăng nhập tại trang Login.
            </div>
          </div>

          <div className="flex justify-end gap-[8px] pt-[6px]">
            <Button variant="primary" onClick={handleCreateEmployee}>
              Tạo Hồ Sơ & Cấp Tài Khoản
            </Button>
            <Button onClick={() => setShowAddEmpModal(false)}>Hủy</Button>
          </div>
        </div>
      </Modal>

      {/* MODAL XEM CHI TIẾT HỒ SƠ */}
      {selectedEmp && (
        <Modal
          isOpen={!!selectedEmp}
          onClose={() => setSelectedEmp(null)}
          title={`Hồ Sơ Nhân Sự [${selectedEmp.name}]`}
        >
          <div className="space-y-[14px]">
            <div className="flex items-center gap-[12px] p-[12px] bg-[#f5f4f0] rounded-[8px]">
              <div className="w-[46px] h-[46px] rounded-full bg-[#166a45] text-white text-[16px] font-bold flex items-center justify-center">
                {selectedEmp.av}
              </div>
              <div className="flex-1">
                <div className="font-semibold text-[15px] text-[#18181a]">{selectedEmp.name}</div>
                <div className="text-[12px] text-[#8f8f8a] flex items-center gap-[8px] mt-[1px]">
                  <span>{selectedEmp.email}</span>
                  <span>·</span>
                  <span>{selectedEmp.phone}</span>
                </div>
              </div>
              <Badge variant={selectedEmp.status === 'active' ? 'green' : 'gray'}>
                {selectedEmp.status === 'active' ? 'Đang làm việc' : 'Tạm nghỉ'}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-[10px] text-[13px]">
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Số CCCD:</div>
                <div className="font-medium text-[#18181a] mt-[2px]">
                  <PIIMaskedField targetType="employee" customerId={selectedEmp.id} maskedValue={selectedEmp.cccd} />
                </div>
              </div>
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Phòng ban & Cấp bậc:</div>
                <div className="font-medium text-[#18181a] mt-[2px]">
                  {selectedEmp.id === 1 || selectedEmp.tier === '—' || selectedEmp.level?.toLowerCase().includes('founder')
                    ? `${selectedEmp.level} (Tài khoản điều khiển)`
                    : `Ban ${selectedEmp.dept} · ${selectedEmp.level} (${selectedEmp.tier})`}
                </div>
              </div>
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Lương cơ bản hàng tháng:</div>
                <div className="font-semibold text-[#18181a] mt-[2px]">
                  {selectedEmp.id === 1 || selectedEmp.tier === '—' || selectedEmp.level?.toLowerCase().includes('founder') ? '—' : formatVNĐ(selectedEmp.salary)}
                </div>
              </div>
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Tỷ lệ Hoa hồng / Phụ cấp:</div>
                <div className="font-semibold text-[#166a45] mt-[2px]">
                  {selectedEmp.id === 1 || selectedEmp.tier === '—' || selectedEmp.level?.toLowerCase().includes('founder') ? '—' : selectedEmp.commission_rate}
                </div>
              </div>
            </div>

            <div className="pt-[6px] flex justify-between items-center border-t border-[#e4e3de]">
              <div className="flex items-center gap-[6px]">
                {selectedEmp.id !== 1 && selectedEmp.tier !== '—' && !selectedEmp.level?.toLowerCase().includes('founder') && (
                  <Button
                    size="xs"
                    variant={selectedEmp.status === 'active' ? 'secondary' : 'primary'}
                    onClick={() => {
                      handleToggleStatus(selectedEmp.id);
                      setSelectedEmp({
                        ...selectedEmp,
                        status: selectedEmp.status === 'active' ? 'leave' : 'active',
                      });
                    }}
                  >
                    {selectedEmp.status === 'active' ? 'Khóa tài khoản' : 'Kích hoạt lại'}
                  </Button>
                )}
                {selectedEmp.id !== 1 && selectedEmp.tier !== '—' && !selectedEmp.level?.toLowerCase().includes('founder') && (
                  <Button
                    size="xs"
                    variant="danger"
                    onClick={() => handleDeleteEmployee(selectedEmp)}
                  >
                    Xóa nhân sự
                  </Button>
                )}
              </div>
              <Button onClick={() => setSelectedEmp(null)}>Đóng</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL BẢNG QUY CHẾ HOA HỒNG & ĐIỀU KIỆN BAN SALE (10 CẤP) */}
      {showPolicyModal && (
        <Modal
          isOpen={showPolicyModal}
          onClose={() => setShowPolicyModal(false)}
          title="Bảng Quy Định Lương & Hoa Hồng Ban Sale (Sale 1 - 5 & Sale Leader 1 - 5)"
          maxWidth="max-w-[1150px]"
        >
          <div className="space-y-[14px]">
            <p className="text-[12.5px] text-[#52524e]">
              Chi tiết tỷ lệ hoa hồng cá nhân, hoa hồng đội nhóm, điều kiện đạt được thăng cấp và ngưỡng sàn duy trì theo chính sách công ty.
            </p>

            <div className="overflow-x-auto border border-[#e4e3de] rounded-[8px]">
              <table className="w-full text-left text-[12.5px] border-collapse min-w-[980px]">
                <thead>
                  <tr className="border-b border-[#e4e3de]">
                    <th className="py-2.5 px-3 bg-[#e8f0fb] font-bold text-[#1a5fa8] border-r border-[#e4e3de] w-[130px]">
                      VỊ TRÍ
                    </th>
                    {SALE_CAREER_POLICY.map((item, idx) => (
                      <th
                        key={idx}
                        className={`py-2.5 px-2.5 text-center font-bold border-r border-[#e4e3de] ${
                          item.tier === 'Cấp 2' ? 'bg-[#fef0db] text-[#b97318]' : 'bg-[#e8f0fb] text-[#1a5fa8]'
                        }`}
                      >
                        {item.position}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e4e3de]">
                  {/* DÒNG 1: HOA HỒNG */}
                  <tr>
                    <td className="py-3 px-3 font-bold text-[#b93030] bg-[#fafaf8] border-r border-[#e4e3de]">
                      Hoa hồng
                    </td>
                    {SALE_CAREER_POLICY.map((item, idx) => (
                      <td
                        key={idx}
                        className={`py-3 px-2.5 text-center font-semibold border-r border-[#e4e3de] text-[12px] ${
                          item.tier === 'Cấp 2' ? 'bg-[#fffaf0] text-[#18181a]' : 'bg-[#f8faff] text-[#18181a]'
                        }`}
                      >
                        {item.commission}
                      </td>
                    ))}
                  </tr>

                  {/* DÒNG 2: ĐIỀU KIỆN ĐẠT ĐƯỢC */}
                  <tr>
                    <td className="py-3 px-3 font-bold text-[#166a45] bg-[#fafaf8] border-r border-[#e4e3de]">
                      Điều kiện đạt được
                    </td>
                    {SALE_CAREER_POLICY.map((item, idx) => (
                      <td
                        key={idx}
                        className="py-3 px-2.5 text-center border-r border-[#e4e3de] text-[11.5px] text-[#52524e] leading-snug"
                      >
                        {item.achieveCondition}
                      </td>
                    ))}
                  </tr>

                  {/* DÒNG 3: ĐIỀU KIỆN KHÔNG ĐẠT */}
                  <tr>
                    <td className="py-3 px-3 font-bold text-[#b97318] bg-[#fafaf8] border-r border-[#e4e3de]">
                      Điều kiện không đạt
                    </td>
                    {SALE_CAREER_POLICY.map((item, idx) => (
                      <td
                        key={idx}
                        className="py-3 px-2.5 text-center border-r border-[#e4e3de] text-[11.5px] text-[#b93030] font-medium leading-snug"
                      >
                        <div>{item.failCondition}</div>
                        {item.notes && (
                          <div className="text-[10px] text-[#8f8f8a] mt-0.5 italic">{item.notes}</div>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={() => setShowPolicyModal(false)}>
                Đóng Bảng Quy Chế
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

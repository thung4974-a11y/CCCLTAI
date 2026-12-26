import { formatVNĐ } from '../../utils/format';
import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useEmployees } from '../../context/EmployeeContext';

export default function LeaderProfile() {
  const { user, updateProfile } = useAuth();
  const { toast } = useToast();
  const { employees, fetchEmployees } = useEmployees();

  useEffect(() => {
    fetchEmployees();
  }, []);

  const isHDV = user?.role === 'lead_hdv';
  const foundEmp = employees.find((e) =>
    e.email === user?.email || e.id === user?.id
  );

  const currentLeader = foundEmp || {
    id: user?.id || 0,
    name: user?.full_name || 'Trưởng ban',
    av: user?.avatar_initials || (user?.full_name ? user.full_name.trim().split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase() : 'LD'),
    cccd: user?.citizen_id_masked || 'Chưa cập nhật',
    dept: isHDV ? ('HDV' as const) : ('Sale' as const),
    department: user?.department || (isHDV ? 'Ban Hướng Dẫn' : 'Ban Kinh Doanh'),
    tier: 'Cấp 2' as const,
    level: user?.level || (isHDV ? 'HDV Leader' : 'Sale Leader'),
    joined: user?.joined_date || 'Chưa cập nhật',
    status: 'active' as const,
    salary: ((user as any)?.custom_base_salary !== null && (user as any)?.custom_base_salary !== undefined) ? Number((user as any)?.custom_base_salary) : 0,
    commission_rate: isHDV ? '350k/tour + phụ cấp lead' : '8% (cá nhân) + 2% (đội nhóm)',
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

  const userTeamName = currentLeader.team_name || currentLeader.team || user?.team_name;
  const userTeamId = currentLeader.team_id || user?.team_id;

  const teamMembers = employees.filter((e) => {
    if (userTeamId && e.team_id === userTeamId) return true;
    if (userTeamName && (e.team_name === userTeamName || e.team === userTeamName)) return true;
    return e.dept === (isHDV ? 'HDV' : 'Sale') && e.tier === 'Cấp 1';
  });

  const [showEditModal, setShowEditModal] = useState(false);
  const [fullName, setFullName] = useState(currentLeader.name);
  const [phone, setPhone] = useState(currentLeader.phone);
  const [email, setEmail] = useState(currentLeader.email);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || currentLeader.name);
      setPhone(user.phone || currentLeader.phone);
      setEmail(user.email || currentLeader.email);
    }
  }, [user, foundEmp]);

  const handleSaveInfo = async () => {
    setSaving(true);
    try {
      await updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
      });
      await fetchEmployees();
      toast.success('Đã cập nhật thông tin cá nhân thành công!');
      setShowEditModal(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Có lỗi xảy ra khi lưu thông tin.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E2E8E3] gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#17201A] tracking-tight">
            Hồ sơ Cá nhân & Chế độ Đãi ngộ {currentLeader.name}
          </h1>
          <p className="text-xs sm:text-sm text-[#66736A] mt-0.5">
            Thông tin chi tiết tài khoản Trưởng ban (Leader), chức danh, mức lương cứng và hoa hồng quản lý
          </p>
        </div>

        <Button variant="secondary" onClick={() => setShowEditModal(true)}>
          Chỉnh sửa thông tin
        </Button>
      </div>

      {/* HEADER PROFILE CARD */}
      <div className="flex flex-col md:flex-row gap-4 items-start p-5 bg-white border border-[#E2E8E3] rounded-xl shadow-xs">
        <div className="w-16 h-16 rounded-full bg-[#DCFCE7] text-[#166534] text-xl font-bold flex items-center justify-center shrink-0 border border-[#166534]/20">
          {currentLeader.av}
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-bold text-[#17201A]">
              {currentLeader.name}
            </h2>
            <Badge variant="green">{currentLeader.level}</Badge>
            <Badge variant="amber">Cấp 2: Trưởng ban Quản lý</Badge>
          </div>
          <p className="text-xs text-[#66736A] mt-1">
            Phụ trách {isHDV ? 'Ban Hướng Dẫn Viên' : 'Ban Kinh Doanh (Sale)'} · Quản lý trực tiếp {teamMembers.length} nhân sự
          </p>
          <div className="flex flex-wrap gap-[16px] text-[12.5px] text-[#8f8f8a] mt-[10px]">
            <span>📧 {currentLeader.email}</span>
            <span>📞 {currentLeader.phone}</span>
            <span>Ngày vào: {currentLeader.joined}</span>
          </div>
        </div>
      </div>

      {/* 2 COLUMNS: INFO & RIGHTS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card title="Thông tin Hợp đồng & Đãi ngộ">
          <div className="divide-y divide-[#E2E8E3] text-xs">
            <div className="flex justify-between py-3 items-center">
              <span className="text-[#66736A]">Số CCCD:</span>
              <span className="font-medium text-[#17201A]">
                <PIIMaskedField targetType="employee" customerId={currentLeader.id} maskedValue={currentLeader.cccd} />
              </span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Lương cứng cố định:</span>
              <span className="font-bold text-[#17201A] tabular-nums">
                {currentLeader.salary.toLocaleString('vi-VN')} / tháng
              </span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Cơ chế hoa hồng:</span>
              <span className="font-bold text-[#166534]">{currentLeader.commission_rate}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Đội nhóm quản lý:</span>
              <span className="font-semibold text-[#17201A]">{userTeamName || 'Chưa phân đội'}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-[#66736A]">Quyền hạn cấp bậc:</span>
              <Badge variant="blue">Cấp 2 · Phê duyệt & Đề xuất</Badge>
            </div>
          </div>
        </Card>

        <Card title="Quyền hạn Trưởng ban (Leader - Cấp 2)">
          <div className="space-y-2.5 text-xs text-[#52524E]">
            <div className="flex items-start gap-2">
              <span className="text-[#166534] font-bold">✓</span>
              <span><strong>Xem doanh thu & dữ liệu đội nhóm:</strong> Theo dõi hiệu suất kinh doanh/dẫn tour của các thành viên trực thuộc.</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-[#166534] font-bold">✓</span>
              <span><strong>Đề xuất thăng cấp:</strong> Đánh giá và tạo đề xuất thăng cấp bậc cho nhân sự Cấp 1 lên Founder duyệt.</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-[#166534] font-bold">✓</span>
              <span><strong>Báo cáo tổng kết tour:</strong> Xuất báo cáo doanh thu, chi phí và hoa hồng của các tour phụ trách.</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-[#166534] font-bold">✓</span>
              <span><strong>Minh bạch tài chính:</strong> Xem chi tiết bảng lương cá nhân và bảng lương thành viên trong đội.</span>
            </div>
          </div>
        </Card>
      </div>

      {/* EDIT MODAL */}
      {showEditModal && (
        <Modal
          isOpen={showEditModal}
          onClose={() => setShowEditModal(false)}
          title="Chỉnh Sửa Thông Tin Trưởng Ban"
        >
          <div className="space-y-[12px]">
            <Input
              label="Họ và tên"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              label="Số điện thoại"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              label="Email liên hệ"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <div className="flex justify-end gap-[8px] pt-[6px]">
              <Button variant="primary" onClick={handleSaveInfo} disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu Thay Đổi'}
              </Button>
              <Button onClick={() => setShowEditModal(false)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

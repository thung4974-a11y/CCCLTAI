import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useEmployees } from '../../context/EmployeeContext';

export default function FounderProfile() {
  const { user, updateProfile } = useAuth();
  const { toast } = useToast();
  const { employees } = useEmployees();

  const [showEditModal, setShowEditModal] = useState(false);
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || '');
      setPhone(user.phone || '');
      setEmail(user.email || '');
    }
  }, [user]);

  const userInitials = user?.avatar_initials || (user?.full_name ? user.full_name.trim().split(' ').map((w) => w[0]).slice(-2).join('').toUpperCase() : 'FD');

  const handleSaveInfo = async () => {
    setSaving(true);
    try {
      await updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
      });
      toast.success('Đã cập nhật thông tin cá nhân của Founder thành công!');
      setShowEditModal(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Có lỗi xảy ra khi lưu thông tin.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between mb-[22px] gap-[8px]">
        <div>
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            Hồ sơ Nhà Sáng Lập & Quản Trị Hệ Thống
          </h1>
        </div>

        <Button variant="secondary" onClick={() => setShowEditModal(true)}>
          Chỉnh sửa thông tin
        </Button>
      </div>

      {/* HEADER PROFILE CARD */}
      <div className="flex flex-col md:flex-row gap-[18px] items-start p-[20px] bg-white border border-[#e4e3de] rounded-[10px] shadow-sm">
        <div className="w-[64px] h-[64px] rounded-full bg-[#166a45] text-white text-[20px] font-bold flex items-center justify-center shrink-0 shadow-sm">
          {userInitials}
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-[10px] flex-wrap">
            <h2 className="font-sans text-[22px] font-semibold text-[#18181a]">
              {user?.full_name || 'Nhà Sáng Lập'}
            </h2>
            <Badge variant="green">Founder & Ban Giám Đốc</Badge>
            <Badge variant="red">Toàn Quyền Cấp 3</Badge>
          </div>
          <p className="text-[13px] text-[#52524e] mt-[4px]">
            Điều hành Công ty Du lịch Mắt Xanh Việt Nam · Quản lý toàn bộ {employees.length} nhân sự hệ thống
          </p>
          <div className="flex flex-wrap gap-[16px] text-[12.5px] text-[#8f8f8a] mt-[10px]">
            <span>📧 {user?.email || 'Chưa cập nhật'}</span>
            <span>📞 {user?.phone || 'Chưa cập nhật'}</span>
            <span>Trụ sở chính: Hà Nội, Việt Nam</span>
          </div>
        </div>
      </div>

      {/* 2 COLUMNS: INFO & PRIVILEGES */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-[14px]">
        <Card title="Thông tin quản trị viên">
          <div className="divide-y divide-[#e4e3de] text-[13px]">
            <div className="flex justify-between py-[10px]">
              <span className="text-[#8f8f8a]">Vai trò hệ thống:</span>
              <span className="font-semibold text-[#166a45]">Founder / Super Admin</span>
            </div>
            <div className="flex justify-between py-[10px]">
              <span className="text-[#8f8f8a]">Email đăng nhập:</span>
              <span className="font-medium text-[#18181a]">{user?.email || 'Chưa cập nhật'}</span>
            </div>
            <div className="flex justify-between py-[10px]">
              <span className="text-[#8f8f8a]">Số điện thoại:</span>
              <span className="font-medium text-[#18181a]">{user?.phone || 'Chưa cập nhật'}</span>
            </div>
            <div className="flex justify-between py-[10px]">
              <span className="text-[#8f8f8a]">Số nhân sự dưới quyền:</span>
              <span className="font-semibold text-[#18181a]">{employees.length} nhân sự</span>
            </div>
            <div className="flex justify-between py-[10px]">
              <span className="text-[#8f8f8a]">Tình trạng tài khoản:</span>
              <Badge variant="green">Đang hoạt động · Bảo mật 2 lớp</Badge>
            </div>
          </div>
        </Card>

        <Card title="Quyền hạn Tối cao (Cấp 3)">
          <div className="space-y-[10px] text-[12.5px] text-[#52524e]">
            <div className="flex items-start gap-[8px]">
              <span className="text-[#166a45] font-bold">✓</span>
              <span><strong>Điều chỉnh Lương & Hoa hồng:</strong> Toàn quyền thiết lập lương cứng cố định và tỷ lệ hoa hồng từng cá nhân.</span>
            </div>
            <div className="flex items-start gap-[8px]">
              <span className="text-[#166a45] font-bold">✓</span>
              <span><strong>Phê duyệt đề xuất thăng cấp:</strong> Quyết định bổ nhiệm nhân viên lên bậc Leader hoặc cấp cao hơn.</span>
            </div>
            <div className="flex items-start gap-[8px]">
              <span className="text-[#166a45] font-bold">✓</span>
              <span><strong>Quản lý Bảng giá & Tuyến tour:</strong> Toàn quyền thiết lập giá niêm yết và lịch trình các tuyến tour.</span>
            </div>
            <div className="flex items-start gap-[8px]">
              <span className="text-[#166a45] font-bold">✓</span>
              <span><strong>Phê duyệt Chi phí & Bảng lương:</strong> Kiểm soát toàn bộ dòng tiền thu chi của doanh nghiệp.</span>
            </div>
          </div>
        </Card>
      </div>

      {/* EDIT MODAL */}
      {showEditModal && (
        <Modal
          isOpen={showEditModal}
          onClose={() => setShowEditModal(false)}
          title="Chỉnh Sửa Thông Tin Founder"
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

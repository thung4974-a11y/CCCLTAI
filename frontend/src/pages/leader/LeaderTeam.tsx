import React, { useState, useEffect } from 'react';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Input, Select } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useEmployees, Employee } from '../../context/EmployeeContext';
import { teamsApi } from '../../lib/api';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { Users, Clock, ShieldAlert, CheckCircle2, UserPlus } from 'lucide-react';

export default function LeaderTeam() {
  const currentMonth = getVietnamDateInfo().month;
  const { user } = useAuth();
  const { toast } = useToast();
  const { employees, submitPromotionProposal, fetchEmployees } = useEmployees();

  const isStaff = user?.role === 'nv_sale' || user?.role === 'nv_hdv';
  const isHDV = user?.role?.includes('hdv');
  const teamDept = isHDV ? 'HDV' : 'Sale';

  const [teams, setTeams] = useState<any[]>([]);
  const [liveMembers, setLiveMembers] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [selectedMember, setSelectedMember] = useState<any | null>(null);
  const [permMember, setPermMember] = useState<any | null>(null);
  const [showAddMember, setShowAddMember] = useState(false);
  const [selectedUnassignedUserId, setSelectedUnassignedUserId] = useState<string>('');

  // Promotion State
  const [propLevel, setPropLevel] = useState(isHDV ? 'HDV Junior' : 'Sale 2');
  const [propReason, setPropReason] = useState('Đạt vượt chỉ tiêu doanh thu và hoàn thành xuất sắc nhiệm vụ');

  const currentUserEmp = employees.find((e) => e.email === user?.email || e.id === user?.id);
  const rawTeamId = user?.team_id || currentUserEmp?.team_id;
  const rawTeamName = user?.team_name || currentUserEmp?.team_name || currentUserEmp?.team;

  const hasAssignedTeam = Boolean(
    rawTeamId ||
      (rawTeamName && rawTeamName !== 'Chưa phân nhóm' && rawTeamName !== 'Chưa nhóm')
  );

  const fetchTeamData = async () => {
    try {
      setLoadingMembers(true);
      const teamsRes = await teamsApi.list();
      const teamList = teamsRes.data?.data;
      if (Array.isArray(teamList)) {
        setTeams(teamList);

        // Determine target team for leader or staff
        let myTeam = null;
        if (rawTeamId) {
          myTeam = teamList.find((t) => t.id === rawTeamId);
        }
        if (!myTeam && user?.id) {
          myTeam = teamList.find((t) => t.leader_id === user.id);
        }
        if (!myTeam && rawTeamName && rawTeamName !== 'Chưa phân nhóm') {
          myTeam = teamList.find((t) => t.name === rawTeamName);
        }
        if (!myTeam && !isStaff) {
          myTeam = teamList.find((t) => t.dept === teamDept);
        }

        if (myTeam) {
          const membersRes = await teamsApi.getMembers(myTeam.id);
          if (Array.isArray(membersRes.data?.data)) {
            setLiveMembers(membersRes.data.data);
          }
        }
      }
    } catch (err) {
      console.warn('Error fetching team data:', err);
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    fetchEmployees();
    fetchTeamData();
  }, [user?.id, rawTeamId]);

  // Find leader's team object
  const leaderTeam = teams.find(
    (t) => t.id === rawTeamId || t.leader_id === user?.id || t.name === rawTeamName || (!isStaff && t.dept === teamDept)
  ) || teams[0];

  const currentTeamName = leaderTeam?.name || (hasAssignedTeam ? rawTeamName : null);
  const resolvedTeamId = leaderTeam?.id || rawTeamId;

  // Filter unassigned staff in this department for the Leader's add dropdown
  const unassignedStaffList = employees.filter((emp) => {
    const deptMatches = emp.dept === teamDept || (emp.department && emp.department.includes(teamDept));
    const isUnassigned = !emp.team_id || emp.team === 'Chưa phân nhóm' || emp.team === 'Chưa nhóm';
    const notMyself = emp.id !== user?.id && emp.email !== user?.email;
    const notAlreadyInTeam = !liveMembers.some((m) => m.id === emp.id);
    const isActive = emp.status === 'active';
    return deptMatches && isUnassigned && notMyself && notAlreadyInTeam && isActive;
  });

  const handleOpenPromotionModal = (m: any) => {
    setPermMember(m);
    if (m.dept === 'Sale' || teamDept === 'Sale') {
      if (m.level === 'Sale 1') setPropLevel('Sale 2');
      else if (m.level === 'Sale 2') setPropLevel('Sale 3');
      else if (m.level === 'Sale 3') setPropLevel('Sale 4');
      else if (m.level === 'Sale 4') setPropLevel('Sale 5');
      else if (m.level === 'Sale 5') setPropLevel('Sale Leader 1');
      else setPropLevel('Sale Leader 2');
    } else {
      if (m.level === 'HDV Fresher') setPropLevel('HDV Junior');
      else if (m.level === 'HDV Junior') setPropLevel('HDV Senior');
      else setPropLevel('HDV Leader');
    }
  };

  const handleProposePromotion = () => {
    if (!permMember) return;
    submitPromotionProposal(
      permMember.id,
      propLevel,
      propReason,
      user?.full_name || (isHDV ? 'HDV Leader' : 'Sale Leader')
    );
    toast.success(
      `Đã gửi phiếu đề xuất thăng cấp cho [${permMember.full_name || permMember.name}] lên [${propLevel}] đến Founder xét duyệt!`
    );
    setPermMember(null);
  };

  const handleRequestAddMember = async () => {
    if (!resolvedTeamId) {
      toast.warning('Chưa xác định được đội nhóm. Vui lòng liên hệ Admin để tạo đội nhóm trước!');
      return;
    }
    if (!selectedUnassignedUserId) {
      toast.warning('Vui lòng chọn nhân sự chưa vào đội nào!');
      return;
    }

    try {
      const res = await teamsApi.addMember(resolvedTeamId, selectedUnassignedUserId);
      toast.success(
        res.data?.message || 'Đã gửi đề xuất thêm thành viên vào đội tới Admin/Founder phê duyệt!'
      );
      setSelectedUnassignedUserId('');
      setShowAddMember(false);
      fetchTeamData();
      fetchEmployees();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Lỗi khi gửi yêu cầu thêm thành viên.');
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. EMPTY STATE: For Staff without any team assignment
  // ─────────────────────────────────────────────────────────────────────────────
  if (isStaff && !hasAssignedTeam) {
    return (
      <div className="space-y-[18px]">
        <div className="mb-[22px]">
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            Đội nhóm của tôi
          </h1>
          <p className="text-[12.5px] text-[#8f8f8a] mt-[2px]">
            Trực thuộc {isHDV ? 'Ban Hướng Dẫn Viên' : 'Ban Kinh Doanh (Sale)'}
          </p>
        </div>

        <div className="bg-white border border-[#e4e3de] rounded-[12px] p-8 text-center space-y-4 max-w-xl mx-auto shadow-xs">
          <div className="w-16 h-16 bg-[#FEF3C7] text-[#D97706] rounded-full flex items-center justify-center mx-auto text-2xl">
            <Users className="w-8 h-8" />
          </div>
          <div>
            <h2 className="text-[17px] font-bold text-[#18181a]">
              Bạn chưa được phân bổ vào đội nhóm nào
            </h2>
            <p className="text-[13px] text-[#6B7280] mt-2 leading-relaxed">
              Tài khoản của bạn (<strong>{user?.full_name}</strong>) hiện chưa được xếp vào đội nhóm nào trực thuộc {isHDV ? 'Ban Hướng Dẫn Viên' : 'Ban Kinh Doanh'}.
              <br />
              Vui lòng liên hệ <strong>Trưởng ban</strong> hoặc <strong>Founder / Quản trị viên</strong> để được thêm vào đội nhóm.
            </p>
          </div>

          <div className="bg-[#FAF9F5] p-4 rounded-lg border border-[#E5E7EB] text-xs text-left grid grid-cols-2 gap-3 text-[#374151]">
            <div>
              <span className="text-[#8f8f8a]">Họ tên:</span>{' '}
              <strong className="text-[#18181a]">{user?.full_name}</strong>
            </div>
            <div>
              <span className="text-[#8f8f8a]">Phòng ban:</span>{' '}
              <strong className="text-[#18181a]">{isHDV ? 'Ban Hướng Dẫn Viên' : 'Ban Sale'}</strong>
            </div>
            <div>
              <span className="text-[#8f8f8a]">Cấp bậc:</span>{' '}
              <strong className="text-[#18181a]">{currentUserEmp?.level || user?.level || 'Nhân viên'}</strong>
            </div>
            <div>
              <span className="text-[#8f8f8a]">Trạng thái:</span>{' '}
              <span className="text-[#166a45] font-semibold">Đang làm việc</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. MAIN TEAM VIEW (Staff in a team OR Leaders managing a team)
  // ─────────────────────────────────────────────────────────────────────────────
  const displayMembers = liveMembers.length > 0
    ? liveMembers
    : employees.filter((e) => {
        if (resolvedTeamId && e.team_id === resolvedTeamId) return true;
        if (currentTeamName && (e.team_name === currentTeamName || e.team === currentTeamName)) return true;
        return false;
      });

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between mb-[22px] gap-[8px]">
        <div>
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            {isStaff
              ? `Đội nhóm của tôi — ${currentTeamName || 'Đội nhóm kinh doanh'}`
              : `Quản lý Đội nhóm — ${currentTeamName || (isHDV ? 'Đội HDV' : 'Nhóm Kinh Doanh')}`}
          </h1>
        </div>

        {!isStaff && (
          <Button variant="primary" onClick={() => setShowAddMember(true)}>
            + Thêm thành viên vào nhóm
          </Button>
        )}
      </div>

      {/* TEAM MEMBERS TABLE */}
      <div className="bg-white border border-[#e4e3de] rounded-[10px] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {displayMembers.length === 0 ? (
            <div className="text-center py-10 text-[#8f8f8a] text-xs">
              Chưa có thành viên nào trong đội nhóm này.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#fafaf8] border-b border-[#e4e3de] text-[#8f8f8a]">
                  <th className="py-2.5 px-3">Thành viên</th>
                  <th className="py-2.5 px-3">Cấp bậc</th>
                  <th className="py-2.5 px-3">Trạng thái</th>
                  <th className="py-2.5 px-3">{isHDV ? 'Số Tour dẫn' : `Đơn chốt T${currentMonth}`}</th>
                  {!isStaff && <th className="py-2.5 px-3">Lương cứng</th>}
                  {!isStaff && <th className="py-2.5 px-3">{`Thực nhận T${currentMonth}`}</th>}
                  <th className="py-2.5 px-3">Doanh thu</th>
                  <th className="py-2.5 px-3">Hoa hồng</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e3de]">
                {displayMembers.map((m) => {
                  const isPending = m.membership_status === 'pending';
                  const initials = m.avatar_initials || m.av || m.full_name?.split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase() || 'NV';
                  const memberName = m.full_name || m.name;

                  return (
                    <tr key={`${m.id}_${m.membership_status || 'active'}`} className="hover:bg-[#f5f4f0] transition-colors">
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-[9px]">
                          <div className="w-[30px] h-[30px] rounded-full bg-[#e6f4ee] text-[#166a45] text-[11px] font-bold flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                          <div>
                            <div className="font-medium text-[#18181a] flex items-center gap-1.5">
                              <span>{memberName}</span>
                              {isPending && (
                                <span className="text-[10px] bg-amber-100 text-amber-800 font-semibold px-1.5 py-0.5 rounded">
                                  Chờ duyệt
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-semibold text-[#18181a]">{m.level}</span>
                      </td>
                      <td className="py-3 px-3">
                        {isPending ? (
                          <Badge variant="amber" size="xs">
                            Chờ Admin duyệt
                          </Badge>
                        ) : (
                          <Badge variant={m.status === 'active' ? 'green' : 'gray'}>
                            {m.status === 'active' ? 'Đang làm việc' : 'Tạm nghỉ'}
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-3 font-semibold text-[#18181a]">
                        {isHDV ? `${m.tours || 0} tour` : `${m.deals || 0} đơn`}
                      </td>
                      {!isStaff && (
                        <td className="py-3 px-3 font-medium">{formatVNĐ(m.salary)}</td>
                      )}
                      {!isStaff && (
                        <td className="py-3 px-3 font-semibold text-[#18181a]">
                          {formatVNĐ((m.salary || 0) + (m.bonus || 0))}
                        </td>
                      )}
                      <td className="py-3 px-3 font-semibold text-[#166a45]">
                        {formatVNĐ(m.revenue)}
                      </td>
                      <td className="py-3 px-3 font-medium text-[#18181a]">
                        {m.commission_rate || '8% (cá nhân)'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex justify-end gap-[4px]">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setSelectedMember(m)}
                          >
                            Xem
                          </Button>
                          {!isStaff && !isPending && (
                            <Button
                              size="xs"
                              variant="primary"
                              onClick={() => handleOpenPromotionModal(m)}
                            >
                              Đề xuất thăng cấp
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* MEMBER DETAIL MODAL */}
      {selectedMember && (
        <Modal
          isOpen={!!selectedMember}
          onClose={() => setSelectedMember(null)}
          title={`Hồ Sơ Thành Viên ${selectedMember.full_name || selectedMember.name}`}
        >
          <div className="space-y-[14px]">
            <div className="flex items-center gap-[12px] p-[12px] bg-[#f5f4f0] rounded-[8px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#166a45] text-white text-[15px] font-bold flex items-center justify-center">
                {selectedMember.avatar_initials || selectedMember.av || 'NV'}
              </div>
              <div className="flex-1">
                <div className="font-semibold text-[15px] text-[#18181a]">{selectedMember.full_name || selectedMember.name}</div>
                <div className="text-[12px] text-[#8f8f8a] flex items-center gap-[6px] mt-[1px]">
                  <span>{selectedMember.email}</span>
                  <span>·</span>
                  <span>{selectedMember.phone}</span>
                </div>
              </div>
              <Badge variant={selectedMember.status === 'active' ? 'green' : 'gray'}>
                {selectedMember.status === 'active' ? 'Đang làm việc' : 'Tạm nghỉ'}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-[10px] text-[13px]">
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Cấp bậc hiện tại:</div>
                <div className="font-semibold text-[#18181a] mt-[2px]">{selectedMember.level}</div>
              </div>
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Đội nhóm trực thuộc:</div>
                <div className="font-semibold text-[#18181a] mt-[2px]">{currentTeamName || selectedMember.team_name || 'Đội nhóm kinh doanh'}</div>
              </div>
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Doanh thu tháng:</div>
                <div className="font-semibold text-[#166a45] mt-[2px]">{formatVNĐ(selectedMember.revenue)}</div>
              </div>
              <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                <div className="text-[11px] text-[#8f8f8a]">Ngày tham gia:</div>
                <div className="font-medium text-[#18181a] mt-[2px]">{selectedMember.joined_date || selectedMember.joined || '01/01/2024'}</div>
              </div>
              {(!isStaff || selectedMember.email === user?.email) && (
                <>
                  <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                    <div className="text-[11px] text-[#8f8f8a]">Mức lương cứng:</div>
                    <div className="font-semibold text-[#166a45] mt-[2px]">{formatVNĐ(selectedMember.salary)}</div>
                  </div>
                  <div className="p-[10px] border border-[#e4e3de] rounded-[6px]">
                    <div className="text-[11px] text-[#8f8f8a]">Tỷ lệ hoa hồng / Phụ cấp:</div>
                    <div className="font-medium text-[#18181a] mt-[2px]">{selectedMember.commission_rate || '8%'}</div>
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end pt-[8px] border-t border-[#e4e3de]">
              <Button onClick={() => setSelectedMember(null)}>Đóng</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* PROPOSE PROMOTION MODAL */}
      {permMember && (
        <Modal
          isOpen={!!permMember}
          onClose={() => setPermMember(null)}
          title={`Đề Xuất Thăng Cấp ${permMember.full_name || permMember.name}`}
        >
          <div className="space-y-[12px]">
            <div className="p-[10px] bg-[#fef0db] rounded-[6px] text-[12.5px] text-[#b97318]">
              Thành viên hiện tại: <strong>{permMember.full_name || permMember.name}</strong> · Bậc hiện tại: <strong>{permMember.level}</strong>
            </div>

            {teamDept === 'Sale' ? (
              <Select
                label="Đề xuất thăng cấp lên *"
                value={propLevel}
                onChange={(e) => setPropLevel(e.target.value)}
              >
                <option value="Sale 2">Sale 2 (9% cá nhân · ĐK: 2,5tr DT)</option>
                <option value="Sale 3">Sale 3 (10% cá nhân · ĐK: 3tr DT + xây CTV)</option>
                <option value="Sale 4">Sale 4 (9% CN + 2% nhóm · ĐK: 3tr DT + 2s1)</option>
                <option value="Sale 5">Sale 5 (9.5% CN + 2.5% nhóm · ĐK: 9tr DT + 2s3)</option>
                <option value="Sale Leader 1 (sl1)">Sale Leader 1 (10% CN + 4% nhóm · ĐK: 2s4,5 + chỉ tiêu VP)</option>
                <option value="Sale Leader 2 (sl2)">Sale Leader 2 (10% CN + 5% nhóm · ĐK: duy trì chỉ tiêu)</option>
                <option value="Sale Leader 3 (sl3)">Sale Leader 3 (10% CN + 6% nhóm · ĐK: 4s4,5 + chỉ tiêu mới)</option>
              </Select>
            ) : (
              <Select
                label="Đề xuất thăng cấp lên *"
                value={propLevel}
                onChange={(e) => setPropLevel(e.target.value)}
              >
                <option value="HDV Junior">HDV Junior (Lương cứng 6.5M · 200k/tour)</option>
                <option value="HDV Senior">HDV Senior (Lương cứng 8.0M · 250k/tour)</option>
                <option value="HDV Leader">HDV Leader (Lương cứng 11.0M · 300k/tour + Lead)</option>
              </Select>
            )}

            <Input
              label="Lý do / Thành tích nổi bật *"
              value={propReason}
              onChange={(e) => setPropReason(e.target.value)}
            />

            <div className="flex justify-end gap-[8px] pt-[6px]">
              <Button
                variant="primary"
                onClick={handleProposePromotion}
              >
                Gửi Đề Xuất Đến Founder
              </Button>
              <Button onClick={() => setPermMember(null)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* LEADER ADD MEMBER MODAL (Select from unassigned staff & submit for Admin approval) */}
      {showAddMember && (
        <Modal
          isOpen={showAddMember}
          onClose={() => setShowAddMember(false)}
          title={`Đề xuất thêm thành viên vào ${currentTeamName || (isHDV ? 'Đội HDV' : 'Nhóm Sale')}`}
        >
          <div className="space-y-[14px]">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18181a]">
                Chọn nhân sự chưa phân đội *
              </label>
              <Select
                value={selectedUnassignedUserId}
                onChange={(e) => setSelectedUnassignedUserId(e.target.value)}
              >
                <option value="">-- Chọn nhân sự chưa vào đội nào --</option>
                {unassignedStaffList.length === 0 ? (
                  <option value="" disabled>
                    (Không còn nhân sự nào chưa phân đội trong {isHDV ? 'Ban HDV' : 'Ban Sale'})
                  </option>
                ) : (
                  unassignedStaffList.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.level} · {emp.email})
                    </option>
                  ))
                )}
              </Select>
            </div>

            <div className="flex justify-end gap-[8px] pt-[8px] border-t border-[#e4e3de]">
              <Button
                variant="primary"
                onClick={handleRequestAddMember}
                disabled={!selectedUnassignedUserId || unassignedStaffList.length === 0}
              >
                Gửi Đề Xuất Đến Admin
              </Button>
              <Button onClick={() => setShowAddMember(false)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

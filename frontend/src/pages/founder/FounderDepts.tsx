import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useEmployees, Employee } from '../../context/EmployeeContext';
import { teamsApi } from '../../lib/api';
import { Users, UserPlus, Trash2, Edit3, ShieldCheck } from 'lucide-react';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo, formatMonthYearDisplay } from '../../utils/scheduleFilter.util';

interface Department {
  name: string;
  dept: string;
  lead: string;
  count: number;
  revenue: number;
  expected_revenue?: number;
  paid_revenue?: number;
  debt_previous?: number;
  debt_in_period?: number;
  debt_total?: number;
  groups: string[];
}

interface TeamGroup {
  id: number;
  name: string;
  dept: string;
  lead: string;
  leader_id?: number | null;
  members: number;
  revenue: number;
  expected_revenue?: number;
  paid_revenue?: number;
  debt_previous?: number;
  debt_in_period?: number;
  debt_total?: number;
}

export default function FounderDepts() {
  const { toast, confirm } = useToast();
  const { user } = useAuth();
  const isOperations = user?.role === 'operations';
  const { employees, fetchEmployees } = useEmployees();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, true));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [depts, setDepts] = useState<Department[]>([]);
  const [groups, setGroups] = useState<TeamGroup[]>([]);
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [showAddGroupModal, setShowAddGroupModal] = useState(false);
  const [editingGroup, setEditingGroup] = useState<TeamGroup | null>(null);
  const [viewMembersGroup, setViewMembersGroup] = useState<TeamGroup | null>(null);
  const [teamMembersList, setTeamMembersList] = useState<any[]>([]);
  const [selectedAddUserId, setSelectedAddUserId] = useState<string>('');
  const [loading, setLoading] = useState(false);

  // New Group State
  const [gName, setGName] = useState('');
  const [gDept, setGDept] = useState('Sale');
  const [gLeadId, setGLeadId] = useState<string>('');

  const updateMonth = (newYm: string) => {
    setCurrentYm(newYm);
    saveFinanceMonthSession(newYm);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (newYm === 'tat-ca') {
        next.set('thang', 'tat-ca');
      } else {
        next.set('thang', newYm);
      }
      return next;
    }, { replace: true });
  };

  const handleToggleAll = () => {
    if (currentYm === 'tat-ca') {
      const vn = getVietnamDateInfo();
      updateMonth(vn.currentYm);
    } else {
      updateMonth('tat-ca');
    }
  };

  const handleResetToday = () => {
    setSelectedDate(null);
    const vn = getVietnamDateInfo();
    updateMonth(vn.currentYm);
  };

  const fetchPendingRequests = async () => {
    try {
      const res = await teamsApi.getRequests();
      if (Array.isArray(res.data?.data)) {
        setPendingRequests(res.data.data);
      }
    } catch (e) {
      console.warn('Error fetching pending team requests:', e);
    }
  };

  const fetchDeptsAndTeams = async (targetYm = currentYm) => {
    try {
      setLoading(true);
      const params = isOperations ? {} : { thang: targetYm };
      const [teamsRes, statsRes] = await Promise.all([
        teamsApi.list(params),
        teamsApi.getStats(params),
      ]);

      if (Array.isArray(teamsRes.data?.data)) {
        const mappedTeams: TeamGroup[] = teamsRes.data.data.map((t: any) => ({
          id: t.id,
          name: t.name,
          dept: t.dept || 'Sale',
          lead: t.leader_name || 'Chưa phân công',
          leader_id: t.leader_id,
          members: Number(t.members_count) || 0,
          revenue: Number(t.revenue) || 0,
          expected_revenue: Number(t.expected_revenue ?? t.revenue) || 0,
          paid_revenue: Number(t.paid_revenue) || 0,
          debt_previous: Number(t.debt_previous) || 0,
          debt_in_period: Number(t.debt_in_period) || 0,
          debt_total: Number(t.debt_total) || 0,
        }));
        setGroups(mappedTeams);
      }

      if (Array.isArray(statsRes.data?.data)) {
        setDepts(statsRes.data.data);
      }
    } catch (e) {
      console.warn('Teams and depts fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeptsAndTeams(currentYm);
  }, [currentYm]);

  useEffect(() => {
    fetchEmployees();
    fetchPendingRequests();
  }, []);

  const handleOpenMembersModal = async (group: TeamGroup) => {
    setViewMembersGroup(group);
    setSelectedAddUserId('');
    try {
      const params = isOperations ? {} : { thang: currentYm };
      const res = await teamsApi.getMembers(group.id, params);
      if (Array.isArray(res.data?.data)) {
        setTeamMembersList(res.data.data);
      }
    } catch (e) {
      console.warn('Error fetching team members:', e);
    }
  };

  const handleAddMemberToTeam = async () => {
    if (!viewMembersGroup || !selectedAddUserId) {
      toast.warning('Vui lòng chọn nhân viên để thêm vào đội!');
      return;
    }
    try {
      const res = await teamsApi.addMember(viewMembersGroup.id, selectedAddUserId);
      toast.success(res.data?.message || 'Đã thêm nhân viên vào đội nhóm thành công!');
      setSelectedAddUserId('');
      const params = isOperations ? {} : { thang: currentYm };
      const membersRes = await teamsApi.getMembers(viewMembersGroup.id, params);
      if (Array.isArray(membersRes.data?.data)) {
        setTeamMembersList(membersRes.data.data);
      }
      fetchDeptsAndTeams(currentYm);
      fetchEmployees();
      fetchPendingRequests();
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Lỗi khi thêm nhân viên vào đội.');
    }
  };

  const handleRemoveMemberFromTeam = async (userId: number) => {
    if (!viewMembersGroup) return;
    try {
      await teamsApi.removeMember(viewMembersGroup.id, userId);
      toast.success('Đã gỡ nhân viên khỏi đội nhóm.');
      const params = isOperations ? {} : { thang: currentYm };
      const res = await teamsApi.getMembers(viewMembersGroup.id, params);
      if (Array.isArray(res.data?.data)) {
        setTeamMembersList(res.data.data);
      }
      fetchDeptsAndTeams(currentYm);
      fetchEmployees();
      fetchPendingRequests();
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Lỗi khi xóa nhân viên khỏi đội.');
    }
  };

  const handleApproveRequest = async (requestId: number) => {
    try {
      const res = await teamsApi.approveRequest(requestId);
      toast.success(res.data?.message || 'Đã phê duyệt thành viên vào đội nhóm!');
      if (viewMembersGroup) {
        const params = isOperations ? {} : { thang: currentYm };
        const membersRes = await teamsApi.getMembers(viewMembersGroup.id, params);
        if (Array.isArray(membersRes.data?.data)) {
          setTeamMembersList(membersRes.data.data);
        }
      }
      fetchDeptsAndTeams(currentYm);
      fetchEmployees();
      fetchPendingRequests();
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Lỗi khi phê duyệt yêu cầu.');
    }
  };

  const handleRejectRequest = async (requestId: number) => {
    try {
      const res = await teamsApi.rejectRequest(requestId);
      toast.success(res.data?.message || 'Đã từ chối yêu cầu gia nhập đội.');
      if (viewMembersGroup) {
        const params = isOperations ? {} : { thang: currentYm };
        const membersRes = await teamsApi.getMembers(viewMembersGroup.id, params);
        if (Array.isArray(membersRes.data?.data)) {
          setTeamMembersList(membersRes.data.data);
        }
      }
      fetchDeptsAndTeams(currentYm);
      fetchEmployees();
      fetchPendingRequests();
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Lỗi khi từ chối yêu cầu.');
    }
  };

  const handleCreateGroup = async () => {
    if (!gName.trim()) {
      toast.warning('Vui lòng nhập tên đội nhóm!');
      return;
    }

    try {
      await teamsApi.create({
        name: gName.trim(),
        dept: gDept,
        leader_id: gLeadId ? parseInt(gLeadId, 10) : null,
      });
      toast.success('Đã tạo đội nhóm mới thành công!');
      setShowAddGroupModal(false);
      setGName('');
      setGLeadId('');
      fetchDeptsAndTeams();
      fetchEmployees();
    } catch (e) {
      toast.error('Lỗi khi tạo đội nhóm.');
    }
  };

  const handleUpdateGroup = async () => {
    if (!editingGroup) return;
    try {
      await teamsApi.update(editingGroup.id, {
        name: editingGroup.name,
        dept: editingGroup.dept,
        leader_id: editingGroup.leader_id || null,
      });
      toast.success('Đã cập nhật thông tin đội nhóm!');
      setEditingGroup(null);
      fetchDeptsAndTeams();
      fetchEmployees();
    } catch (e) {
      toast.error('Lỗi khi cập nhật đội nhóm.');
    }
  };

  const handleDeleteGroup = (id: number) => {
    confirm({
      title: 'Giải thể đội nhóm',
      message: 'Bạn có chắc chắn muốn giải thể đội nhóm này khỏi phòng ban?',
      confirmText: 'Xác nhận giải thể',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await teamsApi.delete(id);
          toast.success('Đã giải thể đội nhóm thành công!');
          fetchDeptsAndTeams();
          fetchEmployees();
        } catch (e) {
          toast.error('Lỗi khi xóa đội nhóm.');
        }
      },
    });
  };

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between mb-[22px] gap-[8px]">
        <div>
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            Quản lý Ban & Đội nhóm
          </h1>
        </div>

        <Button variant="primary" onClick={() => setShowAddGroupModal(true)}>
          + Thêm đội nhóm mới
        </Button>
      </div>

      {!isOperations && (
        <ScheduleMonthNavigator
          currentYm={currentYm}
          onChangeMonth={updateMonth}
          selectedDate={selectedDate}
          onSelectDate={(d) => setSelectedDate(d)}
          onResetToday={handleResetToday}
          onToggleAll={handleToggleAll}
          showAllButton={true}
        />
      )}

      {/* PENDING APPROVAL REQUESTS BANNER */}
      {pendingRequests.length > 0 && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-[10px] p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[#92400E] font-bold text-[13.5px] flex items-center gap-1.5">
              🔔 Có {pendingRequests.length} yêu cầu thêm thành viên vào đội đang chờ Founder duyệt!
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs bg-white rounded-lg border border-[#FDE68A]">
              <thead className="bg-[#FEF3C7] text-[#92400E]">
                <tr>
                  <th className="py-2 px-3">Nhân sự</th>
                  <th className="py-2 px-3">Cấp bậc</th>
                  <th className="py-2 px-3">Đội nhóm xin vào</th>
                  <th className="py-2 px-3">Trưởng nhóm đề xuất</th>
                  <th className="py-2 px-3">Thời gian</th>
                  <th className="py-2 px-3 text-right">Phê duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FDE68A]">
                {pendingRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-[#FFFDF5]">
                    <td className="py-2 px-3">
                      <div className="font-semibold text-[#18181a]">{req.user_name}</div>
                      <div className="text-[11px] text-[#8f8f8a]">{req.user_email}</div>
                    </td>
                    <td className="py-2 px-3">{req.user_level}</td>
                    <td className="py-2 px-3 font-medium text-[#18181a]">{req.team_name} (Ban {req.team_dept})</td>
                    <td className="py-2 px-3 text-[#52524e]">{req.requested_by_name}</td>
                    <td className="py-2 px-3 text-[#8f8f8a]">{req.created_at}</td>
                    <td className="py-2 px-3 text-right space-x-1.5">
                      <Button size="xs" variant="primary" onClick={() => handleApproveRequest(req.id)}>
                        Duyệt vào đội
                      </Button>
                      <Button size="xs" variant="danger" onClick={() => handleRejectRequest(req.id)}>
                        Từ chối
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3 DEPARTMENT CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-[14px]">
        {depts.map((b, i) => (
          <div key={i} className="bg-white border border-[#e4e3de] rounded-[10px] p-[18px] flex flex-col justify-between shadow-xs">
            <div>
              <div className="flex items-center justify-between mb-[12px]">
                <span className="text-[15px] font-semibold text-[#18181a]">{b.name}</span>
                {!isOperations && (
                  <Badge variant={b.dept === 'Sale' ? 'green' : b.dept === 'Media' ? 'blue' : 'amber'}>
                    {formatVNĐ(b.revenue)}
                  </Badge>
                )}
              </div>

              <div className="text-[12.5px] text-[#52524e] space-y-[4px]">
                <div>Trưởng ban: <strong className="text-[#18181a]">{b.lead}</strong></div>
                <div>Quy mô: <strong>{b.count} nhân sự</strong></div>
                {!isOperations && (
                  <div className="tabular-nums pt-0.5">
                    Đã thu: <strong className="text-[#166a45]">{formatVNĐ(b.paid_revenue || 0)}</strong> · Dư nợ khách:{' '}
                    <strong className="text-[#DC2626]">{formatVNĐ(b.debt_total || 0)}</strong>
                  </div>
                )}
              </div>

              <div className="mt-[12px] pt-[10px] border-t border-[#e4e3de]">
                <div className="text-[11px] font-semibold text-[#8f8f8a] uppercase mb-[6px]">
                  CÁC ĐỘI NHÓM TRỰC THUỘC:
                </div>
                <div className="space-y-[4px]">
                  {groups.filter((g) => g.dept === b.dept).length === 0 ? (
                    <p className="text-[11.5px] text-[#8f8f8a] italic">Chưa có đội nhóm nào</p>
                  ) : (
                    groups
                      .filter((g) => g.dept === b.dept)
                      .map((g) => (
                        <div
                          key={g.id}
                          onClick={() => handleOpenMembersModal(g)}
                          className="text-[12px] p-[6px_8px] bg-[#f5f4f0] hover:bg-[#e6f4ee] transition-colors rounded-[5px] flex justify-between items-center text-[#18181a] cursor-pointer gap-2"
                          title="Bấm để xem danh sách thành viên"
                        >
                          <span className="font-medium">{g.name} ({g.members} người)</span>
                          {!isOperations && (
                            <span className="text-right tabular-nums whitespace-nowrap">
                              <span className="text-[11px] text-[#166a45] font-semibold">{formatVNĐ(g.revenue)}</span>
                              <span className="text-[10.5px] text-[#DC2626] ml-1.5">· nợ {formatVNĐ(g.debt_total || 0)}</span>
                            </span>
                          )}
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* DETAILED TEAMS LIST */}
      <Card
        title="Danh sách tất cả đội nhóm vận hành"
      >
        {groups.length === 0 ? (
          <div className="text-center py-8 text-[#8f8f8a]">
            <p className="text-sm">Chưa có đội nhóm nào được tạo.</p>
          </div>
        ) : (
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de] text-[#8f8f8a]">
                <th className="py-2.5">Tên Đội Nhóm</th>
                <th className="py-2.5">Trực Thuộc Ban</th>
                <th className="py-2.5">Trưởng Nhóm</th>
                <th className="py-2.5">Số Thành Viên</th>
                {!isOperations && (
                  <>
                    <th className="py-2.5">
                      {currentYm === 'tat-ca'
                        ? 'Doanh thu'
                        : `Doanh thu tháng ${parseInt(currentYm.split('-')[1], 10)}/${currentYm.split('-')[0]}`}
                    </th>
                    <th className="py-2.5">Đã thu</th>
                    <th className="py-2.5">Dư nợ khách</th>
                  </>
                )}
                <th className="py-2.5 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {groups.map((g) => (
                <tr key={g.id} className="hover:bg-[#f5f4f0] transition-colors">
                  <td className="py-3 font-semibold text-[#18181a]">{g.name}</td>
                  <td className="py-3">
                    <Badge variant={g.dept === 'Sale' ? 'green' : g.dept === 'Media' ? 'blue' : 'amber'}>
                      Ban {g.dept}
                    </Badge>
                  </td>
                  <td className="py-3 text-[#52524e]">{g.lead}</td>
                  <td className="py-3">
                    <button
                      onClick={() => handleOpenMembersModal(g)}
                      className="text-[#166a45] font-semibold hover:underline cursor-pointer"
                    >
                      Thành viên ({g.members})
                    </button>
                  </td>
                  {!isOperations && (
                    <>
                      <td className="py-3 font-semibold text-[#166a45] tabular-nums">{formatVNĐ(g.revenue)}</td>
                      <td className="py-3 font-medium text-[#18181a] tabular-nums">{formatVNĐ(g.paid_revenue || 0)}</td>
                      <td className="py-3 font-semibold text-[#DC2626] tabular-nums">{formatVNĐ(g.debt_total || 0)}</td>
                    </>
                  )}
                  <td className="py-3 text-right space-x-2">
                    <button
                      onClick={() => setEditingGroup(g)}
                      className="text-xs font-semibold text-[#166a45] hover:underline cursor-pointer"
                    >
                      Sửa
                    </button>
                    <button
                      onClick={() => handleDeleteGroup(g.id)}
                      className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Xóa
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            {!isOperations && (
              <tfoot>
                <tr className="border-t-2 border-[#e4e3de] bg-[#fafaf8] font-bold text-[#18181a]">
                  <td colSpan={4} className="py-3 px-2">
                    {currentYm === 'tat-ca' ? 'Tổng doanh thu các đội' : 'Tổng doanh thu các đội trong tháng'}
                  </td>
                  <td className="py-3 text-[#166a45] tabular-nums">
                    {formatVNĐ(groups.reduce((s, g) => s + (g.revenue || 0), 0))}
                  </td>
                  <td className="py-3 text-[#18181a] tabular-nums">
                    {formatVNĐ(groups.reduce((s, g) => s + (g.paid_revenue || 0), 0))}
                  </td>
                  <td className="py-3 text-[#DC2626] tabular-nums">
                    {formatVNĐ(groups.reduce((s, g) => s + (g.debt_total || 0), 0))}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </Card>

      {/* CREATE GROUP MODAL */}
      {showAddGroupModal && (
        <Modal
          isOpen={showAddGroupModal}
          onClose={() => setShowAddGroupModal(false)}
          title="Thêm Đội Nhóm Mới"
        >
          <div className="space-y-[12px]">
            <Input
              label="Tên Đội Nhóm"
              placeholder="VD: Nhóm Bắc Sale 1"
              value={gName}
              onChange={(e) => setGName(e.target.value)}
            />

            <Select
              label="Trực thuộc Ban"
              value={gDept}
              onChange={(e) => setGDept(e.target.value)}
            >
              <option value="Sale">Ban Kinh Doanh (Sale)</option>
              <option value="HDV">Ban Hướng Dẫn Viên (HDV)</option>
              <option value="Media">Ban Truyền Thông (Media)</option>
            </Select>

            <Select
              label="Trưởng nhóm phụ trách"
              value={gLeadId}
              onChange={(e) => setGLeadId(e.target.value)}
            >
              <option value="">-- Chọn trưởng nhóm --</option>
              {employees
                .filter((emp) => emp.dept === gDept)
                .map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.level} - {emp.dept})
                  </option>
                ))}
            </Select>

            <div className="flex justify-end gap-[8px] pt-[6px]">
              <Button variant="primary" onClick={handleCreateGroup}>
                Tạo Đội Nhóm
              </Button>
              <Button onClick={() => setShowAddGroupModal(false)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* EDIT GROUP MODAL */}
      {editingGroup && (
        <Modal
          isOpen={!!editingGroup}
          onClose={() => setEditingGroup(null)}
          title={`Chỉnh sửa Đội Nhóm: ${editingGroup.name}`}
        >
          <div className="space-y-[12px]">
            <Input
              label="Tên Đội Nhóm"
              value={editingGroup.name}
              onChange={(e) => setEditingGroup({ ...editingGroup, name: e.target.value })}
            />

            <Select
              label="Trực thuộc Ban"
              value={editingGroup.dept}
              onChange={(e) => setEditingGroup({ ...editingGroup, dept: e.target.value })}
            >
              <option value="Sale">Ban Kinh Doanh (Sale)</option>
              <option value="HDV">Ban Hướng Dẫn Viên (HDV)</option>
              <option value="Media">Ban Truyền Thông (Media)</option>
            </Select>

            <Select
              label="Trưởng nhóm phụ trách"
              value={editingGroup.leader_id || ''}
              onChange={(e) =>
                setEditingGroup({
                  ...editingGroup,
                  leader_id: e.target.value ? parseInt(e.target.value, 10) : null,
                })
              }
            >
              <option value="">-- Chưa phân công --</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.level} - {emp.dept})
                </option>
              ))}
            </Select>

            <div className="flex justify-end gap-[8px] pt-[6px]">
              <Button variant="primary" onClick={handleUpdateGroup}>
                Lưu Thay Đổi
              </Button>
              <Button onClick={() => setEditingGroup(null)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* TEAM MEMBERS MANAGEMENT MODAL */}
      {viewMembersGroup && (
        <Modal
          isOpen={!!viewMembersGroup}
          onClose={() => setViewMembersGroup(null)}
          title={`Thành viên Đội Nhóm: ${viewMembersGroup.name} (Ban ${viewMembersGroup.dept})${currentYm === 'tat-ca' ? ' · Tất cả' : ` · ${formatMonthYearDisplay(currentYm)}`}`}
          maxWidth="max-w-[780px]"
        >
          <div className="space-y-4">
            {/* Add Member Bar */}
            <div className="flex gap-2 items-center p-3 bg-[#F7FAF7] rounded-lg border border-[#E2E8E3]">
              <div className="flex-1">
                <Select
                  value={selectedAddUserId}
                  onChange={(e) => setSelectedAddUserId(e.target.value)}
                  className="text-xs"
                >
                  <option value="">-- Chọn nhân sự thêm vào đội --</option>
                  {employees
                    .filter((emp) => {
                      const deptMatches = emp.dept === viewMembersGroup.dept || (emp.department && emp.department.includes(viewMembersGroup.dept));
                      const notInTeam = !teamMembersList.some((m) => m.id === emp.id);
                      return deptMatches && notInTeam;
                    })
                    .map((emp) => {
                      const isUnassigned = !emp.team_id || emp.team === 'Chưa phân nhóm' || emp.team === 'Chưa nhóm';
                      return (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} ({emp.level} · Ban {emp.dept} · Hiện tại: {isUnassigned ? 'Chưa phân nhóm' : emp.team})
                        </option>
                      );
                    })}
                </Select>
              </div>
              <Button size="sm" variant="primary" onClick={handleAddMemberToTeam}>
                + Thêm vào đội
              </Button>
            </div>

            {/* Member list table */}
            <div className="overflow-hidden border border-[#E2E8E3] rounded-lg">
              {teamMembersList.length === 0 ? (
                <div className="text-center py-6 text-xs text-[#8f8f8a]">
                  Chưa có thành viên nào trong đội này.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF9F5] border-b border-[#E2E8E3] text-[#8f8f8a]">
                    <tr>
                      <th className="py-2.5 px-3">Nhân sự</th>
                      <th className="py-2.5 px-3">Cấp bậc</th>
                      {!isOperations && <th className="py-2.5 px-3">Doanh thu</th>}
                      {!isOperations && <th className="py-2.5 px-3">Đã thu</th>}
                      {!isOperations && <th className="py-2.5 px-3">Dư nợ</th>}
                      {!isOperations && <th className="py-2.5 px-3">Hoa hồng</th>}
                      <th className="py-2.5 px-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E3]">
                    {teamMembersList.map((m) => (
                      <tr key={`${m.id}_${m.membership_status}`} className="hover:bg-[#F7FAF7]">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#18181a] flex items-center gap-1.5">
                            <span>{m.full_name}</span>
                            {m.status === 'inactive' && (
                              <Badge variant="gray" size="xs">Đã nghỉ</Badge>
                            )}
                            {m.membership_status === 'pending' && (
                              <Badge variant="amber" size="xs">
                                Chờ duyệt ({m.requested_by_name || 'Leader'})
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-[#8f8f8a]">{m.email}</div>
                        </td>
                        <td className="py-2.5 px-3">{m.level}</td>
                        {!isOperations && (
                          <td className="py-2.5 px-3 font-semibold text-[#166a45] tabular-nums">
                            {formatVNĐ(m.revenue)}
                          </td>
                        )}
                        {!isOperations && (
                          <td className="py-2.5 px-3 font-medium text-[#18181a] tabular-nums">
                            {formatVNĐ(m.paid_revenue || 0)}
                          </td>
                        )}
                        {!isOperations && (
                          <td className="py-2.5 px-3 font-semibold text-[#DC2626] tabular-nums">
                            {formatVNĐ(m.debt_total || 0)}
                          </td>
                        )}
                        {!isOperations && (
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#166a45] tabular-nums">
                              {formatVNĐ(Number(m.commission_amount || 0))}
                            </div>
                            <div className="text-[11px] text-[#66736A]">
                              {m.commission_rate || '8% (cá nhân)'}
                            </div>
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right space-x-1">
                          {m.membership_status === 'pending' ? (
                            <>
                              <Button
                                size="xs"
                                variant="primary"
                                onClick={() => handleApproveRequest(m.request_id)}
                              >
                                Duyệt
                              </Button>
                              <Button
                                size="xs"
                                variant="danger"
                                onClick={() => handleRejectRequest(m.request_id)}
                              >
                                Từ chối
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="xs"
                              variant="danger"
                              onClick={() => handleRemoveMemberFromTeam(m.id)}
                            >
                              Gỡ khỏi đội
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-[#E2E8E3]">
              <Button onClick={() => setViewMembersGroup(null)}>Đóng</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

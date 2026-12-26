import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useEmployees } from '../../context/EmployeeContext';

export default function LeaderOrgChart() {
  const { user } = useAuth();
  const { employees } = useEmployees();
  const isHDV = user?.role === 'lead_hdv';

  const leaderName = user?.full_name || (isHDV ? 'Trưởng ban Hướng Dẫn' : 'Trưởng ban Kinh Doanh');
  const leaderRole = isHDV ? 'Trưởng ban Hướng Dẫn Viên' : 'Trưởng ban Sale (Kinh Doanh)';

  const members = employees.filter((e) => {
    if (user?.team_id && e.team_id === user.team_id) return true;
    return e.dept === (isHDV ? 'HDV' : 'Sale') && e.tier === 'Cấp 1';
  });

  return (
    <div className="space-y-[18px]">
      <div className="mb-[22px]">
        <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
          Sơ đồ nhóm
        </h1>
        <p className="text-[12.5px] text-[#8f8f8a] mt-[2px]">
          Cấu trúc đội nhóm trực thuộc quyền quản lý của {leaderName}
        </p>
      </div>

      <div className="bg-white border border-[#e4e3de] rounded-[10px] p-[24px] overflow-x-auto">
        <div className="flex flex-col items-center gap-0 min-w-[500px] py-4">
          {/* LEVEL 1: LEADER */}
          <div className="bg-[#166a45] text-white rounded-[10px] py-[12px] px-[28px] text-center shadow-sm">
            <div className="font-sans text-[16px]">{leaderName}</div>
            <div className="text-[11px] font-light opacity-80 mt-1">{leaderRole}</div>
          </div>

          <div className="w-[1px] h-[24px] bg-[#e4e3de]" />

          {/* LEVEL 2: MEMBERS */}
          <div className="flex gap-[20px] flex-wrap justify-center">
            {members.length === 0 ? (
              <div className="text-xs text-[#8f8f8a] py-4">Chưa có thành viên nào trong nhóm</div>
            ) : (
              members.map((m, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-[#e4e3de] rounded-[10px] p-[12px_18px] text-center min-w-[120px] border-t-[3px] border-t-[#1e8a5a] shadow-sm"
                >
                  <div className="w-[32px] h-[32px] rounded-full bg-[#e6f4ee] text-[#166a45] text-[11px] font-bold mx-auto mb-[6px] flex items-center justify-center">
                    {m.av}
                  </div>
                  <div className="font-semibold text-[13px] text-[#18181a]">{m.name}</div>
                  <div className="text-[11px] text-[#8f8f8a] mt-0.5">{m.level}</div>
                  <div className="mt-[6px]">
                    <span
                      className={`inline-block text-[10px] font-semibold px-[8px] py-[2px] rounded-[10px] ${
                        m.status === 'active'
                          ? 'bg-[#e6f4ee] text-[#166a45]'
                          : 'bg-[#fef0db] text-[#b97318]'
                      }`}
                    >
                      {m.status === 'active' ? 'Đang hoạt động' : 'Tạm nghỉ'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

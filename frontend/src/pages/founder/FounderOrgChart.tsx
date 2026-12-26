import React from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { useEmployees } from '../../context/EmployeeContext';

export default function FounderOrgChart() {
  const { employees } = useEmployees();

  const saleEmps = employees.filter(e => e.dept === 'Sale');
  const hdvEmps = employees.filter(e => e.dept === 'HDV');
  const mediaEmps = employees.filter(e => e.dept === 'Media');

  const saleLead = saleEmps.find(e => e.tier === 'Cấp 2')?.name || 'Chưa phân công';
  const hdvLead = hdvEmps.find(e => e.tier === 'Cấp 2')?.name || 'Chưa phân công';
  const mediaLead = mediaEmps.find(e => e.tier === 'Cấp 2')?.name || 'Chưa phân công';

  const treeData = [
    {
      name: 'Ban Sale (Kinh Doanh)',
      lead: saleLead,
      count: saleEmps.length,
      dept: 'Sale',
      leaders: ['Sale Leader 1', 'Sale Leader 2', 'Sale Leader 3', 'Sale Leader 4', 'Sale Leader 5'],
      staffs: ['Sale 1', 'Sale 2', 'Sale 3', 'Sale 4', 'Sale 5'],
    },
    {
      name: 'Ban HDV (Vận Hành Tour)',
      lead: hdvLead,
      count: hdvEmps.length,
      dept: 'HDV',
      leaders: ['HDV Leader'],
      staffs: ['HDV Fresher', 'HDV Junior', 'HDV Senior'],
    },
    {
      name: 'Ban Media & Marketing',
      lead: mediaLead,
      count: mediaEmps.length,
      dept: 'Media',
      leaders: ['Media Leader'],
      staffs: ['Media Fresher', 'Media Junior', 'Media Senior'],
    },
  ];

  return (
    <div className="space-y-[18px]">
      <div className="mb-[22px]">
        <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
          Sơ đồ Tổ chức & Lộ trình Thăng tiến Nhân sự
        </h1>
      </div>

      {/* ORG TREE VISUAL */}
      <div className="bg-white border border-[#e4e3de] rounded-[10px] p-[24px] overflow-x-auto">
        <div className="flex flex-col items-center gap-0 min-w-[700px] py-2">
          {/* LEVEL 1: FOUNDER */}
          <div className="bg-[#166a45] text-white rounded-[10px] py-[12px] px-[32px] text-center shadow-xs">
            <div className="font-sans text-[17px] font-medium">Founder & Ban Giám Đốc (Cấp 3)</div>
          </div>

          <div className="w-[1px] h-[24px] bg-[#e4e3de]" />

          {/* LEVEL 2: 3 DEPARTMENTS */}
          <div className="grid grid-cols-3 gap-[20px] w-full max-w-[920px]">
            {treeData.map((b, i) => (
              <div key={i} className="flex flex-col items-center gap-0">
                <div className="bg-white border-2 border-[#166a45] rounded-[10px] p-[12px] text-center w-full shadow-xs">
                  <div className="font-semibold text-[14px] text-[#18181a]">{b.name}</div>
                  <div className="text-[11.5px] text-[#166a45] font-medium mt-1">
                    Trưởng ban: {b.lead} ({b.count} nhân sự)
                  </div>
                </div>

                <div className="w-[1px] h-[16px] bg-[#e4e3de]" />

                {/* CAREER LADDER CARDS */}
                <div className="w-full space-y-[8px]">
                  {/* Nhóm Leader (Cấp 2) */}
                  <div className="bg-[#e6f4ee] border border-[#166a45]/30 rounded-[8px] p-[10px]">
                    <div className="text-[11px] font-bold text-[#166a45] uppercase tracking-wider mb-[4px]">
                      NHÓM QUẢN LÝ (CẤP 2):
                    </div>
                    <div className="flex flex-wrap gap-[4px]">
                      {b.leaders.map((lvl, idx) => (
                        <span
                          key={idx}
                          className="text-[10.5px] px-[6px] py-[2px] bg-white text-[#166a45] font-semibold rounded border border-[#166a45]/30"
                        >
                          {lvl}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Nhóm Nhân Viên (Cấp 1) */}
                  <div className="bg-[#f5f4f0] border border-[#e4e3de] rounded-[8px] p-[10px]">
                    <div className="text-[11px] font-bold text-[#52524e] uppercase tracking-wider mb-[4px]">
                      NHÓM NHÂN VIÊN (CẤP 1):
                    </div>
                    <div className="flex flex-wrap gap-[4px]">
                      {b.staffs.map((lvl, idx) => (
                        <span
                          key={idx}
                          className="text-[10.5px] px-[6px] py-[2px] bg-white text-[#52524e] font-medium rounded border border-[#e4e3de]"
                        >
                          {lvl}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

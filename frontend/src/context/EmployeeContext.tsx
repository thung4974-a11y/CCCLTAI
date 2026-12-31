import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { employeesApi } from '../lib/api';
import { useRealtimeRefresh } from '../lib/realtimeSync';

export interface Employee {
  id: number;
  employee_code?: string;
  name: string;
  av: string;
  cccd: string;
  dept: 'Sale' | 'HDV' | 'Media' | 'Vận hành' | 'Điều Hành' | '—';
  department?: string;
  tier: 'Cấp 1' | 'Cấp 2' | 'Cấp 3' | '—';
  level: string;
  joined: string;
  status: 'active' | 'leave';
  salary: number;
  commission_rate: string;
  bonus: number;
  kpi: number;
  deals?: number;
  tours?: number;
  email: string;
  phone: string;
  team?: string;
  team_id?: number | null;
  team_name?: string;
  hasInvalidRank?: boolean;
  role?: string;
}

export interface PromotionProposal {
  id: number;
  empId: number;
  empName: string;
  currentLevel: string;
  proposedLevel: string;
  reason: string;
  proposedBy: string;
  date: string;
  status: 'pending' | 'approved' | 'rejected';
}

import { SALE_COMMISSION_POLICY, SALE_CAREER_POLICY, getCommissionPolicy, normalizeRank, type SaleCareerRule } from '../constants/policy';
export { SALE_COMMISSION_POLICY, SALE_CAREER_POLICY, getCommissionPolicy, normalizeRank, type SaleCareerRule };

const DEFAULT_EMPLOYEES: Employee[] = [];

interface EmployeeContextValue {
  employees: Employee[];
  proposals: PromotionProposal[];
  salePolicy: SaleCareerRule[];
  loading: boolean;
  addEmployee: (emp: Employee, password?: string, teamId?: number | null) => Promise<void>;
  updateEmployee: (id: number, updates: Partial<Employee>) => Promise<void>;
  updateSalaryAndCommission: (id: number, level: string, tier: 'Cấp 1' | 'Cấp 2' | 'Cấp 3' | '—', salary: number, commission_rate: string, teamId?: number | null, dept?: 'Sale' | 'HDV' | 'Media' | 'Vận hành') => Promise<void>;
  toggleStatus: (id: number) => Promise<void>;
  deleteEmployee: (id: number) => Promise<void>;
  submitPromotionProposal: (empId: number, proposedLevel: string, reason: string, proposedBy: string) => void;
  approvePromotionProposal: (proposalId: number) => Promise<void>;
  fetchEmployees: () => Promise<void>;
}

const EmployeeContext = createContext<EmployeeContextValue | undefined>(undefined);

export const EmployeeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [employees, setEmployees] = useState<Employee[]>(DEFAULT_EMPLOYEES);
  const [loading, setLoading] = useState<boolean>(false);

  const [proposals, setProposals] = useState<PromotionProposal[]>(() => {
    try {
      const saved = localStorage.getItem('touros_proposals_data_v3');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const res = await employeesApi.list();
      const serverRows = res.data?.data;
      if (Array.isArray(serverRows)) {
        const mapped: Employee[] = serverRows.map((r: any) => {
          const isFounder = r.role === 'founder' || (r.level && r.level.toLowerCase().includes('founder')) || r.id === 1;
          const isOps = r.role === 'operations' || (r.department && r.department.includes('Vận hành')) || (r.level && r.level.toLowerCase().includes('vận hành'));
          const dept: 'Sale' | 'HDV' | 'Media' | 'Vận hành' | 'Điều Hành' | '—' = isFounder
            ? '—'
            : isOps
            ? 'Vận hành'
            : (r.department?.includes('HDV') ? 'HDV' : r.department?.includes('Media') ? 'Media' : 'Sale');
          const isLeader = !isFounder && (r.role?.includes('lead') || r.level?.toLowerCase().includes('leader') || r.level?.toLowerCase().includes('sl') || isOps);
          const tier: 'Cấp 1' | 'Cấp 2' | 'Cấp 3' | '—' = isFounder ? '—' : isLeader ? 'Cấp 2' : 'Cấp 1';

          let defaultComm = '';
          let isInvalidRank = false;
          let policyRes: any = null;

          if (isFounder) {
            defaultComm = '—';
            isInvalidRank = false;
          } else if (isOps) {
            defaultComm = 'Theo quy chế vận hành';
            isInvalidRank = false;
          } else if (dept === 'HDV') {
            defaultComm = isLeader ? '300k/tour + phụ cấp lead' : '250k/tour';
          } else if (dept === 'Media') {
            defaultComm = 'Theo chiến dịch';
          } else {
            policyRes = getCommissionPolicy({ level: r.level, role: r.role });
            if (policyRes.valid) {
              defaultComm = policyRes.commission;
            } else {
              defaultComm = '⚠️ Cấp bậc chưa hợp lệ';
              isInvalidRank = true;
            }
          }

          return {
            id: r.id,
            name: r.full_name,
            av: r.avatar_initials || r.full_name?.split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase() || 'NV',
            cccd: r.citizen_id_masked || 'Chưa cập nhật',
            dept: dept,
            department: isFounder ? '—' : (r.department || `Ban ${dept}`),
            tier: tier,
            level: isFounder ? (r.level || 'Founder & Super Admin') : (r.level || 'Chưa phân cấp'),
            joined: r.joined_date || 'Chưa cập nhật',
            status: r.status === 'active' ? 'active' : 'leave',
            salary: isFounder ? 0 : ((r.custom_base_salary !== null && r.custom_base_salary !== undefined) ? Number(r.custom_base_salary) : 0),
            commission_rate: isFounder ? '—' : (dept === 'Sale' && policyRes?.valid && policyRes?.isNewPolicy ? policyRes.commission : (r.custom_commission_rate || defaultComm)),
            bonus: 0,
            kpi: r.kpi_target || 100,
            deals: 0,
            tours: dept === 'HDV' ? 0 : 0,
            email: r.email,
            phone: r.phone || 'Chưa cập nhật',
            team: isFounder ? '—' : (r.team_name || 'Chưa phân nhóm'),
            team_id: isFounder ? null : (r.team_id || null),
            team_name: isFounder ? '—' : (r.team_name || 'Chưa phân nhóm'),
            hasInvalidRank: isFounder ? false : isInvalidRank,
          };
        });
        setEmployees(mapped);
      }
    } catch (err) {
      console.warn("Using local employee state fallback:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmployees();
  }, []);

  useRealtimeRefresh(['employees'], () => {
    fetchEmployees();
  });

  useEffect(() => {
    localStorage.setItem('touros_proposals_data_v3', JSON.stringify(proposals));
  }, [proposals]);

  const addEmployee = async (emp: Employee, password?: string, teamId?: number | null) => {
    // 1. Update local state immediately
    setEmployees((prev) => [emp, ...prev]);

    // 2. Call backend API
    try {
      const isLead = emp.level.toLowerCase().includes('leader') || emp.level.toLowerCase().includes('sl');
      let role = 'nv_sale';
      if (emp.dept === 'HDV') {
        role = isLead ? 'lead_hdv' : 'nv_hdv';
      } else if (emp.dept === 'Vận hành' || emp.department?.includes('Vận hành') || emp.level?.toLowerCase().includes('vận hành')) {
        role = 'operations';
      } else {
        role = isLead ? 'lead_sale' : 'nv_sale';
      }
      await employeesApi.create({
        full_name: emp.name,
        email: emp.email,
        phone: emp.phone,
        citizen_id: emp.cccd && emp.cccd !== 'Chưa cập nhật' ? emp.cccd : undefined,
        password: password || '123456',
        role: role,
        level: emp.level,
        department: emp.department || `Ban ${emp.dept}`,
        team_id: teamId !== undefined ? teamId : emp.team_id,
        kpi_target: emp.kpi,
        salary: emp.salary,
        commission_rate: emp.commission_rate,
      });
      await fetchEmployees();
    } catch (err) {
      console.warn("Backend employee create sync note:", err);
    }
  };

  const updateEmployee = async (id: number, updates: Partial<Employee>) => {
    if (id === 1) return;
    setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, ...updates } : e)));
    try {
      const isLead = updates.level ? (updates.level.toLowerCase().includes('leader') || updates.level.toLowerCase().includes('sl')) : undefined;
      let role = undefined;
      if (updates.dept === 'Vận hành' || (updates.level && updates.level.toLowerCase().includes('vận hành'))) {
        role = 'operations';
      } else if (isLead !== undefined && updates.dept) {
        role = updates.dept === 'HDV' ? (isLead ? 'lead_hdv' : 'nv_hdv') : (isLead ? 'lead_sale' : 'nv_sale');
      }
      await employeesApi.update(id, {
        full_name: updates.name,
        phone: updates.phone,
        citizen_id: updates.cccd && updates.cccd !== 'Chưa cập nhật' ? updates.cccd : undefined,
        role: role,
        level: updates.level,
        department: updates.department || (updates.dept ? `Ban ${updates.dept}` : undefined),
        team_id: updates.team_id,
        kpi_target: updates.kpi,
        salary: updates.salary,
        commission_rate: updates.commission_rate,
        status: updates.status,
      });
      await fetchEmployees();
    } catch (err) {
      console.warn("Backend employee update sync note:", err);
    }
  };

  const updateSalaryAndCommission = async (
    id: number,
    level: string,
    tier: 'Cấp 1' | 'Cấp 2' | 'Cấp 3' | '—',
    salary: number,
    commission_rate: string,
    teamId?: number | null,
    dept?: 'Sale' | 'HDV' | 'Media' | 'Vận hành'
  ) => {
    if (id === 1) return;
    setEmployees((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              level,
              tier,
              salary,
              commission_rate,
              dept: dept || e.dept,
              department: dept ? `Ban ${dept}` : e.department,
              team_id: teamId !== undefined ? teamId : e.team_id,
            }
          : e
      )
    );

    try {
      const isLead = level.toLowerCase().includes('leader') || level.toLowerCase().includes('sl');
      const emp = employees.find((e) => e.id === id);
      const currentDept = dept || emp?.dept || 'Sale';
      let role = 'nv_sale';
      if (currentDept === 'HDV') {
        role = isLead ? 'lead_hdv' : 'nv_hdv';
      } else if (currentDept === 'Vận hành' || level.toLowerCase().includes('vận hành')) {
        role = 'operations';
      } else {
        role = isLead ? 'lead_sale' : 'nv_sale';
      }
      
      await employeesApi.update(id, {
        level,
        role,
        department: `Ban ${currentDept}`,
        team_id: teamId !== undefined ? teamId : emp?.team_id,
        salary,
        commission_rate,
      });
      await fetchEmployees();
    } catch (err) {
      console.warn("Backend employee salary update note:", err);
    }
  };

  const toggleStatus = async (id: number) => {
    if (id === 1) return;
    const emp = employees.find((e) => e.id === id);
    const nextStatus = emp?.status === 'active' ? 'leave' : 'active';
    setEmployees((prev) =>
      prev.map((e) => (e.id === id ? { ...e, status: nextStatus } : e))
    );

    try {
      await employeesApi.updateStatus(id, nextStatus);
      await fetchEmployees();
    } catch (err) {
      console.warn("Backend employee status update note:", err);
    }
  };

  const deleteEmployee = async (id: number) => {
    if (id === 1) return;
    setEmployees((prev) => prev.filter((e) => e.id !== id));
    try {
      await employeesApi.delete(id);
      await fetchEmployees();
    } catch (err) {
      console.warn("Backend employee delete note:", err);
    }
  };

  const submitPromotionProposal = (
    empId: number,
    proposedLevel: string,
    reason: string,
    proposedBy: string
  ) => {
    const emp = employees.find((e) => e.id === empId);
    if (!emp) return;

    const newProp: PromotionProposal = {
      id: Date.now(),
      empId,
      empName: emp.name,
      currentLevel: emp.level,
      proposedLevel,
      reason,
      proposedBy,
      date: new Date().toLocaleDateString('vi-VN'),
      status: 'pending',
    };

    setProposals((prev) => [newProp, ...prev]);
  };

  const approvePromotionProposal = async (proposalId: number) => {
    const prop = proposals.find((p) => p.id === proposalId);
    if (!prop) return;

    setProposals((prev) =>
      prev.map((p) => (p.id === proposalId ? { ...p, status: 'approved' } : p))
    );

    const ranks = SALE_CAREER_POLICY.find((r) => r.position === prop.proposedLevel);
    const existingEmp = employees.find((e) => e.id === prop.empId);
    const salary = existingEmp ? existingEmp.salary : 0;
    const policy = getCommissionPolicy(prop.proposedLevel);
    const comm = policy.valid ? policy.commissionLabel : (ranks ? ranks.commission : '⚠️ Cấp bậc chưa hợp lệ');
    const isLead = prop.proposedLevel.toLowerCase().includes('leader') || prop.proposedLevel.toLowerCase().includes('sl');
    const role = isLead ? 'lead_sale' : 'nv_sale';

    try {
      await employeesApi.updateSalary(prop.empId, {
        level: prop.proposedLevel,
        role,
        salary,
        commission_rate: comm,
      });
      await fetchEmployees();
    } catch (err) {
      console.warn("Backend proposal approval sync note:", err);
    }
  };

  return (
    <EmployeeContext.Provider
      value={{
        employees,
        proposals,
        salePolicy: SALE_CAREER_POLICY,
        loading,
        addEmployee,
        updateEmployee,
        updateSalaryAndCommission,
        toggleStatus,
        deleteEmployee,
        submitPromotionProposal,
        approvePromotionProposal,
        fetchEmployees,
      }}
    >
      {children}
    </EmployeeContext.Provider>
  );
};

export const useEmployees = () => {
  const context = useContext(EmployeeContext);
  if (!context) {
    throw new Error('useEmployees must be used within an EmployeeProvider');
  }
  return context;
};

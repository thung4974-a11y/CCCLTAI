import type { Role } from "../context/AuthContext";

export const ROLE_LABEL: Record<Role, string> = {
 founder: "Quản lý",
 lead_sale: "Leader Sale",
 lead_hdv: "Leader HDV",
 nv_sale: "Nhân viên Sale",
 nv_hdv: "Hướng dẫn viên",
 operations: "Vận hành",
};

export const ROLE_BADGE: Record<Role, string> = {
 founder: "bg-purple-100 text-purple-800",
 lead_sale: "bg-blue-100 text-blue-800",
 lead_hdv: "bg-teal-100 text-teal-800",
 nv_sale: "bg-sky-100 text-sky-800",
 nv_hdv: "bg-emerald-100 text-emerald-800",
 operations: "bg-emerald-100 text-emerald-800",
};

const PERMISSIONS: Record<string, Role[]> = {
 "dashboard:view_all": ["founder", "lead_sale", "lead_hdv", "operations"],
 "tours:read": ["founder", "lead_sale", "lead_hdv", "nv_sale", "nv_hdv", "operations"],
 "tours:create": ["founder", "lead_sale", "lead_hdv", "operations"],
 "tours:update": ["founder", "lead_sale", "lead_hdv", "operations"],
 "tours:delete": ["founder", "operations"],
 "tour_staff:manage": ["founder", "lead_sale", "lead_hdv", "operations"],
 "customers:read": ["founder", "lead_sale", "lead_hdv", "nv_sale", "operations"],
 "customers:create": ["founder", "lead_sale", "nv_sale", "operations"],
 "customers:update": ["founder", "lead_sale", "nv_sale", "operations"],
 "customers:delete": ["founder", "lead_sale", "operations"],
 "costs:read": ["founder", "lead_sale", "lead_hdv", "nv_sale", "nv_hdv", "operations"],
 "costs:create": ["founder", "lead_sale", "lead_hdv", "nv_sale", "nv_hdv", "operations"],
 "costs:approve": ["founder", "lead_sale", "lead_hdv", "operations"],
 "costs:delete": ["founder", "operations"],
 "employees:read": ["founder", "lead_sale", "lead_hdv", "nv_sale", "nv_hdv"],
 "employees:manage": ["founder", "lead_sale", "lead_hdv"],
 "employees:delete": ["founder"],
 "payroll:view_all": ["founder", "lead_sale", "lead_hdv"],
 "payroll:view_own": ["founder", "lead_sale", "lead_hdv", "nv_sale", "nv_hdv"],
 "payroll:manage": ["founder", "lead_sale", "lead_hdv"],
 "notifications:read": ["founder", "lead_sale", "lead_hdv", "nv_sale", "nv_hdv", "operations"],
};

export function can(role: Role | undefined, permission: string): boolean {
 if (!role) return false;
 return PERMISSIONS[permission]?.includes(role) ?? false;
}

export interface NavItem {
 to: string;
 label: string;
 icon: string;
 permission?: string;
 end?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
 { to: "/", label: "Tổng quan", icon: "", end: true },
 { to: "/tours", label: "Tours", icon: "", permission: "tours:read" },
 { to: "/customers", label: "Khách hàng", icon: "", permission: "customers:read" },
 { to: "/costs", label: "Chi phí", icon: "", permission: "costs:read" },
 { to: "/employees", label: "Nhân sự", icon: "", permission: "employees:read" },
 { to: "/payroll", label: "Lương", icon: "", permission: "payroll:view_own" },
 { to: "/notifications", label: "Thông báo", icon: "", permission: "notifications:read" },
];

export function navForRole(role: Role | undefined): NavItem[] {
 return NAV_ITEMS.filter((item) => !item.permission || can(role, item.permission));
}

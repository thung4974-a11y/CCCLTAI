import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth, Role } from '../context/AuthContext';
import { Modal } from './ui/Modal';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Logo } from './ui/Logo';
import { CopilotSidebar } from './ai/CopilotSidebar';
import logoImg from '../assets/logo.jpg';
import {
 LayoutDashboard,
 GitFork,
 Users,
 Building2,
 TrendingUp,
 CreditCard,
 Receipt,
 Compass,
 UserCircle,
 Bell,
 LogOut,
 Menu,
 X,
 Search,
 CheckCircle2,
 TreePine,
 Sparkles,
 Layers,
 ChevronRight,
 UserCheck,
} from 'lucide-react';

interface NavItem {
 icon: React.ReactNode;
 label: string;
 to: string;
 end?: boolean;
}

interface NavSection {
 title: string;
 items: NavItem[];
}

export default function Layout() {
 const { user, logout } = useAuth();
 const navigate = useNavigate();
 const location = useLocation();
 
 // Separate states for desktop collapsible sidebar and mobile drawer
 const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
 const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
 const [showNotifs, setShowNotifs] = useState(false);

 const role = user?.role || 'founder';

 const roleLabels: Record<Role, { title: string; dept: string; tagVariant: 'success' | 'info' | 'warning' | 'error' | 'neutral' }> = {
 founder: { title: 'Founder & Super Admin', dept: 'Ban Điều Hành', tagVariant: 'success' },
 lead_sale: { title: 'Trưởng Ban Sale', dept: 'Ban Kinh Doanh', tagVariant: 'success' },
 lead_hdv: { title: 'Trưởng Ban HDV', dept: 'Ban Hướng Dẫn', tagVariant: 'info' },
 nv_sale: { title: 'Chuyên Viên Sale', dept: 'Ban Kinh Doanh', tagVariant: 'warning' },
 nv_hdv: { title: 'Hướng Dẫn Viên', dept: 'Ban Hướng Dẫn', tagVariant: 'neutral' },
 operations: { title: 'Vận Hành', dept: 'Ban Vận Hành', tagVariant: 'info' },
 };

 const currentRoleInfo = roleLabels[role as Role] || {
 title: 'Thành viên',
 dept: 'TourOS',
 tagVariant: 'neutral',
 };

 const getInitials = (name?: string) => {
 if (!name) return 'TO';
 const parts = name.trim().split(/\s+/);
 if (parts.length >= 2) {
 return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
 }
 return name.slice(0, 2).toUpperCase();
 };

  const getNavSections = (): NavSection[] => {
    if (role === 'operations') {
      return [
        {
          title: 'TỔNG QUAN',
          items: [
            { icon: <LayoutDashboard className="w-4 h-4" />, label: 'Dashboard', to: '/', end: true },
            { icon: <GitFork className="w-4 h-4" />, label: 'Sơ đồ tổ chức', to: '/orgchart' },
          ],
        },
        {
          title: 'NHÂN SỰ',
          items: [
            { icon: <Building2 className="w-4 h-4" />, label: 'Quản lý ban', to: '/depts' },
          ],
        },
        {
          title: 'TÀI CHÍNH',
          items: [
            { icon: <TrendingUp className="w-4 h-4" />, label: 'Tổng kết tour', to: '/revenue' },
          ],
        },
        {
          title: 'QUẢN TRỊ',
          items: [
            { icon: <Compass className="w-4 h-4" />, label: 'Danh sách tour', to: '/tours' },
          ],
        },
      ];
    }

    if (role === 'founder') {
      return [
        {
          title: 'TỔNG QUAN',
          items: [
            { icon: <LayoutDashboard className="w-4 h-4" />, label: 'Dashboard', to: '/', end: true },
            { icon: <GitFork className="w-4 h-4" />, label: 'Sơ đồ tổ chức', to: '/orgchart' },
          ],
        },
        {
          title: 'NHÂN SỰ',
          items: [
            { icon: <Users className="w-4 h-4" />, label: 'Nhân viên', to: '/employees' },
            { icon: <Building2 className="w-4 h-4" />, label: 'Quản lý ban', to: '/depts' },
          ],
        },
        {
          title: 'TÀI CHÍNH',
          items: [
            { icon: <TrendingUp className="w-4 h-4" />, label: 'Tổng kết tour', to: '/revenue' },
            { icon: <CreditCard className="w-4 h-4" />, label: 'Bảng lương', to: '/salary' },
          ],
        },
        {
          title: 'QUẢN TRỊ',
          items: [
            { icon: <Compass className="w-4 h-4" />, label: 'Danh sách tour', to: '/tours' },
          ],
        },
      ];
    }

    if (role === 'lead_sale') {
      return [
        {
          title: 'TỔNG QUAN',
          items: [
            { icon: <LayoutDashboard className="w-4 h-4" />, label: 'Dashboard', to: '/', end: true },
            { icon: <GitFork className="w-4 h-4" />, label: 'Sơ đồ nhóm', to: '/orgchart' },
            { icon: <Compass className="w-4 h-4" />, label: 'Danh sách tour', to: '/tours' },
          ],
        },
        {
          title: 'NHÂN SỰ',
          items: [{ icon: <Users className="w-4 h-4" />, label: 'Đội nhóm', to: '/team' }],
        },
        {
          title: 'TÀI CHÍNH',
          items: [
            { icon: <TrendingUp className="w-4 h-4" />, label: 'Tổng kết tour', to: '/revenue' },
            { icon: <CreditCard className="w-4 h-4" />, label: 'Bảng lương', to: '/salary' },
          ],
        },
        {
          title: 'CÁ NHÂN',
          items: [
            { icon: <UserCircle className="w-4 h-4" />, label: 'Hồ sơ của tôi', to: '/profile' },
          ],
        },
      ];
    }

    if (role === 'lead_hdv') {
      return [
        {
          title: 'TỔNG QUAN',
          items: [
            { icon: <LayoutDashboard className="w-4 h-4" />, label: 'Dashboard', to: '/', end: true },
            { icon: <GitFork className="w-4 h-4" />, label: 'Sơ đồ nhóm', to: '/orgchart' },
            { icon: <Compass className="w-4 h-4" />, label: 'Danh sách tour', to: '/tours' },
          ],
        },
        {
          title: 'NHÂN SỰ',
          items: [{ icon: <Users className="w-4 h-4" />, label: 'Đội nhóm', to: '/team' }],
        },
        {
          title: 'TÀI CHÍNH',
          items: [
            { icon: <TrendingUp className="w-4 h-4" />, label: 'Tổng kết tour', to: '/revenue' },
            { icon: <CreditCard className="w-4 h-4" />, label: 'Bảng lương', to: '/salary' },
          ],
        },
        {
          title: 'CÁ NHÂN',
          items: [
            { icon: <UserCircle className="w-4 h-4" />, label: 'Hồ sơ của tôi', to: '/profile' },
          ],
        },
      ];
    }

    if (role === 'nv_hdv') {
      return [
        {
          title: 'TỔNG QUAN',
          items: [
            { icon: <LayoutDashboard className="w-4 h-4" />, label: 'Dashboard', to: '/', end: true },
            { icon: <Compass className="w-4 h-4" />, label: 'Danh sách tour', to: '/tours' },
          ],
        },
        {
          title: 'NHÂN SỰ',
          items: [{ icon: <Users className="w-4 h-4" />, label: 'Đội nhóm', to: '/team' }],
        },
        {
          title: 'TÀI CHÍNH',
          items: [
            { icon: <TrendingUp className="w-4 h-4" />, label: 'Tổng kết tour', to: '/revenue' },
            { icon: <CreditCard className="w-4 h-4" />, label: 'Bảng lương', to: '/salary' },
          ],
        },
        {
          title: 'CÁ NHÂN',
          items: [
            { icon: <UserCircle className="w-4 h-4" />, label: 'Hồ sơ của tôi', to: '/profile' },
          ],
        },
      ];
    }

    // Default: NV Sale
    return [
      {
        title: 'TỔNG QUAN',
        items: [
          { icon: <LayoutDashboard className="w-4 h-4" />, label: 'Dashboard', to: '/', end: true },
          { icon: <Compass className="w-4 h-4" />, label: 'Danh sách tour', to: '/tours' },
        ],
      },
      {
        title: 'NHÂN SỰ',
        items: [{ icon: <Users className="w-4 h-4" />, label: 'Đội nhóm', to: '/team' }],
      },
      {
        title: 'TÀI CHÍNH',
        items: [
          { icon: <TrendingUp className="w-4 h-4" />, label: 'Tổng kết tour', to: '/revenue' },
          { icon: <CreditCard className="w-4 h-4" />, label: 'Bảng lương', to: '/salary' },
        ],
      },
      {
        title: 'CÁ NHÂN',
        items: [
          { icon: <UserCircle className="w-4 h-4" />, label: 'Hồ sơ của tôi', to: '/profile' },
        ],
      },
    ];
  };

  const navSections = getNavSections();

  // Bottom Nav items for mobile
  const getBottomNavItems = () => {
    if (role === 'founder') {
      return [
        { icon: <LayoutDashboard className="w-5 h-5" />, label: 'Tổng quan', to: '/', end: true },
        { icon: <Compass className="w-5 h-5" />, label: 'Tours', to: '/tours' },
        { icon: <TrendingUp className="w-5 h-5" />, label: 'Tổng kết', to: '/revenue' },
        { icon: <CreditCard className="w-5 h-5" />, label: 'Lương', to: '/salary' },
        { icon: <Menu className="w-5 h-5" />, label: 'Menu', action: () => setMobileSidebarOpen(true) },
      ];
    }
    if (role === 'lead_sale' || role === 'nv_sale') {
      return [
        { icon: <LayoutDashboard className="w-5 h-5" />, label: 'Tổng quan', to: '/', end: true },
        { icon: <Compass className="w-5 h-5" />, label: 'Tuyến Tour', to: '/tours' },
        { icon: <TrendingUp className="w-5 h-5" />, label: 'Tổng kết', to: '/revenue' },
        { icon: <CreditCard className="w-5 h-5" />, label: 'Lương & Thưởng', to: '/salary' },
        { icon: <Menu className="w-5 h-5" />, label: 'Menu', action: () => setMobileSidebarOpen(true) },
      ];
    }
    // HDV
    return [
      { icon: <LayoutDashboard className="w-5 h-5" />, label: 'Tổng quan', to: '/', end: true },
      { icon: <Compass className="w-5 h-5" />, label: 'Tour nhận', to: '/tours' },
      { icon: <CreditCard className="w-5 h-5" />, label: 'Công tác phí', to: '/salary' },
      { icon: <UserCircle className="w-5 h-5" />, label: 'Hồ sơ', to: '/profile' },
      { icon: <Menu className="w-5 h-5" />, label: 'Menu', action: () => setMobileSidebarOpen(true) },
    ];
  };

  const bottomNavItems = getBottomNavItems();

 return (
 <div className="min-h-screen bg-[#F7FAF7] text-[#17201A] font-sans flex flex-col antialiased selection:bg-[#DCFCE7] selection:text-[#166534]">
 {/* TOPBAR */}
 <header className="h-14 bg-white/95 backdrop-blur border-b border-[#E2E8E3] flex items-center justify-between px-3 sm:px-6 fixed top-0 left-0 right-0 z-40">
 {/* Left: Hamburger Toggle & Brand Logo */}
 <div className="flex items-center gap-2 sm:gap-3">
 {/* Hamburger Menu Toggle Button */}
 <button
 onClick={() => {
 if (window.innerWidth >= 768) {
 setDesktopSidebarOpen(!desktopSidebarOpen);
 } else {
 setMobileSidebarOpen(!mobileSidebarOpen);
 }
 }}
 className="p-2 rounded-lg text-[#66736A] hover:text-[#166534] hover:bg-[#ECFDF5] transition-colors flex items-center justify-center cursor-pointer"title={desktopSidebarOpen ? 'Thu gọn thanh menu' : 'Mở rộng thanh menu'}
 aria-label="Thu gọn/mở rộng menu"
 >
 <Menu className="w-5 h-5" />
 </button>

 {/* Circular Brand Logo */}
 <Logo
 size="md"showText={true}
 onClick={() =>navigate('/')}
 />
 </div>

 {/* Right: Notifications & Profile */}
 <div className="flex items-center gap-1.5 sm:gap-3">
 {/* Notification Button */}
 <button
 onClick={() =>setShowNotifs(true)}
 className="p-2 rounded-full text-[#66736A] hover:text-[#17201A] hover:bg-[#ECFDF5] transition-colors relative touch-manipulation"title="Thông báo"
 >
 <Bell className="w-4 h-4" />
 <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#EF4444] ring-2 ring-white" />
 </button>

 {/* User Profile Pill */}
 <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 border-l border-[#E2E8E3]">
 <div
 onClick={() => {
 if (window.innerWidth >= 768) {
 setDesktopSidebarOpen(true);
 } else {
 setMobileSidebarOpen(true);
 }
 }}
 className="w-7 h-7 rounded-full bg-[#DCFCE7] text-[#166534] border border-[#22C55E]/30 flex items-center justify-center text-xs font-bold shrink-0 cursor-pointer"
 >
 {getInitials(user?.full_name)}
 </div>
 <div className="hidden md:flex flex-col text-left">
 <span className="text-xs font-semibold text-[#17201A] leading-tight truncate max-w-[120px]">
 {user?.full_name || 'Người dùng'}
 </span>
 <span className="text-[10px] text-[#66736A] leading-tight">
 {currentRoleInfo.title}
 </span>
 </div>
         <button
 onClick={() => {
 logout();
 navigate('/login');
 }}
 className="p-1.5 rounded-md text-[#66736A] hover:text-[#EF4444] hover:bg-[#FEE2E2] transition-colors"title="Đăng xuất"
 >
 <LogOut className="w-4 h-4" />
 </button>
 </div>
 </div>
 </header>

 {/* DESKTOP COLLAPSIBLE LEFT SIDEBAR */}
 <aside
 className={`hidden md:flex fixed top-14 left-0 bottom-0 bg-white border-r border-[#E2E8E3] z-30 flex-col justify-between p-4 overflow-y-auto transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
 desktopSidebarOpen
 ? 'w-60 translate-x-0 opacity-100'
 : 'w-0 -translate-x-full opacity-0 pointer-events-none p-0 border-r-0 overflow-hidden'
 }`}
 >
 <div className={`space-y-4 w-52 transition-opacity duration-200 ${desktopSidebarOpen ? 'opacity-100' : 'opacity-0'}`}>
 {/* Navigation Sections */}
 {navSections.map((sec, secIdx) => (
 <div key={secIdx} className="space-y-1">
 <div className="text-[10px] font-bold tracking-wider text-[#66736A] uppercase px-2.5 py-1">
 {sec.title}
 </div>
 {sec.items.map((item, itemIdx) => (
 <NavLink
 key={itemIdx}
 to={item.to}
 end={item.end}
 className={({ isActive }) =>
 `flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium transition-all ${
 isActive
 ? 'bg-[#DCFCE7] text-[#166534] font-bold shadow-xs'
 : 'text-[#17201A] hover:bg-[#ECFDF5] hover:text-[#166534]'
 }`
 }
 >
 <div className="flex items-center gap-2.5">
 <span className="shrink-0">{item.icon}</span>
 <span>{item.label}</span>
 </div>
 <ChevronRight className="w-3.5 h-3.5 text-[#66736A]/40" />
 </NavLink>
 ))}
 </div>
 ))}
 </div>

 {/* Bottom Role Indicator */}
 <div className={`pt-3 mt-3 border-t border-[#E2E8E3] w-52 transition-opacity duration-200 ${desktopSidebarOpen ? 'opacity-100' : 'opacity-0'}`}>
 <div className="text-[11px] text-[#66736A]">Vai trò tài khoản:
 </div>
 <div className="text-xs font-bold text-[#166534] mt-0.5">
 {currentRoleInfo.title}
 </div>
 </div>
 </aside>

 {/* MOBILE SLIDE-OUT DRAWER */}
 {mobileSidebarOpen && (
 <div className="md:hidden fixed inset-0 z-50 flex">
 {/* Dimmed backdrop */}
 <div
 className="fixed inset-0 bg-[#0D1711]/50 backdrop-blur-xs transition-opacity duration-200"onClick={() =>setMobileSidebarOpen(false)}
 />

 {/* Slide-out Sidebar Menu */}
 <aside className="relative w-72 max-w-[85vw] bg-white h-full p-4 flex flex-col justify-between z-10 overflow-y-auto shadow-2xl border-r border-[#E2E8E3] animate-drawer-in">
 <div className="space-y-4">
 {/* Header inside drawer */}
 <div className="flex items-center justify-between pb-3 border-b border-[#E2E8E3]">
 <div className="flex items-center gap-2.5">
 <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 aspect-square shadow-xs ring-1 ring-[#166534]/20 bg-[#0D4A30] flex items-center justify-center">
 <img src={logoImg} alt="Mắt Xanh Việt Nam"className="w-full h-full object-cover rounded-full" />
 </div>
 <div>
 <div className="text-sm font-bold text-[#17201A]">TourOS Menu</div>
 <div className="text-[10.5px] text-[#166534] font-semibold">{currentRoleInfo.title}</div>
 </div>
 </div>
 <button
 onClick={() =>setMobileSidebarOpen(false)}
 className="p-1.5 rounded-md text-[#66736A] hover:text-[#17201A] hover:bg-[#ECFDF5] transition-colors"title="Đóng menu"
 >
 <X className="w-5 h-5" />
 </button>
 </div>

 {/* Navigation Sections */}
 {navSections.map((sec, secIdx) => (
 <div key={secIdx} className="space-y-1">
 <div className="text-[10.5px] font-bold tracking-wider text-[#66736A] uppercase px-2.5 py-1">
 {sec.title}
 </div>
 {sec.items.map((item, itemIdx) => (
 <NavLink
 key={itemIdx}
 to={item.to}
 end={item.end}
 onClick={() =>setMobileSidebarOpen(false)}
 className={({ isActive }) =>
 `flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium transition-all ${
 isActive
 ? 'bg-[#DCFCE7] text-[#166534] font-bold shadow-xs'
 : 'text-[#17201A] hover:bg-[#ECFDF5] hover:text-[#166534]'
 }`
 }
 >
 <div className="flex items-center gap-2.5">
 <span className="shrink-0">{item.icon}</span>
 <span>{item.label}</span>
 </div>
 <ChevronRight className="w-3.5 h-3.5 text-[#66736A]/50" />
 </NavLink>
 ))}
 </div>
 ))}
 </div>

 {/* Bottom Account & Logout */}
 <div className="pt-4 mt-4 border-t border-[#E2E8E3] space-y-2">
 <div className="text-[11px] text-[#66736A] px-1">Tài khoản: <strong className="text-[#17201A]">{user?.full_name}</strong>
 </div>
 <button
 onClick={() => {
 setMobileSidebarOpen(false);
 logout();
 navigate('/login');
 }}
 className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold text-[#DC2626] bg-[#FEE2E2]/60 hover:bg-[#FEE2E2] transition-colors"
 >
 <LogOut className="w-4 h-4" />
 <span>Đăng xuất tài khoản</span>
 </button>
 </div>
 </aside>
 </div>
 )}

 {/* TOP PROGRESS BAR (Subtle glowing green line during transition) */}
 <div key={`prog-${location.pathname}`} className="fixed top-0 left-0 right-0 h-[2.5px] bg-[#22C55E] shadow-[0_0_8px_#22C55E] z-50 pointer-events-none route-progress-bar" />

 {/* BODY SHELL - Smooth margin adjustment on sidebar collapse/expand */}
 <div className={`flex pt-14 flex-1 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${desktopSidebarOpen ? 'md:pl-60' : 'md:pl-0'}`}>
 <main className="flex-1 w-full min-h-[calc(100vh-56px)] bg-[#F7FAF7] pb-20 md:pb-6">
 <div
 key={location.pathname}
 className="p-3 sm:p-5 lg:p-6 max-w-7xl mx-auto animate-page-enter"
 >
 <Outlet />
 </div>
 </main>
 </div>

 {/* MOBILE BOTTOM NAVIGATION BAR (Fixed at bottom for smartphones) */}
 <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-white/95 backdrop-blur-md border-t border-[#E2E8E3] z-40 flex items-center justify-around px-1 shadow-[0_-2px_10px_rgba(0,0,0,0.04)]">
 {bottomNavItems.map((item, idx) => {
 if (item.action) {
 return (
 <button
 key={idx}
 onClick={item.action}
 className="flex-1 flex flex-col items-center justify-center py-1 text-[#66736A] hover:text-[#166534] transition-colors touch-manipulation"
 >
 <div className="p-1 rounded-full">{item.icon}</div>
 <span className="text-[10px] font-medium leading-none mt-0.5">{item.label}</span>
 </button>
 );
 }

 return (
 <NavLink
 key={idx}
 to={item.to!}
 end={item.end}
 className={({ isActive }) =>
 `flex-1 flex flex-col items-center justify-center py-1 transition-all touch-manipulation relative ${
 isActive
 ? 'text-[#166534] font-bold'
 : 'text-[#66736A] hover:text-[#17201A]'
 }`
 }
 >
 {({ isActive }) => (
 <>
 {isActive && (
 <div className="absolute top-0 w-8 h-0.5 bg-[#166534] rounded-full" />
 )}
 <div className={`p-1 rounded-full ${isActive ? 'bg-[#DCFCE7]' : ''}`}>
 {item.icon}
 </div>
 <span className="text-[10px] leading-none mt-0.5">{item.label}</span>
 </>
 )}
 </NavLink>
 );
 })}
 </nav>

 {/* NOTIFICATIONS MODAL */}
 <Modal
 isOpen={showNotifs}
 onClose={() =>setShowNotifs(false)}
 title="Thông báo hệ thống"
 >
 <div className="py-8 text-center text-sm text-[#66736A]">
          Hiện tại chưa có thông báo mới nào
        </div>
      </Modal>
 <CopilotSidebar role={role} userId={user?.id} teamId={user?.team_id} roleLabel={currentRoleInfo.title} />
 </div>
 );
}


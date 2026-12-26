import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
const AIDemoConsole = lazy(() => import('./pages/AIDemoConsole'));

// Lazy Loaded Founder Pages
const FounderDashboard = lazy(() =>import('./pages/founder/FounderDashboard'));
const FounderOrgChart = lazy(() =>import('./pages/founder/FounderOrgChart'));
const FounderEmployees = lazy(() =>import('./pages/founder/FounderEmployees'));
const FounderDepts = lazy(() =>import('./pages/founder/FounderDepts'));
const FounderRevenue = lazy(() =>import('./pages/founder/FounderRevenue'));
const FounderSalary = lazy(() =>import('./pages/founder/FounderSalary'));
const FounderCosts = lazy(() =>import('./pages/founder/FounderCosts'));
const FounderTours = lazy(() => import('./pages/founder/FounderTours'));
const FounderProfile = lazy(() => import('./pages/founder/FounderProfile'));

// Lazy Loaded Leader Pages
const LeaderSaleDashboard = lazy(() =>import('./pages/leader/LeaderSaleDashboard'));
const LeaderHDVDashboard = lazy(() =>import('./pages/leader/LeaderHDVDashboard'));
const LeaderTeam = lazy(() =>import('./pages/leader/LeaderTeam'));
const LeaderOrgChart = lazy(() =>import('./pages/leader/LeaderOrgChart'));
const LeaderRevenue = lazy(() =>import('./pages/leader/LeaderRevenue'));
const LeaderSalary = lazy(() =>import('./pages/leader/LeaderSalary'));
const LeaderTourList = lazy(() =>import('./pages/leader/LeaderTourList'));
const LeaderProfile = lazy(() =>import('./pages/leader/LeaderProfile'));

// Lazy Loaded Sale Pages
const SaleDashboard = lazy(() =>import('./pages/sale/SaleDashboard'));
const SaleRevenue = lazy(() =>import('./pages/sale/SaleRevenue'));
const SaleSalary = lazy(() =>import('./pages/sale/SaleSalary'));
const SaleProfile = lazy(() =>import('./pages/sale/SaleProfile'));
const SaleTourList = lazy(() =>import('./pages/sale/SaleTourList'));

// Lazy Loaded HDV Pages
const HDVDashboard = lazy(() =>import('./pages/hdv/HDVDashboard'));
const HDVTours = lazy(() =>import('./pages/hdv/HDVTours'));
const HDVRevenue = lazy(() =>import('./pages/hdv/HDVRevenue'));
const HDVSalary = lazy(() =>import('./pages/hdv/HDVSalary'));
const HDVProfile = lazy(() =>import('./pages/hdv/HDVProfile'));

// Loading Fallback Component
const PageLoading = () => (
 <div className="flex items-center justify-center p-12 text-[13px] text-[#8f8f8a]">
 <div className="flex items-center gap-[8px]">
 <div className="w-4 h-4 border-2 border-[#166a45] border-t-transparent rounded-full animate-spin" />
 <span>Đang tải dữ liệu trang...</span>
 </div>
 </div>
);

export default function App() {
 const { user } = useAuth();
 const role = user?.role || 'founder';

 // Dynamic Component Resolvers
 const getDashboardComponent = () => {
 if (role === 'founder') return <FounderDashboard />;
 if (role === 'lead_sale') return <LeaderSaleDashboard />;
 if (role === 'lead_hdv') return <LeaderHDVDashboard />;
 if (role === 'nv_sale') return <SaleDashboard />;
 if (role === 'nv_hdv') return <HDVDashboard />;
 return <FounderDashboard />;
 };

 const getOrgChartComponent = () => {
 if (role === 'founder' || role === 'operations') return <FounderOrgChart />;
 return <LeaderOrgChart />;
 };

 const getRevenueComponent = () => {
 if (role === 'founder' || role === 'operations') return <FounderRevenue />;
 if (role === 'lead_sale' || role === 'lead_hdv') return <LeaderRevenue />;
 if (role === 'nv_sale') return <SaleRevenue />;
 if (role === 'nv_hdv') return <HDVRevenue />;
 return <FounderRevenue />;
 };

 const getSalaryComponent = () => {
 if (role === 'operations') return <Navigate to="/" replace />;
 if (role === 'founder') return <FounderSalary />;
 if (role === 'lead_sale' || role === 'lead_hdv') return <LeaderSalary />;
 if (role === 'nv_sale') return <SaleSalary />;
 if (role === 'nv_hdv') return <HDVSalary />;
 return <FounderSalary />;
 };

 const getToursComponent = () => {
 if (role === 'founder' || role === 'operations') return <FounderTours />;
 if (role === 'lead_sale' || role === 'lead_hdv') return <LeaderTourList />;
 if (role === 'nv_sale') return <SaleTourList />;
 if (role === 'nv_hdv') return <HDVTours />;
 return <FounderTours />;
 };

 const getProfileComponent = () => {
 if (role === 'founder' || role === 'operations') return <FounderProfile />;
 if (role === 'lead_sale' || role === 'lead_hdv') return <LeaderProfile />;
 if (role === 'nv_sale') return <SaleProfile />;
 if (role === 'nv_hdv') return <HDVProfile />;
 return <FounderProfile />;
 };

 return (
 <Suspense fallback={<PageLoading />}>
 <Routes>
 <Route path="/login"element={user ? <Navigate to="/"replace /> : <Login />} />
 <Route path="/ai-demo" element={<AIDemoConsole />} />

 {/* ALL PROTECTED ROUTES */}
 <Route element={<ProtectedRoute />}>
 <Route element={<Layout />}>
 {/* Dynamic Root & Profile & Common Pages */}
 <Route path="/"element={getDashboardComponent()} />
 <Route path="/revenue"element={getRevenueComponent()} />
 <Route path="/salary"element={getSalaryComponent()} />
 <Route path="/tours"element={getToursComponent()} />
 <Route path="/team"element={<LeaderTeam />} />
 <Route path="/profile"element={getProfileComponent()} />
 <Route path="/notifications"element={getDashboardComponent()} />
 <Route path="/products" element={<Navigate to="/" replace />} />

 {/* Founder-Only Protected Routes (Strict Cấp 3 Guard) */}
 <Route element={<ProtectedRoute allowedRoles={['founder']} />}>
 <Route path="/employees"element={<FounderEmployees />} />
 <Route path="/costs"element={<Navigate to="/revenue" replace />} />
 </Route>

 {/* Founder & Operations Protected Routes */}
 <Route element={<ProtectedRoute allowedRoles={['founder', 'operations']} />}>
 <Route path="/depts"element={<FounderDepts />} />
 </Route>

 {/* Leader, Operations & Founder Protected Routes (Cấp 2 & Cấp 3 Guard) */}
 <Route element={<ProtectedRoute allowedRoles={['founder', 'lead_sale', 'lead_hdv', 'operations']} />}>
 <Route path="/orgchart"element={getOrgChartComponent()} />
 </Route>
 </Route>
 </Route>

 <Route path="*"element={<Navigate to="/"replace />} />
 </Routes>
 </Suspense>
 );
}

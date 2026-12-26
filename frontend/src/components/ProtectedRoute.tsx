import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

interface ProtectedRouteProps {
 allowedRoles?: string[];
}

export default function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
 const { user, loading } = useAuth();

 if (loading) {
 return (
 <div className="min-h-screen flex items-center justify-center bg-[#f5f4f0] text-[13px] text-[#52524e]">
 <div className="flex items-center gap-[8px]">
 <div className="w-4 h-4 border-2 border-[#166a45] border-t-transparent rounded-full animate-spin" />
 <span>Đang xác thực phiên làm việc TourOS...</span>
 </div>
 </div>
 );
 }

 if (!user) {
 return <Navigate to="/login"replace />;
 }

 if (allowedRoles && !allowedRoles.includes(user.role)) {
 // User does not have the required role
 return <Navigate to="/"replace />;
 }

 return <Outlet />;
}

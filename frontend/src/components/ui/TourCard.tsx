import { formatVNĐ } from '../../utils/format';
import React from 'react';
import { Badge } from './Badge';
import { Button } from './Button';
import { MapPin } from 'lucide-react';

export interface TourCardProps {
  id?: string | number;
  code?: string;
  title: string;
  location: string;
  category?: string;
  rating?: number;
  image?: string;
  price?: string | number;
  currency?: string;
  duration?: string;
  startDate?: string;
  bookedPax?: number;
  maxPax?: number;
  carSlots?: number;
  bookedCarPax?: number;
  carType?: string;
  status?: 'open' | 'active' | 'completed' | 'cancelled' | 'upcoming' | 'done' | string;
  statusLabel?: string;
  scheduleCountLabel?: string;
  hdvNames?: string[];
  // Sale / Leader specific
  mySeats?: number;
  onManage?: () => void;
  // Admin / Founder specific
  onBook?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onView?: () => void;
  className?: string;
}

export const TourCard: React.FC<TourCardProps> = ({
  id,
  code,
  title,
  location,
  category,
  rating = 4.9,
  image,
  price,
  currency = 'đ',
  duration,
  startDate,
  bookedPax,
  maxPax,
  carSlots,
  bookedCarPax,
  carType = '16 chỗ',
  status = 'open',
  statusLabel,
  scheduleCountLabel,
  hdvNames,
  mySeats,
  onManage,
  onBook,
  onEdit,
  onDelete,
  onView,
  className = '',
}) => {
  // Fallback destination nature image if no image provided
  const defaultImage = image || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80';

  const getStatusBadge = () => {
    switch (status) {
      case 'open':
        return <Badge variant="success" dot>{statusLabel || 'Đang mở bán'}</Badge>;
      case 'active':
        return <Badge variant="info" dot>{statusLabel || 'Đang diễn ra'}</Badge>;
      case 'upcoming':
        return <Badge variant="warning" dot>{statusLabel || 'Sắp khởi hành'}</Badge>;
      case 'completed':
      case 'done':
        return <Badge variant="gray">{statusLabel || 'Đã hoàn thành'}</Badge>;
      default:
        return <Badge variant="neutral">{statusLabel || status}</Badge>;
    }
  };

  return (
    <div
      className={`group bg-white rounded-lg border border-[#E2E8E3] shadow-sm overflow-hidden flex flex-col transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:shadow-md hover:-translate-y-0.5 hover:border-[#22C55E]/40 ${className}`}
    >
      {/* 4:3 Destination Image with Status / Rating Badges */}
      <div 
        onClick={onView || onManage || onBook}
        className="relative aspect-[4/3] w-full overflow-hidden bg-[#F7FAF7] cursor-pointer"
      >
        <img
          src={defaultImage}
          alt={title}
          className="w-full h-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105"
          loading="lazy"
          onError={(e) => {
            (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80';
          }}
        />
        {(code || id) && (
          <span className="absolute bottom-2.5 left-2.5 z-10 px-2 py-0.5 rounded bg-slate-900/80 text-white font-mono text-[11px] font-bold tracking-wider shadow-sm backdrop-blur-sm">
            {code || `T${String(id).padStart(3, '0')}`}
          </span>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-60 pointer-events-none" />

        {/* Top Badges */}
        <div className="absolute top-3 left-3 flex items-center pointer-events-none">
          <div className="pointer-events-auto">
            {getStatusBadge()}
          </div>
        </div>

        {/* Category Tag on bottom left of image */}
        {category && (
          <div className="absolute bottom-3 left-3 pointer-events-none">
            <span className="px-2 py-0.5 rounded-sm bg-black/40 backdrop-blur-xs text-[11px] font-medium text-white tracking-tight border border-white/20">
              {category}
            </span>
          </div>
        )}
      </div>

      {/* Card Content */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
        <div>
          {/* Location & Metadata */}
          {location && (
            <div className="flex items-center gap-1.5 text-xs text-[#66736A] mb-1.5 font-normal">
              <MapPin className="w-3.5 h-3.5 text-[#166534] shrink-0" />
              <span className="truncate">{location}</span>
              {scheduleCountLabel && (
                <>
                  <span className="text-[#E2E8E3]">·</span>
                  <span className="shrink-0 font-medium text-[#166534]">{scheduleCountLabel}</span>
                </>
              )}
              {duration && (
                <>
                  <span className="text-[#E2E8E3]">·</span>
                  <span className="shrink-0">{duration}</span>
                </>
              )}
            </div>
          )}

          {/* Tour Title */}
          <h3
            onClick={onView || onManage || onBook}
            className="text-base font-semibold text-[#17201A] tracking-tight line-clamp-2 hover:text-[#166534] cursor-pointer transition-colors duration-150 mb-2"
            title={title}
          >
            {title}
          </h3>
        </div>

        {/* Footer: Actions */}
        <div className="pt-3 border-t border-[#E2E8E3] mt-auto">
          <div className="w-full">
            {onManage && (
              <button
                type="button"
                onClick={onManage}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-[#166534] text-white text-xs font-semibold rounded-md hover:bg-[#14532D] transition-colors cursor-pointer shadow-xs"
              >
                Quản lý khách
              </button>
            )}
            {!onManage && onView && (
              <button
                type="button"
                onClick={onView}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-[#166534] text-white text-xs font-semibold rounded-md hover:bg-[#14532D] transition-colors cursor-pointer shadow-xs"
              >
                Quản lý khách
              </button>
            )}
            {!onManage && !onView && onBook && (
              <button
                type="button"
                onClick={onBook}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-[#166534] text-white text-xs font-semibold rounded-md hover:bg-[#14532D] transition-colors cursor-pointer shadow-xs"
              >
                Quản lý khách
              </button>
            )}
          </div>

          {/* Founder/Admin: Edit & Delete buttons row */}
          {(onEdit || onDelete) && (
            <div className="flex items-center gap-2 mt-2 pt-2 border-t border-[#E2E8E3]">
              {onEdit && (
                <button
                  type="button"
                  onClick={onEdit}
                  className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#374151] bg-white border border-[#E2E8E3] rounded-md hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                >
                  Sửa
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={onDelete}
                  className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#DC2626] bg-[#FEE2E2] border border-[#FCA5A5]/50 rounded-md hover:bg-[#FCA5A5]/30 transition-colors cursor-pointer"
                >
                  Xóa
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

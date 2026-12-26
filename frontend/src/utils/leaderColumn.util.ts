/**
 * leaderColumn.util.ts
 *
 * Kiểm tra xem người dùng hiện tại có đủ điều kiện để hiển thị cột "Sale chốt khách"
 * (thay thế cho cột "Số CCCD (PII)") trong bảng danh sách khách hàng của đợt tour hay không.
 *
 * ĐIỀU KIỆN ÁP DỤNG:
 * 1. Người đang xem có role 'lead_sale' (Trưởng ban Sale / Sale Leader).
 * 2. HOẶC là leader_id của ít nhất một đội trong bảng teams (is_team_leader === true / is_leader === true),
 *    kể cả khi role là 'nv_sale' và đang dùng giao diện của sale (ví dụ Sale 4 hoặc Sale 5 được gán làm trưởng nhóm).
 * 3. Fallback: Nếu dữ liệu booking trả về có trường creator_name hợp lệ (chuỗi không rỗng)
 *    và user thuộc khối sale ('lead_sale' hoặc 'nv_sale').
 *
 * NGOẠI TRỪ (GIỮ NGUYÊN BẢNG HIỆN TẠI):
 * - Sale thường không dẫn đội (role 'nv_sale' và không phải trưởng nhóm).
 * - Hướng dẫn viên ('nv_hdv', 'lead_hdv').
 * - Admin ('founder'), Vận hành ('operations') giữ nguyên bảng riêng đã có sẵn ở FounderTours.
 */

export interface LeaderColumnUser {
  id?: number;
  role?: string;
  is_team_leader?: boolean;
  is_leader?: boolean;
}

export function isSaleLeaderView(
  user: LeaderColumnUser | null | undefined,
  sampleCust?: { creator_name?: string }
): boolean {
  if (!user) return false;

  const role = (user.role || '').toLowerCase();

  // 1. Loại trừ các vai trò không áp dụng quy tắc này:
  // Admin và Vận hành đã có cột riêng ở FounderTours; HDV cần CCCD để phục vụ điểm danh và bảo hiểm.
  if (role === 'founder' || role === 'operations' || role === 'nv_hdv' || role === 'lead_hdv') {
    return false;
  }

  // 2. Trưởng ban Sale / Sale Leader (role 'lead_sale')
  if (role === 'lead_sale') {
    return true;
  }

  // 3. Nhân viên Sale (role 'nv_sale') nhưng là trưởng nhóm (leader của >= 1 đội trong bảng teams)
  if (role === 'nv_sale') {
    if (user.is_team_leader === true || user.is_leader === true) {
      return true;
    }
    // Fallback: nếu API backend đã kiểm tra leader và trả về creator_name cho khách hàng
    if (sampleCust && typeof sampleCust.creator_name === 'string' && sampleCust.creator_name.trim().length > 0) {
      return true;
    }
  }

  return false;
}

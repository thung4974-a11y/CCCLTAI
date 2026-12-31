import React, { useState, useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Shield, Loader2, XCircle, Clock, Send } from 'lucide-react';
import { confirmHitlDraft, cancelHitlDraft, type HitlDraft } from './aiApi';
import { emitLocalDataChange } from '../../lib/realtimeSync';

interface Props {
  draft: HitlDraft;
  role: string;
  userId?: number | null;
  demoMode?: boolean;
}

const RECIPIENT_OPTIONS = [
  { alias: 'ops_group', label: 'Nhóm Vận Hành TourOS' },
  { alias: 'sale_team', label: 'Nhóm Kinh Doanh (Sale)' },
  { alias: 'hdv_team', label: 'Nhóm Hướng Dẫn Viên (HDV)' },
  { alias: 'management', label: 'Ban Điều Hành' },
];

export const BookingDraftActionCard: React.FC<Props> = ({ draft, role, userId, demoMode }) => {
  const isNotification = draft.action_type === 'send_notification';
  const isManageTour = draft.action_type === 'manage_tour';

  const [fields, setFields] = useState<Record<string, any>>(
    isNotification
      ? {
          recipient_alias: draft.fields.recipient_alias || 'ops_group',
          title: draft.fields.title || 'Thông báo nội bộ TourOS',
          message: draft.fields.message || '',
        }
      : isManageTour
      ? {
          operation: draft.fields.operation || 'create',
          tour_code: draft.fields.tour_code || '',
          tour_id: draft.fields.tour_id || '',
          name: draft.fields.name || '',
          location: draft.fields.location || '',
          type: draft.fields.type || 'Trekking',
          base_price: draft.fields.base_price ?? '',
          combo_price: draft.fields.combo_price ?? '',
          medal_price: draft.fields.medal_price ?? '',
          max_pax: draft.fields.max_pax ?? 20,
          status: draft.fields.status || 'scheduled',
        }
      : {
          full_name: draft.fields.full_name || '',
          dob: draft.fields.dob || '',
          phone: draft.fields.phone || '',
          email: draft.fields.email || '',
          transport: draft.fields.transport || 'Combo (Có xe đưa đón)',
          medal_engraving: draft.fields.medal_engraving || '',
          deposit_proof: draft.fields.deposit_proof || '',
          seats: draft.fields.seats || 1,
          tour_schedule_id: draft.tour_schedule_id || 1,
        }
  );
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmed, setConfirmed] = useState<any | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialExpiresMs = draft.expires_at_ms
    ? Number(draft.expires_at_ms)
    : draft.expires_at
    ? new Date(draft.expires_at).getTime()
    : Date.now() + (draft.ttl_seconds || 600) * 1000;

  const [remainingSec, setRemainingSec] = useState<number>(() =>
    Math.max(0, Math.floor((initialExpiresMs - Date.now()) / 1000))
  );

  useEffect(() => {
    if (confirmed || cancelled) return;
    const timer = window.setInterval(() => {
      setRemainingSec(Math.max(0, Math.floor((initialExpiresMs - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [initialExpiresMs, confirmed, cancelled]);

  const isExpired = remainingSec <= 0 && !confirmed && !cancelled;
  const formatMmSs = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const handleConfirm = async () => {
    if (cancelled || isExpired) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await confirmHitlDraft(
        draft.draft_id,
        {
          edited_args: fields,
          edited_fields: fields,
          role,
          user_id: userId,
        },
        { demoMode }
      );
      setConfirmed(res);
      if (isManageTour) {
        emitLocalDataChange('tours', res?.operation || 'updated', { id: res?.tour_id, code: res?.tour_code });
      } else if (!isNotification) {
        emitLocalDataChange('bookings', 'created', { id: res?.booking_id });
        emitLocalDataChange('tours', 'booking_changed', { id: res?.booking_id });
      }
    } catch (e: any) {
      setError(e.message || 'Không thể xác nhận bản nháp.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (isExpired) return;
    setCancelling(true);
    setError(null);
    try {
      await cancelHitlDraft(draft.draft_id, { role, user_id: userId }, { demoMode });
      setCancelled(true);
    } catch (e: any) {
      setError(e.message || 'Không thể hủy bản nháp.');
    } finally {
      setCancelling(false);
    }
  };

  if (cancelled) {
    return (
      <div className="mt-2 p-3 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-700 space-y-1">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
          <XCircle className="w-4 h-4 text-slate-600" />
          <span>Đã hủy bản nháp {draft.draft_id} — Không thực thi thao tác ghi</span>
        </div>
        <div className="text-[11px] text-slate-600">
          Thao tác đã được hủy theo xác nhận người dùng (HITL Cancelled).
        </div>
      </div>
    );
  }

  if (confirmed) {
    if (isNotification) {
      return (
        <div className="mt-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {confirmed.status === 'simulated'
                ? 'Đã mô phỏng gửi thông báo (dry_run)'
                : confirmed.success
                ? 'Đã gửi thông báo Telegram'
                : `Gửi thất bại: ${confirmed.error_message || confirmed.status}`}
            </span>
          </div>
          <div>Nhóm nhận: <strong>{confirmed.recipient_label || confirmed.recipient_alias}</strong> (<code>{confirmed.recipient_alias}</code>)</div>
          <div className="bg-white/80 p-2 rounded border border-emerald-200 text-[11px] whitespace-pre-wrap">{confirmed.preview_masked}</div>
          {confirmed.idempotent_replay && (
            <div className="text-[10px] text-emerald-700 font-medium">Idempotency: trả lại kết quả đã xử lý trước đó, không gửi trùng.</div>
          )}
        </div>
      );
    }

    if (isManageTour) {
      return (
        <div className="mt-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
            <CheckCircle2 className="w-4 h-4" />
            <span>{confirmed.message || 'Đã cập nhật Tour thành công (HITL Verified)'}</span>
          </div>
          {confirmed.tour_code && (
            <div>Mã Tour: <strong className="font-mono">{confirmed.tour_code}</strong> · Tên: <strong>{confirmed.tour_name}</strong></div>
          )}
          <div className="text-[11px] text-emerald-700">Dữ liệu trên giao diện đã tự động đồng bộ tức thì (không cần F5).</div>
        </div>
      );
    }

    return (
      <div className="mt-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
        <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
          <CheckCircle2 className="w-4 h-4" />
          <span>Đã lưu đơn đặt chỗ thành công (HITL Verified)</span>
        </div>
        <div>Mã đơn: <strong className="font-mono">{confirmed.booking_code}</strong></div>
        <div>CCCD hiển thị an toàn: <strong className="font-mono">{confirmed.citizen_id_masked || '********'}</strong></div>
        <div>Tổng tiền: <strong>{Number(confirmed.total_amount || 0).toLocaleString('vi-VN')}đ</strong> · Cọc 50%: <strong>{Number(confirmed.deposit_50_percent || 0).toLocaleString('vi-VN')}đ</strong></div>
        {confirmed.idempotent_replay && (
          <div className="text-[10px] text-emerald-700 font-medium">Idempotency: trả lại đơn đã lưu trước đó, không tạo trùng.</div>
        )}
        <div className="text-[11px] text-emerald-700">Đã ghi nhận vào <code>audit_logs</code> &amp; vô hiệu hóa cache slot xe liên quan.</div>
      </div>
    );
  }

  return (
    <div className={`mt-2 rounded-lg border p-3 text-xs space-y-2.5 ${isExpired ? 'border-slate-300 bg-slate-100/90 opacity-85' : 'border-amber-300 bg-amber-50/70'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-amber-900 flex items-center gap-1.5">
          {isNotification ? <Send className="w-4 h-4 text-amber-700" /> : <Shield className="w-4 h-4 text-amber-700" />}
          <span>
            {isNotification
              ? `Thẻ xác nhận HITL (Telegram) — ${draft.draft_id}`
              : isManageTour
              ? `Thẻ xác nhận Founder (Tour) — ${draft.draft_id}`
              : `Thẻ xác nhận HITL — Bản nháp ${draft.draft_id}`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {isExpired ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-300 text-[10px] font-semibold">
              <Clock className="w-3 h-3" /> Đã hết hạn
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white text-amber-900 border border-amber-300 text-[10px] font-mono font-semibold">
              <Clock className="w-3 h-3" /> {formatMmSs(remainingSec)}
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-amber-200/70 text-amber-900 text-[10px] font-medium">
            {isNotification ? 'Chưa gửi' : 'Chưa ghi DB'}
          </span>
        </div>
      </div>

      {Array.isArray(draft.warnings) && draft.warnings.length > 0 && (
        <div className="space-y-1">
          {draft.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-white/70 p-1.5 rounded border border-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {isNotification ? (
        <div className="space-y-2">
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">Người nhận (Allowlist cố định)</span>
            <select
              value={fields.recipient_alias}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, recipient_alias: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            >
              {RECIPIENT_OPTIONS.map((opt) => (
                <option key={opt.alias} value={opt.alias}>
                  {opt.label} ({opt.alias})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">Tiêu đề thông báo</span>
            <input
              value={fields.title}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, title: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">Nội dung (tự động che PII trước khi gửi)</span>
            <textarea
              rows={3}
              value={fields.message}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, message: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
        </div>
      ) : isManageTour ? (
        <div className="space-y-2">
          <div className="px-2 py-1.5 rounded bg-white border border-amber-200 text-[11px] font-semibold text-amber-900">
            Thao tác: {fields.operation === 'create' ? 'THÊM TOUR MỚI' : fields.operation === 'update' ? 'CẬP NHẬT / ĐỔI TOUR' : 'XÓA TOUR'}
            {fields.tour_code ? ` · Mã: ${fields.tour_code}` : ' (Mã tự động sinh T00X)'}
          </div>
          {fields.operation === 'delete' ? (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-red-800 text-[11px]">
              Xác nhận xóa tour <strong>{fields.name}</strong> ({fields.tour_code}). Nếu tour đã có đơn đặt chỗ, hệ thống sẽ chuyển sang trạng thái lưu trữ/hủy để bảo toàn doanh thu.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-600 font-medium">Tên Tour</span>
                <input
                  value={fields.name}
                  disabled={isExpired}
                  onChange={(e) => setFields({ ...fields, name: e.target.value })}
                  className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-600 font-medium">Địa điểm</span>
                <input
                  value={fields.location}
                  disabled={isExpired}
                  onChange={(e) => setFields({ ...fields, location: e.target.value })}
                  className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-600 font-medium">Giá tự túc (VNĐ)</span>
                <input
                  type="number"
                  value={fields.base_price}
                  disabled={isExpired}
                  onChange={(e) => setFields({ ...fields, base_price: e.target.value })}
                  className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-600 font-medium">Giá Combo xe (VNĐ)</span>
                <input
                  type="number"
                  value={fields.combo_price}
                  disabled={isExpired}
                  onChange={(e) => setFields({ ...fields, combo_price: e.target.value })}
                  className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
                />
              </label>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">1. Họ tên khách</span>
            <input
              value={fields.full_name}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, full_name: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">2. CCCD (đã che 8 số đầu)</span>
            <input
              value={draft.fields.citizen_id_display || 'Chưa có'}
              disabled
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-200 bg-slate-100 font-mono text-xs text-slate-700"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">3. Ngày sinh (YYYY-MM-DD)</span>
            <input
              value={fields.dob}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, dob: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">4. Số điện thoại</span>
            <input
              value={fields.phone}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, phone: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">5. Email</span>
            <input
              value={fields.email}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, email: e.target.value })}
              placeholder="Nhập email khách..."
              className={`mt-0.5 w-full px-2 py-1 rounded border bg-white text-xs disabled:bg-slate-100 ${!fields.email ? 'border-red-400' : 'border-slate-300'}`}
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">6. Phương tiện</span>
            <select
              value={fields.transport}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, transport: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            >
              <option value="Combo (Có xe đưa đón)">Combo (Có xe đưa đón)</option>
              <option value="Tự túc di chuyển">Tự túc di chuyển</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">7. Tên khắc huy chương</span>
            <input
              value={fields.medal_engraving}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, medal_engraving: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-600 font-medium">8. Chứng từ cọc 50%</span>
            <input
              value={fields.deposit_proof}
              disabled={isExpired}
              onChange={(e) => setFields({ ...fields, deposit_proof: e.target.value })}
              placeholder="/uploads/bills/..."
              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs disabled:bg-slate-100"
            />
          </label>
        </div>
      )}

      {error && <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 p-1.5 rounded">{error}</div>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleConfirm}
          disabled={submitting || cancelling || isExpired}
          className="flex-1 py-1.5 px-3 rounded-lg bg-[#166534] hover:bg-[#14532d] text-white font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span>
            {isExpired
              ? 'Bản nháp đã hết hạn'
              : submitting
              ? 'Đang xử lý...'
              : isNotification
              ? 'Xác nhận gửi thông báo'
              : 'Xác nhận lưu đơn vào hệ thống'}
          </span>
        </button>
        <button
          type="button"
          onClick={handleCancel}
          disabled={submitting || cancelling || isExpired}
          className="py-1.5 px-3 rounded-lg bg-white hover:bg-red-50 border border-slate-300 hover:border-red-300 text-slate-700 hover:text-red-700 font-semibold text-xs flex items-center justify-center gap-1 disabled:opacity-50"
        >
          {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
          <span>Hủy bản nháp</span>
        </button>
      </div>
    </div>
  );
};

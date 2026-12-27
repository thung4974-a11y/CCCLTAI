import React, { useState } from 'react';
import { ChevronDown, ChevronUp, BookOpen, Wrench, Zap, Info } from 'lucide-react';
import type { CitationItem, ToolTraceItem, CacheInfo } from './aiApi';

interface Props {
  citations?: CitationItem[];
  tools?: ToolTraceItem[];
  cacheInfo?: CacheInfo;
  totalMs?: number;
  mode?: string;
  fallbackMode?: boolean;
  fallbackLabel?: string | null;
  onSelectCitation?: (cit: CitationItem) => void;
}

const FRIENDLY_DOC_LABELS: Record<string, string> = {
  'POL-BOOKING-2026': 'Chính sách cọc & hoàn hủy',
  'POL-SAFETY-GEAR': 'An toàn & Đồ cần mang',
  'REV-TREKKING-2026': 'Đánh giá khách hàng',
  'ROUTE-HAMLON': 'Hồ sơ tuyến Núi Hàm Lợn',
  'ROUTE-TAXUA': 'Hồ sơ tuyến Đỉnh Tà Xùa',
  'ROUTE-LAOTHAN': 'Hồ sơ tuyến Đỉnh Lảo Thẩn',
  'ROUTE-TALIENSON': 'Hồ sơ tuyến Đỉnh Tả Liên Sơn',
  'ROUTE-BACHMOC': 'Hồ sơ tuyến Bạch Mộc Lương Tử',
  'COM-10-RANKS': 'Quy chế hoa hồng 10 bậc',
  'SOP-BOOKING-8F': 'Quy trình nhập khách 8 trường',
  'SOP-OPS-CAR-HDV': 'Quy trình điều phối xe & HDV',
  'FAQ-PUBLIC': 'Hỏi đáp khách hàng',
  'FAQ-INTERNAL': 'Hỏi đáp nội bộ',
  'FIN-ADMIN-2026': 'Quy chuẩn tài chính quản trị',
};

export const MessageDetailsDrawer: React.FC<Props> = ({
  citations,
  tools,
  cacheInfo,
  totalMs,
  mode,
  fallbackMode,
  fallbackLabel,
  onSelectCitation,
}) => {
  const [expanded, setExpanded] = useState(false);

  const uniqueCits: CitationItem[] = [];
  const seenDocIds = new Set<string>();
  for (const c of citations || []) {
    if (seenDocIds.has(c.doc_id)) continue;
    seenDocIds.add(c.doc_id);
    uniqueCits.push(c);
  }

  const hasAnyMeta =
    uniqueCits.length > 0 ||
    (tools && tools.length > 0) ||
    Boolean(cacheInfo?.hit) ||
    Boolean(fallbackMode) ||
    totalMs !== undefined ||
    Boolean(mode);

  if (!hasAnyMeta) return null;

  return (
    <div className="mt-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-1 text-slate-500 hover:text-[#166534] font-medium"
      >
        <Info className="w-3 h-3" />
        <span>Chi tiết</span>
        {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>

      {expanded && (
        <div className="mt-1.5 p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-[10px] text-slate-600">
          <div className="flex flex-wrap items-center gap-1.5">
            {cacheInfo?.hit ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                <Zap className="w-2.5 h-2.5" />
                Semantic Cache HIT ({(cacheInfo.similarity * 100).toFixed(0)}%)
              </span>
            ) : fallbackMode ? (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700 font-medium">
                {fallbackLabel || 'Chế độ không dùng key (Fallback)'}
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-medium">
                {mode === 'openai_live'
                  ? 'GPT Agent (Live)'
                  : mode === 'gemini_live'
                  ? 'Gemini Agent (Live)'
                  : mode === 'local_privacy_guard'
                  ? 'Xử lý cục bộ (Bảo mật PII)'
                  : mode || 'Trợ lý TourOS'}
              </span>
            )}
            {totalMs !== undefined && <span>Độ trễ: {totalMs} ms</span>}
          </div>

          {tools && tools.length > 0 && (
            <div className="font-mono text-[10px] text-slate-600 space-y-0.5">
              <div className="inline-flex items-center gap-1 font-sans font-semibold text-slate-700">
                <Wrench className="w-2.5 h-2.5" /> Công cụ đã gọi:
              </div>
              {tools.map((t, idx) => (
                <div key={idx} className="pl-3">
                  #{t.step} {t.tool} ({t.status}) — {t.latency_ms}ms
                </div>
              ))}
            </div>
          )}

          {uniqueCits.length > 0 && (
            <div className="space-y-1">
              <div className="font-semibold text-slate-700">Tài liệu đối chiếu:</div>
              <div className="flex flex-wrap gap-1">
                {uniqueCits.map((c, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectCitation?.(c)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-medium"
                  >
                    <BookOpen className="w-2.5 h-2.5" />
                    <span>{FRIENDLY_DOC_LABELS[c.doc_id] || c.title || c.doc_id}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

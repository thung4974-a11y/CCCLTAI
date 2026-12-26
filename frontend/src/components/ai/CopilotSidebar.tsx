import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, Send, Wrench, Zap, BookOpen, ChevronDown, ChevronUp } from 'lucide-react';
import {
  streamAiChat,
  type CitationItem,
  type ToolTraceItem,
  type HitlDraft,
  type MapData,
  type CacheInfo,
} from './aiApi';
import { CitationModal } from './CitationModal';
import { BookingDraftActionCard } from './BookingDraftActionCard';
import { MapCard } from './MapCard';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: CitationItem[];
  tools?: ToolTraceItem[];
  hitlDraft?: HitlDraft;
  mapData?: MapData;
  cacheInfo?: CacheInfo;
  totalMs?: number;
  fallbackMode?: boolean;
  fallbackLabel?: string | null;
}

interface Props {
  role: string;
  userId?: number | null;
  teamId?: number | null;
  roleLabel?: string;
}

const SUGGESTIONS_BY_ROLE: Record<string, string[]> = {
  nv_sale: [
    'Tháng này còn thiếu bao nhiêu để đạt Sale 4?',
    'Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?',
    'Chốt giúp anh Nguyễn Minh Tuấn, cccd 001099000088, sinh 14/05/1999, sdt 0900 111 088, email tuannm@demo.touros.local đi Hàm Lợn cuối tuần, có xe đưa đón, khắc huy chương MINH TUAN, đã ck cọc 50%',
  ],
  founder: [
    'Tổng hợp tài chính toàn công ty tháng này',
    'Gợi ý HDV trống lịch cho đợt sắp tới',
    'Quy chuẩn tính doanh thu Phương án C là gì?',
  ],
  lead_sale: [
    'Tổng hợp tài chính đội nhóm tháng này',
    'Quy chế hoa hồng 10 bậc của Sale Leader 1?',
    'Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?',
  ],
  nv_hdv: [
    'Cho xem danh sách khách đợt 1 (che CCCD)',
    'Đồ cần mang khi đi trekking trời mưa?',
    'Dự báo thời tiết Tà Xùa cuối tuần này?',
  ],
  operations: [
    'Gợi ý HDV trống lịch cho đợt sắp tới',
    'Cuối tuần này tour Tà Xùa còn chỗ xe không?',
    'Tổng hợp tài chính toàn công ty tháng này',
  ],
};

export const CopilotSidebar: React.FC<Props> = ({ role, userId, teamId, roleLabel }) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeCit, setActiveCit] = useState<CitationItem | null>(null);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    setInput('');
    setBusy(true);

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', text: clean };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      citations: [],
      tools: [],
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    await streamAiChat(
      '/ai/chat',
      { message: clean, role, user_id: userId, team_id: teamId, use_cache: true },
      {
        onCacheInfo: (info) =>
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, cacheInfo: info } : m))),
        onToolResult: (step) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, tools: [...(m.tools || []), step] } : m))
          ),
        onCitation: (cit) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, citations: [...(m.citations || []), cit] } : m))
          ),
        onToken: (delta) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + delta } : m))
          ),
        onMapData: (mapData) =>
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, mapData } : m))),
        onHitlDraft: (draft) =>
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, hitlDraft: draft } : m))),
        onDone: (info) =>
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    totalMs: info.total_ms,
                    fallbackMode: Boolean(info.fallback_mode),
                    fallbackLabel: info.fallback_label || null,
                  }
                : m
            )
          ),
        onError: (err) =>
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: `Lỗi: ${err.message}` } : m
            )
          ),
      }
    );
    setBusy(false);
  };

  const suggestions = SUGGESTIONS_BY_ROLE[role] || SUGGESTIONS_BY_ROLE.nv_sale;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-20 md:bottom-6 right-5 z-50 flex items-center gap-2 rounded-full bg-[#166534] hover:bg-[#14532d] text-white px-4 py-2.5 shadow-lg transition-transform hover:scale-105 text-sm font-semibold"
          title="Mở TourOS AI Copilot"
        >
          <Sparkles className="w-4 h-4" />
          <span>AI Copilot</span>
        </button>
      )}

      {open && (
        <div className="fixed inset-y-0 right-0 z-[70] w-full sm:w-[420px] bg-white border-l border-[#E2E8E3] shadow-2xl flex flex-col">
          <div className="px-4 py-3 bg-[#166534] text-white flex items-center justify-between">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-sm">
                <Sparkles className="w-4 h-4" />
                <span>TourOS AI Copilot</span>
              </div>
              <div className="text-[11px] text-emerald-100">Vai trò: {roleLabel || role}</div>
            </div>
            <button onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/15">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-[#F7FAF7]">
            {messages.length === 0 && (
              <div className="space-y-2 py-4">
                <div className="text-xs font-medium text-[#475569] px-1">Gợi ý câu hỏi nhanh:</div>
                {suggestions.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => sendMessage(s)}
                    className="w-full text-left text-xs p-2.5 rounded-lg bg-white border border-[#E2E8E3] hover:border-[#166534] text-[#17201A] transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#166534] text-white'
                      : 'bg-white border border-[#E2E8E3] text-[#17201A] shadow-sm'
                  }`}
                >
                  {m.text || (busy ? 'Đang suy nghĩ...' : '')}

                  {m.role === 'assistant' && m.mapData && (
                    <MapCard mapData={m.mapData} />
                  )}

                  {m.role === 'assistant' && m.hitlDraft && (
                    <BookingDraftActionCard draft={m.hitlDraft} role={role} userId={userId} />
                  )}

                  {m.role === 'assistant' && m.citations && m.citations.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                      {m.citations.map((c, idx) => (
                        <button
                          key={idx}
                          onClick={() => setActiveCit(c)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-medium"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>{c.doc_id}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {m.role === 'assistant' && (m.cacheInfo || m.fallbackMode || (m.tools && m.tools.length > 0)) && (
                    <div className="mt-2 pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {m.cacheInfo?.hit && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                            <Zap className="w-2.5 h-2.5" />
                            Cache HIT ({(m.cacheInfo.similarity * 100).toFixed(0)}%)
                          </span>
                        )}
                        {m.fallbackMode && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700 font-medium">
                            {m.fallbackLabel || 'Chế độ không dùng key (Fallback)'}
                          </span>
                        )}
                        {m.totalMs !== undefined && <span>{m.totalMs} ms</span>}
                      </div>
                      {m.tools && m.tools.length > 0 && (
                        <button
                          onClick={() => setExpandedTraceId(expandedTraceId === m.id ? null : m.id)}
                          className="inline-flex items-center gap-0.5 text-slate-600 hover:text-[#166534]"
                        >
                          <Wrench className="w-2.5 h-2.5" />
                          <span>{m.tools.length} tool(s)</span>
                          {expandedTraceId === m.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  )}

                  {expandedTraceId === m.id && m.tools && (
                    <div className="mt-1.5 p-2 rounded bg-slate-50 border border-slate-200 text-[10px] font-mono space-y-1 text-slate-700">
                      {m.tools.map((t, i) => (
                        <div key={i}>
                          #{t.step} {t.tool} ({t.status}) — {t.latency_ms}ms
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="p-2.5 bg-white border-t border-[#E2E8E3] flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Hỏi quy chế, slot xe, hoặc dán tin nhắn khách..."
              className="flex-1 text-xs px-3 py-2 rounded-lg border border-[#CBD5E1] focus:outline-none focus:border-[#166534]"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="p-2 rounded-lg bg-[#166534] hover:bg-[#14532d] text-white disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      <CitationModal citation={activeCit} onClose={() => setActiveCit(null)} />
    </>
  );
};

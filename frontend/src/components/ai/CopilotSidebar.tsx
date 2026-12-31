import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, Send, Square, RotateCcw, AlertTriangle, Loader2 } from 'lucide-react';
import {
  streamAiChat,
  MAX_PROMPT_CHARS,
  type CitationItem,
  type ToolTraceItem,
  type HitlDraft,
  type MapData,
  type CacheInfo,
} from './aiApi';
import { CitationModal } from './CitationModal';
import { BookingDraftActionCard } from './BookingDraftActionCard';
import { MapCard } from './MapCard';
import { MarkdownMessage } from './MarkdownMessage';
import { MessageDetailsDrawer } from './MessageDetailsDrawer';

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
  demoMode?: boolean;
}

const TOOL_STATUS_LABELS: Record<string, string> = {
  search_knowledge_base: 'Đang tra cứu kho tri thức...',
  get_available_tours: 'Đang kiểm tra lịch khởi hành...',
  check_car_slots: 'Đang kiểm tra ghế xe đưa đón...',
  calculate_tour_quote: 'Đang tính toán báo giá...',
  get_weather_forecast: 'Đang lấy dự báo thời tiết...',
  plan_route: 'Đang tính lộ trình & bản đồ...',
  lookup_by_code: 'Đang tra cứu theo mã ID...',
  manage_tour_draft: 'Đang chuẩn bị thẻ xác nhận Tour...',
  get_finance_summary: 'Đang tổng hợp số liệu tài chính...',
  get_tour_manifest_masked: 'Đang tải danh sách đoàn...',
  suggest_hdv_assignment: 'Đang tìm HDV trống lịch...',
};

const SUGGESTIONS_BY_ROLE: Record<string, string[]> = {
  nv_sale: [
    'T001',
    'Tháng này còn thiếu bao nhiêu để đạt Sale 4?',
    'Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?',
  ],
  founder: [
    'T001',
    'Tổng hợp tài chính toàn công ty tháng này',
    'Gợi ý HDV trống lịch cho đợt sắp tới',
  ],
  lead_sale: [
    'T001',
    'Tổng hợp tài chính đội nhóm tháng này',
    'Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?',
  ],
  nv_hdv: [
    'T001',
    'Cho xem danh sách khách đợt 1 (che CCCD)',
    'Dự báo thời tiết Tà Xùa cuối tuần này?',
  ],
  operations: [
    'T001',
    'Gợi ý HDV trống lịch cho đợt sắp tới',
    'Cuối tuần này tour Tà Xùa còn chỗ xe không?',
  ],
};

export const CopilotSidebar: React.FC<Props> = ({ role, userId, teamId, roleLabel, demoMode = false }) => {
  const storageKey = `touros_copilot_msgs_${role}_${userId || 'anon'}`;
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeStatus, setActiveStatus] = useState<string>('');
  const [rateLimitBanner, setRateLimitBanner] = useState<string | null>(null);
  const [rateLimitUntil, setRateLimitUntil] = useState<number>(0);
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as ChatMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [activeCit, setActiveCit] = useState<CitationItem | null>(null);
  const sessionIdRef = useRef<string>(`cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-40)));
    } catch {}
  }, [messages, storageKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open, activeStatus]);

  useEffect(() => {
    if (!rateLimitUntil) {
      setCooldownSec(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((rateLimitUntil - Date.now()) / 1000));
      setCooldownSec(left);
      if (left <= 0) {
        setRateLimitUntil(0);
        setRateLimitBanner(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [rateLimitUntil]);

  const charCount = input.length;
  const isOverLimit = charCount > MAX_PROMPT_CHARS;
  const isNearLimit = charCount >= Math.floor(MAX_PROMPT_CHARS * 0.85) && !isOverLimit;
  const isRateLimited = cooldownSec > 0;

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setActiveStatus('');
  };

  const clearChat = () => {
    stopGeneration();
    setMessages([]);
    sessionIdRef.current = `cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      sessionStorage.removeItem(storageKey);
    } catch {}
  };

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy || isRateLimited) return;
    if (clean.length > MAX_PROMPT_CHARS) {
      setRateLimitBanner(
        `Bạn đã nhập vượt quá giới hạn ${MAX_PROMPT_CHARS.toLocaleString('vi-VN')} ký tự (hiện tại: ${clean.length.toLocaleString('vi-VN')} ký tự). Vui lòng rút gọn nội dung.`
      );
      return;
    }
    setRateLimitBanner(null);
    setInput('');
    setBusy(true);
    setActiveStatus('Đang phân tích câu hỏi...');

    const controller = new AbortController();
    abortRef.current = controller;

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
      { session_id: sessionIdRef.current, message: clean, role, user_id: userId, team_id: teamId, use_cache: true },
      {
        onCacheInfo: (info) =>
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, cacheInfo: info } : m))),
        onToolStart: (step) => {
          setActiveStatus(TOOL_STATUS_LABELS[step.tool] || `Đang chạy công cụ ${step.tool}...`);
        },
        onToolResult: (step) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, tools: [...(m.tools || []), step] } : m))
          ),
        onCitation: (cit) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, citations: [...(m.citations || []), cit] } : m))
          ),
        onToken: (delta) => {
          setActiveStatus('');
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + delta } : m))
          );
        },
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
        onError: (err) => {
          if (err.code === 'RATE_LIMITED' || err.code === '429') {
            const retrySec = Math.max(5, Number(err.retry_after_sec || 60));
            setRateLimitUntil(Date.now() + retrySec * 1000);
            setRateLimitBanner(err.message || 'Bạn đã đạt giới hạn gửi yêu cầu. Hệ thống tạm ngừng nhận câu hỏi.');
          } else if (err.code === 'PROMPT_TOO_LONG') {
            setRateLimitBanner(err.message);
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: err.message || 'Đã xảy ra lỗi khi gọi AI.' } : m
            )
          );
        },
      },
      { signal: controller.signal, demoMode }
    );
    abortRef.current = null;
    setBusy(false);
    setActiveStatus('');
  };

  const suggestions = SUGGESTIONS_BY_ROLE[role] || SUGGESTIONS_BY_ROLE.nv_sale;
  const formatCooldown = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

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
        <div className="fixed inset-y-0 right-0 z-[70] w-full sm:w-[430px] bg-white border-l border-[#E2E8E3] shadow-2xl flex flex-col">
          <div className="px-4 py-3 bg-[#166534] text-white flex items-center justify-between">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-sm">
                <Sparkles className="w-4 h-4" />
                <span>TourOS AI Copilot</span>
              </div>
              <div className="text-[11px] text-emerald-100">Vai trò: {roleLabel || role} · Gõ mã T001 / NV001 để tra nhanh</div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  onClick={clearChat}
                  className="p-1.5 rounded hover:bg-white/15 text-emerald-100 hover:text-white"
                  title="Cuộc trò chuyện mới"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/15">
                <X className="w-5 h-5" />
              </button>
            </div>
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
                  className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#166534] text-white whitespace-pre-wrap'
                      : 'bg-white border border-[#E2E8E3] text-[#17201A] shadow-sm'
                  }`}
                >
                  {m.role === 'user' ? (
                    m.text
                  ) : m.text ? (
                    <MarkdownMessage content={m.text} />
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#166534]" />
                      {activeStatus || 'Đang xử lý...'}
                    </span>
                  )}

                  {m.role === 'assistant' && m.mapData && (
                    <MapCard mapData={m.mapData} />
                  )}

                  {m.role === 'assistant' && m.hitlDraft && (
                    <BookingDraftActionCard draft={m.hitlDraft} role={role} userId={userId} demoMode={demoMode} />
                  )}

                  {m.role === 'assistant' && (
                    <MessageDetailsDrawer
                      citations={m.citations}
                      tools={m.tools}
                      cacheInfo={m.cacheInfo}
                      totalMs={m.totalMs}
                      fallbackMode={m.fallbackMode}
                      fallbackLabel={m.fallbackLabel}
                      onSelectCitation={setActiveCit}
                    />
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {(rateLimitBanner || isOverLimit) && (
            <div className="px-3 py-2 bg-red-50 border-t border-red-200 text-[11px] text-red-700 flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <div className="flex-1">
                {isOverLimit
                  ? `Bạn đã nhập vượt quá giới hạn ${MAX_PROMPT_CHARS.toLocaleString('vi-VN')} ký tự (${charCount.toLocaleString('vi-VN')}/${MAX_PROMPT_CHARS.toLocaleString('vi-VN')}). Vui lòng rút gọn nội dung.`
                  : rateLimitBanner}
                {isRateLimited && (
                  <span className="ml-1.5 font-mono font-bold text-red-800">
                    (Mở lại sau {formatCooldown(cooldownSec)})
                  </span>
                )}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="p-2.5 bg-white border-t border-[#E2E8E3] space-y-1.5"
          >
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                value={input}
                disabled={isRateLimited}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!isOverLimit && !isRateLimited && !busy) sendMessage(input);
                  }
                }}
                placeholder={
                  isRateLimited
                    ? `Đã chạm giới hạn — mở lại sau ${formatCooldown(cooldownSec)}...`
                    : 'Hỏi quy chế, gõ mã T001 / NV001, hoặc dán tin nhắn khách...'
                }
                className={`flex-1 text-xs px-3 py-2 rounded-lg border resize-none max-h-28 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 ${
                  isOverLimit
                    ? 'border-red-400 focus:border-red-500 bg-red-50/40'
                    : 'border-[#CBD5E1] focus:border-[#166534]'
                }`}
              />
              {busy ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  title="Dừng tạo câu trả lời"
                  className="p-2 rounded-lg bg-red-600 hover:bg-red-700 text-white"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() || isOverLimit || isRateLimited}
                  className="p-2 rounded-lg bg-[#166534] hover:bg-[#14532d] text-white disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between text-[10px] px-0.5">
              <span className="text-slate-400">Enter để gửi · Shift+Enter xuống dòng</span>
              <span
                className={`font-mono ${
                  isOverLimit
                    ? 'text-red-600 font-bold'
                    : isNearLimit
                    ? 'text-amber-600 font-semibold'
                    : 'text-slate-400'
                }`}
              >
                {charCount.toLocaleString('vi-VN')} / {MAX_PROMPT_CHARS.toLocaleString('vi-VN')}
              </span>
            </div>
          </form>
        </div>
      )}

      <CitationModal citation={activeCit} onClose={() => setActiveCit(null)} />
    </>
  );
};

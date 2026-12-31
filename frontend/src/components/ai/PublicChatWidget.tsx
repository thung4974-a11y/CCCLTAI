import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, X, Send, Square, AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import { streamAiChat, MAX_PROMPT_CHARS, type CitationItem, type CacheInfo, type MapData } from './aiApi';
import { CitationModal } from './CitationModal';
import { MapCard } from './MapCard';
import { MarkdownMessage } from './MarkdownMessage';
import { MessageDetailsDrawer } from './MessageDetailsDrawer';

interface Msg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: CitationItem[];
  mapData?: MapData;
  cacheInfo?: CacheInfo;
  totalMs?: number;
  fallbackMode?: boolean;
  fallbackLabel?: string | null;
}

const QUICK_QS = [
  'T001',
  'Chính sách đặt cọc và hoàn hủy thế nào?',
  'Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?',
  'Người mới đi trekking nên mang đồ gì?',
];

export const PublicChatWidget: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [activeCit, setActiveCit] = useState<CitationItem | null>(null);
  const [limitBanner, setLimitBanner] = useState<string | null>(null);
  const [rateLimitUntil, setRateLimitUntil] = useState<number>(0);
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const sessionIdRef = useRef<string>(`pub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  const abortRef = useRef<AbortController | null>(null);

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
        setLimitBanner(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [rateLimitUntil]);

  const charCount = input.length;
  const isOverLimit = charCount > MAX_PROMPT_CHARS;
  const isRateLimited = cooldownSec > 0;

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  };

  const resetChat = () => {
    stopGeneration();
    setMsgs([]);
    setLimitBanner(null);
    sessionIdRef.current = `pub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  };

  const ask = async (q: string) => {
    const clean = q.trim();
    if (!clean || busy || isRateLimited) return;
    if (clean.length > MAX_PROMPT_CHARS) {
      setLimitBanner(`Bạn đã nhập vượt quá giới hạn ${MAX_PROMPT_CHARS.toLocaleString('vi-VN')} ký tự. Vui lòng rút gọn câu hỏi.`);
      return;
    }
    setLimitBanner(null);
    setInput('');
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const aid = `pa_${Date.now()}`;
    setMsgs((p) => [...p, { id: `pu_${Date.now()}`, role: 'user', text: clean }, { id: aid, role: 'assistant', text: '', citations: [] }]);

    await streamAiChat(
      '/ai/public/chat',
      { session_id: sessionIdRef.current, message: clean, use_cache: true },
      {
        onCacheInfo: (info) => setMsgs((p) => p.map((m) => (m.id === aid ? { ...m, cacheInfo: info } : m))),
        onCitation: (cit) => setMsgs((p) => p.map((m) => (m.id === aid ? { ...m, citations: [...(m.citations || []), cit] } : m))),
        onMapData: (mapData) => setMsgs((p) => p.map((m) => (m.id === aid ? { ...m, mapData } : m))),
        onToken: (delta) => setMsgs((p) => p.map((m) => (m.id === aid ? { ...m, text: m.text + delta } : m))),
        onDone: (info) =>
          setMsgs((p) =>
            p.map((m) =>
              m.id === aid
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
            setLimitBanner(err.message || 'Bạn đã đạt giới hạn gửi câu hỏi. Hệ thống tạm ngừng.');
          } else if (err.code === 'PROMPT_TOO_LONG') {
            setLimitBanner(err.message);
          }
          setMsgs((p) => p.map((m) => (m.id === aid ? { ...m, text: err.message } : m)));
        },
      },
      { signal: controller.signal }
    );
    abortRef.current = null;
    setBusy(false);
  };

  const formatCooldown = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-[#166534] hover:bg-[#14532d] text-white px-4 py-2.5 shadow-lg text-xs font-semibold"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Hỏi đáp Trekking (Public)</span>
        </button>
      )}

      {open && (
        <div className="fixed bottom-5 right-5 z-[60] w-[360px] max-w-[calc(100vw-24px)] h-[480px] rounded-xl bg-white shadow-2xl border border-[#E2E8E3] flex flex-col overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#166534] text-white flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold">Trợ lý Mắt Xanh (Chỉ đọc)</div>
              <div className="text-[10px] text-emerald-100">Phạm vi PUBLIC · Gõ mã T001 để xem nhanh tour</div>
            </div>
            <div className="flex items-center gap-1">
              {msgs.length > 0 && (
                <button
                  onClick={resetChat}
                  className="p-1 rounded hover:bg-white/15 text-emerald-100 hover:text-white"
                  title="Tạo đoạn chat mới"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/15" title="Đóng">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F7FAF7] text-xs">
            {msgs.length === 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500">Hỏi nhanh lịch trình, giá, cọc 50%, slot xe hoặc mã tour:</div>
                {QUICK_QS.map((q, i) => (
                  <button
                    key={i}
                    onClick={() => ask(q)}
                    className="w-full text-left p-2 rounded-lg bg-white border border-slate-200 hover:border-[#166534]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            {msgs.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[90%] rounded-lg px-2.5 py-1.5 ${m.role === 'user' ? 'bg-[#166534] text-white whitespace-pre-wrap' : 'bg-white border border-slate-200 text-slate-800'}`}>
                  {m.role === 'user' ? (
                    m.text
                  ) : m.text ? (
                    <MarkdownMessage content={m.text} />
                  ) : (
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Loader2 className="w-3 h-3 animate-spin" /> Đang trả lời...
                    </span>
                  )}
                  {m.role === 'assistant' && m.mapData && m.mapData.public_safe !== false && (
                    <MapCard mapData={m.mapData} />
                  )}
                  {m.role === 'assistant' && (
                    <MessageDetailsDrawer
                      citations={m.citations}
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
          </div>

          {(limitBanner || isOverLimit) && (
            <div className="px-2.5 py-1.5 bg-red-50 border-t border-red-200 text-[10px] text-red-700 flex items-start gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600" />
              <span>
                {isOverLimit
                  ? `Bạn đã nhập vượt quá ${MAX_PROMPT_CHARS.toLocaleString('vi-VN')} ký tự.`
                  : limitBanner}
                {isRateLimited && ` (Mở lại sau ${formatCooldown(cooldownSec)})`}
              </span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="p-2 bg-white border-t border-slate-200 space-y-1"
          >
            <div className="flex gap-1.5">
              <input
                value={input}
                disabled={isRateLimited}
                onChange={(e) => setInput(e.target.value)}
                placeholder={isRateLimited ? `Tạm ngừng — mở lại sau ${formatCooldown(cooldownSec)}` : 'Nhập câu hỏi hoặc mã T001...'}
                className={`flex-1 text-xs px-2.5 py-1.5 rounded border focus:outline-none disabled:bg-slate-100 ${
                  isOverLimit ? 'border-red-400 bg-red-50/40' : 'border-slate-300 focus:border-[#166534]'
                }`}
              />
              {busy ? (
                <button type="button" onClick={stopGeneration} className="p-1.5 rounded bg-red-600 text-white" title="Dừng">
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button type="submit" disabled={!input.trim() || isOverLimit || isRateLimited} className="p-1.5 rounded bg-[#166534] text-white disabled:opacity-40">
                  <Send className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="text-right text-[10px] font-mono text-slate-400">
              <span className={isOverLimit ? 'text-red-600 font-bold' : ''}>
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

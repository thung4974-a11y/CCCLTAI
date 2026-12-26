import React, { useState } from 'react';
import { MessageCircle, X, Send, BookOpen, Zap } from 'lucide-react';
import { streamAiChat, type CitationItem, type CacheInfo, type MapData } from './aiApi';
import { CitationModal } from './CitationModal';
import { MapCard } from './MapCard';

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
  'Chính sách đặt cọc và hoàn hủy thế nào?',
  'Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?',
  'Quãng đường từ Big C Thăng Long đi Núi Hàm Lợn bao xa?',
  'Người mới đi trekking nên mang đồ gì?',
];

export const PublicChatWidget: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [activeCit, setActiveCit] = useState<CitationItem | null>(null);

  const ask = async (q: string) => {
    const clean = q.trim();
    if (!clean || busy) return;
    setInput('');
    setBusy(true);
    const aid = `pa_${Date.now()}`;
    setMsgs((p) => [...p, { id: `pu_${Date.now()}`, role: 'user', text: clean }, { id: aid, role: 'assistant', text: '', citations: [] }]);

    await streamAiChat('/ai/public/chat', { message: clean, use_cache: true }, {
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
      onError: (err) => setMsgs((p) => p.map((m) => (m.id === aid ? { ...m, text: err.message } : m))),
    });
    setBusy(false);
  };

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
        <div className="fixed bottom-5 right-5 z-[60] w-[350px] max-w-[calc(100vw-24px)] h-[460px] rounded-xl bg-white shadow-2xl border border-[#E2E8E3] flex flex-col overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#166534] text-white flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold">Trợ lý Mắt Xanh (Chỉ đọc)</div>
              <div className="text-[10px] text-emerald-100">Phạm vi PUBLIC · Bảo vệ rate limit</div>
            </div>
            <button onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/15">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F7FAF7] text-xs">
            {msgs.length === 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500">Hỏi nhanh lịch trình, giá, cọc 50%, slot xe:</div>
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
                <div className={`max-w-[90%] rounded-lg px-2.5 py-1.5 whitespace-pre-wrap ${m.role === 'user' ? 'bg-[#166534] text-white' : 'bg-white border border-slate-200 text-slate-800'}`}>
                  {m.text || '...'}
                  {m.role === 'assistant' && m.mapData && m.mapData.public_safe !== false && (
                    <MapCard mapData={m.mapData} />
                  )}
                  {(m.cacheInfo?.hit || m.fallbackMode || m.totalMs !== undefined) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                      {m.cacheInfo?.hit && (
                        <span className="inline-flex items-center gap-0.5 text-amber-700 font-medium">
                          <Zap className="w-2.5 h-2.5" /> Trả nhanh từ Semantic Cache
                        </span>
                      )}
                      {m.fallbackMode && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">
                          {m.fallbackLabel || 'Chế độ không dùng key (Fallback)'}
                        </span>
                      )}
                      {m.totalMs !== undefined && <span>{m.totalMs} ms</span>}
                    </div>
                  )}
                  {m.citations && m.citations.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {m.citations.map((c, idx) => (
                        <button
                          key={idx}
                          onClick={() => setActiveCit(c)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px]"
                        >
                          <BookOpen className="w-2.5 h-2.5" /> {c.doc_id}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="p-2 bg-white border-t border-slate-200 flex gap-1.5"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nhập câu hỏi..."
              className="flex-1 text-xs px-2.5 py-1.5 rounded border border-slate-300 focus:outline-none focus:border-[#166534]"
            />
            <button type="submit" disabled={busy} className="p-1.5 rounded bg-[#166534] text-white disabled:opacity-50">
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
      <CitationModal citation={activeCit} onClose={() => setActiveCit(null)} />
    </>
  );
};

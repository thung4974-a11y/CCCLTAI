import React from 'react';
import { X, BookOpen, ShieldCheck } from 'lucide-react';
import type { CitationItem } from './aiApi';

interface Props {
  citation: CitationItem | null;
  onClose: () => void;
}

export const CitationModal: React.FC<Props> = ({ citation, onClose }) => {
  if (!citation) return null;

  const badgeColor =
    citation.access_level === 'management'
      ? 'bg-red-50 text-red-700 border-red-200'
      : citation.access_level === 'internal'
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-[#E2E8E3] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 bg-[#F7FAF7] border-b border-[#E2E8E3]">
          <div className="flex items-center gap-2 text-[#166534] font-semibold text-sm">
            <BookOpen className="w-4 h-4" />
            <span>Nguồn trích dẫn RAG</span>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-200/60 text-gray-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 text-xs font-mono rounded bg-slate-100 text-slate-700 border border-slate-200">
              {citation.doc_id}
            </span>
            <span className={`px-2 py-0.5 text-xs font-medium rounded border flex items-center gap-1 ${badgeColor}`}>
              <ShieldCheck className="w-3 h-3" />
              {citation.access_level}
            </span>
          </div>
          <div>
            <div className="font-semibold text-[#17201A]">{citation.title}</div>
            <div className="text-xs text-[#66736A] mt-0.5">Mục: {citation.section}</div>
          </div>
          <div className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-200 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
            {citation.snippet}
          </div>
        </div>
      </div>
    </div>
  );
};

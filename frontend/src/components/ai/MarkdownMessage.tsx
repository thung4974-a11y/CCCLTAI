import React from 'react';

interface Props {
  content: string;
  inverted?: boolean;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Pure-React inline Markdown parser (ZERO dangerouslySetInnerHTML, ZERO raw HTML execution).
 * Any HTML tags like <script>, <img>, <iframe> are rendered strictly as escaped literal text.
 */
function renderInline(text: string, keyPrefix: string, inverted?: boolean): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const k = `${keyPrefix}-${partIdx++}`;
    if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={k}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={
              inverted
                ? 'underline font-semibold text-emerald-100 hover:text-white'
                : 'underline font-semibold text-[#166534] hover:text-[#14532d]'
            }
          >
            {label}
          </a>
        );
      } else {
        nodes.push(`${label}`);
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <strong key={k} className="font-semibold">
          {match[4]}
        </strong>
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <code
          key={k}
          className={
            inverted
              ? 'px-1 py-0.5 rounded bg-white/15 font-mono text-[11px]'
              : 'px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-800'
          }
        >
          {match[5]}
        </code>
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <em key={k} className="italic">
          {match[6]}
        </em>
      );
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export const MarkdownMessage: React.FC<Props> = ({ content, inverted }) => {
  const raw = String(content || '');
  if (!raw.trim()) return null;

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-1.5 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-slate-100/80 text-slate-800">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2 py-1.5 font-semibold border-b border-slate-200">
                    {renderInline(h, `th-${i}-${hi}`, inverted)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b last:border-b-0 border-slate-100">
                  {r.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1.5 align-top">
                      {renderInline(cell, `td-${i}-${ri}-${ci}`, inverted)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const cls =
        level === 1
          ? 'text-sm font-bold mt-2 mb-1'
          : level === 2
          ? 'text-xs font-bold mt-2 mb-1'
          : 'text-xs font-semibold mt-1.5 mb-0.5';
      blocks.push(
        <div key={`h-${i}`} className={cls}>
          {renderInline(hMatch[2], `h-${i}`, inverted)}
        </div>
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      const startI = i;
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${startI}`} className="list-disc pl-4 space-y-1 my-1">
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it, `ul-${startI}-${idx}`, inverted)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      const startI = i;
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${startI}`} className="list-decimal pl-4 space-y-1 my-1">
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it, `ol-${startI}-${idx}`, inverted)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph (group consecutive plain lines)
    const paraLines: string[] = [];
    const startI = i;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${startI}`} className="my-1 first:mt-0 last:mb-0">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${startI}-${idx}`, inverted)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-1 break-words">{blocks}</div>;
};

"use strict";

/**
 * Markdown knowledge base loader, structure-aware chunker, and embedding cache manager.
 * - Reads all 14 .md files recursively (pure Node 18 `fs.readdirSync`, no Node 20 `fs.glob`).
 * - Computes SHA-256 corpus_hash and stores `embedding_model` alongside cached vectors so
 *   cache automatically invalidates when model changes or documents are updated.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function walkMarkdownFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files = files.concat(walkMarkdownFiles(full));
    else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) files.push(full);
  }
  return files.sort();
}

function parseFrontmatter(text) {
  if (!text.startsWith("---")) return { meta: {}, body: text };
  const second = text.indexOf("---", 3);
  if (second === -1) return { meta: {}, body: text };
  const fmRaw = text.slice(3, second).trim();
  const body = text.slice(second + 3).trim();
  const meta = {};
  for (const line of fmRaw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes(":")) continue;
    const idx = trimmed.indexOf(":");
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim();
    if (v.startsWith("[") && v.endsWith("]")) {
      try {
        meta[k] = JSON.parse(v);
      } catch (_) {
        meta[k] = v
          .slice(1, -1)
          .split(",")
          .map((x) => x.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      }
    } else {
      meta[k] = v.replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body };
}

function stripHtmlComments(text) {
  const re = /<!--[\s\S]*?-->/gi;
  const found = re.test(text);
  const cleaned = text.replace(re, "").replace(/\n{3,}/g, "\n\n").trim();
  return { cleaned, found };
}

function approxTokens(text) {
  return Math.floor(text.trim().split(/\s+/).filter(Boolean).length * 1.3);
}

function splitLongSection(sectionText, maxTokens = 500, overlapRatio = 0.15) {
  if (approxTokens(sectionText) <= maxTokens) return [sectionText];

  const blocks = [];
  let cur = [];
  let inTable = false;
  for (const line of sectionText.split(/\r?\n/)) {
    const isTbl = line.trim().startsWith("|");
    if (isTbl) {
      if (!inTable && cur.length) {
        blocks.push(cur.join("\n").trim());
        cur = [];
      }
      inTable = true;
      cur.push(line);
    } else if (inTable) {
      blocks.push(cur.join("\n").trim());
      cur = line.trim() ? [line] : [];
      inTable = false;
    } else if (!line.trim() && cur.length) {
      blocks.push(cur.join("\n").trim());
      cur = [];
    } else if (line.trim()) {
      cur.push(line);
    }
  }
  if (cur.length) blocks.push(cur.join("\n").trim());
  const nonEmpty = blocks.filter(Boolean);

  const chunks = [];
  let buf = [];
  let bufTok = 0;
  for (const b of nonEmpty) {
    const bt = approxTokens(b);
    if (buf.length && bufTok + bt > maxTokens) {
      chunks.push(buf.join("\n\n"));
      const overlapTok = Math.floor(maxTokens * overlapRatio);
      const tail = [];
      let tailTok = 0;
      for (let i = buf.length - 1; i >= 0; i--) {
        const it = approxTokens(buf[i]);
        if (tailTok + it <= overlapTok) {
          tail.unshift(buf[i]);
          tailTok += it;
        } else {
          break;
        }
      }
      buf = tail;
      bufTok = tailTok;
    }
    buf.push(b);
    bufTok += bt;
  }
  if (buf.length) chunks.push(buf.join("\n\n"));
  return chunks;
}

function sha256(str) {
  return crypto.createHash("sha256").update(str).digest("hex");
}

function loadKnowledgeBase(kbDir, options = {}) {
  const maxChunkTokens = options.maxChunkTokens || 500;
  const overlapRatio = options.overlapRatio !== undefined ? options.overlapRatio : 0.15;
  const sanitizeInjections = options.sanitizeInjections !== false;

  const files = walkMarkdownFiles(kbDir);
  const chunks = [];
  const corpusHashParts = [];

  for (const filePath of files) {
    const rawText = fs.readFileSync(filePath, "utf8");
    const relPath = path.relative(kbDir, filePath).replace(/\\/g, "/");
    corpusHashParts.push(`${relPath}:${sha256(rawText)}`);

    const { meta, body } = parseFrontmatter(rawText);
    const docId = meta.doc_id || path.basename(filePath, ".md").toUpperCase();
    const title = meta.title || path.basename(filePath, ".md");
    const category = meta.category || "general";
    const accessLevel = meta.access_level || "public";
    const effectiveDate = meta.effective_date || "2026-01-01";
    const tags = Array.isArray(meta.tags) ? meta.tags : meta.tags ? [String(meta.tags)] : [];

    // Split by Markdown headings (# / ## / ###)
    const sections = [];
    let curHeading = title;
    let curLines = [];
    for (const line of body.split(/\r?\n/)) {
      const m = line.trim().match(/^(#{1,3})\s+(.*)$/);
      if (m) {
        if (curLines.length) {
          const txt = curLines.join("\n").trim();
          if (txt) sections.push({ heading: curHeading, text: txt });
        }
        curHeading = m[2].trim();
        curLines = [];
      } else {
        curLines.push(line);
      }
    }
    if (curLines.length) {
      const txt = curLines.join("\n").trim();
      if (txt) sections.push({ heading: curHeading, text: txt });
    }

    let idx = 0;
    for (const sec of sections) {
      const { cleaned, found } = stripHtmlComments(sec.text);
      const secText = sanitizeInjections ? cleaned : sec.text;
      if (!secText.trim()) continue;
      const parts = splitLongSection(secText, maxChunkTokens, overlapRatio);
      for (const part of parts) {
        idx += 1;
        const chunkId = `${docId}#${String(idx).padStart(2, "0")}`;
        chunks.push({
          chunk_id: chunkId,
          doc_id: docId,
          title,
          section_heading: sec.heading,
          category,
          access_level: accessLevel,
          effective_date: effectiveDate,
          tags,
          content: part,
          content_hash: sha256(part),
          source_path: relPath,
          injection_detected: found,
          citation: `[${title} — ${sec.heading}]`,
        });
      }
    }
  }

  const corpusHash = sha256(corpusHashParts.join("|"));
  return { chunks, corpusHash, fileCount: files.length };
}

function loadEmbeddingsCache(cachePath, expectedModel, expectedCorpusHash) {
  try {
    if (!fs.existsSync(cachePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (raw.embedding_model !== expectedModel) return null;
    if (raw.corpus_hash !== expectedCorpusHash) return null;
    if (!raw.vectors || typeof raw.vectors !== "object") return null;
    return raw;
  } catch (_) {
    return null;
  }
}

function saveEmbeddingsCache(cachePath, model, corpusHash, vectorsMap) {
  const payload = {
    embedding_model: model,
    corpus_hash: corpusHash,
    chunk_count: Object.keys(vectorsMap).length,
    updated_at: new Date().toISOString(),
    vectors: vectorsMap,
  };
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(payload), "utf8");
    return { ...payload, saved: true };
  } catch (err) {
    console.warn(`[AI CACHE WARNING] Không thể ghi embeddings cache (${cachePath}): ${err.message}. Hệ thống vẫn chạy bình thường.`);
    return { ...payload, saved: false, warning: err.message };
  }
}

module.exports = {
  loadKnowledgeBase,
  loadEmbeddingsCache,
  saveEmbeddingsCache,
  sha256,
};

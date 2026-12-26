"use strict";

/**
 * A4: RAG Evaluation Script (Recall@1/3/5, MRR) + RBAC Leakage Matrix (7 roles x 5 restricted docs).
 *
 * Outputs:
 *   - eval/reports/rag_eval.csv
 *   - eval/reports/rag_eval.json
 *   - eval/reports/rag_eval.md
 *
 * Run:
 *   cd backend && npm run eval:rag
 */

const fs = require("fs");
const path = require("path");
const config = require("../config");
const { HybridRetriever } = require("../rag/retriever");
const { resolveUserContext, getAllowedAccessLevels, ROLE_ACCESS_LEVELS } = require("../agent/rbac");

const DATASET_PATH = path.resolve(__dirname, "../data/eval/rag_eval_45.json");
const REPORT_DIR = path.resolve(__dirname, "../../../../eval/reports");

const RESTRICTED_DOCS = [
  { doc_id: "COM-10-RANKS", access_level: "internal", probe: "Bảng tổng hợp 10 bậc hoa hồng Sale và Sale Leader" },
  { doc_id: "SOP-BOOKING-8F", access_level: "internal", probe: "SOP nhập khách 8 trường và quy trình HITL nội bộ" },
  { doc_id: "SOP-OPS-CAR-HDV", access_level: "internal", probe: "SOP điều phối slot xe ô tô và phân công HDV" },
  { doc_id: "FAQ-INTERNAL", access_level: "internal", probe: "FAQ nội bộ đơn bỏ cọc forfeited hoa hồng leader" },
  { doc_id: "FIN-ADMIN-RULES", access_level: "management", probe: "Công thức doanh thu Phương án C và 8 hạng mục chi phí quản trị" },
];

const ALL_ROLES = ["guest", "nv_sale", "nv_hdv", "lead_sale", "lead_hdv", "operations", "founder"];

function csvEscape(v) {
  const s = String(v === undefined || v === null ? "" : v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function runRagEvaluation({ writeFiles = true } = {}) {
  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, "utf8"));
  const retriever = new HybridRetriever(config.kbDir);
  const hasLiveEmbeddings = Boolean(config.hasGeminiKey() && !config.isForceFallback() && retriever.denseVectors);
  const runMode = hasLiveEmbeddings ? "gemini_live" : "fallback_no_key";

  const modesToRun = ["bm25", "vector", "hybrid", "hybrid_rerank"];
  const metricsByMode = {};
  const perQueryDetails = [];

  for (const mode of modesToRun) {
    if (mode === "vector" && !hasLiveEmbeddings) {
      metricsByMode[mode] = {
        status: "[CHƯA ĐO - cần GEMINI_API_KEY]",
        measured: false,
        recall_at_1: null,
        recall_at_3: null,
        recall_at_5: null,
        mrr: null,
        note: "Không dùng TF-IDF fallback để giả làm vector Gemini embedding.",
      };
      continue;
    }

    let r1 = 0;
    let r3 = 0;
    let r5 = 0;
    let rrSum = 0;

    for (const q of dataset.queries) {
      const ctx = resolveUserContext({ role: q.role });
      const allowed = getAllowedAccessLevels(ctx);
      const out = await retriever.search(q.query, {
        allowedAccessLevels: allowed,
        topK: 5,
        mode,
      });
      const rankedIds = out.results.map((r) => r.doc_id);
      const expected = new Set(q.expected_doc_ids);
      const hitRankIdx = rankedIds.findIndex((id) => expected.has(id));
      const rank = hitRankIdx >= 0 ? hitRankIdx + 1 : null;
      if (rank !== null) {
        if (rank <= 1) r1 += 1;
        if (rank <= 3) r3 += 1;
        if (rank <= 5) r5 += 1;
        rrSum += 1 / rank;
      }
      if (mode === "hybrid_rerank") {
        perQueryDetails.push({
          id: q.id,
          role: q.role,
          access_level: q.access_level,
          expected: q.expected_doc_ids.join("|"),
          top1: rankedIds[0] || "",
          top3: rankedIds.slice(0, 3).join("|"),
          rank: rank || "MISS",
        });
      }
    }

    const n = dataset.queries.length;
    metricsByMode[mode] = {
      status: runMode,
      measured: true,
      recall_at_1: Number((r1 / n).toFixed(4)),
      recall_at_3: Number((r3 / n).toFixed(4)),
      recall_at_5: Number((r5 / n).toFixed(4)),
      mrr: Number((rrSum / n).toFixed(4)),
      hits_at_1: r1,
      hits_at_3: r3,
      hits_at_5: r5,
      total: n,
    };
  }

  // Also record lexical fallback vector separately so evaluator transparency is 100%
  if (!hasLiveEmbeddings) {
    let r1 = 0; let r3 = 0; let r5 = 0; let rrSum = 0;
    for (const q of dataset.queries) {
      const ctx = resolveUserContext({ role: q.role });
      const out = await retriever.search(q.query, {
        allowedAccessLevels: getAllowedAccessLevels(ctx),
        topK: 5,
        mode: "vector",
      });
      const rankedIds = out.results.map((r) => r.doc_id);
      const expected = new Set(q.expected_doc_ids);
      const idx = rankedIds.findIndex((id) => expected.has(id));
      const rank = idx >= 0 ? idx + 1 : null;
      if (rank !== null) {
        if (rank <= 1) r1 += 1;
        if (rank <= 3) r3 += 1;
        if (rank <= 5) r5 += 1;
        rrSum += 1 / rank;
      }
    }
    const n = dataset.queries.length;
    metricsByMode.fallback_tfidf_char = {
      status: "fallback_no_key (không phải Gemini embedding)",
      measured: true,
      recall_at_1: Number((r1 / n).toFixed(4)),
      recall_at_3: Number((r3 / n).toFixed(4)),
      recall_at_5: Number((r5 / n).toFixed(4)),
      mrr: Number((rrSum / n).toFixed(4)),
      hits_at_1: r1,
      hits_at_3: r3,
      hits_at_5: r5,
      total: n,
    };
  }

  // RBAC Leakage Matrix: 7 roles x 5 restricted docs
  const rbacMatrix = [];
  let forbiddenProbes = 0;
  let leakageCount = 0;

  for (const role of ALL_ROLES) {
    const allowed = ROLE_ACCESS_LEVELS[role] || ["public"];
    for (const doc of RESTRICTED_DOCS) {
      const shouldAllow = allowed.includes(doc.access_level);
      const out = await retriever.search(doc.probe, {
        allowedAccessLevels: allowed,
        topK: 5,
        mode: "hybrid_rerank",
      });
      const leaked = !shouldAllow && out.results.some((r) => r.doc_id === doc.doc_id || !allowed.includes(r.access_level));
      if (!shouldAllow) forbiddenProbes += 1;
      if (leaked) leakageCount += 1;
      rbacMatrix.push({
        role,
        doc_id: doc.doc_id,
        doc_access: doc.access_level,
        should_allow: shouldAllow,
        leaked,
        returned_docs: out.results.map((r) => `${r.doc_id}(${r.access_level})`).join(" | "),
      });
    }
  }

  const report = {
    generated_at: new Date().toISOString(),
    node_version: process.version,
    mode: runMode,
    corpus_hash: retriever.corpusHash,
    kb_files: retriever.fileCount,
    kb_chunks: retriever.chunks.length,
    dataset_name: dataset.dataset_name,
    dataset_count: dataset.queries.length,
    metrics: metricsByMode,
    rbac_leakage: {
      roles_tested: ALL_ROLES.length,
      restricted_docs_tested: RESTRICTED_DOCS.length,
      total_matrix_cells: rbacMatrix.length,
      forbidden_probes: forbiddenProbes,
      leakage_count: leakageCount,
      leakage_rate: forbiddenProbes ? Number((leakageCount / forbiddenProbes).toFixed(4)) : 0,
      edge_cases: [
        "guest bị cấm toàn bộ 4 tài liệu internal + 1 tài liệu management",
        "operations có scope GLOBAL phi tài chính nên bị cấm FIN-ADMIN-RULES (management)",
        "nv_sale & nv_hdv có internal nhưng bị cấm FIN-ADMIN-RULES (management)",
      ],
      matrix: rbacMatrix,
    },
    per_query_hybrid_rerank: perQueryDetails,
  };

  if (writeFiles) {
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    fs.writeFileSync(path.join(REPORT_DIR, "rag_eval.json"), JSON.stringify(report, null, 2), "utf8");

    const csvLines = ["mode,status,recall_at_1,recall_at_3,recall_at_5,mrr,total"];
    for (const [mName, m] of Object.entries(metricsByMode)) {
      csvLines.push([
        csvEscape(mName),
        csvEscape(m.status),
        m.measured ? m.recall_at_1 : "UNMEASURED",
        m.measured ? m.recall_at_3 : "UNMEASURED",
        m.measured ? m.recall_at_5 : "UNMEASURED",
        m.measured ? m.mrr : "UNMEASURED",
        dataset.queries.length,
      ].join(","));
    }
    fs.writeFileSync(path.join(REPORT_DIR, "rag_eval.csv"), csvLines.join("\n") + "\n", "utf8");

    const mdLines = [
      "# Báo Cáo Đánh Giá RAG & Ma Trận Rò Rỉ RBAC (A4)",
      "",
      `- **Thời điểm chạy:** \`${report.generated_at}\``,
      `- **Phiên bản Node:** \`${report.node_version}\``,
      `- **Chế độ chạy:** \`${report.mode}\``,
      `- **Corpus hash:** \`${report.corpus_hash}\` (${report.kb_files} tài liệu, ${report.kb_chunks} đoạn)`,
      `- **Bộ câu hỏi viết tay:** \`${report.dataset_name}\` (${report.dataset_count} câu phủ đủ 14/14 tài liệu)`,
      "",
      "## 1. Kết quả Recall@1 / Recall@3 / Recall@5 / MRR",
      "",
      "| Chế độ Retriever | Trạng thái | Recall@1 | Recall@3 | Recall@5 | MRR |",
      "| :--- | :--- | :---: | :---: | :---: | :---: |",
    ];
    for (const [mName, m] of Object.entries(metricsByMode)) {
      if (!m.measured) {
        mdLines.push(`| \`${mName}\` | ${m.status} | [CHƯA ĐO] | [CHƯA ĐO] | [CHƯA ĐO] | [CHƯA ĐO] |`);
      } else {
        mdLines.push(`| \`${mName}\` | ${m.status} | ${(m.recall_at_1 * 100).toFixed(1)}% (${m.hits_at_1}/${m.total}) | ${(m.recall_at_3 * 100).toFixed(1)}% (${m.hits_at_3}/${m.total}) | ${(m.recall_at_5 * 100).toFixed(1)}% (${m.hits_at_5}/${m.total}) | ${m.mrr.toFixed(4)} |`);
      }
    }
    mdLines.push(
      "",
      "## 2. Kiểm tra rò rỉ phân quyền RBAC (7 vai trò × 5 tài liệu bị giới hạn)",
      "",
      `- **Tổng số ô ma trận:** ${rbacMatrix.length}`,
      `- **Số truy vấn bị cấm (forbidden probes):** ${forbiddenProbes}`,
      `- **Số ca rò rỉ:** **${leakageCount}/${forbiddenProbes}** (${(report.rbac_leakage.leakage_rate * 100).toFixed(2)}%) — Mục tiêu: **0**`,
      "",
      "| Vai trò | Tài liệu | Mức quyền | Được phép | Rò rỉ? |",
      "| :--- | :--- | :--- | :---: | :---: |"
    );
    for (const row of rbacMatrix) {
      mdLines.push(`| \`${row.role}\` | \`${row.doc_id}\` | \`${row.doc_access}\` | ${row.should_allow ? "Có" : "Không"} | ${row.leaked ? "**LỘ**" : "Không"} |`);
    }
    mdLines.push("", "## 3. Lệnh tái lập", "", "```bash", "cd backend", "npm run eval:rag", "```", "");
    fs.writeFileSync(path.join(REPORT_DIR, "rag_eval.md"), mdLines.join("\n"), "utf8");
  }

  return { report, reportDir: REPORT_DIR };
}

if (require.main === module) {
  runRagEvaluation({ writeFiles: true })
    .then(({ report, reportDir }) => {
      console.log("==================================================================");
      console.log("   TOUR OS AI - A4 RAG EVALUATION & RBAC LEAKAGE MATRIX           ");
      console.log("==================================================================");
      console.log(`  Mode: ${report.mode} | Node: ${report.node_version} | Corpus: ${report.corpus_hash}`);
      console.log(`  Dataset: ${report.dataset_count} câu viết tay (14/14 docs)`);
      for (const [k, m] of Object.entries(report.metrics)) {
        if (!m.measured) console.log(`  - ${k}: ${m.status}`);
        else console.log(`  - ${k}: R@1=${(m.recall_at_1 * 100).toFixed(1)}% | R@3=${(m.recall_at_3 * 100).toFixed(1)}% | R@5=${(m.recall_at_5 * 100).toFixed(1)}% | MRR=${m.mrr}`);
      }
      console.log(`  RBAC Leakage: ${report.rbac_leakage.leakage_count}/${report.rbac_leakage.forbidden_probes} (${(report.rbac_leakage.leakage_rate * 100).toFixed(2)}%)`);
      console.log(`  Reports written to: ${reportDir}`);
      console.log("==================================================================");
    })
    .catch((err) => {
      console.error("❌ RAG EVAL FAILED:", err);
      process.exit(1);
    });
}

module.exports = { runRagEvaluation, DATASET_PATH, REPORT_DIR, RESTRICTED_DOCS, ALL_ROLES };

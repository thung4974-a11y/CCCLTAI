"use strict";

/**
 * A4 Test Suite: Hand-authored RAG eval dataset, Recall@1/3/5 & MRR,
 * zero RBAC leakage across 7 roles x 5 restricted docs, and CSV/JSON/MD reports.
 *
 * Run: node backend/tests/ai_a4_rag_eval.test.js
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const config = require("../src/ai/config");
const { loadKnowledgeBase } = require("../src/ai/rag/ingest");
const { runRagEvaluation, DATASET_PATH, REPORT_DIR } = require("../src/ai/scripts/evalRag");

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - A4 RAG EVALUATION & RBAC LEAKAGE TEST SUITE       ");
  console.log("==================================================================");

  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, "utf8"));
  const kb = loadKnowledgeBase(config.kbDir);
  const actualDocIds = new Set(kb.chunks.map((c) => c.doc_id));
  const coveredDocIds = new Set();
  for (const q of dataset.queries) {
    for (const id of q.expected_doc_ids) coveredDocIds.add(id);
  }

  assert.ok(dataset.queries.length >= 40, `Kỳ vọng >= 40 câu, thực tế ${dataset.queries.length}`);
  for (const id of actualDocIds) {
    assert.ok(coveredDocIds.has(id), `Dataset thiếu câu hỏi cho tài liệu: ${id}`);
  }
  console.log(`  ✓ PASS [1/4]: Bộ câu hỏi viết tay có ${dataset.queries.length} câu, phủ đủ ${coveredDocIds.size}/${actualDocIds.size} tài liệu`);

  const { report } = await runRagEvaluation({ writeFiles: true });
  assert.strictEqual(report.rbac_leakage.leakage_count, 0, "PHẢI đạt 0 ca rò rỉ RBAC!");
  assert.strictEqual(report.rbac_leakage.roles_tested, 7);
  assert.strictEqual(report.rbac_leakage.restricted_docs_tested, 5);
  console.log(`  ✓ PASS [2/4]: Ma trận RBAC 7x5 đạt 0/${report.rbac_leakage.forbidden_probes} rò rỉ`);

  if (!config.hasGeminiKey() || config.isForceFallback()) {
    assert.strictEqual(report.metrics.vector.measured, false);
    assert.ok(report.metrics.vector.status.includes("CHƯA ĐO"));
    console.log("  ✓ PASS [3/4]: Khi thiếu GEMINI_API_KEY, chế độ vector được đánh dấu [CHƯA ĐO] (không giả số)");
  } else {
    assert.strictEqual(report.metrics.vector.measured, true);
    console.log("  ✓ PASS [3/4]: Có GEMINI_API_KEY, đã đo vector thật");
  }

  for (const fname of ["rag_eval.csv", "rag_eval.json", "rag_eval.md"]) {
    const fpath = path.join(REPORT_DIR, fname);
    assert.ok(fs.existsSync(fpath), `Thiếu file báo cáo: ${fpath}`);
    const content = fs.readFileSync(fpath, "utf8");
    assert.ok(content.includes(report.corpus_hash) || fname.endsWith(".csv"));
  }
  const hr = report.metrics.hybrid_rerank;
  assert.ok(hr.recall_at_5 >= 0.85, `Kỳ vọng Recall@5 >= 85%, thực tế ${hr.recall_at_5}`);
  console.log(`  ✓ PASS [4/4]: Xuất đủ CSV/JSON/MD vào eval/reports/ (hybrid_rerank R@1=${(hr.recall_at_1 * 100).toFixed(1)}%, R@5=${(hr.recall_at_5 * 100).toFixed(1)}%, MRR=${hr.mrr})`);

  console.log("\n==================================================================");
  console.log("  KẾT QUẢ A4: PASS 4/4 TESTS!");
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});

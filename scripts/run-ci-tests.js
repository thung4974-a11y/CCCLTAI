"use strict";

/**
 * Unified CI Test Runner (Node 18+ & Node 20+, zero secrets, offline/mock safe).
 * Runs all 15 AI V2 + Schema + Startup suites in backend/tests/.
 * Note: Legacy `finance_month.test.js:92` has a pre-existing hardcoded futurePeriod='2026-12'
 * and is excluded from the CI AI suite until that legacy test uses a dynamic future month.
 */

const { spawnSync } = require("child_process");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const BACKEND_DIR = path.join(ROOT_DIR, "backend");

const TEST_FILES = [
  "tests/ai_a1_weather.test.js",
  "tests/ai_a2_risk_levels.test.js",
  "tests/ai_a3_hitl.test.js",
  "tests/ai_a4_rag_eval.test.js",
  "tests/ai_a5_telegram.test.js",
  "tests/ai_a6_maps.test.js",
  "tests/ai_golden_ext.test.js",
  "tests/ai_pii_guard.test.js",
  "tests/ai_semantic_cache.test.js",
  "tests/ai_out_of_scope_and_resilience.test.js",
  "tests/ai_step3_data_and_ingest.test.js",
  "tests/ai_gemini_live_and_fallback.test.js",
  "tests/ai_parity_py_vs_node.test.js",
  "tests/schema_parity.test.js",
  "tests/verify_package_and_startup.test.js",
];

const env = {
  ...process.env,
  ALLOW_DB_MISSING_FOR_UNIT_TEST: "true",
  GEMINI_API_KEY: "",
  NOTIFY_MODE: "dry_run",
  ENABLE_AUTO_UNMASK: "false",
};

console.log(`=== TourOS CI Test Suite (Node ${process.version}, ${TEST_FILES.length} suites) ===`);

for (const rel of TEST_FILES) {
  console.log(`\n>>> RUNNING ${rel}`);
  const res = spawnSync(process.execPath, [rel], {
    cwd: BACKEND_DIR,
    env,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    console.error(`\n❌ FAILED: ${rel} (exit ${res.status})`);
    process.exit(res.status || 1);
  }
}

console.log(`\n=== ✅ ALL ${TEST_FILES.length} CI SUITES PASSED ===`);

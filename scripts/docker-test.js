"use strict";

/**
 * Cross-platform wrapper for `npm run docker:test`.
 * Runs the 15-suite CI test runner inside the Docker `app` image (offline/mock safe).
 */

const { spawnSync } = require("child_process");
const path = require("path");

const root = path.resolve(__dirname, "..");
const args = [
  "compose",
  "--env-file",
  ".env.docker",
  "run",
  "--rm",
  "--no-deps",
  "-e",
  "ALLOW_DB_MISSING_FOR_UNIT_TEST=true",
  "-e",
  "DB_HOST=",
  "-e",
  "DB_PORT=",
  "-e",
  "DB_USER=",
  "-e",
  "DB_PASSWORD=",
  "-e",
  "DB_NAME=",
  "-e",
  "GEMINI_API_KEY=",
  "-e",
  "NOTIFY_MODE=dry_run",
  "-e",
  "ENABLE_AUTO_UNMASK=false",
  "-v",
  `${path.join(root, "backend", "tests")}:/app/backend/tests:ro`,
  "-v",
  `${path.join(root, "eval", "datasets")}:/app/eval/datasets:ro`,
  "-v",
  `${path.join(root, "eval", "reports")}:/app/eval/reports`,
  "-v",
  `${path.join(root, "frontend", "src")}:/app/frontend/src:ro`,
  "-v",
  `${path.join(root, "scripts")}:/app/scripts:ro`,
  "app",
  "node",
  "/app/scripts/run-ci-tests.js",
];

const res = spawnSync("docker", args, { cwd: root, stdio: "inherit" });
if (res.error) {
  console.error(`❌ Không thể chạy Docker: ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status === null ? 1 : res.status);

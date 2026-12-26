"use strict";

/**
 * Sync compiled frontend/dist/* cleanly into backend/public/ (Node 18+, cross-platform).
 */

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT_DIR, "frontend", "dist");
const DEST_DIR = path.join(ROOT_DIR, "backend", "public");

if (!fs.existsSync(SRC_DIR)) {
  console.error(`❌ Không tìm thấy ${SRC_DIR}. Hãy chạy: npm --prefix frontend run build`);
  process.exit(1);
}

fs.rmSync(DEST_DIR, { recursive: true, force: true });
fs.mkdirSync(DEST_DIR, { recursive: true });
fs.cpSync(SRC_DIR, DEST_DIR, { recursive: true });

const assetsDir = path.join(DEST_DIR, "assets");
const assetCount = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).length : 0;
console.log(`✅ Đã đồng bộ frontend/dist -> backend/public (${assetCount} tệp trong assets/).`);

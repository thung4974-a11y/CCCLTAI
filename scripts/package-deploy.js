"use strict";

/**
 * Reproducible allowlist packager for cPanel deployment:
 * Builds `deploy/touros_backend.zip` in pure Node.js 18 (zero external packages, zero Python/zip CLI needed).
 *
 * Strictly includes ONLY allowlisted backend files + compiled `backend/public/` + `.env.example`.
 * Strictly excludes: `node_modules/`, `.env*` (except `.env.example`), `*.sql`, `tests/`, real `uploads/bills/*`.
 *
 * Usage:
 *   npm run package:deploy
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT_DIR = path.resolve(__dirname, "..");
const BACKEND_DIR = path.join(ROOT_DIR, "backend");
const DEPLOY_DIR = path.join(ROOT_DIR, "deploy");
const OUT_ZIP = path.join(DEPLOY_DIR, "touros_backend.zip");

const ALLOW_FILES = [
  "app.js",
  "server.js",
  "package.json",
  "package-lock.json",
  ".env.example",
  "uploads/bills/.gitkeep",
];
const ALLOW_DIRS = ["src", "scripts", "public"];

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function isAllowedEntry(arcPath) {
  const base = path.posix.basename(arcPath);
  if (base.startsWith(".env") && base !== ".env.example") return false;
  if (arcPath.includes("node_modules/")) return false;
  if (/\.(sql|log|bak)$/i.test(arcPath)) return false;
  if (base === "embeddings_cache.json") return false;
  if (base === "desktop.ini" || base === ".DS_Store") return false;
  if (arcPath.startsWith("uploads/bills/") && base !== ".gitkeep") return false;
  return true;
}

function walkAllowDir(dir, baseDir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkAllowDir(full, baseDir));
    } else if (entry.isFile()) {
      const arc = path.relative(baseDir, full).replace(/\\/g, "/");
      if (isAllowedEntry(arc)) out.push({ full, arc });
    }
  }
  return out;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // Deterministic DOS timestamp (2026-01-01 00:00:00) for reproducible zips
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const { full, arc } of entries) {
    const data = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(data, { level: 6 });
    const nameBuf = Buffer.from(arc, "utf8");
    const crc = crc32(data);

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHdr.writeUInt16LE(8, 8); // deflate
    localHdr.writeUInt16LE(dosTime, 10);
    localHdr.writeUInt16LE(dosDate, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(compressed.length, 18);
    localHdr.writeUInt32LE(data.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);

    localParts.push(localHdr, nameBuf, compressed);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(20, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHdr.writeUInt16LE(8, 10);
    centralHdr.writeUInt16LE(dosTime, 12);
    centralHdr.writeUInt16LE(dosDate, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(compressed.length, 20);
    centralHdr.writeUInt32LE(data.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(0, 38);
    centralHdr.writeUInt32LE(offset, 42);

    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function main() {
  if (!fs.existsSync(path.join(BACKEND_DIR, "public", "index.html"))) {
    console.error("❌ Thiếu backend/public/index.html. Hãy chạy `npm run build:all` trước.");
    process.exit(1);
  }

  const entries = [];
  for (const rel of ALLOW_FILES) {
    const full = path.join(BACKEND_DIR, rel);
    if (fs.existsSync(full) && isAllowedEntry(rel)) {
      entries.push({ full, arc: rel });
    }
  }
  for (const d of ALLOW_DIRS) {
    entries.push(...walkAllowDir(path.join(BACKEND_DIR, d), BACKEND_DIR));
  }
  entries.sort((a, b) => a.arc.localeCompare(b.arc));

  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  const zipBuf = buildZip(entries);
  fs.writeFileSync(OUT_ZIP, zipBuf);

  console.log(`✅ Đã đóng gói ${OUT_ZIP} (${entries.length} tệp, ${zipBuf.length.toLocaleString("en-US")} bytes).`);
  console.log("   Allowlist: app.js, server.js, package*.json, .env.example, src/, scripts/, public/, uploads/bills/.gitkeep");
}

main();

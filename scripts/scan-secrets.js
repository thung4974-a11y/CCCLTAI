"use strict";

/**
 * Secret & Sensitive Data Scanner (`npm run scan:secrets`).
 * Pure Node 18+, zero external dependencies.
 * Exits with code 1 if ANY secret or forbidden reference is found outside explicit allowlists.
 *
 * Usage:
 *   node scripts/scan-secrets.js
 *   node scripts/scan-secrets.js --dir <path>   # scan custom directory (useful for unit tests)
 */

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const dirIdx = args.indexOf("--dir");
const SCAN_ROOT = dirIdx >= 0 && args[dirIdx + 1] ? path.resolve(args[dirIdx + 1]) : ROOT_DIR;
const IS_CUSTOM_DIR = dirIdx >= 0;

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "public",
  ".pytest_cache",
  "__pycache__",
  "test-results",
  "playwright-report",
  "deploy",
]);

const TEXT_EXTS = new Set([
  ".js", ".cjs", ".mjs", ".ts", ".tsx", ".json", ".md", ".txt",
  ".yml", ".yaml", ".sql", ".sh", ".ps1", ".css", ".html", ".example",
  ".toml", ".ini", ".cfg", ".py",
]);

const SPECIAL_TEXT_NAMES = new Set([
  "Dockerfile",
  ".gitignore",
  ".gitattributes",
  ".dockerignore",
  "CODEOWNERS",
  ".env.example",
  ".env.docker.example",
]);

// Files allowed to mention production domain/DB strictly as SAFETY BLOCKLIST or docs warning
const DOMAIN_BLOCKLIST_ALLOWLIST = [
  /^\.gitignore$/,
  /^\.dockerignore$/,
  /^backend\/scripts\/seed-matxanh-demo\.js$/,
  /^backend\/tests\/ai_step3_data_and_ingest\.test\.js$/,
  /^backend\/tests\/ai_a3_hitl\.test\.js$/,
  /^scripts\/scan-secrets\.js$/,
  /^docs\//,
  /^README\.md$/,
  /^CONTRIBUTING\.md$/,
  /^AGENTS\.md$/,
];

// Local legacy files explicitly listed in .gitignore (warn loudly on local runs; NEVER push)
const GITIGNORED_LOCAL_LEGACY = new Set([
  "database/clean_reset.sql",
  "database/create_admin.sql",
  "BAO_CAO_HIEN_TRANG.md",
  "TAI_LIEU_CACH_TINH_01_ADMIN.md",
]);

const PATTERNS = [
  { name: "google_gemini_api_key", re: /AIza[0-9A-Za-z_-]{16,}/g, allowInTests: true },
  { name: "google_oauth_or_aq_key", re: /AQ\.[0-9A-Za-z_-]{16,}/g, allowInTests: false },
  { name: "telegram_bot_token", re: /\b\d{7,12}:[A-Za-z0-9_-]{30,}\b/g, allowInTests: true },
  {
    name: "hardcoded_password_assignment",
    re: /\b(?:DB_PASSWORD|MYSQL_ROOT_PASSWORD|MYSQL_PASSWORD|DEMO_PASSWORD|password)\s*[:=]\s*["']([^"'\n]{6,})["']/gi,
    checkMatch: (m, relPath, line) => {
      if (relPath.endsWith(".example") || relPath.endsWith(".md")) return false;
      if (/^backend\/tests\//.test(relPath)) return false;
      // Ignore obvious documentation comment examples (e.g. DEMO_PASSWORD="YourStrongPassword!2026")
      if (/^\s*(\/\/|\*|#|--)/.test(line) && /(YourStrongPassword|MatKhauManhCuaBan|ChangeMe)/i.test(m[1] || "")) {
        return false;
      }
      const val = String(m[1] || "").trim();
      // Ignore obvious placeholders, env lookups, or test fixture variables
      if (/^(your_|change|fake_|dummy|placeholder|__replace|\$\{|process\.env)/i.test(val)) return false;
      if (val === "********" || val === "••••••••") return false;
      return true;
    },
  },
  {
    name: "prod_domain_or_db_ref",
    re: /\b(?:noibomatxanh|nhnoirtm)/gi,
    checkMatch: (_m, relPath) => !DOMAIN_BLOCKLIST_ALLOWLIST.some((rx) => rx.test(relPath)),
  },
];

// Sensitive filenames that should NOT exist as tracked repo artifacts
const SENSITIVE_FILES = [
  { name: "env_file", test: (rel) => /(^|\/)\.env(\.(?!example$|docker\.example$)[^/]+)?$/.test(rel) },
  { name: "private_key_file", test: (rel) => /\.(pem|key|p12|pfx)$/i.test(rel) },
  { name: "real_sql_dump", test: (rel) => /nhnoirtm.*\.sql$|\.dump\.sql$/i.test(rel) },
];

function walkFiles(dir, baseDir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      results.push({ full, rel, name: entry.name });
    }
  }
  return results;
}

function isTextFile(fileName) {
  if (SPECIAL_TEXT_NAMES.has(fileName)) return true;
  if (fileName.endsWith(".env.example") || fileName.endsWith(".env.docker.example")) return true;
  return TEXT_EXTS.has(path.extname(fileName).toLowerCase());
}

function main() {
  const files = walkFiles(SCAN_ROOT, SCAN_ROOT);
  const findings = [];
  const localIgnoredWarnings = [];

  for (const f of files) {
    // Skip checking files known to be gitignored local environment files (warn only)
    for (const sf of SENSITIVE_FILES) {
      if (sf.test(f.rel)) {
        if (!IS_CUSTOM_DIR && /(^|\/)\.env($|\.)/.test(f.rel)) {
          localIgnoredWarnings.push({ type: sf.name, file: f.rel, note: "ignored by .gitignore — verify never committed" });
        } else {
          findings.push({ rule: sf.name, file: f.rel, line: 0, snippet: "[sensitive filename]" });
        }
      }
    }

    if (!isTextFile(f.name)) continue;
    if (f.rel.endsWith(".env") || f.rel.endsWith(".env.production") || f.rel.endsWith(".env.docker")) continue;
    if (!IS_CUSTOM_DIR && GITIGNORED_LOCAL_LEGACY.has(f.rel)) {
      localIgnoredWarnings.push({ type: "gitignored_legacy_file", file: f.rel, note: "listed in .gitignore — DO NOT COMMIT (rotate password if previously pushed)" });
      continue;
    }

    let content;
    try {
      content = fs.readFileSync(f.full, "utf8");
    } catch (_) {
      continue;
    }

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const pat of PATTERNS) {
        pat.re.lastIndex = 0;
        let match;
        while ((match = pat.re.exec(line)) !== null) {
          if (pat.allowInTests && /^backend\/tests\//.test(f.rel) && /fake|dummy|mock|redact|test/i.test(line)) {
            continue;
          }
          if (pat.checkMatch && !pat.checkMatch(match, f.rel, line)) {
            continue;
          }
          // Never print raw secret values in scanner output
          const maskedSnippet = line
            .replace(/AIza[0-9A-Za-z_-]{16,}/g, "AIza[REDACTED]")
            .replace(/AQ\.[0-9A-Za-z_-]{16,}/g, "AQ.[REDACTED]")
            .replace(/\b\d{7,12}:[A-Za-z0-9_-]{30,}\b/g, "[REDACTED_TG_TOKEN]")
            .slice(0, 120)
            .trim();
          findings.push({
            rule: pat.name,
            file: f.rel,
            line: i + 1,
            snippet: maskedSnippet,
          });
        }
      }
    }
  }

  console.log("=== TourOS Secret & Sensitive Reference Scan ===");
  console.log(`Scanned root: ${SCAN_ROOT}`);
  console.log(`Files inspected: ${files.length}`);

  if (localIgnoredWarnings.length > 0) {
    console.log(`\n[WARN - gitignored local files present, verify never tracked]:`);
    for (const w of localIgnoredWarnings) {
      console.log(`  - ${w.type}: ${w.file} (${w.note})`);
    }
  }

  if (findings.length > 0) {
    console.error(`\n❌ FOUND ${findings.length} POTENTIAL SECRET/POLICY VIOLATION(S):`);
    for (const f of findings) {
      console.error(`  - [${f.rule}] ${f.file}:${f.line} -> ${f.snippet}`);
    }
    process.exit(1);
  }

  console.log("\n✅ CLEAN: 0 secrets or forbidden references detected.");
  process.exit(0);
}

main();

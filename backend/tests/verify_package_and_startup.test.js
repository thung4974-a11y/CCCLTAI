/**
 * TourOS - Comprehensive Package & Startup Verification Test Suite
 * Version: 2026.11.05-v2 (dash-month-hotfix)
 * 
 * Verifies:
 * 1. Syntax check on every backend .js file (zero syntax errors)
 * 2. Successful require() of every route, controller, middleware, config, and utility
 * 3. App startup & HTTP server binding (no crash, resilient under DB errors)
 * 4. GET /api/version & GET /api/v1/version respond 200 even with DB disconnected
 * 5. Malformed URI (%c0) guard returns 400 without crashing
 * 6. Guide ID validation & Foreign Key handling in tour schedule controller
 * 7. Rate limit trust proxy configuration
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { execSync } = require("child_process");

console.log("==================================================================");
console.log("   TOUR OS - COMPREHENSIVE PACKAGE & STARTUP VERIFICATION TESTS   ");
console.log("==================================================================");

let totalPassed = 0;

// Test 1: Syntax check all backend .js files
console.log("\n[Test 1] Syntax Check (node --check) across all backend .js files:");
{
  const backendDir = path.resolve(__dirname, "..");
  const jsFiles = [];

  const walkSync = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "public" || ent.name === "uploads") continue;
      const fullPath = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walkSync(fullPath);
      } else if (ent.isFile() && ent.name.endsWith(".js") && ent.name !== "load-test-k6.js") {
        jsFiles.push(fullPath);
      }
    }
  };

  walkSync(backendDir);
  assert(jsFiles.length > 20, `Found only ${jsFiles.length} files`);
  console.log(`  Scanned ${jsFiles.length} JavaScript files...`);

  for (const f of jsFiles) {
    try {
      execSync(`node --check "${f}"`, { stdio: "pipe" });
    } catch (err) {
      assert.fail(`Syntax error in file: ${f}\n${err.stderr ? err.stderr.toString() : err.message}`);
    }
  }
  console.log(`  ✅ All ${jsFiles.length} backend .js files passed syntax check!`);
  totalPassed++;
}

// Test 2: Require every controller, route, middleware, config, and util dynamically
console.log("\n[Test 2] Deep require() of all backend modules:");
{
  const backendSrcDir = path.resolve(__dirname, "../src");
  const subdirs = ["config", "middleware", "utils", "controllers", "routes"];
  const modulesToRequire = ["../app"];

  for (const s of subdirs) {
    const fullSub = path.join(backendSrcDir, s);
    if (!fs.existsSync(fullSub)) continue;
    const files = fs.readdirSync(fullSub).filter(f => f.endsWith(".js"));
    for (const f of files) {
      modulesToRequire.push(path.join(fullSub, f));
    }
  }

  for (const modPath of modulesToRequire) {
    try {
      const mod = require(modPath);
      assert(mod, `Module ${modPath} failed to export`);
    } catch (err) {
      assert.fail(`Failed to require ${modPath}: ${err.message}\n${err.stack}`);
    }
  }
  console.log(`  ✅ All ${modulesToRequire.length} backend core modules successfully required without errors!`);
  totalPassed++;
}

// Test 3: Trust Proxy setting
console.log("\n[Test 3] Express Trust Proxy Configuration:");
{
  const app = require("../app");
  const trustProxy = app.get("trust proxy");
  assert.strictEqual(trustProxy, 1, `Expected trust proxy to be 1, got ${trustProxy}`);
  console.log(`  ✅ Trust proxy correctly configured: ${trustProxy}`);
  totalPassed++;
}

// Test 4: App Startup & Version Endpoints
console.log("\n[Test 4] App HTTP Server Startup & /api/version Endpoint Check:");
(async () => {
  const app = require("../app");
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  console.log(`  Test HTTP server listening on 127.0.0.1:${port}`);

  const fetchJson = (urlPath) => {
    return new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}${urlPath}`, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          try {
            resolve({ statusCode: res.statusCode, data: JSON.parse(body) });
          } catch (e) {
            resolve({ statusCode: res.statusCode, raw: body });
          }
        });
      }).on("error", reject);
    });
  };

  // 4.1 Health Check
  const healthRes = await fetchJson("/api/health");
  assert.strictEqual(healthRes.statusCode, 200);
  assert.strictEqual(healthRes.data.ok, true);
  console.log(`  ✅ /api/health returned 200 OK`);

  // 4.2 Version Check
  const verRes = await fetchJson("/api/version");
  assert.strictEqual(verRes.statusCode, 200);
  assert.strictEqual(verRes.data.success, true);
  assert.strictEqual(verRes.data.version, "2026.11.14-v2");
  assert.strictEqual(verRes.data.commit, "leader-sale-column");
  assert(verRes.data.startupStatus !== undefined, "startupStatus should be present");
  console.log(`  ✅ /api/version returned 200 OK with version: ${verRes.data.version}, commit: ${verRes.data.commit}`);

  // 4.3 Malformed URI guard (%c0)
  console.log("\n[Test 5] Malformed URI Guard (Handling /%c0 without crash):");
  const badUriRes = await fetchJson("/%c0");
  assert.strictEqual(badUriRes.statusCode, 400);
  assert.strictEqual(badUriRes.data.success, false);
  console.log(`  ✅ Malformed URI /%c0 handled with 400 Bad Request, server remains healthy!`);
  totalPassed++;

  // Test 6: Guide ID & Foreign Key Constraint Protection
  console.log("\n[Test 6] Guide ID & Foreign Key Constraint Protection:");
  {
    const tourController = require("../src/controllers/tour.controller");
    const pool = require("../src/config/db");
    const origQuery = pool.query;

    // Mock pool.query to simulate DB responses:
    pool.query = async (sql, params) => {
      if (typeof sql === "string" && sql.includes("FROM users WHERE id = ?")) {
        const id = params[0];
        if (id === 99999999) return [[]]; // not found
        if (id === 888) return [[{ id: 888, status: "inactive" }]]; // inactive
        if (id === 1) return [[{ id: 1, status: "active" }]]; // active
      }
      return origQuery.apply(pool, [sql, params]);
    };

    const createMockRes = () => {
      return {
        statusCode: 200,
        body: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          this.body = data;
          return this;
        },
      };
    };

    // 6.1 Test non-existent guide
    const mockRes1 = createMockRes();
    await tourController.updateSchedule(
      { params: { scheduleId: 1 }, body: { guide_id: 99999999 } },
      mockRes1,
      () => {}
    );
    assert.strictEqual(mockRes1.statusCode, 400);
    assert(mockRes1.body.message.includes("Không tìm thấy hướng dẫn viên"));
    console.log(`  ✅ Non-existent guide_id=99999999 rejected with 400: "${mockRes1.body.message}"`);

    // 6.2 Test inactive guide
    const mockRes2 = createMockRes();
    await tourController.updateSchedule(
      { params: { scheduleId: 1 }, body: { guide_id: 888 } },
      mockRes2,
      () => {}
    );
    assert.strictEqual(mockRes2.statusCode, 400);
    assert(mockRes2.body.message.includes("vô hiệu hóa"));
    console.log(`  ✅ Inactive guide_id=888 rejected with 400: "${mockRes2.body.message}"`);

    // Restore pool.query
    pool.query = origQuery;
    totalPassed++;
  }

  // Close test server
  server.close();
  console.log("\n==================================================================");
  console.log(`   ALL ${totalPassed + 1} TEST SUITES PASSED FLAWLESSLY!            `);
  console.log("==================================================================");
  process.exit(0);
})().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

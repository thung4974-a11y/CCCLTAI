"use strict";

/**
 * A6 Test Suite: Maps & Haversine Routes & CSP Header
 * - Verifies all trekking_locations.json coordinates are valid within Vietnam bounds
 * - Verifies plan_route returns straight-line Haversine labeled "ước tính đường chim bay" + Google Maps link + map_data
 * - Verifies SSE stream emits `event: map_data` and non-stream JSON returns `data.map_data`
 * - Verifies Express CSP header allows https://tile.openstreetmap.org in img-src and keeps script-src 'self'
 * - Verifies MapCard.tsx has zero CDN URLs, OSM attribution, and tileerror fallback
 *
 * Run: node backend/tests/ai_a6_maps.test.js
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");

process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST = "true";

const config = require("../src/ai/config");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { _internal } = require("../src/ai/ai.controller");
const app = require("../app");

function httpReq(port, method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path: urlPath, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ statusCode: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - A6 MAPS, HAVERSINE, LEAFLET & CSP TEST SUITE      ");
  console.log("==================================================================");

  // 1. Validate all coordinates within Vietnam bounds (lat 8..24, lng 102..110)
  {
    const locData = JSON.parse(
      fs.readFileSync(path.join(config.structuredDir, "trekking_locations.json"), "utf8")
    );
    assert.ok(locData.locations.length >= 6);
    assert.ok(locData.pickup_points.length >= 4);
    for (const item of [...locData.locations, ...locData.pickup_points]) {
      assert.strictEqual(typeof item.lat, "number");
      assert.strictEqual(typeof item.lng, "number");
      assert.ok(item.lat >= 8 && item.lat <= 24, `Latitude ngoài phạm vi VN: ${item.lat}`);
      assert.ok(item.lng >= 102 && item.lng <= 110, `Longitude ngoài phạm vi VN: ${item.lng}`);
      assert.ok(item.coord_note && item.coord_note.length > 0, "Thiếu ghi chú nguồn/xác minh tọa độ");
    }
    console.log(`  ✓ PASS [1/5]: Toàn bộ ${locData.locations.length} điểm trekking & ${locData.pickup_points.length} điểm đón hợp lệ trong phạm vi Việt Nam`);
  }

  // 2. plan_route returns Haversine straight-line label + Google Maps link + map_data
  {
    const guest = resolveUserContext({ role: "guest" });
    const rt = await _internal.toolbox.plan_route(guest, { origin: "Big C Thăng Long", destination: "Hàm Lợn" });
    assert.ok(rt.distance_label.includes("ước tính đường chim bay"));
    assert.ok(rt.google_maps_url.startsWith("https://www.google.com/maps/dir/?api=1&origin="));
    assert.ok(rt.map_data && rt.map_data.type === "route");
    assert.strictEqual(rt.map_data.points.length, 2);
    assert.strictEqual(rt.map_data.polyline.length, 2);
    assert.strictEqual(rt.map_data.attribution, "© OpenStreetMap contributors");
    assert.strictEqual(rt.map_data.public_safe, true);
    console.log(`  ✓ PASS [2/5]: plan_route trả "${rt.distance_label}" + Google Maps link + map_data chuẩn`);
  }

  // 3. SSE & non-stream JSON both emit map_data + 4. CSP header verification
  {
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    try {
      const payload = JSON.stringify({ message: "Quãng đường từ Big C Thăng Long đi Núi Hàm Lợn bao xa?" });
      const jsonResp = await httpReq(port, "POST", "/api/v1/ai/public/chat?stream=false", {
        "Content-Type": "application/json",
        Accept: "application/json",
      }, payload);
      assert.strictEqual(jsonResp.statusCode, 200);
      const parsed = JSON.parse(jsonResp.body);
      assert.ok(parsed.data.map_data && parsed.data.map_data.points.length === 2);

      const sseResp = await httpReq(port, "POST", "/api/v1/ai/public/chat", {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      }, payload);
      assert.strictEqual(sseResp.statusCode, 200);
      assert.ok(sseResp.body.includes("event: map_data"), "SSE stream phải phát sự kiện event: map_data");
      console.log("  ✓ PASS [3/5]: Cả non-stream JSON và SSE stream đều phát map_data chính xác");

      const csp = String(jsonResp.headers["content-security-policy"] || "");
      assert.ok(csp.includes("img-src") && csp.includes("https://tile.openstreetmap.org"), `CSP img-src thiếu tile.openstreetmap.org: ${csp}`);
      const scriptSrcMatch = csp.match(/script-src\s+([^;]+)/i);
      assert.ok(scriptSrcMatch && scriptSrcMatch[1].trim() === "'self'", `CSP script-src phải giữ nguyên 'self', nhận được: ${scriptSrcMatch && scriptSrcMatch[1]}`);
      console.log(`  ✓ PASS [4/5]: CSP hợp lệ — script-src 'self', img-src chỉ nới thêm https://tile.openstreetmap.org`);
    } finally {
      server.close();
    }
  }

  // 5. MapCard.tsx uses local bundled Leaflet (no CDN), OSM attribution, and tileerror fallback
  {
    const mapCardSrc = fs.readFileSync(
      path.resolve(__dirname, "../../frontend/src/components/ai/MapCard.tsx"),
      "utf8"
    );
    assert.ok(!/(unpkg\.com|cdnjs\.cloudflare\.com|jsdelivr\.net)/i.test(mapCardSrc), "MapCard không được dùng CDN!");
    assert.ok(mapCardSrc.includes("leaflet/dist/images/marker-icon.png"));
    assert.ok(mapCardSrc.includes("OpenStreetMap contributors"));
    assert.ok(mapCardSrc.includes("tileerror"));
    assert.ok(mapCardSrc.includes("Mở Google Maps"));
    console.log("  ✓ PASS [5/5]: MapCard.tsx bundle Leaflet nội bộ (không CDN), có attribution & fallback khi tile lỗi");
  }

  console.log("\n==================================================================");
  console.log("  KẾT QUẢ A6: PASS 5/5 TESTS!");
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});

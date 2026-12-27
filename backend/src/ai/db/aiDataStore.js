"use strict";

/**
 * TourOS AI Data Store (pure JS, Node 18+, ZERO native SQLite addons).
 * - When MySQL (matxanh.online's dedicated DB) is configured & reachable:
 *     * Persists HITL drafts in `ai_booking_drafts`
 *     * Persists metrics in `ai_metrics_logs`
 *     * Queries operational tables for AI tools & writes confirmed HITL bookings + audit_logs
 * - When running offline / unit tests / DB unavailable:
 *     * Automatically serves anonymized in-memory demo dataset matching Python demo_store.py
 *       (Sale 3 revenue = 2.400.000đ + 1 Sale 1; Hàm Lợn weekend 4/16 car slots; Tà Xùa 0/16).
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("../config");
const {
  maskCitizenIdForAI,
  maskPhoneForAI,
  scrubOutputPii,
  hashCitizenId,
  isSameCitizenIdHash,
} = require("../agent/piiGuard");
const { stripAccents } = require("../rag/tokenizerVi");

function deepScrubPii(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    let out = scrubOutputPii(value);
    out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL_ĐÃ_CHE]");
    out = out.replace(/(?<!\d)(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)/g, (m) => maskPhoneForAI(m));
    return out;
  }
  if (Array.isArray(value)) return value.map(deepScrubPii);
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const kl = k.toLowerCase();
      if (kl === "citizen_id" || kl === "raw_cccd") {
        out[k] = v ? maskCitizenIdForAI(String(v)) : "";
      } else if (kl === "phone") {
        out[k] = v ? maskPhoneForAI(String(v)) : "";
      } else if (kl === "email") {
        out[k] = v ? "[EMAIL_ĐÃ_CHE]" : "";
      } else if (kl === "dob" || kl === "date_of_birth" || kl === "ngay_sinh") {
        out[k] = v ? "[DOB_ĐÃ_CHE]" : "";
      } else if (kl.includes("token") || kl.includes("api_key") || kl.includes("password") || kl === "chat_id") {
        out[k] = "[REDACTED]";
      } else {
        out[k] = deepScrubPii(v);
      }
    }
    return out;
  }
  return value;
}

function getVietnamToday() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date()); // YYYY-MM-DD
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function nextWeekendSaturday(refIso) {
  const [y, m, d] = (refIso || getVietnamToday()).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.getUTCDay(); // 0=Sun, 6=Sat
  const daysAhead = wd === 0 ? 6 : (6 - wd);
  return addDaysIso(refIso || getVietnamToday(), daysAhead);
}

function formatShortDm(iso) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

function buildAnonymizedMemoryData() {
  const t = getVietnamToday();
  const sat = nextWeekendSaturday(t);
  const sun = addDaysIso(sat, 1);
  const ym = t.slice(0, 7);
  const prevMonthDate = addDaysIso(`${ym}-01`, -15);
  const nextMonthStart = addDaysIso(`${ym}-28`, 10).slice(0, 7) + "-10";
  const in2Weeks = addDaysIso(sat, 14);
  const in3Weeks = addDaysIso(sat, 21);

  const users = [
    { id: 1, full_name: "Founder Demo", email: "founder@demo.touros.local", phone: "0900111001", role: "founder", level: "Founder", rank_code: null, department: "Ban Điều Hành", status: "active", mentor_id: null },
    { id: 2, full_name: "Vận Hành Demo", email: "ops@demo.touros.local", phone: "0900111002", role: "operations", level: "Vận hành", rank_code: null, department: "Ban Vận Hành", status: "active", mentor_id: null },
    { id: 3, full_name: "Leader Sale Bắc (Demo)", email: "leadsale.a@demo.touros.local", phone: "0900111003", role: "lead_sale", level: "Sale Leader 1", rank_code: "sl1", department: "Ban Kinh Doanh", status: "active", mentor_id: null },
    { id: 4, full_name: "Leader Sale Mở Rộng (Demo)", email: "leadsale.b@demo.touros.local", phone: "0900111004", role: "lead_sale", level: "Sale Leader 2", rank_code: "sl2", department: "Ban Kinh Doanh", status: "active", mentor_id: null },
    { id: 5, full_name: "Leader HDV Demo", email: "leadhdv@demo.touros.local", phone: "0900111005", role: "lead_hdv", level: "Leader HDV", rank_code: null, department: "Ban Hướng Dẫn", status: "active", mentor_id: null },
    { id: 6, full_name: "Nguyễn Sale Ba (Demo)", email: "sale3@demo.touros.local", phone: "0900111006", role: "nv_sale", level: "Sale 3", rank_code: "s3", department: "Ban Kinh Doanh", status: "active", mentor_id: 3 },
    { id: 7, full_name: "Trần Sale Một (Demo)", email: "sale1@demo.touros.local", phone: "0900111007", role: "nv_sale", level: "Sale 1", rank_code: "s1", department: "Ban Kinh Doanh", status: "active", mentor_id: 6 },
    { id: 8, full_name: "Lê Sale Team B (Demo)", email: "sale.b@demo.touros.local", phone: "0900111008", role: "nv_sale", level: "Sale 2", rank_code: "s2", department: "Ban Kinh Doanh", status: "active", mentor_id: 4 },
    { id: 9, full_name: "Phạm HDV Một (Demo)", email: "hdv1@demo.touros.local", phone: "0900111009", role: "nv_hdv", level: "HDV Chính", rank_code: null, department: "Ban Hướng Dẫn", status: "active", mentor_id: 5 },
    { id: 10, full_name: "Đỗ HDV Hai (Demo)", email: "hdv2@demo.touros.local", phone: "0900111010", role: "nv_hdv", level: "HDV Hỗ trợ", rank_code: null, department: "Ban Hướng Dẫn", status: "active", mentor_id: 5 },
  ];

  const teams = [
    { id: 1, name: "Team Sale Miền Bắc", dept: "Sale", leader_id: 3 },
    { id: 2, name: "Team Sale Mở Rộng", dept: "Sale", leader_id: 4 },
    { id: 3, name: "Team HDV Trekking", dept: "HDV", leader_id: 5 },
  ];
  const teamMembers = [
    { team_id: 1, user_id: 3 }, { team_id: 1, user_id: 6 }, { team_id: 1, user_id: 7 },
    { team_id: 2, user_id: 4 }, { team_id: 2, user_id: 8 },
    { team_id: 3, user_id: 5 }, { team_id: 3, user_id: 9 }, { team_id: 3, user_id: 10 },
  ];

  const tours = [
    { id: 1, name: "Núi Hàm Lợn (1 ngày)", location_id: "ham_lon", location: "Sóc Sơn, Hà Nội", difficulty: "Dễ", duration_label: "1 ngày", base_price: 550000, combo_price: 850000, medal_price: 120000, max_pax: 20, status: "scheduled" },
    { id: 2, name: "Đỉnh Tà Xùa (2N1Đ)", location_id: "ta_xua", location: "Bắc Yên, Sơn La", difficulty: "Trung bình - Khó", duration_label: "2N1Đ", base_price: 2200000, combo_price: 2950000, medal_price: 150000, max_pax: 20, status: "scheduled" },
    { id: 3, name: "Đỉnh Lảo Thẩn (2N1Đ)", location_id: "lao_than", location: "Y Tý, Lào Cai", difficulty: "Trung bình", duration_label: "2N1Đ", base_price: 2100000, combo_price: 2850000, medal_price: 150000, max_pax: 20, status: "scheduled" },
    { id: 4, name: "Đỉnh Tả Liên Sơn (3N2Đ)", location_id: "ta_lien_son", location: "Tam Đường, Lai Châu", difficulty: "Khó", duration_label: "3N2Đ", base_price: 2900000, combo_price: 3700000, medal_price: 150000, max_pax: 16, status: "scheduled" },
    { id: 5, name: "Bạch Mộc Lương Tử (3N2Đ)", location_id: "bach_moc", location: "Lào Cai - Lai Châu", difficulty: "Khó - Thử thách", duration_label: "3N2Đ", base_price: 3200000, combo_price: 4000000, medal_price: 180000, max_pax: 16, status: "scheduled" },
  ];

  const tourSchedules = [
    { id: 1, tour_id: 1, slot_code: "hl_weekend_1", label: `Hàm Lợn cuối tuần (${formatShortDm(sat)}/${sat.slice(0, 4)})`, start_date: sat, end_date: sat, max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 550000, combo_price: 850000, medal_price: 120000, guide_id: 9, guide_ids: "[9]", status: "scheduled" },
    { id: 2, tour_id: 2, slot_code: "tx_weekend_1", label: `Tà Xùa cuối tuần (${formatShortDm(sat)} → ${formatShortDm(sun)})`, start_date: sat, end_date: sun, max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2200000, combo_price: 2950000, medal_price: 150000, guide_id: 9, guide_ids: "[9]", status: "scheduled" },
    { id: 3, tour_id: 3, slot_code: "lt_next_1", label: `Lảo Thẩn đợt tới (${formatShortDm(addDaysIso(sat, 7))})`, start_date: addDaysIso(sat, 7), end_date: addDaysIso(sun, 7), max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2100000, combo_price: 2850000, medal_price: 150000, guide_id: 10, guide_ids: "[10]", status: "scheduled" },
    { id: 4, tour_id: 1, slot_code: "hl_prev_1", label: `Hàm Lợn tháng trước (${formatShortDm(prevMonthDate)})`, start_date: prevMonthDate, end_date: prevMonthDate, max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 550000, combo_price: 850000, medal_price: 120000, guide_id: 9, guide_ids: "[9,10]", status: "completed" },
    { id: 5, tour_id: 2, slot_code: "tx_prev_1", label: `Tà Xùa tháng trước`, start_date: addDaysIso(prevMonthDate, 2), end_date: addDaysIso(prevMonthDate, 3), max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2200000, combo_price: 2950000, medal_price: 150000, guide_id: 10, guide_ids: "[10]", status: "completed" },
    { id: 6, tour_id: 4, slot_code: "tls_next_1", label: `Tả Liên Sơn (${formatShortDm(in2Weeks)})`, start_date: in2Weeks, end_date: addDaysIso(in2Weeks, 2), max_pax: 16, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2900000, combo_price: 3700000, medal_price: 150000, guide_id: 9, guide_ids: "[9]", status: "scheduled" },
    { id: 7, tour_id: 5, slot_code: "bm_next_1", label: `Bạch Mộc Lương Tử (${formatShortDm(in3Weeks)})`, start_date: in3Weeks, end_date: addDaysIso(in3Weeks, 2), max_pax: 16, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 3200000, combo_price: 4000000, medal_price: 180000, guide_id: 10, guide_ids: "[10]", status: "scheduled" },
    { id: 8, tour_id: 1, slot_code: "hl_next_2", label: `Hàm Lợn (${formatShortDm(addDaysIso(sat, 7))})`, start_date: addDaysIso(sat, 7), end_date: addDaysIso(sat, 7), max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 550000, combo_price: 850000, medal_price: 120000, guide_id: null, guide_ids: "[]", status: "scheduled" },
    { id: 9, tour_id: 1, slot_code: "hl_next_3", label: `Hàm Lợn tháng sau (${formatShortDm(nextMonthStart)})`, start_date: nextMonthStart, end_date: nextMonthStart, max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 550000, combo_price: 850000, medal_price: 120000, guide_id: 10, guide_ids: "[10]", status: "scheduled" },
    { id: 10, tour_id: 2, slot_code: "tx_next_2", label: `Tà Xùa tháng sau`, start_date: addDaysIso(nextMonthStart, 7), end_date: addDaysIso(nextMonthStart, 8), max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2200000, combo_price: 2950000, medal_price: 150000, guide_id: 9, guide_ids: "[9]", status: "scheduled" },
    { id: 11, tour_id: 3, slot_code: "lt_prev_1", label: `Lảo Thẩn tháng trước`, start_date: addDaysIso(prevMonthDate, 5), end_date: addDaysIso(prevMonthDate, 6), max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2100000, combo_price: 2850000, medal_price: 150000, guide_id: 9, guide_ids: "[9]", status: "completed" },
    { id: 12, tour_id: 3, slot_code: "lt_next_2", label: `Lảo Thẩn tháng sau`, start_date: addDaysIso(nextMonthStart, 14), end_date: addDaysIso(nextMonthStart, 15), max_pax: 20, booked_pax: 0, car_slots: 16, car_type: "16 chỗ", booked_car_pax: 0, base_price: 2100000, combo_price: 2850000, medal_price: 150000, guide_id: null, guide_ids: "[]", status: "scheduled" },
  ];

  const first = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô"];
  const mid = ["Minh", "Thu", "Quốc", "Gia", "Thanh", "Hải", "Ngọc", "Đức", "Lan", "Anh"];
  const last = ["An", "Bình", "Chi", "Dũng", "Hà", "Huy", "Linh", "Mai", "Nam", "Trang"];
  const customers = [];
  for (let i = 1; i <= 30; i++) {
    const rawCccd = `0010990001${String(i).padStart(2, "0")}`;
    customers.push({
      id: i,
      full_name: `${first[(i - 1) % 10]} ${mid[(i * 3) % 10]} ${last[(i * 7) % 10]} (Demo ${String(i).padStart(2, "0")})`,
      phone: `0900222${String(i).padStart(3, "0")}`,
      email: `khach${String(i).padStart(2, "0")}@demo.touros.local`,
      citizen_id_masked: maskCitizenIdForAI(rawCccd),
      citizen_id_hash: hashCitizenId(rawCccd),
      dob: `${1990 + (i % 14)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 25) + 1).padStart(2, "0")}`,
      creator_id: i <= 12 ? 6 : i <= 20 ? 7 : 8,
    });
  }

  const vouchers = [
    { id: 1, code: "TREK500K", customer_id: 1, value: 500000, status: "active", expiry_date: addDaysIso(t, 365) },
    { id: 2, code: "MATXANH200K", customer_id: 2, value: 200000, status: "active", expiry_date: addDaysIso(t, 180) },
    { id: 3, code: "USED100K", customer_id: 3, value: 100000, status: "used", expiry_date: addDaysIso(t, 120) },
    { id: 4, code: "OLD300K", customer_id: 4, value: 300000, status: "expired", expiry_date: addDaysIso(t, -60) },
  ];

  const thisMonthIso = `${ym}-05T09:00:00`;
  const thisMonthIso2 = `${ym}-10T10:30:00`;
  const makeBk = (id, code, sid, cid, uid, pax, unit, total, dep, paid, transport, hasMedal, mqty, mengr, status, created) => ({
    id, booking_code: code, tour_schedule_id: sid, customer_id: cid, creator_id: uid,
    pax, unit_price: unit, total_amount: total, deposit_amount: dep, paid_amount: paid,
    status, created_at: created,
    special_request: JSON.stringify({ transport, has_medal: hasMedal, medal_quantity: mqty, medal_engraving: mengr, note: "Khách mẫu kiểm thử" }),
  });

  // Exact business scenarios:
  // - Sale 3 (uid=6) current month paid_amount = 850k + 850k + 700k = 2.400.000đ, mentors 1 Sale 1 (uid=7)
  // - Hàm Lợn weekend (#1) combo car pax = 1+1+2+4+4 = 12 => 4/16 car slots remaining
  // - Tà Xùa weekend (#2) combo car pax = 4+4+4+4 = 16 => 0/16 (hết chỗ xe)
  const bookings = [
    makeBk(1, "BK-HL-001", 1, 1, 6, 1, 850000, 850000, 425000, 850000, "Combo (Có xe đưa đón)", true, 1, "MINH AN", "paid", thisMonthIso),
    makeBk(2, "BK-HL-002", 1, 2, 6, 1, 850000, 850000, 425000, 850000, "Combo (Có xe đưa đón)", false, 0, "", "paid", thisMonthIso),
    makeBk(3, "BK-HL-003", 1, 3, 6, 2, 850000, 1700000, 850000, 700000, "Combo (Có xe đưa đón)", true, 1, "NHOM HAI", "deposited", thisMonthIso2),
    makeBk(4, "BK-HL-004", 1, 4, 7, 4, 850000, 3400000, 1700000, 1700000, "Combo (Có xe đưa đón)", false, 0, "", "deposited", thisMonthIso),
    makeBk(5, "BK-HL-005", 1, 5, 7, 4, 850000, 3400000, 1700000, 3400000, "Combo (Có xe đưa đón)", true, 2, "TEAM A", "paid", thisMonthIso2),
    makeBk(6, "BK-HL-006", 1, 6, 7, 2, 550000, 1100000, 550000, 550000, "Tự túc di chuyển", false, 0, "", "deposited", thisMonthIso),
    makeBk(7, "BK-HL-007", 1, 7, 7, 1, 850000, 850000, 425000, 0, "Combo (Có xe đưa đón)", false, 0, "", "cancelled", thisMonthIso),
    makeBk(8, "BK-HL-008", 1, 8, 8, 1, 850000, 850000, 425000, 425000, "Combo (Có xe đưa đón)", false, 0, "", "forfeited", thisMonthIso),
    makeBk(9, "BK-TX-001", 2, 9, 8, 4, 2950000, 11800000, 5900000, 11800000, "Combo (Có xe đưa đón)", true, 4, "TA XUA 1", "paid", thisMonthIso),
    makeBk(10, "BK-TX-002", 2, 10, 8, 4, 2950000, 11800000, 5900000, 5900000, "Combo (Có xe đưa đón)", false, 0, "", "deposited", thisMonthIso),
    makeBk(11, "BK-TX-003", 2, 11, 7, 4, 2950000, 11800000, 5900000, 11800000, "Combo (Có xe đưa đón)", false, 0, "", "paid", thisMonthIso2),
    makeBk(12, "BK-TX-004", 2, 12, 7, 4, 2950000, 11800000, 5900000, 5900000, "Combo (Có xe đưa đón)", false, 0, "", "deposited", thisMonthIso2),
    makeBk(13, "BK-LT-001", 3, 13, 8, 2, 2850000, 5700000, 2850000, 2850000, "Combo (Có xe đưa đón)", true, 2, "LAO THAN", "deposited", thisMonthIso),
    makeBk(14, "BK-LT-002", 3, 14, 8, 2, 2850000, 5700000, 2850000, 0, "Combo (Có xe đưa đón)", false, 0, "", "unpaid", thisMonthIso2),
    makeBk(15, "BK-LT-003", 3, 15, 7, 1, 2100000, 2100000, 1050000, 1050000, "Tự túc di chuyển", false, 0, "", "deposited", thisMonthIso2),
  ];

  const costs = [
    { id: 1, tour_schedule_id: 1, category: "tour_expense", amount: 2200000, status: "pending", note: "Thuê xe 16 chỗ Hàm Lợn" },
    { id: 2, tour_schedule_id: 1, category: "tour_expense", amount: 1800000, status: "approved", note: "Ăn trưa picnic đoàn Hàm Lợn" },
    { id: 3, tour_schedule_id: 2, category: "tour_expense", amount: 7200000, status: "pending", note: "Xe giường nằm Tà Xùa" },
    { id: 4, tour_schedule_id: 2, category: "tour_expense", amount: 6500000, status: "approved", note: "Lán nghỉ & porter Tà Xùa" },
    { id: 5, tour_schedule_id: 3, category: "equipment", amount: 950000, status: "pending", note: "Bổ sung gậy trekking" },
    { id: 6, tour_schedule_id: null, category: "marketing", amount: 3500000, status: "pending", note: "Chạy quảng cáo Tà Xùa" },
  ];

  const state = { users, teams, teamMembers, tours, tourSchedules, customers, vouchers, bookings, costs, auditLogs: [], drafts: new Map(), metricsLogs: [], notifications: [] };
  recomputeAllScheduleCountsMemory(state);
  return state;
}

function recomputeAllScheduleCountsMemory(state) {
  for (const s of state.tourSchedules) {
    recomputeScheduleCountMemory(state, s.id);
  }
}

function recomputeScheduleCountMemory(state, scheduleId) {
  const s = state.tourSchedules.find((x) => Number(x.id) === Number(scheduleId));
  if (!s) return;
  let totalPax = 0;
  let carPax = 0;
  for (const b of state.bookings) {
    if (Number(b.tour_schedule_id) !== Number(scheduleId)) continue;
    if (b.status === "cancelled" || b.status === "forfeited") continue;
    const p = Number(b.pax || 1);
    totalPax += p;
    try {
      const sp = typeof b.special_request === "string" ? JSON.parse(b.special_request || "{}") : (b.special_request || {});
      if (sp.transport === "Combo (Có xe đưa đón)") carPax += p;
    } catch (_) {}
  }
  s.booked_pax = totalPax;
  s.booked_car_pax = carPax;
}

class AIDataStore {
  constructor() {
    this.mem = buildAnonymizedMemoryData();
    this._pool = null;
    this._mysqlChecked = false;
    this._mysqlAvailable = false;
    this._draftLocks = new Map(); // Per-draft async mutex for atomic confirm in RAM fallback
    this._scheduleLocks = new Map(); // Per-schedule async mutex to prevent last-seat race in RAM fallback
    this.commissionRanks = JSON.parse(
      fs.readFileSync(path.join(config.structuredDir, "commission_policy_10_ranks.json"), "utf8")
    );
    this.locationsData = JSON.parse(
      fs.readFileSync(path.join(config.structuredDir, "trekking_locations.json"), "utf8")
    );
  }

  _getPool() {
    if (this._pool !== null) return this._pool;
    try {
      const pool = require("../../config/db");
      this._pool = pool && pool.isConfigured ? pool : false;
    } catch (_) {
      this._pool = false;
    }
    return this._pool;
  }

  setPoolForTest(mockPool) {
    this._pool = mockPool || false;
    this._forceLiveDbForTest = Boolean(mockPool);
    this._mysqlChecked = false;
    this._mysqlAvailable = false;
    this._mysqlInitPromise = null;
  }

  shouldUseLiveDb(ctxOrOptions = {}) {
    if (ctxOrOptions && ctxOrOptions.useLiveDb === false) return false;
    if (
      String(process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST || "").toLowerCase() === "true" &&
      !this._forceLiveDbForTest
    ) {
      return false;
    }
    return Boolean(this._getPool());
  }

  _matchLocationFromText(text) {
    const s = stripAccents(String(text || "").toLowerCase());
    if (!s) return null;
    for (const loc of this.locationsData.locations || []) {
      const candidates = [loc.canonical_name, ...(loc.aliases || [])];
      if (candidates.some((a) => a && s.includes(stripAccents(String(a).toLowerCase())))) {
        return loc;
      }
    }
    return null;
  }

  _mapLevelToRankCode(level, explicitRankCode = null) {
    if (explicitRankCode && this.commissionRanks.some((r) => r.code === explicitRankCode)) {
      return explicitRankCode;
    }
    const norm = stripAccents(String(level || "").toLowerCase()).trim();
    if (!norm) return "s1";
    for (const r of this.commissionRanks || []) {
      const posNorm = stripAccents(String(r.position || "").toLowerCase()).trim();
      if (posNorm === norm || norm.includes(posNorm)) return r.code;
    }
    const slM = norm.match(/sale\s*leader\s*([1-4])/);
    if (slM) return `sl${slM[1]}`;
    const sM = norm.match(/sale\s*([1-5])/);
    if (sM) return `s${sM[1]}`;
    if (norm.includes("giam doc")) return "gdkd";
    return "s1";
  }

  async ensureAiTables() {
    const pool = this._getPool();
    if (!pool) return false;
    if (this._mysqlChecked) return this._mysqlAvailable;
    if (this._mysqlInitPromise) return this._mysqlInitPromise;
    this._mysqlInitPromise = (async () => {
      try {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS ai_booking_drafts (
            draft_id VARCHAR(64) PRIMARY KEY,
            action_type VARCHAR(40) NOT NULL DEFAULT 'create_booking',
            session_id VARCHAR(100),
            creator_id INT NOT NULL,
            creator_role VARCHAR(30) NOT NULL,
            tour_schedule_id INT,
            vault_id VARCHAR(60),
            fields_json LONGTEXT NOT NULL,
            missing_fields_json TEXT NOT NULL,
            warnings_json TEXT NOT NULL,
            status VARCHAR(24) DEFAULT 'pending',
            confirmed_booking_code VARCHAR(64) NULL,
            result_json LONGTEXT NULL,
            expires_at BIGINT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uk_ai_draft_booking_code (confirmed_booking_code)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        await pool.query(`
          CREATE TABLE IF NOT EXISTS ai_metrics_logs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            request_id VARCHAR(40) NOT NULL,
            role VARCHAR(30) NOT NULL,
            scope VARCHAR(20) NOT NULL,
            intent_bucket VARCHAR(40),
            cache_hit TINYINT(1) DEFAULT 0,
            cache_similarity DOUBLE DEFAULT 0,
            llm_calls_made INT DEFAULT 0,
            llm_calls_saved INT DEFAULT 0,
            api_calls_saved INT DEFAULT 0,
            tokens_in INT DEFAULT 0,
            tokens_out INT DEFAULT 0,
            estimated_cost_usd DECIMAL(10,6) DEFAULT 0,
            ttft_ms INT DEFAULT 0,
            total_latency_ms INT DEFAULT 0,
            fallback_mode TINYINT(1) DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        await pool.query(`
          CREATE TABLE IF NOT EXISTS ai_notifications (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            draft_id VARCHAR(64) NULL,
            channel VARCHAR(32) NOT NULL DEFAULT 'telegram',
            recipient_alias VARCHAR(64) NOT NULL,
            mode VARCHAR(16) NOT NULL DEFAULT 'dry_run',
            status VARCHAR(32) NOT NULL,
            preview_masked TEXT NOT NULL,
            creator_id INT NULL,
            creator_role VARCHAR(32) NULL,
            error_message TEXT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        this._mysqlAvailable = true;
      } catch (_) {
        this._mysqlAvailable = false;
      } finally {
        this._mysqlChecked = true;
        this._mysqlInitPromise = null;
      }
      return this._mysqlAvailable;
    })();
    return this._mysqlInitPromise;
  }

  getStorageMode() {
    return this._mysqlAvailable ? "mysql" : "memory_fallback";
  }

  getDemoUsers() {
    return this.mem.users.map((u) => {
      const tm = this.mem.teamMembers.find((m) => m.user_id === u.id);
      return {
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        role: u.role,
        level: u.level,
        rank_code: u.rank_code,
        department: u.department,
        team_id: tm ? tm.team_id : null,
      };
    });
  }

  async saveDraft(draft) {
    const rec = {
      ...draft,
      action_type: draft.action_type || "create_booking",
      status: draft.status || "pending",
      confirmed_booking_code: draft.confirmed_booking_code || null,
      result_json: draft.result_json || null,
      created_at: draft.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.mem.drafts.set(rec.draft_id, rec);
    const useMysql = await this.ensureAiTables();
    if (useMysql) {
      const pool = this._getPool();
      try {
        await pool.query(
          `INSERT INTO ai_booking_drafts
           (draft_id, action_type, session_id, creator_id, creator_role, tour_schedule_id, vault_id,
            fields_json, missing_fields_json, warnings_json, status, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [
            rec.draft_id,
            rec.action_type,
            rec.session_id || "default",
            rec.creator_id || 6,
            rec.creator_role || "nv_sale",
            rec.tour_schedule_id || null,
            rec.vault_id || null,
            JSON.stringify(rec.fields || {}),
            JSON.stringify(rec.missing_fields || []),
            JSON.stringify(rec.warnings || []),
            Number(rec.expires_at || Date.now() + config.hitlDraftTtlMs),
          ]
        );
      } catch (_) {}
    }
  }

  async getDraft(draftId) {
    const useMysql = await this.ensureAiTables();
    if (useMysql) {
      const pool = this._getPool();
      try {
        const [rows] = await pool.query("SELECT * FROM ai_booking_drafts WHERE draft_id = ?", [draftId]);
        if (rows && rows[0]) {
          const r = rows[0];
          return {
            draft_id: r.draft_id,
            action_type: r.action_type || "create_booking",
            session_id: r.session_id,
            creator_id: Number(r.creator_id),
            creator_role: r.creator_role,
            tour_schedule_id: r.tour_schedule_id !== null && r.tour_schedule_id !== undefined ? Number(r.tour_schedule_id) : null,
            vault_id: r.vault_id,
            fields: JSON.parse(r.fields_json || "{}"),
            missing_fields: JSON.parse(r.missing_fields_json || "[]"),
            warnings: JSON.parse(r.warnings_json || "[]"),
            status: r.status,
            confirmed_booking_code: r.confirmed_booking_code,
            result_json: r.result_json ? JSON.parse(r.result_json) : null,
            expires_at: Number(r.expires_at),
            created_at: r.created_at,
            updated_at: r.updated_at,
          };
        }
      } catch (_) {}
    }
    const memDraft = this.mem.drafts.get(draftId);
    return memDraft ? { ...memDraft, fields: { ...(memDraft.fields || {}) } } : null;
  }

  async updateDraftStatus(draftId, status, bookingCode = null, resultObj = null) {
    const memDraft = this.mem.drafts.get(draftId);
    if (memDraft) {
      memDraft.status = status;
      if (bookingCode) memDraft.confirmed_booking_code = bookingCode;
      if (resultObj !== null && resultObj !== undefined) memDraft.result_json = resultObj;
      memDraft.updated_at = new Date().toISOString();
    }
    const useMysql = await this.ensureAiTables();
    if (useMysql) {
      const pool = this._getPool();
      try {
        await pool.query(
          "UPDATE ai_booking_drafts SET status = ?, confirmed_booking_code = COALESCE(?, confirmed_booking_code), result_json = COALESCE(?, result_json) WHERE draft_id = ?",
          [status, bookingCode, resultObj ? JSON.stringify(resultObj) : null, draftId]
        );
      } catch (_) {}
    }
  }

  async withScheduleLock(scheduleId, fn) {
    const key = String(scheduleId || "global");
    const prevLock = this._scheduleLocks.get(key) || Promise.resolve();
    let release;
    const myLock = new Promise((resolve) => { release = resolve; });
    this._scheduleLocks.set(key, prevLock.then(() => myLock));
    await prevLock;
    try {
      return await fn();
    } finally {
      release();
      if (this._scheduleLocks.get(key) === myLock) {
        this._scheduleLocks.delete(key);
      }
    }
  }

  async confirmDraftAtomic(draftId, workerFn) {
    // Serialize concurrent calls for the same draftId (in-process lock + MySQL FOR UPDATE when available)
    const prevLock = this._draftLocks.get(draftId) || Promise.resolve();
    let release;
    const myLock = new Promise((resolve) => { release = resolve; });
    this._draftLocks.set(draftId, prevLock.then(() => myLock));
    await prevLock;

    try {
      const pool = this._getPool();
      const useMysql = (await this.ensureAiTables()) || (this._forceLiveDbForTest && Boolean(pool && typeof pool.getConnection === "function"));
      if (useMysql && pool) {
        let conn = null;
        try {
          if (typeof pool.getConnection === "function") {
            conn = await pool.getConnection();
            await conn.beginTransaction();
            const [rows] = await conn.query("SELECT * FROM ai_booking_drafts WHERE draft_id = ? FOR UPDATE", [draftId]);
            if (rows && rows[0]) {
              const r = rows[0];
              const lockedDraft = {
                draft_id: r.draft_id,
                action_type: r.action_type || "create_booking",
                session_id: r.session_id,
                creator_id: Number(r.creator_id),
                creator_role: r.creator_role,
                tour_schedule_id: r.tour_schedule_id !== null && r.tour_schedule_id !== undefined ? Number(r.tour_schedule_id) : null,
                vault_id: r.vault_id,
                fields: JSON.parse(r.fields_json || "{}"),
                missing_fields: JSON.parse(r.missing_fields_json || "[]"),
                warnings: JSON.parse(r.warnings_json || "[]"),
                status: r.status,
                confirmed_booking_code: r.confirmed_booking_code,
                result_json: r.result_json ? JSON.parse(r.result_json) : null,
                expires_at: Number(r.expires_at),
              };
              // Pass the SAME transaction connection `conn` into workerFn so booking + draft commit atomically!
              const outcome = await workerFn(lockedDraft, conn);
              if (outcome && outcome._markStatus) {
                await conn.query("UPDATE ai_booking_drafts SET status = ? WHERE draft_id = ?", [outcome._markStatus, draftId]);
                const memD = this.mem.drafts.get(draftId);
                if (memD) memD.status = outcome._markStatus;
                await conn.commit();
                throw outcome._error;
              }
              if (!outcome.idempotent_replay) {
                await conn.query(
                  "UPDATE ai_booking_drafts SET status = 'confirmed', confirmed_booking_code = ?, result_json = ? WHERE draft_id = ?",
                  [outcome.booking_code || null, JSON.stringify(outcome), draftId]
                );
                const memD = this.mem.drafts.get(draftId);
                if (memD) {
                  memD.status = "confirmed";
                  if (outcome.booking_code) memD.confirmed_booking_code = outcome.booking_code;
                  memD.result_json = outcome;
                  memD.updated_at = new Date().toISOString();
                }
              }
              await conn.commit();
              return outcome;
            }
            await conn.rollback();
          }
        } catch (err) {
          if (conn) {
            try { await conn.rollback(); } catch (_) {}
          }
          // Re-throw application-level errors (EXPIRED, PERMISSION_DENIED, INVALID_STATE, VALIDATION_ERROR, CAPACITY_EXCEEDED, DUPLICATE_BOOKING)
          const msg = String(err && err.message || "");
          if (/^(EXPIRED|PERMISSION_DENIED|INVALID_STATE|VALIDATION_ERROR|NOT_FOUND|NOTIFY_DISABLED|CAPACITY_EXCEEDED|DUPLICATE_BOOKING):/.test(msg)) {
            throw err;
          }
        } finally {
          if (conn && typeof conn.release === "function") conn.release();
        }
      }

      // RAM fallback path (serialized by per-draft mutex above)
      const memDraft = this.mem.drafts.get(draftId);
      if (!memDraft) throw new Error("NOT_FOUND: Không tìm thấy bản nháp hoặc đã hết hạn.");
      const outcome = await workerFn({ ...memDraft, fields: { ...(memDraft.fields || {}) } }, null);
      if (outcome && outcome._markStatus) {
        memDraft.status = outcome._markStatus;
        memDraft.updated_at = new Date().toISOString();
        throw outcome._error;
      }
      if (!outcome.idempotent_replay) {
        memDraft.status = "confirmed";
        if (outcome.booking_code) memDraft.confirmed_booking_code = outcome.booking_code;
        memDraft.result_json = outcome;
        memDraft.updated_at = new Date().toISOString();
      }
      return outcome;
    } finally {
      release();
      if (this._draftLocks.get(draftId) === myLock) {
        this._draftLocks.delete(draftId);
      }
    }
  }

  async logMetric(entry) {
    this.mem.metricsLogs.push({ ...entry, created_at: new Date().toISOString() });
    if (this.mem.metricsLogs.length > 5000) this.mem.metricsLogs.shift();
    const useMysql = await this.ensureAiTables();
    if (useMysql) {
      const pool = this._getPool();
      try {
        await pool.query(
          `INSERT INTO ai_metrics_logs
           (request_id, role, scope, intent_bucket, cache_hit, cache_similarity,
            llm_calls_made, llm_calls_saved, api_calls_saved, tokens_in, tokens_out,
            estimated_cost_usd, ttft_ms, total_latency_ms, fallback_mode)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entry.request_id || `req_${crypto.randomBytes(5).toString("hex")}`,
            entry.role,
            entry.scope,
            entry.intent_bucket || null,
            entry.cache_hit ? 1 : 0,
            Number(entry.cache_similarity || 0),
            Number(entry.llm_calls_made || 0),
            Number(entry.llm_calls_saved || 0),
            Number(entry.api_calls_saved || 0),
            Number(entry.tokens_in || 0),
            Number(entry.tokens_out || 0),
            Number(entry.estimated_cost_usd || 0),
            Number(entry.ttft_ms || 0),
            Number(entry.total_latency_ms || 0),
            entry.fallback_mode ? 1 : 0,
          ]
        );
      } catch (_) {}
    }
  }

  async writeAuditLog({ userId, action, targetEntity, targetId, newValues, ipAddress = "127.0.0.1" }) {
    const scrubbedValues = deepScrubPii(newValues || {});
    const safeRecord = {
      id: this.mem.auditLogs.length + 1,
      user_id: userId,
      action,
      target_entity: targetEntity,
      target_id: String(targetId),
      new_values: scrubbedValues,
      ip_address: ipAddress,
      created_at: new Date().toISOString(),
    };
    this.mem.auditLogs.unshift(safeRecord);
    if (this.mem.auditLogs.length > 1000) this.mem.auditLogs.pop();
    const pool = this._getPool();
    if (pool) {
      try {
        await pool.query(
          `INSERT INTO audit_logs (user_id, action, target_entity, target_id, new_values, ip_address)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [userId || null, action, targetEntity, String(targetId), JSON.stringify(scrubbedValues), ipAddress]
        );
      } catch (_) {}
    }
  }

  async listAuditLogs({ action = null, draftId = null, limit = 50 } = {}) {
    const maxRows = Math.max(1, Math.min(200, Number(limit || 50)));
    const filterAction = action ? String(action).trim() : null;
    const filterDraft = draftId ? String(draftId).trim() : null;

    const pool = this._getPool();
    if (pool) {
      try {
        const clauses = [];
        const params = [];
        if (filterAction) {
          clauses.push("action = ?");
          params.push(filterAction);
        }
        if (filterDraft) {
          clauses.push("(target_id = ? OR new_values LIKE ?)");
          params.push(filterDraft, `%${filterDraft}%`);
        }
        const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
        params.push(maxRows);
        const [rows] = await pool.query(
          `SELECT id, user_id, action, target_entity, target_id, new_values, created_at
           FROM audit_logs ${where} ORDER BY id DESC LIMIT ?`,
          params
        );
        if (Array.isArray(rows)) {
          return rows.map((r) => {
            let parsed = {};
            try { parsed = typeof r.new_values === "string" ? JSON.parse(r.new_values || "{}") : (r.new_values || {}); } catch (_) {}
            return {
              id: r.id,
              user_id: r.user_id,
              action: r.action,
              target_entity: r.target_entity,
              target_id: String(r.target_id || ""),
              new_values: deepScrubPii(parsed),
              created_at: r.created_at,
            };
          });
        }
      } catch (_) {}
    }

    return this.mem.auditLogs
      .filter((r) => {
        if (filterAction && r.action !== filterAction) return false;
        if (filterDraft) {
          const matchesTarget = String(r.target_id || "") === filterDraft;
          const matchesBody = JSON.stringify(r.new_values || {}).includes(filterDraft);
          if (!matchesTarget && !matchesBody) return false;
        }
        return true;
      })
      .slice(0, maxRows)
      .map((r) => ({
        id: r.id,
        user_id: r.user_id,
        action: r.action,
        target_entity: r.target_entity,
        target_id: r.target_id,
        new_values: deepScrubPii(r.new_values || {}),
        created_at: r.created_at,
      }));
  }

  async saveNotificationLog(entry) {
    const rec = {
      id: this.mem.notifications.length + 1,
      draft_id: entry.draft_id || null,
      channel: entry.channel || "telegram",
      recipient_alias: String(entry.recipient_alias || ""),
      mode: String(entry.mode || "dry_run"),
      status: String(entry.status || "simulated"),
      preview_masked: scrubOutputPii(String(entry.preview_masked || "")),
      creator_id: entry.creator_id || null,
      creator_role: entry.creator_role || null,
      error_message: entry.error_message ? scrubOutputPii(String(entry.error_message)) : null,
      created_at: new Date().toISOString(),
    };
    this.mem.notifications.unshift(rec);
    if (this.mem.notifications.length > 500) this.mem.notifications.pop();
    const useMysql = await this.ensureAiTables();
    if (useMysql) {
      const pool = this._getPool();
      try {
        await pool.query(
          `INSERT INTO ai_notifications
           (draft_id, channel, recipient_alias, mode, status, preview_masked, creator_id, creator_role, error_message)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [rec.draft_id, rec.channel, rec.recipient_alias, rec.mode, rec.status, rec.preview_masked, rec.creator_id, rec.creator_role, rec.error_message]
        );
      } catch (_) {}
    }
    return rec;
  }

  async listNotifications({ limit = 50, draftId = null } = {}) {
    const maxRows = Math.max(1, Math.min(200, Number(limit || 50)));
    const useMysql = await this.ensureAiTables();
    if (useMysql) {
      const pool = this._getPool();
      try {
        const where = draftId ? "WHERE draft_id = ?" : "";
        const params = draftId ? [String(draftId), maxRows] : [maxRows];
        const [rows] = await pool.query(
          `SELECT id, draft_id, channel, recipient_alias, mode, status, preview_masked, creator_id, creator_role, error_message, created_at
           FROM ai_notifications ${where} ORDER BY id DESC LIMIT ?`,
          params
        );
        if (Array.isArray(rows)) {
          return rows.map((r) => ({ ...r, preview_masked: scrubOutputPii(r.preview_masked || "") }));
        }
      } catch (_) {}
    }
    return this.mem.notifications
      .filter((r) => !draftId || r.draft_id === String(draftId))
      .slice(0, maxRows);
  }

  // ── Live MySQL Operational Data Queries (gracefully return null on error so caller falls back to mem) ──

  async queryLiveSchedules({ locationId = null, scheduleId = null, tourId = null, month = null, onlyOpen = false, today = null } = {}) {
    const pool = this._getPool();
    if (!pool) return null;
    try {
      const where = ["COALESCE(ts.status, 'scheduled') != 'cancelled'"];
      const params = [];
      if (scheduleId !== null && scheduleId !== undefined) {
        where.push("ts.id = ?");
        params.push(Number(scheduleId));
      }
      if (tourId !== null && tourId !== undefined) {
        where.push("t.id = ?");
        params.push(Number(tourId));
      }
      if (onlyOpen) {
        where.push("COALESCE(ts.status, 'scheduled') IN ('scheduled', 'ongoing')");
        if (today) {
          where.push("ts.start_date >= ?");
          params.push(today);
        }
      }
      if (month && /^\d{4}-\d{2}$/.test(month)) {
        where.push("DATE_FORMAT(ts.start_date, '%Y-%m') = ?");
        params.push(month);
      }

      const sql = `
        SELECT
          ts.id AS schedule_id,
          t.id AS tour_id,
          t.name AS tour_name,
          t.location AS tour_location,
          t.type AS tour_type,
          ts.slot_code,
          COALESCE(ts.label, t.name) AS label,
          DATE_FORMAT(ts.start_date, '%Y-%m-%d') AS start_date,
          DATE_FORMAT(ts.end_date, '%Y-%m-%d') AS end_date,
          COALESCE(ts.max_pax, t.max_pax, 20) AS max_pax,
          COALESCE(ts.booked_pax, 0) AS booked_pax,
          COALESCE(ts.car_slots, 16) AS car_slots,
          COALESCE(ts.car_type, '16 chỗ') AS car_type,
          COALESCE(ts.booked_car_pax, 0) AS booked_car_pax,
          COALESCE(ts.base_price, t.base_price, 0) AS base_price,
          COALESCE(ts.combo_price, t.combo_price, 0) AS combo_price,
          COALESCE(ts.medal_price, t.medal_price, 0) AS medal_price,
          COALESCE(ts.status, 'scheduled') AS status,
          ts.guide_id,
          ts.guide_ids
        FROM tours t
        INNER JOIN tour_schedules ts ON t.id = ts.tour_id
        WHERE ${where.join(" AND ")}
        ORDER BY ts.start_date ASC, ts.id ASC
      `;
      const [rows] = await pool.query(sql, params);
      if (!Array.isArray(rows)) return null;

      let mapped = rows.map((r) => {
        const locObj = this._matchLocationFromText(`${r.tour_name || ""} ${r.label || ""} ${r.tour_location || ""}`);
        const maxPax = Number(r.max_pax || 20);
        const bookedPax = Number(r.booked_pax || 0);
        const carSlots = Number(r.car_slots || 16);
        const bookedCarPax = Number(r.booked_car_pax || 0);
        const startDate = String(r.start_date || "").slice(0, 10);
        const endDate = String(r.end_date || startDate).slice(0, 10);
        return {
          schedule_id: Number(r.schedule_id),
          tour_id: Number(r.tour_id),
          tour_name: r.tour_name || r.label,
          location_id: locObj ? locObj.location_id : null,
          location: r.tour_location || (locObj ? locObj.province : ""),
          difficulty: locObj ? locObj.difficulty : (r.tour_type || ""),
          duration_label: startDate && endDate && endDate !== startDate ? `${startDate} → ${endDate}` : "1 ngày",
          label: r.label || r.tour_name,
          start_date: startDate,
          end_date: endDate,
          max_pax: maxPax,
          booked_pax: bookedPax,
          remaining_pax: Math.max(0, maxPax - bookedPax),
          car_slots: carSlots,
          car_type: r.car_type || "16 chỗ",
          booked_car_pax: bookedCarPax,
          remaining_car_slots: Math.max(0, carSlots - bookedCarPax),
          base_price: Number(r.base_price || 0),
          combo_price: Number(r.combo_price || 0),
          medal_price: Number(r.medal_price || 0),
          status: r.status || "scheduled",
          guide_id: r.guide_id !== null && r.guide_id !== undefined ? Number(r.guide_id) : null,
          guide_ids: r.guide_ids || "[]",
          data_source: "mysql_live",
        };
      });

      if (locationId) {
        mapped = mapped.filter((r) => r.location_id === locationId);
      }
      return mapped;
    } catch (_) {
      return null;
    }
  }

  async queryLiveVoucherByCode(code) {
    const pool = this._getPool();
    if (!pool || !code) return null;
    try {
      const [rows] = await pool.query(
        `SELECT id, code, customer_id, value, status, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date
         FROM vouchers WHERE UPPER(code) = ? LIMIT 1`,
        [String(code).trim().toUpperCase()]
      );
      if (!Array.isArray(rows)) return null;
      return { found: rows.length > 0, voucher: rows[0] || null };
    } catch (_) {
      return null;
    }
  }

  async queryLiveTeamMemberIds(teamId, leaderId = null) {
    const pool = this._getPool();
    if (!pool) return null;
    try {
      let resolvedTeamId = teamId ? Number(teamId) : null;
      if (!resolvedTeamId && leaderId) {
        const [tRows] = await pool.query("SELECT id FROM teams WHERE leader_id = ? LIMIT 1", [Number(leaderId)]);
        if (tRows && tRows[0]) resolvedTeamId = Number(tRows[0].id);
      }
      if (!resolvedTeamId) return [];
      const [mRows] = await pool.query("SELECT user_id FROM team_members WHERE team_id = ?", [resolvedTeamId]);
      return Array.isArray(mRows) ? mRows.map((m) => Number(m.user_id)) : [];
    } catch (_) {
      return null;
    }
  }

  async queryLiveCommissionData(uid, ym, ctx) {
    const pool = this._getPool();
    if (!pool) return null;
    try {
      let targetUid = Number(uid);
      if (ctx && ctx.scope === "TEAM" && targetUid !== Number(ctx.user_id)) {
        const memIds = await this.queryLiveTeamMemberIds(ctx.team_id, ctx.user_id);
        if (!Array.isArray(memIds) || !memIds.includes(targetUid)) {
          targetUid = Number(ctx.user_id);
        }
      }
      const [uRows] = await pool.query(
        "SELECT id, full_name, role, level, status FROM users WHERE id = ? LIMIT 1",
        [targetUid]
      );
      if (!Array.isArray(uRows) || !uRows[0]) return null;
      const u = uRows[0];
      const rankCode = this._mapLevelToRankCode(u.level, u.rank_code);

      const [bkRows] = await pool.query(
        `SELECT COUNT(*) AS booking_count, COALESCE(SUM(paid_amount), 0) AS personal_revenue
         FROM bookings
         WHERE creator_id = ? AND status != 'cancelled' AND DATE_FORMAT(created_at, '%Y-%m') = ?`,
        [targetUid, ym]
      );
      const personalRevenue = Number((bkRows && bkRows[0] && bkRows[0].personal_revenue) || 0);
      const bookingCount = Number((bkRows && bkRows[0] && bkRows[0].booking_count) || 0);

      let teamRev = 0;
      const [ledTeams] = await pool.query("SELECT id FROM teams WHERE leader_id = ? LIMIT 1", [targetUid]);
      if (ledTeams && ledTeams[0]) {
        const [tBk] = await pool.query(
          `SELECT COALESCE(SUM(b.paid_amount), 0) AS team_revenue
           FROM bookings b
           INNER JOIN team_members tm ON tm.user_id = b.creator_id
           WHERE tm.team_id = ? AND b.creator_id != ? AND b.status != 'cancelled'
             AND DATE_FORMAT(b.created_at, '%Y-%m') = ?`,
          [Number(ledTeams[0].id), targetUid, ym]
        );
        teamRev = Number((tBk && tBk[0] && tBk[0].team_revenue) || 0);
      }

      return {
        user: u,
        rankCode,
        personalRevenue,
        bookingCount,
        teamRev,
        subCounts: { s1: 0, s3: 0, s45: 0 },
        data_source: "mysql_live",
      };
    } catch (_) {
      return null;
    }
  }

  async queryLiveTourManifestMasked(scheduleId, ctx) {
    const pool = this._getPool();
    if (!pool) return null;
    try {
      const [sRows] = await pool.query(
        `SELECT ts.id, ts.label, ts.guide_id, ts.guide_ids, t.name AS tour_name
         FROM tour_schedules ts
         INNER JOIN tours t ON t.id = ts.tour_id
         WHERE ts.id = ? LIMIT 1`,
        [Number(scheduleId)]
      );
      if (!Array.isArray(sRows) || !sRows[0]) {
        return { error: `Không tìm thấy đợt tour #${scheduleId}.`, data_source: "mysql_live" };
      }
      const sched = sRows[0];
      if (ctx && ctx.role === "nv_hdv") {
        const gids = new Set();
        if (sched.guide_id) gids.add(Number(sched.guide_id));
        try {
          const parsed = typeof sched.guide_ids === "string" ? JSON.parse(sched.guide_ids || "[]") : (sched.guide_ids || []);
          if (Array.isArray(parsed)) parsed.forEach((g) => gids.add(Number(g)));
        } catch (_) {}
        if (!gids.has(Number(ctx.user_id || -1))) {
          throw new Error("PERMISSION_DENIED: HDV chỉ được xem danh sách khách của đợt tour mình được phân công.");
        }
      }
      const [bRows] = await pool.query(
        `SELECT b.booking_code, b.pax, b.status, b.special_request,
                c.full_name, c.phone, c.citizen_id_masked
         FROM bookings b
         LEFT JOIN customers c ON c.id = b.customer_id
         WHERE b.tour_schedule_id = ? AND b.status != 'cancelled'
         ORDER BY b.id ASC`,
        [Number(scheduleId)]
      );
      const passengers = (bRows || []).map((b) => {
        let sp = {};
        try {
          sp = typeof b.special_request === "string" ? JSON.parse(b.special_request || "{}") : (b.special_request || {});
        } catch (_) {}
        return {
          booking_code: b.booking_code,
          full_name: b.full_name || "Khách",
          phone: b.phone || "",
          cccd_masked: maskCitizenIdForAI(b.citizen_id_masked || ""),
          pax: Number(b.pax || 1),
          transport: sp.transport || "Tự túc di chuyển",
          medal_engraving: sp.has_medal ? (sp.medal_engraving || "") : "Không lấy",
          status: b.status,
        };
      });
      return {
        schedule_id: Number(scheduleId),
        tour_name: sched.tour_name || sched.label,
        label: sched.label || sched.tour_name,
        count: passengers.length,
        passengers,
        data_source: "mysql_live",
      };
    } catch (err) {
      if (String(err && err.message || "").startsWith("PERMISSION_DENIED:")) throw err;
      return null;
    }
  }

  async queryLiveAvailableGuides(scheduleId) {
    const pool = this._getPool();
    if (!pool) return null;
    try {
      const [sRows] = await pool.query(
        `SELECT id, label, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
         FROM tour_schedules WHERE id = ? LIMIT 1`,
        [Number(scheduleId)]
      );
      if (!Array.isArray(sRows) || !sRows[0]) {
        return { error: `Không tìm thấy đợt tour #${scheduleId}.`, data_source: "mysql_live" };
      }
      const sched = sRows[0];
      const [guides] = await pool.query(
        `SELECT id, full_name, level FROM users WHERE role IN ('nv_hdv', 'lead_hdv') AND status = 'active' ORDER BY id ASC`
      );
      const [overlapping] = await pool.query(
        `SELECT guide_id, guide_ids FROM tour_schedules
         WHERE id != ? AND status != 'cancelled' AND start_date <= ? AND end_date >= ?`,
        [Number(sched.id), sched.end_date, sched.start_date]
      );
      const busyIds = new Set();
      for (const row of overlapping || []) {
        if (row.guide_id) busyIds.add(Number(row.guide_id));
        try {
          const arr = typeof row.guide_ids === "string" ? JSON.parse(row.guide_ids || "[]") : (row.guide_ids || []);
          if (Array.isArray(arr)) arr.forEach((g) => busyIds.add(Number(g)));
        } catch (_) {}
      }
      const available = (guides || [])
        .filter((g) => !busyIds.has(Number(g.id)))
        .map((g) => ({ user_id: Number(g.id), full_name: g.full_name, level: g.level || "HDV", available: true }));
      return {
        schedule_id: Number(sched.id),
        label: sched.label,
        date_range: `${sched.start_date} → ${sched.end_date}`,
        available_guides: available,
        data_source: "mysql_live",
      };
    } catch (_) {
      return null;
    }
  }

  async queryLiveFinanceSummary(ctx, ym) {
    const pool = this._getPool();
    if (!pool) return null;
    try {
      let collected = 0;
      let receivables = 0;
      let pendingCount = 0;
      let pendingAmount = 0;

      if (ctx && ctx.scope === "TEAM") {
        const memIds = await this.queryLiveTeamMemberIds(ctx.team_id, ctx.user_id);
        if (!Array.isArray(memIds)) return null;
        if (memIds.length > 0) {
          const placeholders = memIds.map(() => "?").join(",");
          const [rows] = await pool.query(
            `SELECT
               COALESCE(SUM(paid_amount), 0) AS collected,
               COALESCE(SUM(CASE WHEN status != 'forfeited' THEN GREATEST(0, total_amount - paid_amount) ELSE 0 END), 0) AS receivables
             FROM bookings
             WHERE creator_id IN (${placeholders}) AND status != 'cancelled' AND DATE_FORMAT(created_at, '%Y-%m') = ?`,
            [...memIds, ym]
          );
          if (rows && rows[0]) {
            collected = Number(rows[0].collected || 0);
            receivables = Number(rows[0].receivables || 0);
          }
        }
      } else {
        const [rows] = await pool.query(
          `SELECT
             COALESCE(SUM(paid_amount), 0) AS collected,
             COALESCE(SUM(CASE WHEN status != 'forfeited' THEN GREATEST(0, total_amount - paid_amount) ELSE 0 END), 0) AS receivables
           FROM bookings
           WHERE status != 'cancelled' AND DATE_FORMAT(created_at, '%Y-%m') = ?`,
          [ym]
        );
        if (rows && rows[0]) {
          collected = Number(rows[0].collected || 0);
          receivables = Number(rows[0].receivables || 0);
        }
        try {
          const [cRows] = await pool.query(
            `SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS amt FROM costs WHERE status = 'pending'`
          );
          if (cRows && cRows[0]) {
            pendingCount = Number(cRows[0].cnt || 0);
            pendingAmount = Number(cRows[0].amt || 0);
          }
        } catch (_) {}
      }

      return {
        scope: ctx ? ctx.scope : "GLOBAL",
        month: ym,
        collected_revenue: collected,
        receivables,
        pending_costs_count: pendingCount,
        pending_costs_amount: pendingAmount,
        data_source: "mysql_live",
      };
    } catch (_) {
      return null;
    }
  }

  async insertConfirmedBookingLive({ ctx, merged, rawCccd, schedId, bookingCode, transport, seats, hasMedal, medalQty, depositProof, status, conn: sharedConn = null }) {
    const pool = this._getPool();
    if (!sharedConn && (!pool || typeof pool.getConnection !== "function")) return null;
    const { encryptPII, decryptPII } = require("../../utils/crypto.util");
    const ownsTx = !sharedConn;
    let conn = sharedConn;
    try {
      if (ownsTx) {
        conn = await pool.getConnection();
        await conn.beginTransaction();
      }

      // 1. Lock the tour schedule row with FOR UPDATE inside the SAME transaction
      const [sRows] = await conn.query(
        `SELECT ts.id,
                COALESCE(ts.max_pax, t.max_pax, 20) AS max_pax,
                COALESCE(ts.booked_pax, 0) AS booked_pax,
                COALESCE(ts.car_slots, 16) AS car_slots,
                COALESCE(ts.booked_car_pax, 0) AS booked_car_pax,
                COALESCE(ts.base_price, t.base_price, 0) AS base_price,
                COALESCE(ts.combo_price, t.combo_price, 0) AS combo_price,
                COALESCE(ts.medal_price, t.medal_price, 0) AS medal_price,
                COALESCE(ts.status, 'scheduled') AS status
         FROM tour_schedules ts
         INNER JOIN tours t ON t.id = ts.tour_id
         WHERE ts.id = ?
         FOR UPDATE`,
        [Number(schedId)]
      );
      if (!Array.isArray(sRows) || !sRows[0]) {
        if (ownsTx) await conn.rollback();
        throw new Error(`NOT_FOUND: Đợt tour #${schedId} không tồn tại.`);
      }
      const sched = sRows[0];
      if (sched.status === "cancelled" || sched.status === "completed") {
        if (ownsTx) await conn.rollback();
        throw new Error(`INVALID_STATE: Đợt tour #${schedId} đã ${sched.status === "cancelled" ? "bị hủy" : "hoàn thành"}, không thể nhận thêm khách.`);
      }

      const maxPax = Number(sched.max_pax || 20);
      const carSlots = Number(sched.car_slots || 16);
      const isCombo = transport === "Combo (Có xe đưa đón)";
      const cccdMasked = rawCccd ? maskCitizenIdForAI(rawCccd) : null;
      const newCccdHash = hashCitizenId(rawCccd);
      const normPhone = String(merged.phone || "").replace(/\D/g, "");
      const normName = stripAccents(String(merged.full_name || "").toLowerCase()).replace(/\s+/g, " ").trim();

      // 2. Under the FOR UPDATE lock, inspect active bookings for capacity & duplicate customer
      //    Duplicate rule: SAME tour_schedule_id AND ( (normalized phone + normalized full_name) OR full CCCD hash )
      //    NEVER matches by last 4 digits of CCCD, and ALLOWS 2 different people sharing 1 phone number.
      const [activeRows] = await conn.query(
        `SELECT b.id, b.pax, b.special_request, c.phone, c.citizen_id, c.full_name
         FROM bookings b
         LEFT JOIN customers c ON c.id = b.customer_id
         WHERE b.tour_schedule_id = ? AND b.status NOT IN ('cancelled', 'forfeited')`,
        [Number(schedId)]
      );

      let sumTotalPax = 0;
      let sumCarPax = 0;
      for (const r of activeRows || []) {
        const p = Number(r.pax || 1);
        sumTotalPax += p;
        try {
          const sp = typeof r.special_request === "string" ? JSON.parse(r.special_request || "{}") : (r.special_request || {});
          if (sp && sp.transport === "Combo (Có xe đưa đón)") sumCarPax += p;
        } catch (_) {}

        const existingPhone = String(r.phone || "").replace(/\D/g, "");
        const existingName = stripAccents(String(r.full_name || "").toLowerCase()).replace(/\s+/g, " ").trim();
        const samePhoneAndName = Boolean(
          normPhone &&
          normPhone !== "0900000000" &&
          existingPhone &&
          existingPhone === normPhone &&
          normName &&
          existingName &&
          existingName === normName
        );

        let sameFullCccdHash = false;
        if (newCccdHash && r.citizen_id) {
          const decryptedExisting = decryptPII(String(r.citizen_id));
          const existingCccdHash = hashCitizenId(decryptedExisting);
          sameFullCccdHash = isSameCitizenIdHash(existingCccdHash, newCccdHash);
        }

        if (samePhoneAndName || sameFullCccdHash) {
          if (ownsTx) await conn.rollback();
          throw new Error(`DUPLICATE_BOOKING: Khách hàng '${merged.full_name}' đã có đơn đặt chỗ đang hoạt động trên đợt tour #${schedId}.`);
        }
      }

      const currentTotalPax = Math.max(sumTotalPax, Number(sched.booked_pax || 0));
      const currentCarPax = Math.max(sumCarPax, Number(sched.booked_car_pax || 0));

      if (currentTotalPax + seats > maxPax) {
        if (ownsTx) await conn.rollback();
        throw new Error(
          `CAPACITY_EXCEEDED: Đợt tour #${schedId} chỉ còn ${Math.max(0, maxPax - currentTotalPax)}/${maxPax} chỗ đoàn (yêu cầu ${seats} khách).`
        );
      }
      if (isCombo && currentCarPax + seats > carSlots) {
        if (ownsTx) await conn.rollback();
        throw new Error(
          `CAPACITY_EXCEEDED: Đợt tour #${schedId} chỉ còn ${Math.max(0, carSlots - currentCarPax)}/${carSlots} chỗ xe ô tô (yêu cầu ${seats} ghế xe).`
        );
      }

      const basePrice = Number(sched.base_price || 0);
      const comboPrice = Number(sched.combo_price || 0);
      const medalPrice = Number(sched.medal_price || 0);
      const unitPrice = isCombo && comboPrice > 0 ? comboPrice : basePrice;
      const totalAmount = unitPrice * seats + medalPrice * medalQty;
      const depositAmount = Math.round(totalAmount * 0.5);
      const paidAmount = status === "deposited" ? depositAmount : 0;
      const cccdEncrypted = rawCccd ? encryptPII(rawCccd) : null;

      const [custRes] = await conn.query(
        `INSERT INTO customers (full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          merged.full_name,
          merged.phone || "0900000000",
          merged.email || null,
          cccdEncrypted,
          cccdMasked,
          merged.dob || null,
          ctx.user_id || null,
        ]
      );
      const newCustId = Number(custRes.insertId);
      const specialReq = JSON.stringify({
        transport,
        has_medal: hasMedal,
        medal_quantity: medalQty,
        medal_engraving: merged.medal_engraving || "",
        note: "Tạo qua AI Copilot HITL",
      });
      const [bkRes] = await conn.query(
        `INSERT INTO bookings
         (booking_code, tour_schedule_id, customer_id, creator_id, pax, unit_price, total_amount,
          deposit_amount, deposit_proof_url, paid_amount, special_request, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bookingCode,
          Number(schedId),
          newCustId,
          ctx.user_id || null,
          seats,
          unitPrice,
          totalAmount,
          depositAmount,
          depositProof,
          paidAmount,
          specialReq,
          status,
        ]
      );
      const newBookingId = Number(bkRes.insertId);

      // Update booked_pax & booked_car_pax atomically under the same FOR UPDATE lock
      const nextTotalPax = currentTotalPax + seats;
      const nextCarPax = currentCarPax + (isCombo ? seats : 0);
      try {
        await conn.query("UPDATE tour_schedules SET booked_pax = ?, booked_car_pax = ? WHERE id = ?", [nextTotalPax, nextCarPax, Number(schedId)]);
      } catch (_) {
        await conn.query("UPDATE tour_schedules SET booked_pax = ? WHERE id = ?", [nextTotalPax, Number(schedId)]);
      }

      if (ownsTx) await conn.commit();
      return {
        booking_id: newBookingId,
        customer_id: newCustId,
        unit_price: unitPrice,
        total_amount: totalAmount,
        deposit_amount: depositAmount,
        cccd_masked: cccdMasked,
        data_source: "mysql_live",
        single_transaction: !ownsTx,
      };
    } catch (err) {
      if (ownsTx && conn) {
        try { await conn.rollback(); } catch (_) {}
      }
      if (/^(NOT_FOUND|INVALID_STATE|CAPACITY_EXCEEDED|DUPLICATE_BOOKING):/.test(String(err && err.message || ""))) {
        throw err;
      }
      return null;
    } finally {
      if (ownsTx && conn && typeof conn.release === "function") conn.release();
    }
  }
}

module.exports = {
  AIDataStore,
  getVietnamToday,
  nextWeekendSaturday,
  addDaysIso,
  recomputeScheduleCountMemory,
  deepScrubPii,
};

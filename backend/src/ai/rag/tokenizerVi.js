"use strict";

/**
 * Vietnamese domain-aware tokenizer and entity signature extractor (pure JS, Node 18+).
 * Direct port of ai-service/app/rag/tokenizer_vi.py.
 */

const STOPWORDS_VI = new Set([
  "và", "của", "là", "có", "cho", "với", "các", "những", "được", "trong",
  "khi", "thì", "mà", "như", "này", "đó", "tại", "từ", "đến", "về", "hay",
  "hoặc", "nhưng", "cũng", "đã", "đang", "sẽ", "rất", "nếu", "để", "theo",
  "nhiều", "một", "bạn", "tôi", "mình", "em", "anh", "chị", "ơi", "nhé",
  "nhỉ", "ạ", "vậy", "gì", "sao", "nào", "đâu", "làm", "thế", "cần",
]);

const COMPOUND_PHRASES = [
  ["hàm lợn", "ham_lon"],
  ["tà xùa", "ta_xua"],
  ["lảo thẩn", "lao_than"],
  ["tả liên sơn", "ta_lien_son"],
  ["bạch mộc lương tử", "bach_moc_luong_tu"],
  ["bạch mộc", "bach_moc"],
  ["ky quan san", "ky_quan_san"],
  ["hoa hồng", "hoa_hong"],
  ["thăng cấp", "thang_cap"],
  ["đặt cọc", "dat_coc"],
  ["bỏ cọc", "bo_coc"],
  ["hoàn hủy", "hoan_huy"],
  ["đổi lịch", "doi_lich"],
  ["huy chương", "huy_chuong"],
  ["xe đưa đón", "xe_dua_don"],
  ["slot xe", "slot_xe"],
  ["chỗ xe", "cho_xe"],
  ["sống lưng khủng long", "song_lung_khung_long"],
  ["đồ cần mang", "do_can_mang"],
  ["đồ đạc", "do_can_mang"],
  ["chuẩn bị đồ", "do_can_mang"],
  ["trang bị", "do_can_mang"],
  ["gear", "do_can_mang"],
  ["hành lý", "do_can_mang"],
  ["giày trekking", "giay_trekking"],
  ["áo mưa", "ao_mua"],
  ["sát giờ", "hoan_huy"],
  ["đội nhóm", "doi_nhom"],
  ["lợi nhuận ròng", "loi_nhuan_rong"],
  ["doanh thu", "doanh_thu"],
  ["tất toán", "tat_toan"],
  ["giáng bậc", "giang_bac"],
  ["bảo hiểm", "bao_hiem"],
  ["sale leader", "sale_leader"],
  ["một mình", "mot_minh"],
  ["ghép đoàn", "ghep_doan"],
  ["người mới", "nguoi_moi"],
  ["trời mưa", "troi_mua"],
];

function stripAccents(text) {
  if (!text) return "";
  return String(text)
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeVi(text) {
  if (!text) return "";
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s%/.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeVi(text, includeAsciiFold = true) {
  const s = normalizeVi(text);
  if (!s) return [];
  const sFolded = stripAccents(s);

  const compoundsFound = [];
  for (const [phrase, token] of COMPOUND_PHRASES) {
    const pFold = stripAccents(phrase);
    if (s.includes(phrase) || sFolded.includes(pFold)) {
      compoundsFound.push(token);
    }
  }
  if (/\b(?:do dac|gear|trang bi|hanh ly|chuan bi do)\b/.test(sFolded)) {
    compoundsFound.push("do_can_mang", "giay_trekking", "ao_mua", "gay");
  }
  if (/\b(?:sat gio|huy)\b/.test(sFolded) && /\b(?:\d+\s*h|\d+\s*gio|truoc khi di|bo coc|hoan|coc)\b/.test(sFolded)) {
    compoundsFound.push("hoan_huy", "bo_coc", "dat_coc");
  }

  const pctTokens = s.match(/\b\d{1,3}%/g) || [];
  const words = s.match(/[\p{L}\p{N}_]+/gu) || [];
  const tokens = [];
  for (const w of words) {
    if (STOPWORDS_VI.has(w) && w.length <= 5) continue;
    tokens.push(w);
    if (includeAsciiFold) {
      const wf = stripAccents(w);
      if (wf !== w) tokens.push(wf);
    }
  }
  return tokens.concat(compoundsFound, pctTokens);
}

function extractEntitySignature(text) {
  const s = stripAccents(normalizeVi(text));
  const routeDefs = {
    ham_lon: ["ham lon", "soc son"],
    ta_xua: ["ta xua", "bac yen", "song lung khung long"],
    lao_than: ["lao than", "y ty"],
    ta_lien_son: ["ta lien son", "ta lien"],
    bach_moc: ["bach moc", "ky quan san"],
  };
  const routes = [];
  for (const [key, aliases] of Object.entries(routeDefs)) {
    if (aliases.some((a) => s.includes(a))) routes.push(key);
  }

  const timeDefs = {
    this_weekend: ["cuoi tuan nay", "t7 tuan nay", "thu 7 tuan nay", "cn tuan nay", "chu nhat tuan nay", "cuoi tuan"],
    next_weekend: ["tuan sau", "cuoi tuan sau"],
    this_month: ["thang nay"],
    next_month: ["thang sau", "thang toi"],
    prev_month: ["thang truoc"],
  };
  let timeHints = [];
  for (const [key, aliases] of Object.entries(timeDefs)) {
    if (aliases.some((a) => s.includes(a))) timeHints.push(key);
  }
  if (timeHints.includes("next_weekend") && timeHints.includes("this_weekend")) {
    timeHints = timeHints.filter((t) => t !== "this_weekend");
  }

  const dates = Array.from(new Set(s.match(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g) || []));
  const rawRanks = s.match(/\b(?:sl[1-5]|s[1-5]|sale\s*[1-5]|sale\s*leader\s*[1-5])\b/g) || [];
  const ranks = Array.from(
    new Set(
      rawRanks.map((r) =>
        r.replace(/\s+/g, "").replace("saleleader", "sl").replace("sale", "s")
      )
    )
  );

  // Additional entity groups to prevent cross-entity cache collisions
  const originDefs = {
    big_c: ["big c thang long", "big c"],
    nha_hat_lon: ["nha hat lon"],
    my_dinh: ["my dinh"],
    dhqg: ["dai hoc quoc gia", "dhqg"],
  };
  const origins = [];
  for (const [key, aliases] of Object.entries(originDefs)) {
    if (aliases.some((a) => s.includes(a))) origins.push(key);
  }

  const rawUpper = String(text || "").toUpperCase();
  const voucherMatches = rawUpper.match(/\b(?:TREK500K|MATXANH200K|USED100K|OLD300K|[A-Z]{4,}\d+[A-Z0-9]*)\b/g) || [];
  const vouchers = Array.from(new Set(voucherMatches));

  const paxMatches = [];
  const paxRe = /\b(\d+)\s*(?:nguoi|ng|khach|suat|slots?|cho|pax|ban)\b/g;
  let pm;
  while ((pm = paxRe.exec(s)) !== null) {
    paxMatches.push(pm[1]);
  }
  const pax = Array.from(new Set(paxMatches));

  const transport = [];
  if (/(tu tuc|khong xe|ko xe|tu di chuyen)/.test(s)) transport.push("self");
  else if (/(combo|co xe dua don|co xe)/.test(s)) transport.push("combo");

  const medal = [];
  if (/(khong huy chuong|ko huy chuong|khong lay huy chuong|ko lay huy chuong)/.test(s)) medal.push("no");
  else if (/(kem huy chuong|co huy chuong|lay huy chuong|khac huy chuong)/.test(s)) medal.push("yes");

  const dayWindows = [];
  const dwRe = /\b(\d+)\s*(?:ngay|gio|thang)\b/g;
  let dm;
  while ((dm = dwRe.exec(s)) !== null) {
    dayWindows.push(dm[0].replace(/\s+/g, "_"));
  }

  const scheduleIds = [];
  const sidRe = /\b(?:dot|schedule|#)\s*(\d+)\b/g;
  let sm;
  while ((sm = sidRe.exec(s)) !== null) {
    scheduleIds.push(sm[1]);
  }

  // Separate non-voucher policy topics so "chính sách đặt cọc" and "chính sách hoàn hủy" never collide
  const policyTopics = [];
  if (!s.includes("voucher")) {
    if (/(hoan huy|hoan tien|huy tour|bo coc)/.test(s)) policyTopics.push("cancel_refund");
    else if (/(dat coc|tien coc|\bcoc\b)/.test(s)) policyTopics.push("deposit");
  }

  return {
    routes: routes.sort(),
    time_hints: Array.from(new Set(timeHints)).sort(),
    dates: dates.sort(),
    ranks: ranks.sort(),
    origins: origins.sort(),
    vouchers: vouchers.sort(),
    pax: pax.sort(),
    transport: transport.sort(),
    medal: medal.sort(),
    day_windows: Array.from(new Set(dayWindows)).sort(),
    schedule_ids: Array.from(new Set(scheduleIds)).sort(),
    policy_topics: policyTopics.sort(),
  };
}

module.exports = {
  stripAccents,
  normalizeVi,
  tokenizeVi,
  extractEntitySignature,
};

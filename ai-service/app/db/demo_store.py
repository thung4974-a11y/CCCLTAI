"""
Standalone SQLite Demo Store matching TourOS schema (including migrations 001..009
and runtime columns car_slots, booked_car_pax, combo_price, medal_price, costs_*).
Seeds 100% anonymized data anchored relative to the current Asia/Ho_Chi_Minh date
so queries like "cuối tuần này tour Hàm Lợn còn mấy chỗ xe?" and
"tháng này còn thiếu bao nhiêu để lên Sale 4?" are always deterministic and exact.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

VN_TZ = timezone(timedelta(hours=7))


def now_vn() -> datetime:
    return datetime.now(VN_TZ)


def today_vn() -> date:
    return now_vn().date()


def next_weekend_saturday(ref: Optional[date] = None) -> date:
    """Return the upcoming Saturday (weekday == 5); if today is Sunday, next Saturday."""
    d = ref or today_vn()
    days_ahead = (5 - d.weekday()) % 7
    if d.weekday() == 6:
        days_ahead = 6
    return d + timedelta(days=days_ahead)


def encrypt_pii_demo(plain: str) -> str:
    """Deterministic-safe AES-like envelope for demo DB (no real customer data)."""
    if not plain:
        return ""
    key = os.getenv("PII_ENCRYPTION_KEY", "touros_demo_key_2026_only_not_production").encode("utf-8")
    nonce = secrets.token_hex(12)
    keystream = hashlib.sha256(key + nonce.encode("utf-8")).digest()
    raw = plain.encode("utf-8")
    cipher = bytes(b ^ keystream[i % len(keystream)] for i, b in enumerate(raw)).hex()
    tag = hmac.new(key, (nonce + ":" + cipher).encode("utf-8"), hashlib.sha256).hexdigest()[:32]
    return f"{nonce}:{tag}:{cipher}"


def mask_cccd_for_ai(raw: str) -> str:
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    if not digits:
        return "********"
    if len(digits) <= 4:
        return "*" * 8 + digits
    return "*" * (len(digits) - 4) + digits[-4:]


class DemoStore:
    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._ensure_initialized()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _ensure_initialized(self) -> None:
        with self.connect() as conn:
            exists = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='users'"
            ).fetchone()
            if not exists:
                self._create_schema(conn)
                self._seed_data(conn)
                conn.commit()
            else:
                count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
                if count == 0:
                    self._seed_data(conn)
                    conn.commit()

    def reset_and_reseed(self) -> None:
        if self.db_path.exists():
            self.db_path.unlink()
        self._ensure_initialized()

    def _create_schema(self, conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            CREATE TABLE users (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              full_name TEXT NOT NULL,
              email TEXT NOT NULL UNIQUE,
              phone TEXT,
              role TEXT NOT NULL,
              level TEXT,
              rank_code TEXT,
              department TEXT NOT NULL,
              status TEXT DEFAULT 'active',
              mentor_id INTEGER NULL,
              joined_date TEXT,
              citizen_id TEXT NULL,
              citizen_id_masked TEXT NULL
            );

            CREATE TABLE teams (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL,
              dept TEXT NOT NULL,
              leader_id INTEGER NULL
            );

            CREATE TABLE team_members (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              team_id INTEGER NOT NULL,
              user_id INTEGER NOT NULL,
              UNIQUE(team_id, user_id)
            );

            CREATE TABLE tours (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL,
              location_id TEXT NOT NULL,
              location TEXT NOT NULL,
              type TEXT DEFAULT 'fixed',
              description TEXT,
              difficulty TEXT,
              duration_label TEXT,
              base_price INTEGER NOT NULL,
              combo_price INTEGER NOT NULL,
              medal_price INTEGER NOT NULL,
              max_pax INTEGER DEFAULT 20,
              status TEXT DEFAULT 'scheduled'
            );

            CREATE TABLE tour_schedules (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              tour_id INTEGER NOT NULL,
              slot_code TEXT NOT NULL UNIQUE,
              label TEXT NOT NULL,
              start_date TEXT NOT NULL,
              end_date TEXT NOT NULL,
              max_pax INTEGER DEFAULT 20,
              booked_pax INTEGER DEFAULT 0,
              car_slots INTEGER DEFAULT 16,
              car_type TEXT DEFAULT '16 chỗ',
              booked_car_pax INTEGER DEFAULT 0,
              base_price INTEGER NOT NULL,
              combo_price INTEGER NOT NULL,
              medal_price INTEGER NOT NULL,
              guide_id INTEGER NULL,
              guide_ids TEXT NULL,
              status TEXT DEFAULT 'scheduled',
              cost_food INTEGER DEFAULT 0,
              cost_equipment INTEGER DEFAULT 0,
              cost_medal INTEGER DEFAULT 0,
              cost_insurance INTEGER DEFAULT 0,
              cost_transport INTEGER DEFAULT 0,
              cost_guide_custom INTEGER DEFAULT 0
            );

            CREATE TABLE customers (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              full_name TEXT NOT NULL,
              phone TEXT NOT NULL,
              email TEXT,
              citizen_id TEXT,
              citizen_id_masked TEXT,
              dob TEXT,
              creator_id INTEGER,
              created_at TEXT
            );

            CREATE TABLE vouchers (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              code TEXT NOT NULL UNIQUE,
              customer_id INTEGER,
              value INTEGER NOT NULL,
              issued_reason TEXT,
              status TEXT DEFAULT 'active',
              expiry_date TEXT
            );

            CREATE TABLE bookings (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              booking_code TEXT NOT NULL UNIQUE,
              tour_schedule_id INTEGER NOT NULL,
              customer_id INTEGER NOT NULL,
              creator_id INTEGER NOT NULL,
              pax INTEGER DEFAULT 1,
              unit_price INTEGER NOT NULL,
              total_amount INTEGER NOT NULL,
              deposit_amount INTEGER NOT NULL,
              paid_amount INTEGER DEFAULT 0,
              deposit_proof_url TEXT,
              voucher_id INTEGER,
              voucher_discount INTEGER DEFAULT 0,
              special_request TEXT,
              status TEXT DEFAULT 'unpaid',
              note TEXT,
              created_at TEXT,
              updated_at TEXT
            );

            CREATE TABLE booking_bills (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              booking_id INTEGER NOT NULL,
              file_url TEXT NOT NULL,
              uploaded_by INTEGER,
              created_at TEXT
            );

            CREATE TABLE costs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              tour_schedule_id INTEGER,
              category TEXT NOT NULL,
              amount INTEGER NOT NULL,
              incurred_date TEXT,
              recorded_by INTEGER,
              approved_by INTEGER,
              note TEXT,
              status TEXT DEFAULT 'pending'
            );

            CREATE TABLE salary_configs (
              role TEXT PRIMARY KEY,
              base_salary INTEGER DEFAULT 0,
              personal_commission_rate REAL DEFAULT 0,
              team_commission_rate REAL DEFAULT 0,
              description TEXT
            );

            CREATE TABLE audit_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER,
              action TEXT NOT NULL,
              target_entity TEXT NOT NULL,
              target_id TEXT NOT NULL,
              old_values TEXT,
              new_values TEXT,
              ip_address TEXT,
              created_at TEXT
            );

            CREATE TABLE ai_pii_vault (
              vault_id TEXT PRIMARY KEY,
              session_id TEXT,
              mapping_json TEXT NOT NULL,
              expires_at REAL NOT NULL
            );

            CREATE TABLE ai_booking_drafts (
              draft_id TEXT PRIMARY KEY,
              session_id TEXT,
              creator_id INTEGER NOT NULL,
              creator_role TEXT NOT NULL,
              tour_schedule_id INTEGER,
              vault_id TEXT,
              fields_json TEXT NOT NULL,
              missing_fields_json TEXT NOT NULL,
              warnings_json TEXT NOT NULL,
              status TEXT DEFAULT 'pending',
              confirmed_booking_code TEXT,
              expires_at REAL NOT NULL,
              created_at TEXT
            );

            CREATE TABLE ai_semantic_cache (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              partition_key TEXT NOT NULL,
              intent_bucket TEXT NOT NULL,
              query_text TEXT NOT NULL,
              entities_json TEXT NOT NULL,
              response_json TEXT NOT NULL,
              created_at REAL NOT NULL,
              expires_at REAL NOT NULL
            );

            CREATE TABLE ai_metrics_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              request_id TEXT NOT NULL,
              role TEXT NOT NULL,
              scope TEXT NOT NULL,
              intent_bucket TEXT,
              cache_hit INTEGER DEFAULT 0,
              cache_similarity REAL DEFAULT 0.0,
              llm_calls_made INTEGER DEFAULT 0,
              llm_calls_saved INTEGER DEFAULT 0,
              api_calls_saved INTEGER DEFAULT 0,
              tokens_in INTEGER DEFAULT 0,
              tokens_out INTEGER DEFAULT 0,
              estimated_cost_usd REAL DEFAULT 0.0,
              ttft_ms INTEGER DEFAULT 0,
              total_latency_ms INTEGER DEFAULT 0,
              created_at TEXT NOT NULL
            );
            """
        )

    def _seed_data(self, conn: sqlite3.Connection) -> None:
        t = today_vn()
        sat = next_weekend_saturday(t)
        sun = sat + timedelta(days=1)
        prev_month_date = (t.replace(day=1) - timedelta(days=15))
        this_month_iso = f"{t.year}-{t.month:02d}-05T09:00:00"
        this_month_iso_2 = f"{t.year}-{t.month:02d}-10T10:30:00"
        next_month_start = (t.replace(day=28) + timedelta(days=10)).replace(day=10)
        in_2_weeks = sat + timedelta(days=14)
        in_3_weeks = sat + timedelta(days=21)

        # 1. Users (10 anonymized accounts)
        users = [
            (1, "Founder Demo", "founder@demo.touros.local", "0900111001", "founder", "Founder", None, "Ban Điều Hành", "active", None, "2024-01-01"),
            (2, "Vận Hành Demo", "ops@demo.touros.local", "0900111002", "operations", "Vận hành", None, "Ban Vận Hành", "active", None, "2024-03-01"),
            (3, "Leader Sale Bắc (Demo)", "leadsale.a@demo.touros.local", "0900111003", "lead_sale", "Sale Leader 1", "sl1", "Ban Kinh Doanh", "active", None, "2024-02-01"),
            (4, "Leader Sale Mở Rộng (Demo)", "leadsale.b@demo.touros.local", "0900111004", "lead_sale", "Sale Leader 2", "sl2", "Ban Kinh Doanh", "active", None, "2024-02-15"),
            (5, "Leader HDV Demo", "leadhdv@demo.touros.local", "0900111005", "lead_hdv", "Leader HDV", None, "Ban Hướng Dẫn", "active", None, "2024-01-15"),
            (6, "Nguyễn Sale Ba (Demo)", "sale3@demo.touros.local", "0900111006", "nv_sale", "Sale 3", "s3", "Ban Kinh Doanh", "active", 3, "2025-01-10"),
            (7, "Trần Sale Một (Demo)", "sale1@demo.touros.local", "0900111007", "nv_sale", "Sale 1", "s1", "Ban Kinh Doanh", "active", 6, "2026-09-01"),
            (8, "Lê Sale Team B (Demo)", "sale.b@demo.touros.local", "0900111008", "nv_sale", "Sale 2", "s2", "Ban Kinh Doanh", "active", 4, "2025-06-01"),
            (9, "Phạm HDV Một (Demo)", "hdv1@demo.touros.local", "0900111009", "nv_hdv", "HDV Chính", None, "Ban Hướng Dẫn", "active", 5, "2024-05-01"),
            (10, "Đỗ HDV Hai (Demo)", "hdv2@demo.touros.local", "0900111010", "nv_hdv", "HDV Hỗ trợ", None, "Ban Hướng Dẫn", "active", 5, "2025-03-01"),
        ]
        for uid, name, email, phone, role, level, rank, dept, status, mentor, joined in users:
            raw_cccd = f"0010990000{uid:02d}"
            conn.execute(
                """INSERT INTO users (id, full_name, email, phone, role, level, rank_code, department, status, mentor_id, joined_date, citizen_id, citizen_id_masked)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (uid, name, email, phone, role, level, rank, dept, status, mentor, joined, encrypt_pii_demo(raw_cccd), mask_cccd_for_ai(raw_cccd)),
            )

        # 2. Teams & Members
        conn.executemany(
            "INSERT INTO teams (id, name, dept, leader_id) VALUES (?, ?, ?, ?)",
            [
                (1, "Team Sale Miền Bắc", "Sale", 3),
                (2, "Team Sale Mở Rộng", "Sale", 4),
                (3, "Team HDV Trekking", "HDV", 5),
            ],
        )
        conn.executemany(
            "INSERT INTO team_members (team_id, user_id) VALUES (?, ?)",
            [(1, 3), (1, 6), (1, 7), (2, 4), (2, 8), (3, 5), (3, 9), (3, 10)],
        )

        # 3. Tours (5 routes)
        conn.executemany(
            """INSERT INTO tours (id, name, location_id, location, type, description, difficulty, duration_label, base_price, combo_price, medal_price, max_pax, status)
               VALUES (?, ?, ?, ?, 'fixed', ?, ?, ?, ?, ?, ?, ?, 'scheduled')""",
            [
                (1, "Núi Hàm Lợn (1 ngày)", "ham_lon", "Sóc Sơn, Hà Nội", "Đỉnh 462m, phù hợp người mới bắt đầu.", "Dễ", "1 ngày", 550000, 850000, 120000, 20),
                (2, "Đỉnh Tà Xùa (2N1Đ)", "ta_xua", "Bắc Yên, Sơn La", "Sống lưng khủng long, biển mây 2.865m.", "Trung bình - Khó", "2N1Đ", 2200000, 2950000, 150000, 20),
                (3, "Đỉnh Lảo Thẩn (2N1Đ)", "lao_than", "Y Tý, Lào Cai", "Nóc nhà Y Tý 2.860m, đường thoáng đẹp.", "Trung bình", "2N1Đ", 2100000, 2850000, 150000, 20),
                (4, "Đỉnh Tả Liên Sơn (3N2Đ)", "ta_lien_son", "Tam Đường, Lai Châu", "Rừng rêu cổ thụ 2.996m.", "Khó", "3N2Đ", 2900000, 3700000, 150000, 16),
                (5, "Bạch Mộc Lương Tử (3N2Đ)", "bach_moc", "Lào Cai - Lai Châu", "Ky Quan San 3.046m và Núi Muối.", "Khó - Thử thách", "3N2Đ", 3200000, 4000000, 180000, 16),
            ],
        )

        # 4. Tour Schedules (12 schedules)
        # Note: Schedule #1 (Hàm Lợn this weekend) has car_slots=16, booked_car_pax=12 => 4 car slots remaining
        #       Schedule #2 (Tà Xùa this weekend) has car_slots=16, booked_car_pax=16 => 0 car slots remaining
        schedules = [
            (1, 1, "hl_weekend_1", f"Hàm Lợn cuối tuần ({sat.strftime('%d/%m/%Y')})", sat.isoformat(), sat.isoformat(), 20, 0, 16, "16 chỗ", 0, 550000, 850000, 120000, 9, "[9]", "scheduled", 1800000, 600000, 720000, 300000, 2200000, 800000),
            (2, 2, "tx_weekend_1", f"Tà Xùa cuối tuần ({sat.strftime('%d/%m')} → {sun.strftime('%d/%m')})", sat.isoformat(), sun.isoformat(), 20, 0, 16, "16 chỗ", 0, 2200000, 2950000, 150000, 9, "[9]", "scheduled", 6500000, 2500000, 1500000, 800000, 7200000, 2000000),
            (3, 3, "lt_next_1", f"Lảo Thẩn đợt tới ({(sat + timedelta(days=7)).strftime('%d/%m')})", (sat + timedelta(days=7)).isoformat(), (sun + timedelta(days=7)).isoformat(), 20, 0, 16, "16 chỗ", 0, 2100000, 2850000, 150000, 10, "[10]", "scheduled", 0, 0, 0, 0, 0, 0),
            (4, 1, "hl_prev_1", f"Hàm Lợn tháng trước ({prev_month_date.strftime('%d/%m/%Y')})", prev_month_date.isoformat(), prev_month_date.isoformat(), 20, 0, 16, "16 chỗ", 0, 550000, 850000, 120000, 9, "[9, 10]", "completed", 2000000, 500000, 600000, 250000, 2100000, 800000),
            (5, 2, "tx_prev_1", f"Tà Xùa tháng trước ({(prev_month_date + timedelta(days=2)).strftime('%d/%m')})", (prev_month_date + timedelta(days=2)).isoformat(), (prev_month_date + timedelta(days=3)).isoformat(), 20, 0, 16, "16 chỗ", 0, 2200000, 2950000, 150000, 10, "[10]", "completed", 6000000, 2200000, 1200000, 600000, 7000000, 2000000),
            (6, 4, "tls_next_1", f"Tả Liên Sơn ({in_2_weeks.strftime('%d/%m')})", in_2_weeks.isoformat(), (in_2_weeks + timedelta(days=2)).isoformat(), 16, 0, 16, "16 chỗ", 0, 2900000, 3700000, 150000, 9, "[9]", "scheduled", 0, 0, 0, 0, 0, 0),
            (7, 5, "bm_next_1", f"Bạch Mộc Lương Tử ({in_3_weeks.strftime('%d/%m')})", in_3_weeks.isoformat(), (in_3_weeks + timedelta(days=2)).isoformat(), 16, 0, 16, "16 chỗ", 0, 3200000, 4000000, 180000, 10, "[10]", "scheduled", 0, 0, 0, 0, 0, 0),
            (8, 1, "hl_next_2", f"Hàm Lợn ({(sat + timedelta(days=7)).strftime('%d/%m/%Y')})", (sat + timedelta(days=7)).isoformat(), (sat + timedelta(days=7)).isoformat(), 20, 0, 16, "16 chỗ", 0, 550000, 850000, 120000, None, "[]", "scheduled", 0, 0, 0, 0, 0, 0),
            (9, 1, "hl_next_3", f"Hàm Lợn tháng sau ({next_month_start.strftime('%d/%m/%Y')})", next_month_start.isoformat(), next_month_start.isoformat(), 20, 0, 16, "16 chỗ", 0, 550000, 850000, 120000, 10, "[10]", "scheduled", 0, 0, 0, 0, 0, 0),
            (10, 2, "tx_next_2", f"Tà Xùa tháng sau ({(next_month_start + timedelta(days=7)).strftime('%d/%m')})", (next_month_start + timedelta(days=7)).isoformat(), (next_month_start + timedelta(days=8)).isoformat(), 20, 0, 16, "16 chỗ", 0, 2200000, 2950000, 150000, 9, "[9]", "scheduled", 0, 0, 0, 0, 0, 0),
            (11, 3, "lt_prev_1", f"Lảo Thẩn tháng trước ({(prev_month_date + timedelta(days=5)).strftime('%d/%m')})", (prev_month_date + timedelta(days=5)).isoformat(), (prev_month_date + timedelta(days=6)).isoformat(), 20, 0, 16, "16 chỗ", 0, 2100000, 2850000, 150000, 9, "[9]", "completed", 5500000, 2000000, 1000000, 500000, 6800000, 1800000),
            (12, 3, "lt_next_2", f"Lảo Thẩn tháng sau ({(next_month_start + timedelta(days=14)).strftime('%d/%m')})", (next_month_start + timedelta(days=14)).isoformat(), (next_month_start + timedelta(days=15)).isoformat(), 20, 0, 16, "16 chỗ", 0, 2100000, 2850000, 150000, None, "[]", "scheduled", 0, 0, 0, 0, 0, 0),
        ]
        conn.executemany(
            """INSERT INTO tour_schedules (id, tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, car_slots, car_type, booked_car_pax,
               base_price, combo_price, medal_price, guide_id, guide_ids, status,
               cost_food, cost_equipment, cost_medal, cost_insurance, cost_transport, cost_guide_custom)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            schedules,
        )

        # 5. Customers (30 anonymized)
        sample_first = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô"]
        sample_mid = ["Minh", "Thu", "Quốc", "Gia", "Thanh", "Hải", "Ngọc", "Đức", "Lan", "Anh"]
        sample_last = ["An", "Bình", "Chi", "Dũng", "Hà", "Huy", "Linh", "Mai", "Nam", "Trang"]
        for cid in range(1, 31):
            full_name = f"{sample_first[(cid - 1) % 10]} {sample_mid[(cid * 3) % 10]} {sample_last[(cid * 7) % 10]} (Demo {cid:02d})"
            phone = f"0900222{cid:03d}"
            email = f"khach{cid:02d}@demo.touros.local"
            raw_cccd = f"0010990001{cid:02d}"
            dob = f"{1990 + (cid % 14)}-{(cid % 12) + 1:02d}-{(cid % 25) + 1:02d}"
            creator = 6 if cid <= 12 else (7 if cid <= 20 else 8)
            conn.execute(
                """INSERT INTO customers (id, full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (cid, full_name, phone, email, encrypt_pii_demo(raw_cccd), mask_cccd_for_ai(raw_cccd), dob, creator, this_month_iso),
            )

        # 6. Vouchers (4 records)
        conn.executemany(
            "INSERT INTO vouchers (id, code, customer_id, value, issued_reason, status, expiry_date) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [
                (1, "TREK500K", 1, 500000, "Voucher đền bù hủy tour 50% cọc", "active", (t + timedelta(days=365)).isoformat()),
                (2, "MATXANH200K", 2, 200000, "Voucher tri ân khách hàng thân thiết", "active", (t + timedelta(days=180)).isoformat()),
                (3, "USED100K", 3, 100000, "Voucher đã sử dụng", "used", (t + timedelta(days=120)).isoformat()),
                (4, "OLD300K", 4, 300000, "Voucher hết hạn", "expired", (t - timedelta(days=60)).isoformat()),
            ],
        )

        # 7. Bookings (35 bookings covering every status and exact business scenarios)
        # KEY SCENARIO 1: user_id=6 (Sale 3, rank s3) has EXACTLY 2,400,000 VND paid_amount this month!
        #   => So asking "tháng này còn thiếu bao nhiêu để lên Sale 4?" gives: thiếu 600.000đ doanh thu + 1 Sale 1!
        # KEY SCENARIO 2: schedule_id=1 (Hàm Lợn this weekend) has 12 combo car pax => 16 - 12 = 4 chỗ xe trống!
        # KEY SCENARIO 3: schedule_id=2 (Tà Xùa this weekend) has 16 combo car pax => 0 chỗ xe trống (hết chỗ)!
        bookings_spec = [
            # --- Hàm Lợn cuối tuần (#1): 12 khách đi xe (Combo) + 2 khách tự túc + 1 cancelled + 1 forfeited ---
            # Sale 3 (user 6) in current month: 850k + 850k + 700k = 2,400,000đ EXACTLY
            (1, "BK-HL-001", 1, 1, 6, 1, 850000, 850000, 425000, 850000, "Combo (Có xe đưa đón)", True, 1, "MINH AN", "paid", this_month_iso),
            (2, "BK-HL-002", 1, 2, 6, 1, 850000, 850000, 425000, 850000, "Combo (Có xe đưa đón)", False, 0, "", "paid", this_month_iso),
            (3, "BK-HL-003", 1, 3, 6, 2, 850000, 1700000, 850000, 700000, "Combo (Có xe đưa đón)", True, 1, "NHOM HAI", "deposited", this_month_iso_2),
            # Sale 1 (user 7, Team A) in current month:
            (4, "BK-HL-004", 1, 4, 7, 4, 850000, 3400000, 1700000, 1700000, "Combo (Có xe đưa đón)", False, 0, "", "deposited", this_month_iso),
            (5, "BK-HL-005", 1, 5, 7, 4, 850000, 3400000, 1700000, 3400000, "Combo (Có xe đưa đón)", True, 2, "TEAM A", "paid", this_month_iso_2),
            # Total Combo car pax for #1 so far: 1 + 1 + 2 + 4 + 4 = 12 => 4 slots left!
            (6, "BK-HL-006", 1, 6, 7, 2, 550000, 1100000, 550000, 550000, "Tự túc di chuyển", False, 0, "", "deposited", this_month_iso),
            (7, "BK-HL-007", 1, 7, 7, 1, 850000, 850000, 425000, 0, "Combo (Có xe đưa đón)", False, 0, "", "cancelled", this_month_iso),
            (8, "BK-HL-008", 1, 8, 8, 1, 850000, 850000, 425000, 425000, "Combo (Có xe đưa đón)", False, 0, "", "forfeited", this_month_iso),
            # --- Tà Xùa cuối tuần (#2): 16 khách đi xe => Hết chỗ xe ---
            (9, "BK-TX-001", 2, 9, 8, 4, 2950000, 11800000, 5900000, 11800000, "Combo (Có xe đưa đón)", True, 4, "TA XUA 1", "paid", this_month_iso),
            (10, "BK-TX-002", 2, 10, 8, 4, 2950000, 11800000, 5900000, 5900000, "Combo (Có xe đưa đón)", False, 0, "", "deposited", this_month_iso),
            (11, "BK-TX-003", 2, 11, 7, 4, 2950000, 11800000, 5900000, 11800000, "Combo (Có xe đưa đón)", False, 0, "", "paid", this_month_iso_2),
            (12, "BK-TX-004", 2, 12, 7, 4, 2950000, 11800000, 5900000, 5900000, "Combo (Có xe đưa đón)", False, 0, "", "deposited", this_month_iso_2),
            # --- Lảo Thẩn đợt tới (#3) ---
            (13, "BK-LT-001", 3, 13, 8, 2, 2850000, 5700000, 2850000, 2850000, "Combo (Có xe đưa đón)", True, 2, "LAO THAN", "deposited", this_month_iso),
            (14, "BK-LT-002", 3, 14, 8, 2, 2850000, 5700000, 2850000, 0, "Combo (Có xe đưa đón)", False, 0, "", "unpaid", this_month_iso_2),
            (15, "BK-LT-003", 3, 15, 7, 1, 2100000, 2100000, 1050000, 1050000, "Tự túc di chuyển", False, 0, "", "deposited", this_month_iso_2),
        ]

        # Add 20 historical bookings in previous month (not counted in current month revenue of Sale 3)
        prev_iso = f"{prev_month_date.year}-{prev_month_date.month:02d}-15T09:00:00"
        for i in range(20):
            bid = 16 + i
            sched = 4 if i < 7 else (5 if i < 14 else 11)
            cust = 16 + (i % 15)
            creator = 6 if i < 5 else (7 if i < 12 else 8)
            unit = 850000 if sched == 4 else (2950000 if sched == 5 else 2850000)
            transport = "Combo (Có xe đưa đón)" if i % 4 != 0 else "Tự túc di chuyển"
            if transport == "Tự túc di chuyển":
                unit = 550000 if sched == 4 else (2200000 if sched == 5 else 2100000)
            status = "completed" if i % 7 != 0 else "cancelled"
            paid = unit if status == "completed" else 0
            bookings_spec.append(
                (bid, f"BK-HIST-{bid:03d}", sched, cust, creator, 1, unit, unit, unit // 2, paid, transport, i % 3 == 0, 1 if i % 3 == 0 else 0, f"DEMO {bid}" if i % 3 == 0 else "", status, prev_iso)
            )

        for (bid, code, sched_id, cust_id, creator_id, pax, unit, total, dep, paid, transport, has_medal, mqty, mengr, status, created_at) in bookings_spec:
            sp = json.dumps(
                {
                    "transport": transport,
                    "has_medal": has_medal,
                    "medal_quantity": mqty,
                    "medal_engraving": mengr,
                    "note": "Khách mẫu kiểm thử",
                },
                ensure_ascii=False,
            )
            proof = "/uploads/bills/demo_bill_01.jpg" if paid > 0 else None
            conn.execute(
                """INSERT INTO bookings (id, booking_code, tour_schedule_id, customer_id, creator_id, pax, unit_price, total_amount, deposit_amount, paid_amount, deposit_proof_url, special_request, status, note, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (bid, code, sched_id, cust_id, creator_id, pax, unit, total, dep, paid, proof, sp, status, "Đơn demo", created_at, created_at),
            )
            if paid > 0 and bid <= 15:
                conn.execute(
                    "INSERT INTO booking_bills (booking_id, file_url, uploaded_by, created_at) VALUES (?, ?, ?, ?)",
                    (bid, f"/uploads/bills/demo_bill_{bid:02d}.jpg", creator_id, created_at),
                )

        # Recompute booked_pax & booked_car_pax accurately for all schedules
        self.recompute_all_schedule_counts(conn)

        # 8. Costs (12 records, including pending approvals)
        costs = [
            (1, "tour_expense", 2200000, sat.isoformat(), 2, None, "Thuê xe 16 chỗ Hàm Lợn cuối tuần", "pending"),
            (1, "tour_expense", 1800000, sat.isoformat(), 2, 1, "Ăn trưa picnic đoàn Hàm Lợn", "approved"),
            (2, "tour_expense", 7200000, sat.isoformat(), 2, None, "Xe giường nằm Tà Xùa khứ hồi", "pending"),
            (2, "tour_expense", 6500000, sat.isoformat(), 2, 1, "Chi phí lán nghỉ & porter Tà Xùa", "approved"),
            (3, "equipment", 950000, sat.isoformat(), 2, None, "Bổ sung gậy trekking & áo mưa bộ", "pending"),
            (4, "tour_expense", 2100000, prev_month_date.isoformat(), 2, 1, "Xe 16 chỗ Hàm Lợn tháng trước", "approved"),
            (4, "tour_expense", 2000000, prev_month_date.isoformat(), 2, 1, "Ăn uống Hàm Lợn tháng trước", "approved"),
            (5, "tour_expense", 7000000, prev_month_date.isoformat(), 2, 1, "Xe Tà Xùa tháng trước", "approved"),
            (None, "marketing", 3500000, t.isoformat(), 3, None, "Chạy quảng cáo cung Tà Xùa mùa mây", "pending"),
            (None, "office", 1200000, t.isoformat(), 2, 1, "Văn phòng phẩm & in thẻ đoàn", "approved"),
            (11, "tour_expense", 6800000, prev_month_date.isoformat(), 2, 1, "Xe Lảo Thẩn tháng trước", "approved"),
            (None, "other", 600000, t.isoformat(), 2, 1, "Phí bảo trì dụng cụ cắm trại", "approved"),
        ]
        conn.executemany(
            "INSERT INTO costs (tour_schedule_id, category, amount, incurred_date, recorded_by, approved_by, note, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            costs,
        )

        # 9. Salary configs (10 ranks)
        policy_path = self.db_path.parent / "structured" / "commission_policy_10_ranks.json"
        if policy_path.exists():
            ranks = json.loads(policy_path.read_text(encoding="utf-8"))
            conn.executemany(
                "INSERT INTO salary_configs (role, base_salary, personal_commission_rate, team_commission_rate, description) VALUES (?, 0, ?, ?, ?)",
                [(r["code"], r["personal_rate"] * 100.0, r["team_rate"] * 100.0, r["commission_text"]) for r in ranks],
            )

        # 10. Initial audit log
        conn.execute(
            "INSERT INTO audit_logs (user_id, action, target_entity, target_id, new_values, ip_address, created_at) VALUES (1, 'SEED_DEMO_DB', 'system', 'init', '{\"status\":\"ok\"}', '127.0.0.1', ?)",
            (now_vn().isoformat(),),
        )

    def recompute_all_schedule_counts(self, conn: sqlite3.Connection) -> None:
        scheds = conn.execute("SELECT id FROM tour_schedules").fetchall()
        for row in scheds:
            self.recompute_schedule_counts(conn, int(row["id"]))

    def recompute_schedule_counts(self, conn: sqlite3.Connection, schedule_id: int) -> None:
        rows = conn.execute(
            "SELECT pax, special_request FROM bookings WHERE tour_schedule_id = ? AND status NOT IN ('cancelled', 'forfeited')",
            (schedule_id,),
        ).fetchall()
        total_pax = 0
        car_pax = 0
        for r in rows:
            p = int(r["pax"] or 1)
            total_pax += p
            try:
                sp = json.loads(r["special_request"] or "{}")
                if sp.get("transport") == "Combo (Có xe đưa đón)":
                    car_pax += p
            except Exception:
                pass
        conn.execute(
            "UPDATE tour_schedules SET booked_pax = ?, booked_car_pax = ? WHERE id = ?",
            (total_pax, car_pax, schedule_id),
        )

    def get_demo_users(self) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                """SELECT u.id, u.full_name, u.email, u.role, u.level, u.rank_code, u.department, tm.team_id
                   FROM users u
                   LEFT JOIN team_members tm ON tm.user_id = u.id
                   ORDER BY u.id"""
            ).fetchall()
            return [dict(r) for r in rows]

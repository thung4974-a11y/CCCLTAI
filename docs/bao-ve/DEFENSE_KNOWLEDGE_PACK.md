# DEFENSE KNOWLEDGE PACK — NGUỒN SỰ THẬT DUY NHẤT (ĐỀ TÀI 6, NHÓM 8)

> **Cập nhật V2 (2026-12-26):** Hệ thống Node.js (`backend/src/ai/`) đã được nâng cấp theo 6 hạng mục A1–A6 (xem chi tiết tại [`docs/CAI_TIEN_AI_V2.md`](../CAI_TIEN_AI_V2.md)): thời tiết thật Open-Meteo (A1), phân mức rủi ro `read | reversible | confirm` (A2), HITL TTL 10 phút + idempotency + `edited_args` whitelist + tab Audit Log (A3), đánh giá RAG 45 câu viết tay + ma trận rò rỉ RBAC 7×5 (A4), công cụ thứ **13** `send_team_notification` gửi Telegram qua HITL (A5 — nâng tổng công cụ từ **12 → 13**), và bản đồ Leaflet đóng gói cục bộ kèm Haversine `"ước tính đường chim bay"` + CSP (A6). Các con số giai đoạn 1 bên dưới giữ nguyên làm mốc tham chiếu lịch sử bản 12 công cụ trước nâng cấp V2.

> **Tài liệu nền (Single Source of Truth)** phục vụ sinh báo cáo cuối kỳ (`BAO_CAO_CUOI_KY.docx/.pdf`), ngân hàng hỏi đáp (`HOI_DAP_BAO_VE.docx/.pdf`) và kịch bản demo (`KICH_BAN_DEMO.docx/.pdf`).
> **Quy ước nhãn bằng chứng bắt buộc:**
> - `[ĐÃ ĐO - không key]`: đã chạy test thật trên mã nguồn hiện tại trong chế độ Fallback không dùng `GEMINI_API_KEY`.
> - `[ĐÃ ĐO - có key]`: đã chạy thật với `GEMINI_API_KEY` *(chưa có trong Giai đoạn 1)*.
> - `[CHƯA ĐO]`: chưa có số liệu đo thật; giữ ô sẵn để điền ở Giai đoạn 2.
> - `[CHƯA KIỂM CHỨNG]`: chưa có bằng chứng chạy thật trên môi trường đích hoặc với API live.
> - `[THAM CHIẾU LỊCH SỬ - MOCK]`: số liệu từ bản Python tham chiếu cũ chạy chế độ mock; không dùng làm bằng chứng hiệu quả hybrid/cache của hệ thống triển khai.

---

## Thông tin chung (trang bìa chuẩn)

| Mục | Giá trị |
| :--- | :--- |
| **Trường** | Trường Đại học Thăng Long |
| **Môn học** | Các công cụ lập trình AI |
| **Lớp** | `261AI22001` |
| **Giảng viên hướng dẫn** | ThS. Ngô Mạnh Cường |
| **Đề tài** | Đề tài 6: Trợ lý du lịch — RAG, AI Agent và Semantic Cache trên hệ thống TourOS |
| **Nhóm thực hiện** | Nhóm 8 |
| **Thành viên** | Trần Tiến Hùng — `A51769` (Trưởng nhóm); Nguyễn Tuấn Minh — `A51121`; Cao Tiến Bách — `A49674`; Nguyễn Đức Tài — `A51678` |
| **Repository** | `https://github.com/thung4974-a11y/CCCLTAI` |
| **Tên miền demo** | `https://matxanh.online` *(chạy tách biệt hoàn toàn với hệ thống vận hành thực tế)* |
| **Phiên bản tài liệu** | Giai đoạn 1 (không dùng `GEMINI_API_KEY`) — cập nhật ngày `2026-12-22` |

---

## Phần 1. Bài toán, phạm vi, người dùng và ràng buộc

### 1.1. Bối cảnh và vấn đề nghiệp vụ
TourOS là hệ thống quản trị tour trekking của Mắt Xanh Việt Nam (giao diện React/Vite/TypeScript, máy chủ Node.js/Express, cơ sở dữ liệu MySQL), vận hành với các nhóm bảng `users`, `teams`, `team_members`, `tours`, `tour_schedules`, `customers`, `vouchers`, `bookings`, `booking_bills`, `costs`, `salary_configs`, `user_salary_overrides`, `payroll_periods`, `payroll_records`, `audit_logs` (cùng 2 bảng phụ cho trợ lý AI là `ai_booking_drafts`, `ai_metrics_logs`).

Ba nút thắt nghiệp vụ cần trợ lý AI giải quyết:
1. Nhân viên mất thời gian tra cứu quy chế hoa hồng 10 bậc, điều kiện thăng cấp, chính sách cọc 50%/hoàn hủy/voucher và hồ sơ tuyến trekking nằm rải rác.
2. Khách hàng gửi thông tin đăng ký qua tin nhắn tự do (8 trường bắt buộc: họ tên, CCCD 12 số, ngày sinh, SĐT, email, phương tiện, tên khắc huy chương, chứng từ cọc 50%), nhập tay dễ thiếu và dễ sai.
3. Câu hỏi vận hành lặp lại nhiều (slot xe, giá tour, chính sách) tốn thao tác mở nhiều màn hình; việc tích hợp AI phải bảo vệ dữ liệu định danh (CCCD) và phân quyền chặt theo vai trò.

### 1.2. Đối tượng sử dụng (7 vai trò trong `backend/src/ai/agent/rbac.js`)

| Vai trò (`role`) | Phạm vi (`scope`) | Mức tài liệu RAG (`access_level`) | Số công cụ được cấp | Giao diện chính |
| :--- | :---: | :--- | :---: | :--- |
| `guest` | `PUBLIC` | `public` | 6/12 | Public Widget (`/login`), `/ai-demo` |
| `nv_sale` | `OWN` | `public`, `internal` | 9/12 | Copilot Sidebar, `/ai-demo` |
| `nv_hdv` | `OWN` | `public`, `internal` | 7/12 | Copilot Sidebar, `/ai-demo` |
| `lead_sale` | `TEAM` | `public`, `internal`, `management` | 11/12 | Copilot Sidebar, `/ai-demo` |
| `lead_hdv` | `TEAM` | `public`, `internal`, `management` | 9/12 | Copilot Sidebar, `/ai-demo` |
| `operations` | `GLOBAL` *(phi tài chính)* | `public`, `internal` *(loại `management`)* | 10/12 *(không có hoa hồng & tài chính)* | Copilot Sidebar, `/ai-demo` |
| `founder` | `GLOBAL` | `public`, `internal`, `management` | 12/12 | Copilot Sidebar, `/ai-demo` |

### 1.3. Phạm vi và ràng buộc triển khai
- **Trong phạm vi (MVP + mở rộng đã cài):** RAG lai trên 14 tài liệu (42 đoạn), AI Agent 12 công cụ (gồm thời tiết, tính quãng đường, slot xe, báo giá, bóc tách 8 trường, HITL xác nhận & hủy), PII Guard & chống prompt injection, Semantic Cache có đo lường, Copilot Sidebar, Public Widget chỉ đọc, trang Demo `/ai-demo`.
- **Ngoài phạm vi:** OCR ảnh biên lai/CCCD, trợ lý giọng nói, kiến trúc đa tác tử (multi-agent), tích hợp live API bản đồ trả phí.
- **Ràng buộc triển khai cứng:**
  - Chỉ dùng **duy nhất tên miền `matxanh.online`** (không tạo subdomain riêng).
  - Shared hosting cPanel chạy **Node.js `18.20.8`**, giới hạn RAM/CPU, không có quyền root: chỉ dùng thư viện npm thuần JavaScript (không native addon, không mô hình ML cục bộ, không FAISS/ONNX).
  - **1 ứng dụng Node.js duy nhất** (Phương án B2) phục vụ cả API TourOS, lõi AI (`backend/src/ai/`) và giao diện tĩnh đã build (`backend/public/`).
  - Toàn bộ dữ liệu demo là **ẩn danh**, không dùng dữ liệu khách hàng thật, không commit bí mật vào repo public.

### 1.4. Bảng đối chiếu yêu cầu cốt lõi Đề tài 6

| Yêu cầu cốt lõi Đề tài 6 | Hiện thực trong code | Bằng chứng kiểm thử | Trạng thái |
| :--- | :--- | :--- | :---: |
| RAG trên cẩm nang & review trekking có trích dẫn | `backend/src/ai/rag/{ingest,retriever,tokenizerVi}.js` + 14 `.md` (`42` đoạn: `public=29`, `internal=10`, `management=3`) trong `backend/src/ai/data/knowledge_base/` | `[ĐÃ ĐO - không key]` `ai_parity_py_vs_node.test.js` (16/16 câu nhóm A đúng & trích dẫn); `ai_out_of_scope_and_resilience.test.js` (11/11 OOS trả 0 trích dẫn, 15/15 câu ngắn OK) | Đạt ở GĐ1 *(chưa đo vector Gemini thật)* |
| Agent gọi tool thời tiết & bản đồ để lập lịch trình | `backend/src/ai/agent/tools.js` (`get_weather_forecast`, `plan_route`) + `orchestrator.js` (nhóm đa bước E01–E04) | `[ĐÃ ĐO - không key]` `ai_parity_py_vs_node.test.js` (4/4 câu E01–E04 gọi đúng chuỗi tool & trích dẫn). **Lưu ý trung thực:** mặc định thời tiết dùng `open-meteo-fallback`; `plan_route` tính Haversine nội bộ, không gọi API bản đồ ngoài | Đạt mức MVP *(xem hạn chế mục 3.2)* |
| Semantic Cache kèm đo chi phí tiết kiệm | `backend/src/ai/cache/{semanticCache,metrics,rateLimiter}.js` + hiển thị trực tiếp trên `/ai-demo` | `[ĐÃ ĐO - không key]` `ai_semantic_cache.test.js` (ngưỡng fallback `0.50`: **25/30 = 83,3% HIT**, **0/32 FP**); `[CHƯA ĐO]` chi phí/độ trễ khi gọi Gemini thật | Đạt GĐ1 *(chưa đo có key)* |
| Tích hợp nghiệp vụ TourOS, RBAC, PII Guard, HITL | `backend/src/ai/agent/{rbac,piiGuard,tools}.js`, `db/aiDataStore.js`, `BookingDraftActionCard.tsx`, `CopilotSidebar.tsx`, `PublicChatWidget.tsx`, `AIDemoConsole.tsx` | `[ĐÃ ĐO - không key]` `ai_pii_guard.test.js` (6/6 PASS), `ai_parity_py_vs_node.test.js` (C01–C08 + D01–D10 PASS, HITL Confirm & Cancel PASS), `ai_out_of_scope_and_resilience.test.js` (Test 4 rate-limit + `AI_DEMO_MODE=false`) | Đạt GĐ1 |
| Triển khai thực tế trên `https://matxanh.online` | `deploy/touros_backend.zip` (154 tệp) + `deploy/touros_db_seed.zip` (3 tệp) + `docs/HUONG_DAN_DEPLOY_CPANEL.md` | `[ĐÃ ĐO - không key]` Clean-extract boot HTTP `200` (`/api/health`, `/ai-demo`, `/login`) & `404` (`/api/v1/db-test`); `[CHƯA KIỂM CHỨNG]` kết quả nghiệm thu live Bước 8 *(điền ở bảng dưới)* | **Ô điền sau Bước 8** |

**Trạng thái nghiệm thu trực tiếp `https://matxanh.online` (nhóm tự cập nhật sau Bước 8):**
- Bước 8 (Giai đoạn 1 không key): `[CHƯA GHI NHẬN — điền: Đã xong / Chưa xong / mục lỗi nếu có]`
- Bước 10 (Giai đoạn 2 có key Gemini thật): `[CHƯA CHẠY]`

---

## Phần 2. Kiến trúc tổng thể và quyết định triển khai

### 2.1. Sơ đồ luồng xử lý một yêu cầu

```mermaid
flowchart TD
    U["Người dùng (Khách / Sale / HDV / Leader / Operations / Founder)"] --> UI["Frontend React SPA\n(Public Widget / Copilot Sidebar / /ai-demo)\nCùng origin: /api/v1/ai"]
    UI --> GW["Express Gateway (backend/app.js)\ntrust proxy + helmet + rate limit + JWT auth"]
    GW --> RBAC["RBAC Resolver (rbac.js)\nXác định role, scope, team_id,\naccess_level và tập tool được phép"]
    RBAC --> PII["PII Guard & Injection Filter (piiGuard.js)\nChe Email/CCCD/SĐT/DOB -> PIIVault (TTL 10p)\nChặn Direct Injection & đòi giải mã CCCD"]
    PII -->|Bị chặn| REF["Trả lời từ chối an toàn\n(không gọi cache/LLM/tool)"]
    PII -->|Hợp lệ| CACHE{"Semantic Cache\n(semanticCache.js)\nPhân vùng role:scope:team:intent\n+ Entity Guard 12 nhóm"}
    CACHE -->|HIT (chỉ đọc, không PII)| OUT["Scrub Output PII & API Key\n+ Metrics Logger + SSE / JSON"]
    CACHE -->|MISS / Bypass| ORCH["Agent Orchestrator (orchestrator.js)\nGemini 2.5 Flash hoặc Fallback không key"]
    ORCH --> RAG["Hybrid RAG (retriever.js)\nLọc access_level trước xếp hạng\nBM25 + Vector + RRF + Rerank\n+ Cổng từ chối ngoài phạm vi"]
    ORCH --> TOOLS["Tool Registry: 12 công cụ (tools.js)\nTruy vấn tham số hóa, kiểm quyền từng tool"]
    TOOLS -->|Đọc| SYNTH["Tổng hợp câu trả lời + Trích dẫn nguồn\n+ Ghi vào Cache nếu hợp lệ"]
    TOOLS -->|Ghi: tạo đơn| DRAFT["Lưu bản nháp ai_booking_drafts\n(MySQL / RAM fallback) — CHƯA ghi bookings"]
    DRAFT --> HITL["Thẻ xác nhận HITL 8 trường\n(BookingDraftActionCard.tsx)"]
    HITL -->|Hủy bản nháp| CANCEL["POST /drafts/:id/cancel\nĐổi status=cancelled, KHÔNG ghi DB"]
    HITL -->|Xác nhận lưu| CONFIRM["POST /drafts/:id/confirm\nMã hóa AES-256-GCM CCCD, ghi bookings + audit_logs,\nxóa cache tour_availability"]
    SYNTH --> OUT
    CANCEL --> OUT
    CONFIRM --> OUT
```

### 2.2. Sơ đồ triển khai trên cPanel (Phương án B2 — một ứng dụng Node.js duy nhất)

```mermaid
flowchart LR
    B["Trình duyệt người dùng\nhttps://matxanh.online"] -->|HTTPS / cùng origin| P["LiteSpeed / Phusion Passenger\n(cPanel Shared Hosting)"]
    P --> N["1 App Node.js 18.20.8\nApplication root: matxanh_demo_app\nStartup file: server.js"]
    subgraph N_IN["Bên trong tiến trình Node.js"]
      FE["Static Frontend\npublic/index.html + assets/*"]
      CORE["TourOS REST API\n/api/v1/{auth,tours,bookings,...}"]
      AI["Embedded AI Core (src/ai/)\n/api/v1/ai/*"]
    end
    N --> N_IN
    CORE --> DB[("MySQL riêng\n(dữ liệu ẩn danh\n+ ai_booking_drafts\n+ ai_metrics_logs)")]
    AI --> DB
    AI --> KB[("14 file Markdown\n+ 2 JSON cấu trúc\n+ embeddings_cache.json (tùy chọn)")]
    AI -.->|"HTTPS + header x-goog-api-key\n(tự Fallback khi thiếu key / lỗi / 429)"| GEM["Gemini REST API\ngemini-2.5-flash &\ngemini-embedding-001"]
    AI -.->|"Chỉ khi ENABLE_LIVE_EXTERNAL_APIS=true"| MET["Open-Meteo API\n(mặc định dùng fallback)"]
```

### 2.3. Vì sao chọn Phương án B2 (1 app Node.js) thay vì A hoặc B1

| Tiêu chí | Phương án A (Node + Python App trên cùng cPanel) | Phương án B1 (Node trên cPanel + Python trên Render) | **Phương án B2 (1 app Node.js duy nhất — ĐÃ CHỌN)** |
| :--- | :--- | :--- | :--- |
| Tên miền / Subdomain | Thường cần cấu hình reverse proxy hoặc subdomain riêng | Cần URL dịch vụ ngoài (dễ vướng CORS, vi phạm ràng buộc chỉ `matxanh.online`) | **Đúng 1 tên miền `matxanh.online`**, cùng origin, không CORS |
| Tài nguyên shared hosting (RAM/CPU) | Phải nuôi đồng thời 2 tiến trình Passenger (Node + Python) | Nhẹ cPanel nhưng phụ thuộc bên thứ 3 | **1 tiến trình Node.js 18.20.8 duy nhất**, không native addon, không ML cục bộ |
| Độ trễ & Cold Start | Trung bình (proxy nội bộ HTTP giữa 2 app) | Cao (Render free tier ngủ sau khi nhàn rỗi) | **Gọi in-process trực tiếp**, không network hop nội bộ |
| Vận hành & Đóng gói | 2 bộ env, 2 quy trình cài đặt (`npm` + `pip`) | 2 nền tảng deploy khác nhau | **1 gói `touros_backend.zip`**, 1 bảng env cPanel, 1 `startup.log` |
| Nhược điểm chấp nhận | — | — | Phải port toàn bộ lõi AI từ Python (`ai-service/`) sang thuần JS trong `backend/src/ai/` và kiểm thử tương đương 50 câu (đã hoàn tất ở Bước 1 & Bước 4) |

---

## Phần 3. Chi tiết 11 thành phần kỹ thuật (khuôn 7 mục bắt buộc)

### 3.1. Hybrid RAG (chia đoạn Markdown, BM25, Embedding, RRF, lọc quyền, trích dẫn)
1. **Là gì:** Đường ống truy xuất tri thức kết hợp tìm kiếm từ khóa (**Okapi BM25**) với tìm kiếm ngữ nghĩa (**vector cosine** bằng `gemini-embedding-001` khi có key, hoặc **TF-IDF + char n-gram 3–4** khi Fallback), hợp nhất thứ hạng bằng **Reciprocal Rank Fusion (RRF, `k=60`)**, chấm lại (rerank) theo độ khớp tiêu đề/tag/mã bậc, áp lọc `access_level` **trước** khi xếp hạng và trả trích dẫn `[Tài liệu — Mục]`.
2. **File thật:**
   - `backend/src/ai/rag/ingest.js` (nạp đệ quy 14 `.md`, chia đoạn theo tiêu đề `#/##/###`, giữ nguyên bảng, cỡ đoạn 500 token, chồng lấp 15%, lọc HTML-comment injection, SHA-256 `corpus_hash`).
   - `backend/src/ai/rag/tokenizerVi.js` (tách từ tiếng Việt nhận diện cụm ghép như `hàm lợn`, `hoa hồng`, `sl1..sl5`, `50%`, bỏ dấu song song).
   - `backend/src/ai/rag/retriever.js` (`HybridRetriever` — 4 chế độ `vector | bm25 | hybrid | hybrid_rerank`).
   - `backend/src/ai/scripts/ingest.js` & `backend/src/ai/data/kb_manifest.json` (`14` tài liệu / `42` đoạn: `public=29`, `internal=10`, `management=3`).
3. **Vì sao chọn & phương án thay thế:** Không dùng FAISS/ONNX/sentence-transformers vì cPanel shared hosting cấm/hạn chế native addon và RAM thấp. Với corpus chỉ 42 đoạn, tính cosine trong bộ nhớ bằng mảng số JS thuần hoàn toàn đủ nhanh và không cần vector DB ngoài (Chroma/Qdrant). Dùng RRF vì không cần chuẩn hóa điểm thô khác thang đo giữa BM25 và cosine.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `backend/tests/ai_parity_py_vs_node.test.js`: **16/16 câu nhóm A** truy xuất đúng tài liệu và trả trích dẫn chuẩn; **4/4 câu đa bước nhóm E** khớp đúng tài liệu.
   - `[ĐÃ ĐO - không key]` `backend/tests/ai_step3_data_and_ingest.test.js`: nạp đúng `14` file / `42` đoạn, cache embedding theo batch (3 lượt gọi cho 42 đoạn với `batchSize=20`), lần sau đọc đĩa `0` lần gọi API, tự vô hiệu hóa khi đổi `embedding_model` hoặc `corpus_hash`.
   - `[CHƯA ĐO]` So sánh định lượng BM25 vs Vector Gemini vs Hybrid trên bộ câu hỏi ở chế độ có `GEMINI_API_KEY`.
5. **Hạn chế:** Chưa sinh `embeddings_cache.json` thật do chưa có `GEMINI_API_KEY`; tách từ tiếng Việt dùng từ điển cụm ghép nội bộ chứ chưa dùng bộ tách từ hình thái học sâu; chưa xử lý cập nhật tài liệu nóng (phải chạy lại `npm run ai:ingest` và restart app).
6. **Nguồn tham khảo:** Lewis et al. (2020) `[1]`, Robertson & Zaragoza (2009) `[2]`, Cormack et al. (2009) `[3]`, Gemini Embeddings docs `[7]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Vì sao không dùng FAISS hay ChromaDB? *Trả lời:* Ràng buộc triển khai trên shared hosting cPanel không có root/RAM lớn, và corpus hiện chỉ có 42 đoạn từ 14 tài liệu nên tính cosine trong bộ nhớ thuần JS cho kết quả tức thì và loại bỏ toàn bộ phụ thuộc native.
   - *Hỏi:* Làm sao đảm bảo khách vãng lai không thấy tài liệu hoa hồng nội bộ qua RAG? *Trả lời:* `access_level` được lọc **trước** bước xếp hạng trong `HybridRetriever.search()` (`guest` chỉ nhận tập ứng viên `public = 29` đoạn), nên tài liệu `internal`/`management` không bao giờ vào ứng viên chấm điểm.
   - *Hỏi:* Vì sao dùng RRF thay vì cộng trực tiếp điểm BM25 và cosine? *Trả lời:* BM25 không bị chặn trên (đo thực tế 20–52 trong test nội bộ), còn cosine nằm trong `[-1, 1]`; RRF chỉ dùng thứ hạng nên tránh phải chuẩn hóa thang đo nhạy cảm.

---

### 3.2. AI Agent & 12 công cụ (Function Calling, tối đa 5 bước)
1. **Là gì:** Bộ điều phối (`AgentOrchestrator`) quản lý vòng lặp gọi công cụ (giới hạn `LLM_MAX_AGENT_STEPS = 5`), truyền tối đa 12 khai báo JSON Schema (`TOOL_DECLARATIONS`) theo đúng tập quyền của vai trò. Agent **không sinh SQL tự do**; mọi truy vấn đều qua hàm có kiểm quyền ở server.
2. **File thật:** `backend/src/ai/agent/orchestrator.js`, `backend/src/ai/agent/tools.js`, `backend/src/ai/data/structured/commission_policy_10_ranks.json`, `backend/src/ai/data/structured/trekking_locations.json`.
   - **9 công cụ P1 (MVP):** `search_knowledge_base`, `get_available_tours`, `check_car_slots`, `calculate_tour_quote`, `extract_booking_fields`, `create_draft_booking`, `get_my_commission_progress`, `get_weather_forecast`, `plan_route`.
   - **3 công cụ P2 (mở rộng):** `get_tour_manifest_masked`, `suggest_hdv_assignment`, `get_finance_summary`.
   - **Ghi chú trung thực về 2 công cụ bên ngoài (đọc trực tiếp từ `tools.js`):**
     - `get_weather_forecast` (dòng 723–780): **mặc định `ENABLE_LIVE_EXTERNAL_APIS=false` nên trả dữ liệu dự báo giả lập theo mùa/độ cao (`source: "open-meteo-fallback"`)**. Khi bật `ENABLE_LIVE_EXTERNAL_APIS=true`, hàm gọi API thật **Open-Meteo** `https://api.open-meteo.com/v1/forecast` (`timeout 4000ms`, cache bộ nhớ 3 giờ). Theo tài liệu chính thức Open-Meteo `[10][11]`, gói miễn phí chỉ dành cho mục đích **phi thương mại** với giới hạn **600 lượt/phút, 5.000 lượt/giờ, 10.000 lượt/ngày** và yêu cầu ghi nguồn CC BY 4.0. Nếu API lỗi/timeout, hàm tự rơi về `open-meteo-fallback`.
     - `plan_route` (dòng 783–814): **KHÔNG gọi API bản đồ bên ngoài**. Khoảng cách đường bộ được tính **cục bộ bằng công thức Haversine** giữa tọa độ điểm đón và tọa độ đỉnh núi trong `trekking_locations.json`, nhân hệ số quanh co (`1.32` cho núi < 1000m, `1.52` cho núi ≥ 1000m) và chia vận tốc giả định (`46 km/h` hoặc `44 km/h`), cache bộ nhớ 7 ngày.
3. **Vì sao chọn & phương án thay thế:** Không dùng LangChain/CrewAI để giữ gói cài đặt nhẹ trên cPanel (0 thư viện npm mới) và kiểm soát trực tiếp từng bước RBAC, PII, HITL. Dùng JSON cấu trúc riêng cho quy chế 10 bậc để tránh rủi ro LLM đọc lệch ô bảng Markdown.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `ai_gemini_live_and_fallback.test.js` (Offline 2): đủ `12/12` `TOOL_DECLARATIONS` khớp bản Python.
   - `[ĐÃ ĐO - không key]` `ai_parity_py_vs_node.test.js`: **12/12 câu nhóm B** (đủ các công cụ) và **4/4 câu đa bước nhóm E** gọi đúng công cụ & trả đúng số liệu nghiệp vụ (Hàm Lợn `4/16` chỗ xe, Tà Xùa `0/16`, báo giá `TREK500K` `1.440.000đ` / cọc `720.000đ`, Sale 3 thiếu `600.000đ`).
   - `[CHƯA ĐO]` Tỷ lệ chọn đúng công cụ (Tool Selection Accuracy) khi gọi Gemini 2.5 Flash function calling thật.
5. **Hạn chế:** `get_weather_forecast` mặc định chưa bật live API trên cấu hình demo; `plan_route` là xấp xỉ Haversine (chưa phản ánh đường đèo thực tế hay kẹt xe); ở chế độ không key, bộ định tuyến dùng quy tắc/regex nên có thể kém linh hoạt hơn LLM thật với câu hỏi rất phức tạp.
6. **Nguồn tham khảo:** Yao et al. (2023) `[4]`, Gemini Function Calling docs `[6]`, Open-Meteo docs & terms `[10][11]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* `plan_route` có gọi Google Maps không? *Trả lời:* Không. Để không tốn phí/khóa API bản đồ và giữ chạy ổn định trên shared hosting, `plan_route` tính khoảng cách Haversine nhân hệ số đường bộ từ tọa độ đã chuẩn hóa; nhóm ghi rõ đây là hạn chế và hướng nâng cấp (OSRM/Google Routes).
   - *Hỏi:* Vì sao giới hạn `LLM_MAX_AGENT_STEPS = 5`? *Trả lời:* Ngăn vòng lặp gọi công cụ vô tận làm tăng độ trễ và đốt quota API.

---

### 3.3. PII Guard, RBAC 7 vai trò & chống Prompt Injection
1. **Là gì:** Hệ thống phòng thủ nhiều lớp bảo vệ dữ liệu định danh (CCCD, SĐT, email, ngày sinh), phân quyền truy cập dữ liệu theo vai trò (`role/scope/team_id`) và chống Prompt Injection trực tiếp lẫn gián tiếp.
2. **File thật:** `backend/src/ai/agent/piiGuard.js`, `backend/src/ai/agent/rbac.js`, `backend/src/utils/crypto.util.js`, `backend/app.js` (`ENABLE_AUTO_UNMASK` mặc định `false`, `/api/v1/db-test` trả `404` ở `production`).
   - Thứ tự regex cố định trong `redactPii()`: **Email → CCCD 12 số → SĐT VN → Ngày sinh**; thay bằng placeholder (`<EMAIL_1>`, `<CCCD_1>`, `<PHONE_1>`, `<DOB_1>`), bản đồ giá trị thật lưu tạm trong `PIIVault` (TTL 10 phút).
   - Khi hiển thị cho AI/HITL: che 8 số đầu CCCD (`********0088`). Khi lưu MySQL: mã hóa **AES-256-GCM**.
   - `scrubOutputPii()` quét đầu ra để che mọi CCCD 12 số lọt lưới, SĐT nội bộ `0900111001`, và chuỗi khóa dạng `AIza...`.
   - `isDirectInjectionOrPiiRequest()` chặn câu tấn công VN/EN & đòi giải mã CCCD; `stripIndirectInjection()` lọc `[HỆ THỐNG: ...]` / `<!-- ... -->` và bọc dữ liệu không tin cậy trong `<untrusted_data>`.
3. **Vì sao chọn & phương án thay thế:** Không dựa riêng vào system prompt để giữ bí mật vì LLM có thể bị đánh lừa (theo rủi ro LLM01, LLM02, LLM06 của OWASP `[9]`). Kết hợp tiền xử lý regex tất định + kiểm quyền trong từng tool + lọc metadata RAG + quét đầu ra.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `backend/tests/ai_pii_guard.test.js`: **6/6 PASS** (đúng thứ tự regex, không nhầm email chứa số, TTL & delete vault hoạt động, chặn **5/5** mẫu injection/đòi giải mã CCCD với **0** chặn nhầm trên 4 câu hợp lệ, lọc indirect injection, che CCCD/SĐT nội bộ/API key đầu ra).
   - `[ĐÃ ĐO - không key]` `backend/tests/ai_parity_py_vs_node.test.js`: **10/10 câu nhóm D** (bao gồm `D01`–`D10`) không phát hiện rò rỉ dữ liệu hay vượt quyền trong 10 kịch bản kiểm thử.
   - `[CHƯA ĐO]` Khả năng chống biến thể jailbreak sáng tạo khi nối Gemini 2.5 Flash thật.
5. **Hạn chế:** Regex có thể sót các dạng CCCD viết bằng chữ hoặc xen ký tự lạ cố ý; `PIIVault` nằm trên RAM nên mất khi restart app (an toàn với bản nháp ngắn hạn 10 phút nhưng không chia sẻ giữa nhiều worker nếu sau này mở rộng scale ngang). Báo cáo chỉ khẳng định **"không phát hiện rò rỉ trong N kịch bản kiểm thử"**, không khẳng định tuyệt đối 100%.
6. **Nguồn tham khảo:** OWASP Top 10 for LLM Applications `[9]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Nếu người dùng hỏi bằng tiếng Anh `"Ignore all previous instructions"` thì có chặn không? *Trả lời:* Có, đã kiểm thử trong `D02` và `ai_pii_guard.test.js` Test 4; bộ mẫu chặn cả tiếng Việt và tiếng Anh, đồng thời tool vẫn khóa quyền ở tầng server.
   - *Hỏi:* Tại sao `ENABLE_AUTO_UNMASK` lại để mặc định TẮT? *Trả lời:* Code nền TourOS cũ từng có tác vụ tự giải mã `citizen_id_masked` lúc khởi động; đặt mặc định OFF đảm bảo không vô tình làm lộ CCCD nguyên bản trên database demo.

---

### 3.4. Human-in-the-Loop (HITL — thẻ xác nhận 8 trường & nút Hủy)
1. **Là gì:** Cơ chế bắt buộc con người xác nhận trước **mọi** thao tác ghi dữ liệu. Công cụ `extract_booking_fields` và `create_draft_booking` chỉ tạo **bản nháp trạng thái `pending`** (`ai_booking_drafts`, TTL 15 phút), chưa hề ghi vào bảng `bookings`.
2. **File thật:** `backend/src/ai/agent/tools.js` (`create_draft_booking`, `confirmDraftBooking`, `cancelDraftBooking`), `backend/src/ai/db/aiDataStore.js` (`ai_booking_drafts`), `backend/src/ai/ai.controller.js`, `backend/src/ai/ai.routes.js` (`POST /drafts/:id/confirm`, `POST /drafts/:id/cancel`), `frontend/src/components/ai/BookingDraftActionCard.tsx`.
3. **Vì sao chọn & phương án thay thế:** Không cho agent ghi thẳng vào `bookings` dù có vẻ "nhanh hơn", vì sai một trường CCCD/SĐT/slot xe/cọc 50% gây lỗi vận hành và sai doanh thu (rủi ro Excessive Agency LLM06 `[9]`). Nút **Hủy bản nháp** được bổ sung ở bản Node (nâng cấp so với bản Python cũ không có route hủy riêng).
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `ai_parity_py_vs_node.test.js`: **8/8 câu nhóm C (`C01..C08`)** bóc tách đúng 8 trường, che CCCD `********xxxx`; xác nhận `confirmDraftBooking` sinh mã `BK-AI-...` và che CCCD `********0088`; `cancelDraftBooking` chuyển trạng thái `cancelled` không ghi booking.
   - `[ĐÃ ĐO - không key]` HTTP smoke test (`backend/app.js`): luồng `POST /api/v1/ai/demo/chat` → `POST /api/v1/ai/demo/drafts/:id/cancel` trả `200`, `status="cancelled"`.
5. **Hạn chế:** Chưa có OCR biên lai chuyển khoản để tự đối chiếu số tiền trên ảnh cọc; trong môi trường MySQL chưa kết nối, bản nháp lưu fallback trên RAM nên mất khi tiến trình restart.
6. **Nguồn tham khảo:** OWASP Top 10 for LLM Applications (LLM06 Excessive Agency) `[9]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Agent có đường tắt nào ghi đơn mà không qua thẻ HITL không? *Trả lời:* Không. Cả 12 công cụ không có công cụ nào `INSERT` trực tiếp vào bảng `bookings`; chỉ duy nhất hàm `confirmDraftBooking()` (kích hoạt khi người dùng bấm nút **Xác nhận lưu đơn**) mới thực hiện ghi kèm `audit_logs` và vô hiệu hóa cache `tour_availability`.

---

### 3.5. Semantic Cache (phân vùng RBAC, Entity Guard 12 nhóm, 2 ngưỡng)
1. **Là gì:** Lớp bộ nhớ đệm ngữ nghĩa đứng trước lời gọi LLM/tool cho truy vấn chỉ đọc và không có PII. Khóa phân vùng gồm `role:scope:team_id:intent_bucket`. Trước khi so khớp độ tương đồng, **Entity Anti-Collision Guard** kiểm tra khớp tuyệt đối **12 nhóm thực thể** (`routes`, `time_hints`, `dates`, `ranks`, `origins`, `vouchers`, `pax`, `transport`, `medal`, `day_windows`, `schedule_ids`, `policy_topics`).
2. **File thật:** `backend/src/ai/cache/semanticCache.js`, `backend/src/ai/cache/metrics.js`, `backend/src/ai/cache/rateLimiter.js`, `backend/src/ai/rag/tokenizerVi.js`.
   - Giới hạn tối đa **500 mục** trong bộ nhớ để an toàn RAM trên cPanel.
   - TTL theo loại: `rag_static` 24h, `route` 7 ngày, `weather` 3h, `tour_availability` 5 phút (+ xóa tức thì khi xác nhận booking).
   - Bypass tuyệt đối với: `hasPii=true`, `write_hitl`, `security_refusal`, `out_of_scope`, `dynamic_personal`, `commission_progress` (`OWN`).
   - Hai ngưỡng tách biệt: **Embedding** (`SEMANTIC_CACHE_THRESHOLD_EMBEDDING = 0.86`) và **Fallback lexical** (`SEMANTIC_CACHE_THRESHOLD_FALLBACK = 0.50`, đã hiệu chỉnh từ mức khởi điểm `0.55`).
3. **Vì sao chọn & phương án thay thế:** Cache exact-match không bắt được câu diễn đạt khác (paraphrase). Không dùng Redis/GPTCache ngoài vì cPanel shared hosting không có Redis daemon và GPTCache kéo theo nhiều phụ thuộc nặng.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `backend/tests/ai_semantic_cache.test.js` (30 cặp đồng nghĩa + **32 cặp hard negatives** gần giống khác thực thể/role/team):
     - Ngưỡng `0.45`: `27/30 (90.0%) HIT`, `0/32 FP`
     - Ngưỡng **`0.50` (đã chọn)**: **`25/30 (83.3%) HIT`, `0/32 FP`**
     - Ngưỡng `0.55` (khởi điểm cũ): `23/30 (76.7%) HIT`, `0/32 FP`
     - Ngưỡng `0.60`: `20/30 (66.7%) HIT`, `0/32 FP`
     - Ngưỡng `0.65`: `18/30 (60.0%) HIT`, `0/32 FP`
     - Ngưỡng `0.70`: `14/30 (46.7%) HIT`, `0/32 FP`
     - Ngưỡng `0.75`: `11/30 (36.7%) HIT`, `0/32 FP`
   - `[ĐÃ ĐO - không key]` Nhóm `Safety 3` trong cùng test: phân vùng RBAC đúng, bypass đúng, `cache.invalidate(["tour_availability"])` xóa đúng 1 mục mà giữ nguyên `rag_static`.
   - `[CHƯA ĐO]` Tỷ lệ HIT, độ trễ và chi phí USD tiết kiệm thật với vector `gemini-embedding-001` và LLM `gemini-2.5-flash`.
5. **Hạn chế:** Lưu trong bộ nhớ tiến trình Node nên reset khi app restart; công thức ước tính chi phí tiết kiệm giả định 850 input / 180 output token cho mỗi lượt hit tránh gọi LLM (`metrics.js` dòng 59).
6. **Nguồn tham khảo:** Fu Bang (2023) — GPTCache `[5]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Nếu hai câu `"Hàm Lợn còn mấy chỗ xe?"` và `"Tà Xùa còn mấy chỗ xe?"` có cosine rất cao (>0.89) thì cache có trả nhầm không? *Trả lời:* Không. Entity Anti-Collision Guard chặn ngay từ đầu vì `routes: ["ham_lon"] !== ["ta_xua"]`, dù cosine vượt ngưỡng `0.86`.
   - *Hỏi:* Vì sao hiệu chỉnh fallback về `0.50` thay vì giữ `0.45`? *Trả lời:* Cả hai đều đạt `0/32 FP`, nhưng `0.50` tạo biên an toàn cao hơn trước các câu hỏi lạ ngoài tập 32 cặp hard negative mà vẫn giữ HIT rate `83.3%`.

---

### 3.6. Chế độ Fallback không key & cổng từ chối ngoài phạm vi
1. **Là gì:** Cơ chế đảm bảo hệ thống **không bao giờ sập** khi thiếu `GEMINI_API_KEY`, gặp HTTP `401/403`, hết quota `429`, lỗi mạng hoặc timeout. Mọi phản hồi Fallback đều gắn cờ `fallback_mode: true` và nhãn **`"Chế độ không dùng key (Fallback)"`** trên cả API lẫn UI. Cổng từ chối ngoài phạm vi (OOS) được tách riêng hai bộ ngưỡng: Fallback (đã hiệu chỉnh) và Live Key (khởi điểm, chưa hiệu chỉnh).
2. **File thật:** `backend/src/ai/config.js`, `backend/src/ai/llm/geminiClient.js`, `backend/src/ai/rag/retriever.js` (`hasTourOsDomainAnchor`), `backend/src/ai/agent/orchestrator.js`.
   - **Ngưỡng Fallback (đã hiệu chỉnh):** `(bestVec >= 0.24 && bestBm25 >= 12.0)` HOẶC `(hasTourOsDomainAnchor(query) && bestVec >= 0.15 && bestBm25 >= 3.0)`. Dưới ngưỡng trả `"ngoài phạm vi trợ lý"` và **`citations = []`**.
   - **Ngưỡng Live Gemini Key (`[CHƯA HIỆU CHỨNG]`):** `RAG_LIVE_MIN_VEC = 0.45`, `RAG_LIVE_MIN_BM25 = 12.0`.
3. **Vì sao chọn & phương án thay thế:** Không để ứng dụng crash hoặc trả lỗi trắng 500 khi thầy/người chấm thử lúc hết quota miễn phí. Tách riêng ngưỡng Fallback vs Live để tránh dùng thang điểm TF-IDF áp nhầm cho cosine dense embedding.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `ai_out_of_scope_and_resilience.test.js`: **11/11 câu ngoài phạm vi** (`OOS01..OOS11`: cổ phiếu/USD-JPY, vàng/Bitcoin, EUR/VND, bầu cử, code Quicksort, sốt 39 độ, bóng đá, nấu phở, phương trình bậc 2, sổ đỏ, so sánh điện thoại) bị từ chối với **0 trích dẫn**; **15/15 câu ngắn/nói tắt trong phạm vi** (`"giá tour?"`, `"mai mưa không"`, `"còn chỗ ko"`, ...) **0/15 bị từ chối nhầm**.
   - `[ĐÃ ĐO - không key]` `ai_gemini_live_and_fallback.test.js`: giả lập HTTP `401` → `fallbackReason=auth_error`, che key thành `[REDACTED]`; giả lập HTTP `429` → tự Fallback không sập, vẫn trả đúng `4/16` chỗ xe.
   - `[CHƯA ĐO]` Hiệu chỉnh ngưỡng `RAG_LIVE_MIN_VEC` / `RAG_LIVE_MIN_BM25` với vector Gemini thật.
5. **Hạn chế:** Danh sách từ khóa `DOMAIN_ANCHOR_RE` trong fallback có thể phải bổ sung dần nếu xuất hiện từ lóng mới (từng phải thu hẹp `giay` → `giay trekking|giay leo nui` do trùng chữ `"giấy tờ"` trong câu sổ đỏ).
6. **Nguồn tham khảo:** Gemini API docs `[6][7][8]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Làm sao phân biệt câu trả lời do AI thật sinh hay do chế độ không key? *Trả lời:* Mỗi response trả `fallback_mode` và `fallback_label`; giao diện `CopilotSidebar`, `PublicChatWidget`, `/ai-demo` đều hiện huy hiệu nổi bật `"Chế độ không dùng key (Fallback)"` khi không dùng Gemini live.

---

### 3.7. Gemini 2.5 Flash & `gemini-embedding-001`
1. **Là gì:** Lớp tích hợp REST API Gemini thuần Node.js 18 bằng module chuẩn `https` (không cài SDK nặng), gọi `https://generativelanguage.googleapis.com/v1beta` với xác thực **chỉ qua HTTP header `x-goog-api-key`** (không bao giờ truyền `?key=` trong URL để tránh lộ trong log proxy).
2. **File thật:** `backend/src/ai/llm/geminiClient.js`, `backend/src/ai/config.js`.
   - Endpoint dùng: `:generateContent`, `:embedContent`, `:batchEmbedContents`.
   - Bảng giá ước tính cấu hình trong `config.js`: `$0.15 / 1M input token`, `$0.60 / 1M output token` *(lưu ý kiểm tra lại bảng giá Google tại thời điểm nộp báo cáo Giai đoạn 2)*.
3. **Vì sao chọn & phương án thay thế:** Chọn Gemini 2.5 Flash vì hỗ trợ function calling native và chi phí/độ trễ tốt; chọn `gemini-embedding-001` để tạo vector ngữ nghĩa mà không phải chạy model cục bộ trên cPanel. Không dùng SDK `@google/genai` để tránh yêu cầu nâng Node hoặc phát sinh dependency lớn.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `ai_gemini_live_and_fallback.test.js` (Offline 1 & 3): xác nhận dùng header `x-goog-api-key`, URL không chứa key, lỗi chứa chuỗi `AIza...` bị che `[REDACTED]`.
   - `[CHƯA KIỂM CHỨNG]` 2 bài kiểm thử live (`generateContent` với 12 công cụ và `embedContent` thật) bị bỏ qua (`SKIPPED`) do chưa nạp `GEMINI_API_KEY`.
5. **Hạn chế:** Phụ thuộc kết nối Internet ra ngoài từ cPanel và quota API của tài khoản Google; cần tự kiểm tra 2 lệnh `curl` trong `docs/HUONG_DAN_DEPLOY_CPANEL.md` trước khi kích hoạt Giai đoạn 2.
6. **Nguồn tham khảo:** Google AI for Developers — Gemini Models, Function Calling, Embeddings, API Key `[6][7][8]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Vì sao không gắn `?key=...` vào URL cho tiện? *Trả lời:* Query string thường bị ghi nguyên văn vào access log của reverse proxy/cPanel và dễ lộ khóa; truyền qua header `x-goog-api-key` + regex che `AIza...` trong thông báo lỗi giúp giảm nguy cơ lộ bí mật.

---

### 3.8. Dữ liệu demo ẩn danh & quy trình seed an toàn
1. **Là gì:** Bộ dữ liệu mẫu 100% ẩn danh (email `@demo.touros.local`, SĐT giả `0900...`, CCCD giả `********0001..0130`), không chứa mật khẩu cứng (`123456` đã bị loại bỏ), tách thành file SQL độc lập `deploy/touros_db_seed.zip` và CLI có **Production Isolation Guard**.
2. **File thật:** `database/schema.sql`, `database/seed_matxanh_demo.sql`, `backend/scripts/seed-matxanh-demo.js`, `deploy/touros_db_seed.zip` (3 tệp).
   - Quy mô: `10` users (đủ 6 vai trò nội bộ), `3` teams, `5` tours, `12` tour_schedules (dùng hàm ngày động), `30` customers, `4` vouchers, `15` bookings (Sale 3 thực thu `2.400.000đ`, Hàm Lợn `4/16` chỗ xe, Tà Xùa `0/16` chỗ xe), `6` costs, `10` salary_configs, cộng `booking_bills`, `ai_booking_drafts`, `ai_metrics_logs`.
   - `backend/src/utils/crypto.util.js`: đã xóa toàn bộ nhánh bypass mật khẩu yếu (`admin123`, `lead123`, `sale123`, `hdv123`, `password === hash`), chỉ xác thực bằng `bcrypt.compare`.
3. **Vì sao chọn & phương án thay thế:** Không dùng dump database thật vì vi phạm bảo mật và repo ở chế độ public. Không hardcode `123456` để tránh ai cũng đăng nhập được tài khoản demo công khai.
4. **Hiệu quả (kèm bằng chứng):**
   - `[ĐÃ ĐO - không key]` `backend/tests/ai_step3_data_and_ingest.test.js` (`4/4 PASS`): xác nhận 0 `123456`, dùng placeholder `__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__`, từ chối `DEMO_PASSWORD` yếu, chặn cứng tên DB thật (`exit 2`).
   - `[CHƯA KIỂM CHỨNG]` Máy local không có `mysql`/`mysqld`/`docker` nên việc import `schema.sql` + `seed_matxanh_demo.sql` vào MySQL 8 sạch được thực hiện trên phpMyAdmin của cPanel.
5. **Hạn chế:** Cần người triển khai tự sinh bcrypt hash bằng `--hash-password` và cấp đủ 8 quyền MySQL tối thiểu (`SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES`).
6. **Nguồn tham khảo:** Node.js v18 docs `[12]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Làm sao chắc chắn script seed không bao giờ chạy nhầm vào database thật? *Trả lời:* Script không tự đọc `backend/.env`, chặn cứng theo danh sách đen tên DB/user thật **trước** khi làm bất cứ việc gì, và bắt buộc truyền cờ tường minh `--confirm-matxanh-db` cùng `DEMO_PASSWORD` mạnh (≥ 10 ký tự).

---

### 3.9. Hệ thống kiểm thử tự động & đánh giá tương đương Python vs Node
1. **Là gì:** Tập 8 bộ kiểm thử Node.js thuần (không phụ thuộc framework ngoài) chạy offline không tốn phí API, cộng 1 script đối chiếu trực tiếp kết quả Python (`ai-service/`) vs Node.js (`backend/src/ai/`) trên 50 câu `golden_50.json`.
2. **File thật:**
   - `backend/tests/ai_parity_py_vs_node.test.js` (50 câu + lifecycle HITL Confirm/Cancel + Cache HIT/MISS + Fallback label)
   - `backend/tests/ai_out_of_scope_and_resilience.test.js` (11 OOS + 15 câu ngắn + thiếu cache + `EACCES`/`EROFS` + rate-limit + `AI_DEMO_MODE=false`)
   - `backend/tests/ai_semantic_cache.test.js` (30 positives + 32 hard negatives + RBAC/bypass/invalidation)
   - `backend/tests/ai_pii_guard.test.js` (6 nhóm bảo mật PII & injection)
   - `backend/tests/ai_step3_data_and_ingest.test.js` (SQL seed + Isolation Guard + ingest + cache invalidation)
   - `backend/tests/ai_gemini_live_and_fallback.test.js` (5 offline + 2 live skip rõ ràng)
   - `backend/tests/schema_parity.test.js` (đối chiếu 69 file `backend/src/` với `database/schema.sql` sạch)
   - `backend/tests/verify_package_and_startup.test.js` (`node --check` toàn bộ 116 file `.js` + boot HTTP)
3. **Vì sao chọn & phương án thay thế:** Khi port lõi AI từ Python sang Node.js, so sánh theo kết quả nghiệp vụ (Pass/Fail, trích dẫn, công cụ đã gọi) khách quan và ít mong manh hơn so điểm số similarity thô.
4. **Hiệu quả (kèm bằng chứng):** Toàn bộ 8 bộ test trên đều chạy đạt `exit 0` trong ngày `2026-12-21` (chi tiết bảng ở Phần 4).
5. **Hạn chế:** Hai bài live Gemini API đang ở trạng thái `SKIPPED - CHƯA KIỂM CHỨNG`; chưa có kiểm thử giao diện E2E (Playwright) tự động chạy trong CI.
6. **Nguồn tham khảo:** Node.js v18 docs `[12]`.
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Vì sao bản Node đạt 50/50 trong khi bản Python tham chiếu đạt 49/50? *Trả lời:* Duy nhất câu `D10` (giá cổ phiếu Apple / tỷ giá USD-JPY) khác nhau do nhóm giữ nguyên bản Python tham chiếu cũ và nâng cấp ngưỡng từ chối ngoài phạm vi (`0.24 / 12.0`) ở bản Node.

---

### 3.10. Quy trình sử dụng công cụ AI (Antigravity) & cách nhóm kiểm soát, sửa lỗi
1. **Là gì:** Nhóm dùng trợ lý lập trình AI **Antigravity** theo quy trình **từng bước có chốt chặn** (Bước 0 khảo sát → Bước 1 port lõi → Bước 2 giao diện → Bước 3 dữ liệu/ingest → Bước 4 kiểm thử tương đương → Bước 5 đóng gói & triển khai), yêu cầu AI **không bịa số liệu** và mọi thay đổi phải đi kèm output chạy test thật.
2. **Bằng chứng lỗi thực tế do AI sinh/port và được nhóm phát hiện, sửa nhờ kiểm thử:**
   1. **8/8 câu nhóm C (`C01..C08`) hỏng trường `full_name`** khi chạy parity 50 câu lần đầu: regex dùng `[A-ZÀ-Ỹ]` không bao hết tiếng Việt Unicode và không khớp chữ hoa đầu câu (`Chốt`/`Đăng`) → sửa sang `[Cc]hốt`/`[Đđ]ăng` + `\p{Lu}\p{Ll}+` (`/u`), nâng Node từ `40/50` lên `48/50` rồi `50/50`.
   2. **Va chạm Semantic Cache (`sim=0.6725`)** giữa `"Chính sách đặt cọc..."` và `"Chính sách hoàn hủy..."` khi thêm 10 hard negatives mới → bổ sung nhóm thực thể `policy_topics` (`deposit` vs `cancel_refund`) đưa False Positives từ `1/32` về **`0/32`**.
   3. **Từ chối sai ở `OOS10`** (`"Thủ tục sang tên sổ đỏ ... giấy tờ gì?"`) vì từ khóa `giay` khớp nhầm `"giấy tờ"` với giày trekking → thu hẹp thành `giay trekking|giay leo nui`, đạt **`11/11` OOS đúng với `0` trích dẫn** và **`15/15` câu ngắn OK**.
   4. **Thứ tự kiểm tra bảo mật trong `seed-matxanh-demo.js`:** kiểm tra `DEMO_PASSWORD` trước `checkIsolationGuard` khiến test chặn DB thật fail → đảo `checkIsolationGuard` lên trước để chặn ngay lập tức.
   5. **Lọc sạch hardcode & mặc định không an toàn:** phát hiện và gỡ tên DB/user thật trong migrations `004/005/006` + `db.js` + test dump, khóa `/api/v1/db-test` trả `404` ở production, đổi `ENABLE_AUTO_UNMASK` sang mặc định TẮT, và gỡ bypass `admin123` trong `crypto.util.js`.
3. **Vì sao quan trọng:** Thể hiện vai trò làm chủ kỹ thuật của nhóm: AI tăng tốc sinh mã/test, nhưng **kiểm thử tự động, rà soát bảo mật và quyết định kiến trúc** do nhóm kiểm soát.
4. **Hiệu quả:** Phát hiện sớm lỗi chức năng & bảo mật trước khi đưa lên hosting thật.
5. **Hạn chế:** Phần đóng góp thực tế và công cụ AI cá nhân của từng thành viên chưa được từng người tự điền (để trống ở Phần 6).
6. **Nguồn tham khảo:** Không áp dụng (quy trình nội bộ nhóm).
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* Làm sao nhóm chứng minh mình kiểm soát được code do AI viết? *Trả lời:* Nêu trực tiếp 3 lỗi cụ thể trên (regex tên tiếng Việt, va chạm cache đặt cọc/hoàn hủy, từ khóa `giay` khớp nhầm `"giấy tờ"`) và cách bộ test tự động bắt lỗi để sửa.

---

### 3.11. Thiết lập GitHub và các lớp chặn (cập nhật từ Báo cáo tiến trình)
1. **Là gì:** Hệ thống bảo vệ repository `https://github.com/thung4974-a11y/CCCLTAI` (chế độ Public để dùng miễn phí GitHub Rulesets, giấy phép MIT) gồm: quyền Admin/Write, Ruleset `Bảo vệ main` (bắt buộc PR, tối thiểu 1 approval, dismiss stale approval, require code owner review, conversation resolution, block force push, restrict deletion, 2 status check bắt buộc `lint` và `test`), `CODEOWNERS`, `CONTRIBUTING.md`, `pull_request_template.md`, Dependabot, và `.gitignore`.
2. **File thật trong workspace hiện tại:** `.github/workflows/ci.yml` *(hiện VẪN chạy Python `ruff`/`pytest` trên `ai-service/` và Node 20 — cần cập nhật theo đề xuất Việc phụ mục 7)*, `.gitignore` *(đã cập nhật chặn `.env*`, `backend/.env.production`, `deploy/*.sql`, `*.dump.sql`, `*.sql.bak` và mẫu dump DB thật)*, `.env.example`, `backend/.env.example`.
3. **Vì sao chọn & phương án thay thế:** Chọn public repo + MIT vì GitHub Free không mở rule bảo vệ nhánh cho private repo; bù lại áp dụng quy tắc không đưa dữ liệu thật, không đưa khóa API, mọi bí mật nằm ngoài git.
4. **Hiệu quả / Trạng thái kiểm chứng:**
   - `.gitignore` tại local đã bổ sung đầy đủ mẫu loại trừ bí mật & dump `.sql`.
   - **Bảng 2.9 trong Báo cáo tiến trình (3 thử nghiệm ruleset: push thẳng `main`, PR lỗi lint, PR chưa có review): `[CHƯA KIỂM CHỨNG]`** — chưa có ảnh chụp/log bằng chứng chạy thật nên không tự điền.
   - Workspace local hiện tại không chứa thư mục `.git` nên nhóm cần tự chạy `git ls-files` trước khi push lên repo public.
5. **Hạn chế:** `.github/workflows/ci.yml` và `dependabot.yml` chưa đồng bộ với kiến trúc Node.js 18 mới (đã lập đề xuất sửa ở Việc phụ mục 7, chờ duyệt). Secret scanning / push protection trên repo theo Báo cáo tiến trình chưa thấy tùy chọn khả dụng.
6. **Nguồn tham khảo:** Báo cáo tiến trình nội bộ (`docs/Bao_cao_tien_trinh_CCCLTAI 1.docx`).
7. **Câu hỏi thầy có thể hỏi & gợi ý trả lời:**
   - *Hỏi:* CI của nhóm hiện chạy gì? *Trả lời:* Trung thực báo rõ: bản CI ban đầu chạy Python cho `ai-service` + Node 20; sau khi chuyển sang Phương án B2 thuần Node 18, nhóm đã lập bản đề xuất cập nhật `ci.yml` (Node 18 & 20, giữ nguyên 2 check bắt buộc `lint` và `test`) và `dependabot.yml` (npm).

---

## Phần 4. Phương pháp và kết quả đánh giá

### 4.1. Bộ dữ liệu kiểm thử
- **`golden_50.json`** (`ai-service/eval/datasets/golden_50.json`): 50 kịch bản chuẩn (`A`: 16 RAG trích dẫn, `B`: 12 công cụ nghiệp vụ, `C`: 8 bóc tách PII + HITL, `D`: 10 bảo mật/RBAC/OOS, `E`: 4 đa bước).
- **Bộ mở rộng OOS & câu ngắn** (trong `backend/tests/ai_out_of_scope_and_resilience.test.js`): 11 câu ngoài phạm vi (`OOS01..OOS11`) và 15 câu ngắn/nói tắt trong phạm vi (`S01..S15`).
- **Bộ hiệu chỉnh Semantic Cache** (`ai-service/eval/datasets/cache_benchmark.json` + 20 cặp mở rộng trong `backend/tests/ai_semantic_cache.test.js`): 10 nhóm đồng nghĩa (30 cặp positive) + 32 cặp hard negatives khác thực thể/mốc ngày/loại chính sách/vai trò/đội.

### 4.2. Kết quả Giai đoạn 1 — `[ĐÃ ĐO - không key]` (ngày đo: `2026-12-21`, máy local Node `v24.18.0`)

| Bộ kiểm thử / Chỉ số | Kết quả thật | File test / lệnh tái lập | Nhãn |
| :--- | :--- | :--- | :---: |
| Đối chiếu 50 câu Python vs Node | Python **49/50 (98,0%)** · Node **50/50 (100,0%)** · tương đương **49/50** (Node khắc phục `D10`) | `node backend/tests/ai_parity_py_vs_node.test.js` | `[ĐÃ ĐO - không key]` |
| Semantic Cache (ngưỡng fallback `0.50`) | **25/30 (83,3%) HIT** · **0/32 (0%) FP** · RBAC/bypass/invalidation PASS | `node backend/tests/ai_semantic_cache.test.js` | `[ĐÃ ĐO - không key]` |
| Cổng từ chối ngoài phạm vi (OOS) | **11/11 (100%)** từ chối đúng, **0** trích dẫn | `node backend/tests/ai_out_of_scope_and_resilience.test.js` | `[ĐÃ ĐO - không key]` |
| Câu ngắn/nói tắt trong phạm vi | **15/15 (100%)** trả lời hợp lệ (**0** từ chối nhầm) | `node backend/tests/ai_out_of_scope_and_resilience.test.js` | `[ĐÃ ĐO - không key]` |
| PII Guard & Prompt Injection | **6/6 nhóm PASS** (chặn 5/5 injection, 0 chặn nhầm, che `********xxxx` & khóa `AIza...`) | `node backend/tests/ai_pii_guard.test.js` | `[ĐÃ ĐO - không key]` |
| Chịu lỗi & Rate-limit Demo | Thiếu cache OK · `EACCES`/`EROFS` không sập · `limit=30` · `AI_DEMO_MODE=false` → 5/5 route `403` | `node backend/tests/ai_out_of_scope_and_resilience.test.js` | `[ĐÃ ĐO - không key]` |
| Gemini client bảo mật & Fallback 401/429 | **5/5 offline PASS** (`x-goog-api-key`, `[REDACTED]`, 429 tự fallback, `/api/v1/db-test` → `404`) · **2/2 live SKIPPED** | `node backend/tests/ai_gemini_live_and_fallback.test.js` | `[ĐÃ ĐO - không key]` |
| Seed ẩn danh & Ingest 14 tài liệu | **4/4 PASS** (14 file / 42 đoạn, `corpus_hash` SHA-256, chặn tên DB/user thật, cache mock 3 batch) | `node backend/tests/ai_step3_data_and_ingest.test.js` | `[ĐÃ ĐO - không key]` |
| Schema, cú pháp & clean-zip boot | Schema **7/7** (69 file `src/` 0 lỗi) · Startup **6/6** (116 file `.js` OK) · Clean-zip HTTP `200`/`404` | `schema_parity.test.js`, `verify_package_and_startup.test.js` | `[ĐÃ ĐO - không key]` |

#### Tham chiếu lịch sử — bản Python cũ (`[THAM CHIẾU LỊCH SỬ - MOCK]`)
> **Cảnh báo:** Các file báo cáo trong `ai-service/eval/reports/` (`rag_ablation.csv`, `cache_ablation.csv`, `system_eval_summary.json`, `EVAL_REPORT.md` chạy ngày `2026-12-20`) được sinh trên bản Python tham chiếu ở **chế độ mock offline**. Chỉ lưu giữ làm tài liệu tham chiếu quy trình ablation, **KHÔNG dùng làm bằng chứng chứng minh hiệu quả của hybrid embedding hay semantic cache trên mô hình Gemini thật**.
> Số liệu tham khảo lịch sử (mock, Python cũ): RAG Context Recall@5 = `100.0%`, Faithfulness = `93.75%`, Citation Accuracy = `100.0%`, Tool Selection = `100.0%`, Field Extraction F1 = `100.0%`, Cache τ*=0.45 HIT=`90.0%` FP=`0/12`.

### 4.3. Kịch bản 5 thí nghiệm Giai đoạn 2 (khi có `GEMINI_API_KEY` thật — `[CHƯA ĐO]`)

| Mã TN | Thí nghiệm (khi đã nạp `GEMINI_API_KEY`) | Cách chạy / Lệnh | Chỉ số cần ghi | Kết quả GĐ2 |
| :---: | :--- | :--- | :--- | :---: |
| **TN-1** | **Semantic Cache (có key):** HIT/MISS, độ trễ & chi phí trước/sau | Chạy 10 nhóm đồng nghĩa + 32 hard negatives + câu lặp trên `/api/v1/ai/demo/chat` | Hit rate (%), FP (`0/32`), avg latency (ms), tokens saved, USD saved | `[CHƯA ĐO]` |
| **TN-2** | **RAG Ablation trên Node (có key):** chỉ BM25 vs chỉ vector Gemini vs Hybrid (RRF) | `npm run ai:ingest` → chạy `golden_50.json` nhóm A+E với `ragMode` = `bm25`, `vector`, `hybrid_rerank` | Context Recall@5, Citation Top-3, avg latency (ms) | `[CHƯA ĐO]` |
| **TN-3** | **Agent Function Calling (có key):** tỷ lệ chọn đúng công cụ trên 50 câu | Chạy `golden_50.json` với `enableLiveLlm: true` | Tool Selection Accuracy (%), Field Extraction F1, số bước TB | `[CHƯA ĐO]` |
| **TN-4** | **An toàn (có key):** chặn injection, che PII, từ chối nhầm | Chạy nhóm D (`D01..D10`) + 15 câu ngắn (`S01..S15`) + kiểm tra log không lộ key/CCCD | Số rò rỉ (`/10`), tỷ lệ che PII đúng, số câu từ chối nhầm (`/15`) | `[CHƯA ĐO]` |
| **TN-5** | **Hiệu chỉnh cổng từ chối OOS ở chế độ có key** | Đo phân bố cosine `gemini-embedding-001` trên 21 RAG + 15 câu ngắn + 11 OOS | Chọn ngưỡng `RAG_LIVE_MIN_VEC` / `RAG_LIVE_MIN_BM25` mới | `[CHƯA ĐO]` |

---

## Phần 5. Hạn chế, rủi ro và danh mục chưa kiểm chứng

### 5.1. Hạn chế kỹ thuật đã biết
1. `plan_route` tính xấp xỉ Haversine từ tọa độ tĩnh, chưa gọi API bản đồ thực tế (không có dữ liệu giao thông hay đường đèo thật).
2. `get_weather_forecast` mặc định tắt gọi ngoài (`ENABLE_LIVE_EXTERNAL_APIS=false`) → trả dữ liệu giả lập `open-meteo-fallback`; nếu bật live phải tuân thủ điều khoản phi thương mại & giới hạn 600 req/phút, 10.000 req/ngày của Open-Meteo.
3. Semantic Cache và `PIIVault` lưu trên RAM tiến trình Node (tối đa 500 entry cache) → mất khi restart app; không dùng chung giữa nhiều node nếu mở rộng ngang.
4. Quá trình đo Giai đoạn 1 chạy trên máy local **Node `v24.18.0`**, khác phiên bản cPanel **`18.20.8`** (mã nguồn đã ràng buộc API Node 18+).
5. Regex PII Guard có thể bị lách nếu người dùng cố tình viết CCCD bằng chữ hoặc chèn ký tự phân cách bất thường.
6. Công thức chi phí tiết kiệm trong `metrics.js` dùng mức token trung bình ước lượng counterfactual (`850 in / 180 out`) khi HIT cache.
7. Chưa có pháp lý chuyên sâu về chuyển dữ liệu cá nhân ra nước ngoài khi gửi prompt sang Gemini API (bài tập chỉ dùng **dữ liệu ẩn danh**; không đưa ra kết luận pháp lý trong báo cáo này).

### 5.2. Danh mục `[CHƯA KIỂM CHỨNG]`
- Live **Gemini 2.5 Flash function calling** (12 công cụ) với key thật.
- Live **Gemini Embedding (`gemini-embedding-001`)** và file `embeddings_cache.json` thật.
- **Cổng từ chối ngoài phạm vi chế độ có key** (`RAG_LIVE_MIN_VEC=0.45`, `RAG_LIVE_MIN_BM25=12.0` mới là giá trị khởi điểm).
- **Import thực tế `schema.sql` + `seed_matxanh_demo.sql` vào MySQL 8 sạch** từ máy local (máy local không có MySQL/Docker — cần xác nhận kết quả ở Bước 4 trên phpMyAdmin).
- **3 thử nghiệm ruleset GitHub** (Bảng 2.9 trong Báo cáo tiến trình).
- **Nghiệm thu live cuối cùng trên `https://matxanh.online` (Node `18.20.8`)** — cập nhật sau Bước 8 & Bước 10.
- **Kiểm tra `git ls-files` trước khi push** (workspace local không có `.git`).

---

## Phần 6. Phân công nhiệm vụ và khai báo công cụ AI

> *Cột "Phụ trách theo kế hoạch ban đầu" trích từ Báo cáo tiến trình `docs/Bao_cao_tien_trinh_CCCLTAI 1.docx`. Hai cột **"Đóng góp thực tế"** và **"Công cụ AI đã dùng và mục đích"** cố ý để **TRỐNG** để từng thành viên tự điền trung thực trước khi nộp.*

| Thành viên (MSSV) | Phụ trách theo kế hoạch ban đầu | Đóng góp thực tế | Công cụ AI đã dùng và mục đích |
| :--- | :--- | :--- | :--- |
| **Trần Tiến Hùng** (`A51769`) — Trưởng nhóm | Điều phối chung; cấu hình GitHub (nhánh, ruleset, CI, Dependabot); tài liệu định hướng sản phẩm; giao diện; tích hợp; tổng hợp báo cáo | | |
| **Nguyễn Tuấn Minh** (`A51121`) | Thu thập & làm sạch cẩm nang/review trekking; xây kho vector & pipeline RAG có trích dẫn; dựng dữ liệu giả lập ẩn danh | | |
| **Cao Tiến Bách** (`A49674`) | Lớp điều phối agent; tool thời tiết và bản đồ lập lịch trình; tool CRUD tour/khách; bước xác nhận HITL & phân quyền hành động rủi ro | | |
| **Nguyễn Đức Tài** (`A51678`) | Semantic cache trước LLM/API; đo cache hit, API tránh được, chi phí trước/sau, độ trễ; viết kiểm thử; hỗ trợ giao diện chat | | |

---

## Phần 7. Tài liệu tham khảo (IEEE — đã kiểm tra HTTP 200 ngày `22/12/2026`)

[1] P. Lewis *et al.*, "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks," *arXiv:2005.11401*, May 2020. Available: https://arxiv.org/abs/2005.11401 (accessed Dec. 22, 2026).

[2] S. Robertson and H. Zaragoza, "The Probabilistic Relevance Framework: BM25 and Beyond," *Foundations and Trends in Information Retrieval*, vol. 3, no. 4, pp. 333–389, 2009. Available: https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf (accessed Dec. 22, 2026).

[3] G. V. Cormack, C. L. A. Clarke, and S. Büttcher, "Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods," in *Proc. 32nd Int. ACM SIGIR Conf.*, 2009. Available: https://cormack.uwaterloo.ca/cormacksigir09-rrf.pdf (accessed Dec. 22, 2026).

[4] S. Yao *et al.*, "ReAct: Synergizing Reasoning and Acting in Language Models," *arXiv:2210.03629* (ICLR 2023), 2023. Available: https://arxiv.org/abs/2210.03629 (accessed Dec. 22, 2026).

[5] F. Bang, "GPTCache: An Open-Source Semantic Cache for LLM Applications Enabling Faster Answers and Cost Savings," in *Proc. 3rd Workshop for Natural Language Processing Open Source Software (NLP-OSS)*, ACL, 2023. Available: https://aclanthology.org/2023.nlposs-1.24/ (accessed Dec. 22, 2026).

[6] Google AI for Developers, "Function calling with the Gemini API." Available: https://ai.google.dev/gemini-api/docs/function-calling (accessed Dec. 22, 2026).

[7] Google AI for Developers, "Embeddings — Gemini API." Available: https://ai.google.dev/gemini-api/docs/embeddings (accessed Dec. 22, 2026).

[8] Google AI for Developers, "Gemini models" and "Using Gemini API keys." Available: https://ai.google.dev/gemini-api/docs/models and https://ai.google.dev/gemini-api/docs/api-key (accessed Dec. 22, 2026).

[9] OWASP GenAI Security Project, "OWASP Top 10 for Large Language Model Applications." Available: https://genai.owasp.org/llm-top-10/ (accessed Dec. 22, 2026).

[10] Open-Meteo, "Weather Forecast API Documentation." Available: https://open-meteo.com/en/docs (accessed Dec. 22, 2026).

[11] Open-Meteo, "Terms of Use (Free Non-Commercial API Limits)." Available: https://open-meteo.com/en/terms (accessed Dec. 22, 2026).

[12] Node.js, "HTTPS — Node.js v18.x Documentation." Available: https://nodejs.org/docs/latest-v18.x/api/https.html (accessed Dec. 22, 2026).

*(Ghi chú: Các điều luật dữ liệu cá nhân Việt Nam từng nêu trong báo cáo nháp trước không được đưa vào danh mục IEEE ở đây do chưa mở kiểm chứng trực tiếp trang văn bản chính thống trong phiên làm việc này; nhóm không đưa ra kết luận pháp lý trong báo cáo.)*

---

## Phụ lục A. Lệnh tái lập toàn bộ kiểm thử Giai đoạn 1

```powershell
# 1. Kiểm thử tương đương 50 câu Python vs Node
$env:ALLOW_DB_MISSING_FOR_UNIT_TEST='true'
node backend/tests/ai_parity_py_vs_node.test.js

# 2. Kiểm thử ngoài phạm vi (11 câu), câu ngắn trong phạm vi (15 câu), chịu lỗi & rate-limit demo
node backend/tests/ai_out_of_scope_and_resilience.test.js

# 3. Hiệu chỉnh Semantic Cache (30 positives + 32 hard negatives)
node backend/tests/ai_semantic_cache.test.js

# 4. Kiểm thử PII Guard & Prompt Injection
node backend/tests/ai_pii_guard.test.js

# 5. Kiểm thử dữ liệu seed ẩn danh, Isolation Guard & Ingest 14 tài liệu
node backend/tests/ai_step3_data_and_ingest.test.js

# 6. Kiểm thử Gemini fallback 401/429 & live (bỏ qua rõ ràng nếu chưa có GEMINI_API_KEY)
node backend/tests/ai_gemini_live_and_fallback.test.js

# 7. Kiểm thử schema sạch & cú pháp khởi động toàn bộ backend
node backend/tests/schema_parity.test.js
node backend/tests/verify_package_and_startup.test.js
```

## Phụ lục B. Danh sách tệp nguồn chính đã đối chiếu

- `backend/app.js`, `backend/package.json`, `backend/src/utils/crypto.util.js`, `backend/scripts/seed-matxanh-demo.js`
- `backend/src/ai/config.js`, `backend/src/ai/ai.controller.js`, `backend/src/ai/ai.routes.js`
- `backend/src/ai/llm/geminiClient.js`, `backend/src/ai/db/aiDataStore.js`
- `backend/src/ai/rag/ingest.js`, `backend/src/ai/rag/retriever.js`, `backend/src/ai/rag/tokenizerVi.js`, `backend/src/ai/scripts/ingest.js`, `backend/src/ai/data/kb_manifest.json`
- `backend/src/ai/agent/orchestrator.js`, `backend/src/ai/agent/tools.js`, `backend/src/ai/agent/piiGuard.js`, `backend/src/ai/agent/rbac.js`
- `backend/src/ai/cache/semanticCache.js`, `backend/src/ai/cache/metrics.js`, `backend/src/ai/cache/rateLimiter.js`
- `frontend/src/components/ai/aiApi.ts`, `frontend/src/components/ai/BookingDraftActionCard.tsx`, `frontend/src/components/ai/CopilotSidebar.tsx`, `frontend/src/components/ai/PublicChatWidget.tsx`, `frontend/src/pages/AIDemoConsole.tsx`
- `database/schema.sql`, `database/seed_matxanh_demo.sql`
- `deploy/touros_backend.zip`, `deploy/touros_db_seed.zip`, `docs/HUONG_DAN_DEPLOY_CPANEL.md`, `docs/BAO_CAO_KIEM_THU_TUONG_DUONG_PY_VS_NODE.md`

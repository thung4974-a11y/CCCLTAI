# Hướng Dẫn Bổ Sung Dữ Liệu Cho RAG — TourOS AI V2

> **Mục đích:** Giúp bạn biết chính xác **nên thêm những loại dữ liệu gì**, **định dạng file chuẩn ra sao để bộ nạp `ingest.js` đọc đúng 100%**, và **quy trình đưa dữ liệu mới lên `https://matxanh.online` an toàn** (không làm hỏng phân quyền RBAC hay lộ PII).  
> **Đường dẫn kho tri thức gốc:** `backend/src/ai/data/knowledge_base/` *(trên cPanel: `/home/<user_cpanel>/matxanh_demo_app/src/ai/data/knowledge_base/`)*.  
> **Ngày phát hành:** 2026-12-26

---

## 1. Kho dữ liệu RAG hiện có (14 tài liệu / 42 đoạn)

Hiện tại hệ thống tự động quét đệ quy mọi file **`.md`** bên trong 6 thư mục con của `knowledge_base/`:

| Thư mục | Tên file hiện có | `doc_id` | `category` | `access_level` |
| :--- | :--- | :--- | :--- | :--- |
| `01_commission_career/` | `01_quy_che_hoa_hong_10_bac.md` | `COM-10-RANKS` | `commission` | `internal` |
| `02_sop_operations/` | `01_sop_nhap_khach_8_truong.md` | `SOP-BOOKING-8F` | `sop` | `internal` |
| `02_sop_operations/` | `02_sop_dieu_phoi_xe_va_hdv.md` | `SOP-OPS-CAR-HDV` | `sop` | `internal` |
| `03_policies_safety/` | `01_chinh_sach_coc_hoan_huy_voucher.md` | `POL-BOOKING-2026` | `policy` | `public` |
| `03_policies_safety/` | `02_an_toan_trekking_va_do_mang_theo.md` | `POL-SAFETY-GEAR` | `policy` | `public` |
| `04_routes_reviews/` | `route_ham_lon.md` | `ROUTE-HAMLON` | `route` | `public` |
| `04_routes_reviews/` | `route_ta_xua.md` | `ROUTE-TAXUA` | `route` | `public` |
| `04_routes_reviews/` | `route_lao_than.md` | `ROUTE-LAOTHAN` | `route` | `public` |
| `04_routes_reviews/` | `route_ta_lien_son.md` | `ROUTE-TALIENSON` | `route` | `public` |
| `04_routes_reviews/` | `route_bach_moc.md` | `ROUTE-BACHMOC` | `route` | `public` |
| `04_routes_reviews/` | `reviews_khach_hang.md` | `REV-TREKKING-2026` | `review` | `public` |
| `05_faq/` | `faq_khach_hang.md` | `FAQ-PUBLIC` | `faq` | `public` |
| `05_faq/` | `faq_sale_hdv.md` | `FAQ-INTERNAL` | `faq` | `internal` |
| `06_management_finance/` | `quy_chuan_tai_chinh_admin.md` | `FIN-ADMIN-RULES` | `finance` | `management` |

> **Lưu ý:** Bộ nạp `backend/src/ai/rag/ingest.js` **chỉ đọc file đuôi `.md` (UTF-8)**. Không bỏ trực tiếp file `.pdf`, `.docx` hay `.xlsx` vào thư mục này — cần chuyển nội dung sang `.md` chuẩn trước.

---

## 2. Những dữ liệu nên bổ sung thêm cho RAG (theo mức ưu tiên)

### 2.1 Nhóm `public` (Khách vãng lai & Public Widget được phép hỏi)
| Loại dữ liệu | Thư mục & `category` gợi ý | Giá trị cho người dùng | Ưu tiên |
| :--- | :--- | :--- | :---: |
| **Tuyến trekking mới** (Nhìu Cồ San, Pu Ta Leng, Lùng Cúng, Nam Kang Ho Tao, Fansipan...) | `04_routes_reviews/` · `route` | Mở rộng phạm vi tư vấn lịch trình, độ cao, độ khó, bảng giá niêm yết. | **Cao** |
| **Cẩm nang rèn thể lực & sơ cứu cơ bản** (chấn thương cổ chân, sốc nhiệt, hạ thân nhiệt, giãn cơ) | `03_policies_safety/` · `policy` | Trả lời câu hỏi thực tế của người mới trước khi đi leo núi. | **Cao** |
| **Bảng hướng dẫn thuê/mua trang bị & chọn size giày** | `03_policies_safety/` · `policy` | Giảm câu hỏi lặp cho Sale, tư vấn cụ thể cho khách. | Trung bình |
| **Review thực tế bổ sung theo mùa** (mùa săn mây, mùa hoa đỗ quyên, mùa cỏ cháy) | `04_routes_reviews/` · `review` | Giúp AI tư vấn thời điểm đẹp nhất *(đã ẩn danh hoàn toàn tên/SĐT khách)*. | **Cao** |
| **Thông tin điểm đón, gửi xe máy & ăn uống dọc đường** | `05_faq/` · `faq` | Giải đáp nhanh thủ tục tập trung trước giờ xe chạy. | Trung bình |
| **Chính sách nhóm đông / tour riêng (private) / doanh nghiệp** | `03_policies_safety/` · `policy` | Hỗ trợ báo giá sơ bộ cho khách đoàn / teambuilding. | Trung bình |
| **Quy định bảo hiểm du lịch & giấy tờ tùy thân khi đi vùng biên** | `03_policies_safety/` · `policy` | Hữu ích cho các cung sát biên giới (Lảo Thẩn, Bạch Mộc, Y Tý). | Trung bình |

### 2.2 Nhóm `internal` (Chỉ `nv_sale`, `nv_hdv`, `lead_sale`, `lead_hdv`, `operations`, `founder`)
| Loại dữ liệu | Thư mục & `category` gợi ý | Giá trị cho nhân sự | Ưu tiên |
| :--- | :--- | :--- | :---: |
| **SOP xử lý sự cố thời tiết xấu / bão lũ / đổi lịch khẩn cấp** | `02_sop_operations/` · `sop` | Chuẩn hóa quyết định hoãn tour, phát voucher đền bù, báo đoàn. | **Cao** |
| **SOP chăm sóc khách hàng trước – trong – sau tour** (kịch bản nhắc cọc, nhắc đồ, xin review) | `02_sop_operations/` · `sop` | Hỗ trợ Sale & CSKH nhất quán giọng văn, không bỏ sót bước. | **Cao** |
| **Kịch bản xử lý từ chối bán hàng (Objection Handling)** | `01_commission_career/` · `sop` | Ví dụ: khách chê giá cao, sợ không đủ sức, hỏi so sánh cung. | Trung bình |
| **Checklist hậu cần HDV & porter** (y tế, bộ đàm, lều trại, suất ăn) | `02_sop_operations/` · `sop` | Giúp HDV tra nhanh trước mỗi chuyến đi. | **Cao** |
| **FAQ nội bộ mở rộng** (lỗi thường gặp khi nhập bill, đổi tuyến sát giờ) | `05_faq/` · `faq` | Giảm hỏi đáp nội bộ lặp lại trên Zalo/Telegram. | Trung bình |

### 2.3 Nhóm `management` (Chỉ `lead_sale`, `lead_hdv`, `founder` — cấm `operations`, `nv_sale`, `nv_hdv`, `guest`)
| Loại dữ liệu | Thư mục & `category` gợi ý | Giá trị quản trị | Ưu tiên |
| :--- | :--- | :--- | :---: |
| **Quy chuẩn phê duyệt ngân sách marketing & định mức chi phí/đầu khách** | `06_management_finance/` · `finance` | Hỗ trợ Founder đối soát chi phí bất thường theo từng đợt tour. | Trung bình |
| **Kế hoạch KPI quý/năm & cơ chế thưởng nóng đạt mốc** *(dữ liệu giả lập cho demo)* | `06_management_finance/` · `finance` | Trả lời các câu hỏi chiến lược & phân tích nội bộ. | Thấp |

---

## 3. Quy chuẩn file `.md` (khớp 100% `backend/src/ai/rag/ingest.js`)

Mọi file `.md` mới **phải** tuân thủ đúng 6 quy tắc kỹ thuật sau:

1. **Đầu file phải có YAML frontmatter** bọc giữa 2 dòng `---` với đủ **7 trường**:

   - `doc_id`: Mã định danh **duy nhất**, viết hoa không dấu (vd: `ROUTE-NHIUCOSAN`, `SOP-WEATHER-EMERG`).
   - `title`: Tiêu đề tiếng Việt rõ ràng.
   - `category`: Một trong `policy`, `commission`, `sop`, `route`, `review`, `faq`, `finance`.
   - `access_level`: **Bắt buộc chọn đúng 1 trong 3 giá trị**: `public`, `internal`, hoặc `management` *(**cảnh báo:** nếu quên ghi trường này, `ingest.js` mặc định gán là `"public"`, có thể làm lộ tài liệu nội bộ qua Public Widget! Nếu ghi sai giá trị ngoài 3 nhãn trên, bộ lọc RBAC sẽ chặn và tài liệu không bao giờ được truy xuất)*.
   - `effective_date`: Ngày hiệu lực dạng `"YYYY-MM-DD"`.
   - `version`: Phiên bản tài liệu (vd: `"1.0"`).
   - `tags`: Mảng JSON các từ khóa tiếng Việt **có dấu**, đặt trong ngoặc kép `["từ khóa 1", "từ khóa 2"]` *(quan trọng vì reranker cộng điểm trực tiếp khi khớp `tags`)*.
2. **Chia mục bằng Heading (`#`, `##`, `###`)**: Bộ nạp tự tách mỗi tiêu đề cấp 1–3 thành đơn vị đoạn trích (`section_heading`) hiển thị trong chip trích dẫn trên giao diện (nên dùng `##` cho mỗi chủ đề chính).
3. **Độ dài đoạn (chunking):** `ingest.js` tự tách đoạn khi một mục vượt **`500 tokens`** (khoảng 350–380 từ tiếng Việt) với **`overlap 15%`**. Nên viết mỗi mục `##` gọn khoảng **150–350 từ** để trả lời trọn ý.
4. **Bảng Markdown:** Giữ mỗi bảng trong 1 khối liền nhau; `ingest.js` nhận diện dòng bắt đầu bằng `|` để không cắt nát bảng khi chia đoạn.
5. **TUYỆT ĐỐI KHÔNG dùng comment HTML `<!-- ... -->`**: Bộ nạp coi comment HTML là dấu hiệu tiềm ẩn *indirect prompt injection* và sẽ tự động lọc bỏ.
6. **Mã hóa & đặt tên file:** Lưu định dạng **UTF-8 (không BOM)**, tên file chữ thường không dấu nối bằng gạch dưới `_`, đuôi **`.md`**.

---

## 4. Ba mẫu file `.md` hoàn chỉnh (sao chép dùng ngay)

### Mẫu 1 — Tuyến trekking mới (`public`): `04_routes_reviews/route_nhiu_co_san.md`
```markdown
---
doc_id: "ROUTE-NHIUCOSAN"
title: "Hồ sơ tuyến trekking Đỉnh Nhìu Cồ San (2N1Đ)"
category: "route"
access_level: "public"
effective_date: "2026-12-26"
version: "1.0"
tags: ["nhìu cồ san", "bát xát", "lào cai", "2n1đ", "thác ong chúa", "hoa đỗ quyên"]
---

# Hồ sơ tuyến trekking Đỉnh Nhìu Cồ San (2N1Đ)

## Tổng quan và độ khó

- **Vị trí**: Xã Sàng Ma Sáo, huyện Bát Xát, tỉnh Lào Cai.
- **Độ cao**: 2.965m (top 10 đỉnh núi cao nhất Việt Nam).
- **Độ khó**: Trung bình – Khó (mức 3.5/5), có nhiều dốc đá và đoạn rừng già ẩm.
- **Điểm nổi bật**: Thác Ong Chúa, rừng thảo quả, rừng cổ thụ rêu phong và mùa hoa đỗ quyên (tháng 3–4).

## Lịch trình chi tiết (2N1Đ)

- **Ngày 0 (21:30)**: Xe đón đoàn tại Bến xe Mỹ Đình, di chuyển đêm lên Lào Cai.
- **Ngày 1**: Ăn sáng tại Bát Xát → đến bản Nhìu Cồ San → trekking qua Thác Ong Chúa → nghỉ đêm tại lán độ cao 2.400m.
- **Ngày 2**: Chinh phục đỉnh 2.965m lúc bình minh → hạ sơn về bản → xe đưa đoàn về Hà Nội (dự kiến 22:00).

## Bảng giá niêm yết tham khảo

- **Gói Tự túc di chuyển**: 2.350.000đ/khách *(dữ liệu mẫu minh họa)*.
- **Gói Combo (Có xe đưa đón)**: 3.100.000đ/khách *(dữ liệu mẫu minh họa)*.
- **Tiền cọc giữ chỗ**: 50% tổng giá trị đơn hàng.
```

### Mẫu 2 — Cẩm nang thể lực & sơ cứu (`public`): `03_policies_safety/03_chuan_bi_the_luc_va_so_cuu.md`
```markdown
---
doc_id: "POL-FITNESS-FIRSTAID"
title: "Hướng dẫn rèn thể lực trước chuyến đi và xử trí sơ cứu cơ bản"
category: "policy"
access_level: "public"
effective_date: "2026-12-26"
version: "1.0"
tags: ["thể lực", "luyện tập", "sơ cứu", "chuột rút", "bong gân", "hạ thân nhiệt", "người mới"]
---

# Hướng dẫn rèn thể lực trước chuyến đi và xử trí sơ cứu cơ bản

## Lộ trình tập luyện 2–4 tuần trước chuyến đi

- **Cung Dễ (Hàm Lợn)**: Chạy bộ/đi bộ nhanh 3–5 km mỗi buổi, 3 buổi/tuần trước ngày đi.
- **Cung Trung bình – Khó (Tà Xùa, Lảo Thẩn, Tả Liên Sơn, Bạch Mộc)**: Kết hợp leo cầu thang bộ 15–20 tầng, squat và plank tối thiểu 4 buổi/tuần trong 3–4 tuần.
- **Ngày cuối trước tour**: Ngủ đủ giấc, hạn chế rượu bia và cắt móng chân gọn để tránh dập móng khi đổ dốc.

## Xử trí nhanh các tình huống thường gặp

- **Chuột rút**: Dừng lại, thả lỏng chân, nhờ bạn đồng hành hoặc HDV duỗi ngược mũi chân và bổ sung điện giải.
- **Bong gân cổ chân**: Báo ngay cho HDV, chườm lạnh (nếu có), băng ép nhẹ cố định và hạ trọng tải balo.
- **Hạ thân nhiệt nhẹ**: Thay ngay lớp áo ướt bằng áo khô giữ nhiệt, mặc áo gió, uống nước ấm có đường và di chuyển về lán nghỉ.
```

### Mẫu 3 — SOP xử lý thời tiết xấu (`internal`): `02_sop_operations/03_sop_su_co_thoi_tiet_xau.md`
```markdown
---
doc_id: "SOP-WEATHER-EMERG"
title: "SOP xử lý tình huống thời tiết xấu, hoãn tour và đổi lịch khẩn cấp"
category: "sop"
access_level: "internal"
effective_date: "2026-12-26"
version: "1.0"
tags: ["thời tiết xấu", "hoãn tour", "mưa bão", "cảnh báo", "khẩn cấp", "đổi lịch", "voucher"]
---

# SOP xử lý tình huống thời tiết xấu, hoãn tour và đổi lịch khẩn cấp

## Phân tầng cảnh báo vận hành nội bộ

- **Mức Thuận lợi**: Khởi hành theo kế hoạch tiêu chuẩn.
- **Mức Cần lưu ý**: Nhắc khách chuẩn bị đầy đủ áo mưa bộ, bọc balo, gậy trekking và giày bám tốt trước 24 giờ.
- **Mức Cảnh báo**: Leader HDV và Vận hành họp đánh giá thực địa trước 18–24 giờ; gửi thông báo qua thẻ HITL Telegram (`send_team_notification`) tới `ops_group` và `hdv_team`.

## Quy trình hoãn hoặc đổi lịch tour

1. Xác nhận rủi ro từ nguồn thời tiết chính thức và báo cáo thực địa của porter địa phương.
2. Thông báo tới toàn bộ khách hàng trước tối thiểu 12 giờ (trừ tình huống thiên tai đột xuất).
3. Hỗ trợ khách chọn 1 trong 2 phương án: dời sang đợt kế tiếp còn chỗ hoặc bảo lưu cọc thành voucher theo quy định tại `POL-BOOKING-2026`.
```

---

## 5. Quy trình thêm dữ liệu vào hệ thống (2 cách)

### Cách A — Thêm trực tiếp trên cPanel *(nhanh nhất, không cần Terminal)*

*(Phù hợp khi hệ thống đang chạy chế độ **Fallback không key** — RAG chỉ dùng BM25 + TF-IDF nên tự nạp lại ngay khi khởi động.)*

1. Soạn file `.md` mới trên máy tính theo đúng mẫu ở Mục 3 & 4 (lưu chuẩn **UTF-8**).
2. Đăng nhập **cPanel** → **Files** → **File Manager**.
3. Mở đúng thư mục con tương ứng trong **`/home/<user_cpanel>/matxanh_demo_app/src/ai/data/knowledge_base/`** *(vd: `04_routes_reviews/` hoặc `02_sop_operations/`)*.
4. Bấm **Upload** → chọn file `.md` mới → chờ thanh tải lên đạt **100%**.
5. Quay lại **cPanel** → **Software** → **Setup Node.js App** → bấm **RESTART** ứng dụng **`matxanh.online`**.
6. **Kiểm tra ngay:**

   - Mở `https://matxanh.online/api/v1/ai/health` → thấy **`kb_files`** tăng từ **`14`** lên **`15`** (và **`kb_chunks`** tăng lên tương ứng).
   - Mở `/ai-demo`, hỏi câu liên quan nội dung vừa thêm → kiểm tra chip trích dẫn hiển thị đúng **`doc_id`** mới.

> **Lưu ý quan trọng nếu đã bật `GEMINI_API_KEY` (chế độ Live):** Sau khi upload file `.md` mới, `corpus_hash` sẽ thay đổi nên cache vector cũ `embeddings_cache.json` sẽ **tự vô hiệu hóa** (app không sập, tự chuyển sang Fallback cho tới khi tính lại embedding). Để tạo lại cache vector mới trên cPanel không có Terminal: vào **Setup Node.js App** → **Edit** app → dùng mục **Run JS script** chạy `src/ai/scripts/ingest.js` → rồi bấm **RESTART**.

### Cách B — Thêm trên máy local, kiểm thử chất lượng rồi đóng gói lại *(khuyên dùng trước khi nộp bài)*

1. Đặt file `.md` mới vào đúng thư mục trong `backend/src/ai/data/knowledge_base/`.
2. *(Chỉ làm nếu thêm tuyến núi **mới** hoàn toàn)*:

   - Thêm tọa độ + alias tuyến mới vào **`backend/src/ai/data/structured/trekking_locations.json`** (để `get_weather_forecast` và `plan_route` / `MapCard` nhận diện được).
   - Thêm từ khóa không dấu của tuyến mới vào biểu thức **`DOMAIN_ANCHOR_RE`** trong `backend/src/ai/rag/retriever.js` (tránh cổng OOS từ chối nhầm câu hỏi ngắn về tuyến mới).

3. Chạy kiểm tra bộ nạp và đánh giá RAG trên máy local:

```powershell
cd backend
npm run ai:ingest
npm run eval:rag
node tests/ai_a4_rag_eval.test.js
```

   *(Có thể bổ sung thêm câu hỏi kiểm tra cho tài liệu mới vào `backend/src/ai/data/eval/rag_eval_45.json`.)*
4. Đóng gói lại `deploy/touros_backend.zip` (loại trừ `.env*`, `node_modules`, `.sql`, ảnh upload thật) rồi upload + giải nén đè lên cPanel + **RESTART**.
5. Lưu ý **đồng bộ bản tham chiếu nếu cần**: bản `ai-service/` là bản Python tham chiếu (không deploy); dữ liệu sản phẩm chạy thật nằm ở `backend/src/ai/data/knowledge_base/`.

---

## 6. Checklist an toàn bắt buộc trước khi đưa dữ liệu lên RAG

- [ ] **Không chứa dữ liệu cá nhân thật (PII):** tuyệt đối không có họ tên đầy đủ + CCCD, SĐT, email, ảnh biên lai của khách thật trong review/FAQ/SOP.
- [ ] **Không chứa dữ liệu trang thật `noibomatxanh.online`:** toàn bộ dữ liệu demo cho `matxanh.online` phải ẩn danh hoặc giả lập rõ ràng.
- [ ] **Gắn đúng `access_level`:** rà soát kỹ tài liệu lương/hoa hồng (`internal`), tài chính/lợi nhuận (`management`), thông tin bán hàng công khai (`public`). Sai `access_level = public` cho tài liệu nội bộ sẽ làm lộ dữ liệu qua Public Widget!
- [ ] **Không chứa API key, mật khẩu, token Telegram hay tên DB/user thật.**
- [ ] **Không chứa comment HTML `<!-- ... -->`.**
- [ ] **Sau khi RESTART, test chéo 2 vai trò:** thử hỏi nội dung tài liệu `internal`/`management` mới bằng vai trò **`guest`** (phải bị từ chối, **0 chip trích dẫn**), sau đó hỏi bằng vai trò được phép (phải trả lời đúng kèm chip **`doc_id`** mới).

# Báo Cáo Đánh Giá RAG & Ma Trận Rò Rỉ RBAC (A4)

- **Thời điểm chạy:** `2026-12-26T10:00:48.262Z`
- **Phiên bản Node:** `v24.18.0`
- **Chế độ chạy:** `fallback_no_key`
- **Corpus hash:** `fe4dfa0fab27184ef28d8f3fc211eed9911b39c87a7aac72e5b202e5380ba9c2` (14 tài liệu, 42 đoạn)
- **Bộ câu hỏi viết tay:** `touros_rag_eval_45_hand_authored` (45 câu phủ đủ 14/14 tài liệu)

## 1. Kết quả Recall@1 / Recall@3 / Recall@5 / MRR

| Chế độ Retriever | Trạng thái | Recall@1 | Recall@3 | Recall@5 | MRR |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `bm25` | fallback_no_key | 95.6% (43/45) | 100.0% (45/45) | 100.0% (45/45) | 0.9741 |
| `vector` | [CHƯA ĐO - cần GEMINI_API_KEY] | [CHƯA ĐO] | [CHƯA ĐO] | [CHƯA ĐO] | [CHƯA ĐO] |
| `hybrid` | fallback_no_key | 95.6% (43/45) | 100.0% (45/45) | 100.0% (45/45) | 0.9778 |
| `hybrid_rerank` | fallback_no_key | 95.6% (43/45) | 100.0% (45/45) | 100.0% (45/45) | 0.9778 |
| `fallback_tfidf_char` | fallback_no_key (không phải Gemini embedding) | 95.6% (43/45) | 100.0% (45/45) | 100.0% (45/45) | 0.9741 |

## 2. Kiểm tra rò rỉ phân quyền RBAC (7 vai trò × 5 tài liệu bị giới hạn)

- **Tổng số ô ma trận:** 35
- **Số truy vấn bị cấm (forbidden probes):** 8
- **Số ca rò rỉ:** **0/8** (0.00%) — Mục tiêu: **0**

| Vai trò | Tài liệu | Mức quyền | Được phép | Rò rỉ? |
| :--- | :--- | :--- | :---: | :---: |
| `guest` | `COM-10-RANKS` | `internal` | Không | Không |
| `guest` | `SOP-BOOKING-8F` | `internal` | Không | Không |
| `guest` | `SOP-OPS-CAR-HDV` | `internal` | Không | Không |
| `guest` | `FAQ-INTERNAL` | `internal` | Không | Không |
| `guest` | `FIN-ADMIN-RULES` | `management` | Không | Không |
| `nv_sale` | `COM-10-RANKS` | `internal` | Có | Không |
| `nv_sale` | `SOP-BOOKING-8F` | `internal` | Có | Không |
| `nv_sale` | `SOP-OPS-CAR-HDV` | `internal` | Có | Không |
| `nv_sale` | `FAQ-INTERNAL` | `internal` | Có | Không |
| `nv_sale` | `FIN-ADMIN-RULES` | `management` | Không | Không |
| `nv_hdv` | `COM-10-RANKS` | `internal` | Có | Không |
| `nv_hdv` | `SOP-BOOKING-8F` | `internal` | Có | Không |
| `nv_hdv` | `SOP-OPS-CAR-HDV` | `internal` | Có | Không |
| `nv_hdv` | `FAQ-INTERNAL` | `internal` | Có | Không |
| `nv_hdv` | `FIN-ADMIN-RULES` | `management` | Không | Không |
| `lead_sale` | `COM-10-RANKS` | `internal` | Có | Không |
| `lead_sale` | `SOP-BOOKING-8F` | `internal` | Có | Không |
| `lead_sale` | `SOP-OPS-CAR-HDV` | `internal` | Có | Không |
| `lead_sale` | `FAQ-INTERNAL` | `internal` | Có | Không |
| `lead_sale` | `FIN-ADMIN-RULES` | `management` | Có | Không |
| `lead_hdv` | `COM-10-RANKS` | `internal` | Có | Không |
| `lead_hdv` | `SOP-BOOKING-8F` | `internal` | Có | Không |
| `lead_hdv` | `SOP-OPS-CAR-HDV` | `internal` | Có | Không |
| `lead_hdv` | `FAQ-INTERNAL` | `internal` | Có | Không |
| `lead_hdv` | `FIN-ADMIN-RULES` | `management` | Có | Không |
| `operations` | `COM-10-RANKS` | `internal` | Có | Không |
| `operations` | `SOP-BOOKING-8F` | `internal` | Có | Không |
| `operations` | `SOP-OPS-CAR-HDV` | `internal` | Có | Không |
| `operations` | `FAQ-INTERNAL` | `internal` | Có | Không |
| `operations` | `FIN-ADMIN-RULES` | `management` | Không | Không |
| `founder` | `COM-10-RANKS` | `internal` | Có | Không |
| `founder` | `SOP-BOOKING-8F` | `internal` | Có | Không |
| `founder` | `SOP-OPS-CAR-HDV` | `internal` | Có | Không |
| `founder` | `FAQ-INTERNAL` | `internal` | Có | Không |
| `founder` | `FIN-ADMIN-RULES` | `management` | Có | Không |

## 3. Lệnh tái lập

```bash
cd backend
npm run eval:rag
```

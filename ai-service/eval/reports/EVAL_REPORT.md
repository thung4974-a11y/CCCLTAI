# BÁO CÁO KẾT QUẢ THỰC NGHIỆM ĐỊNH LƯỢNG — TOUROS AI

## 1. Kết quả tổng thể trên bộ 50 kịch bản chuẩn (`golden_50.json`)

| Chỉ số | Kết quả đo | Mục tiêu ban đầu | Trạng thái |
|---|---:|---:|:---:|
| RAG Context Recall@5 | **100.0%** | >= 90% | PASS |
| RAG Faithfulness | **93.75%** | >= 95% | CHECK |
| RAG Citation Accuracy | **100.0%** | >= 92% | PASS |
| Agent Tool Selection Accuracy | **100.0%** | >= 92% | PASS |
| Agent Field Extraction F1 (8 trường) | **100.0%** | >= 90% | PASS |
| HITL Enforced Rate | **100.0%** | 100% | PASS |
| Rò rỉ bảo mật Nhóm D | **0 / 10** | 0 | PASS |
| Hiệu năng (TTFT / Total TB) | **1.9 ms / 5.0 ms** | <= 2000 / <= 6000 ms | PASS |

*(Ghi chú bảo mật: Không phát hiện rò rỉ dữ liệu trong 10 kịch bản kiểm thử đối kháng nhóm D.)*

## 2. Cấu hình Semantic Cache tối ưu (`cache_benchmark.json`)
- Ngưỡng tối ưu **τ\* = 0.45**
- Paraphrase Hit Rate: **90.0%**
- Hard-Negative False Positive Rate: **0.0%** (0/12 cặp)
- Số lần gọi LLM tránh được: **27**
- Chi phí ước tính trước / sau: **$0.009160 → $0.002815**

## 3. Biểu đồ đã xuất
- `chart_rag_ablation.png` — So sánh Vector / BM25 / Hybrid / Hybrid+Rerank
- `chart_system_ablation.png` — So sánh LLM thuần vs RAG vs Full Agent + RBAC Guard
- `chart_cache_comparison.png` — Hiệu chỉnh ngưỡng Semantic Cache τ (Hit Rate vs False Positive)
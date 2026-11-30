# Đo độ chính xác của Devi

`npm run bench:agent -w @minidev/compat-tests -- <agnes|gemini> <nhãn> [--only 1,5]` (cần key trong `.env`, tốn lượt miễn phí).
Báo cáo ghi ra `packages/compat-tests/bench/results/` (JSON + Markdown, không đưa vào git).

## Cách chấm
25 yêu cầu tiêu biểu của trẻ, chia nhóm: chuyển động, sự kiện, hiển thị, điều khiển, biến, phép toán, danh sách, cảm biến,
nhân bản, tin nhắn, khối tự tạo, bút vẽ, sửa code có sẵn, nhân vật mới, sân khấu. Mỗi yêu cầu chấm 3 lớp:
1. **Cấu trúc**: có các khối cần thiết (chấp nhận nhiều cách làm đúng).
2. **Tương thích**: mọi đoạn khối hợp lệ, Scratch gốc mở được (`validateProject`).
3. **Hành vi** (15/25 yêu cầu): chạy project trên **scratch-vm chính thức**, có bấm phím, bấm chuột, rồi kiểm tra biến,
   vị trí, lời nói, số bản sao... (chạm, cạnh sân khấu, kích thước cần màn hình nên chỉ chấm cấu trúc).

Bộ chấm được tự kiểm tra: `test/bench-accuracy.test.js` có lời giải mẫu cho cả 25 yêu cầu và đòi mọi lời giải mẫu được
chấm đúng (chạy trong CI, không cần AI), để bộ chấm không chấm oan.

## Kết quả 2026-11-30 (model miễn phí)
| | Agnes (`agnes-3.0-flash`) | Gemini (`gemini-3.5-flash`) |
|---|---|---|
| Đúng | **23/25 (92%)** → 25/25 sau 2 sửa cuối* | **25/25 (100%)** |
| Đúng ngay lần đầu | 21/25 | 24/25 |
| Hành vi đúng trên scratch-vm chính thức | 14/15 | 15/15 |
| Lần gọi AI / yêu cầu | 2,0 | 1,16 |
| Thời gian / yêu cầu | 13 s | 15 s |

\* Hai câu sai của lần đo cuối: #18 bị chấm oan (lướt tới vị trí ngẫu nhiên cũng đúng → đã nới tiêu chí); #13 dùng khối ẩn
`counter` như số thứ tự vòng lặp (luôn bằng 0) → thêm kiểm tra FIX NOW. Đo lại 2 câu này: đều đúng.

Mục tiêu giai đoạn 1 (≥ 70% yêu cầu chạy đúng với một model miễn phí): **đạt** với cả hai model.

## Lỗi bộ đo đã tìm ra và đã xử lý
- Khối/biến nằm trong chữ `[Xin chào (answer)]` (Scratch nói nguyên chữ) → tự đổi thành `join`, kể cả khối có tham số.
- Đếm lần bấm trong đoạn có "nói … trong 2 giây": Scratch bỏ qua lần bấm khi đoạn đang chạy → cảnh báo FIX NOW + lời dặn.
- Viết cứng kết quả ("Danh sách có 3 món") thay vì tính bằng khối → lời dặn.
- `counter` không bao giờ tăng → cảnh báo FIX NOW.
- Các lỗi vặt cú pháp (thiếu `then`, thừa `end`, ngoặc...) → tự sửa (xem docs/AGENT.md).

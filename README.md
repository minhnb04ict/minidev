# MiniDev

Môi trường lập trình kéo thả cho trẻ em, **miễn phí và mã nguồn mở**, có trợ lý AI (đang phát triển).
Project lưu dưới dạng `.sb3`, **mở và chạy được trên Scratch 3**.

> MiniDev không liên kết với Scratch, Scratch Team hay Scratch Foundation.

Kế hoạch đầy đủ: [docs/PLAN.md](docs/PLAN.md).

## Cấu trúc

```
apps/desktop/          Ứng dụng máy tính (Electron), chạy cùng bản build với web
packages/editor/       Editor: bản fork TurboWarp scratch-gui, có chỉnh sửa cho MiniDev
packages/compat-tests/ Kiểm tra .sb3 do MiniDev lưu mở và chạy được trên scratch-vm chính thức
scripts/               Script build
assets/brand/          Logo
```

Các chỉnh sửa của MiniDev trong editor được đánh dấu `MiniDev:` hoặc nằm trong `packages/editor/src/lib/minidev/`.

## Chạy thử

Cần Node.js 22 trở lên.

```bash
npm run setup        # cài dependency (lần đầu mất vài phút)
npm run dev          # editor ở chế độ phát triển: http://localhost:8601/editor.html
npm run build:web    # build web vào packages/editor/build
npm run desktop      # mở ứng dụng desktop (cần build:web trước)
npm test             # kiểm tra tương thích .sb3
```

Kiểm tra nhanh app desktop (dùng trong CI): đặt biến `MINIDEV_SMOKE_TEST=<đường dẫn ảnh.png>` rồi chạy `npm run desktop`.
App sẽ tự mở, kiểm tra editor hiển thị, chụp màn hình và thoát.

## Devi (trợ lý lập trình AI)

Khung chat bên phải editor; kéo mép trái để chỉnh rộng hẹp (tối đa một nửa cửa sổ, nhấp đúp để về cỡ mặc định).
Trên màn hình hẹp, khung chat nổi lên trên editor. Phụ huynh hoặc giáo viên mở **⚙ Cài đặt AI**, chọn nhà cung cấp (mặc định Google Gemini,
có khóa miễn phí tại https://aistudio.google.com/apikey) và nhập khóa API. Yêu cầu đi thẳng từ máy tới nhà cung cấp.
Chi tiết: [docs/AGENT.md](docs/AGENT.md).

Kiểm thử với AI thật (cần `GEMINI_API_KEY` trong `.env`, không chạy trong CI):

```bash
npm run test:live
MINIDEV_E2E_PROMPT="Cho Robot đi qua lại" node --env-file=.env node_modules/electron/cli.js apps/desktop
```

## Tương thích Scratch

MiniDev khóa các tùy chọn của TurboWarp làm project chạy khác trên Scratch
(xem `packages/editor/src/lib/minidev/compat-lock.js`):

- luôn 30 FPS, không nội suy chuyển động, sân khấu 480×360;
- giữ giới hạn của Scratch (300 clone, hàng rào sân khấu...);
- ẩn extension riêng của TurboWarp và extension tải từ URL; project không được nạp custom extension.

## Giấy phép

GPL-3.0. Xem [LICENSE](LICENSE) và [NOTICE.md](NOTICE.md).

# MiniDev: Kế hoạch dự án (v1.1)

> Trạng thái: **đã duyệt**. Giai đoạn 0 xong phần kỹ thuật (xem mục 12). Còn chờ: commit, đẩy lên GitHub, kiểm tra tên/thương hiệu.
> Cập nhật: 2026-11-28

## 1. Tầm nhìn

**MiniDev** là môi trường lập trình kéo thả cho trẻ em, **mở mã nguồn và miễn phí**, có **trợ lý AI dạng agent** hoạt động giống Claude Code. Trẻ mô tả bằng lời nói hoặc chữ. AI lập kế hoạch, viết khối lệnh, tạo nhân vật, phông nền và âm thanh, chạy thử, tự sửa lỗi rồi giải thích lại cho trẻ.

- Mọi project xuất ra **`.sb3` chuẩn, mở và chạy được trên Scratch gốc**.
- Có hai nền tảng dùng chung một mã nguồn: **Web app** và **phần mềm máy tính** (Electron).
- **Người dùng tự chọn và tự trả tiền AI** (BYOK, OAuth hoặc model local). MiniDev không tốn chi phí AI. Luôn có ít nhất một cách dùng AI **miễn phí**.
- Không dùng tên, logo hay nhân vật của Scratch. Mô tả là *"tương thích với file Scratch 3"*.

## 2. Các quyết định đã chốt

| # | Chủ đề | Quyết định | Lý do |
|---|---|---|---|
| 1 | Độ tuổi | **8–12** (lớp 3–7) | Khớp chương trình Tin học tiểu học (có Scratch ở lớp 4–5), trẻ đã đọc và gõ được ở mức cơ bản |
| 2 | Nền tảng fork | **TurboWarp scratch-gui**, khóa về chuẩn Scratch (480×360, 30 FPS, không custom extension, không "bỏ giới hạn") | Nhanh hơn, có hệ thống addon, cộng đồng hoạt động. Việc khóa tính năng đảm bảo `.sb3` tương thích |
| 3 | Khối AI lúc chạy | **Không làm** ở giai đoạn 1–3. Giai đoạn 4 có thể thêm dưới dạng extension tùy chọn, kèm cảnh báo khi xuất file | Giữ tương thích 100% với Scratch gốc |
| 4 | Backend | **Không cần backend** ở giai đoạn 0–2, chỉ có relay CORS không trạng thái. Backend (tài khoản, lớp học) làm ở giai đoạn 3 và **cũng mở mã nguồn** | Ở mô hình BYOK, prompt chạy phía client nên không có gì cần giữ kín. Ít hạ tầng thì chi phí gần như 0 |
| 5 | Chi trả AI | **Người dùng tự trả** (BYOK / OAuth / local), có lộ trình miễn phí rõ ràng (mục 5) | Bền vững cho dự án miễn phí |
| 6 | Chế độ quyền mặc định | **"Hỏi trước khi sửa"**. Phụ huynh hoặc giáo viên có thể chuyển sang "Tự làm luôn" | An toàn và có giá trị giáo dục hơn |
| 7 | Hình ảnh | Style thống nhất: **hoạt hình vector**. Thứ tự ưu tiên: (1) kho asset CC0 có sẵn, (2) LLM vẽ SVG, (3) model sinh ảnh nếu người dùng bật | Rẻ hoặc miễn phí, trẻ sửa tiếp được trong trình vẽ, style đồng nhất |
| 8 | Desktop | **Electron**. Windows trước, macOS và Linux ở giai đoạn 3. Phát hành qua GitHub Releases | Đồng nhất với bản web. Phân phối miễn phí |
| 9 | Thư viện AI | **Vercel AI SDK** (TypeScript) cộng lớp adapter riêng | Chuẩn hóa sẵn gọi công cụ, nhìn ảnh và streaming cho nhiều nhà cung cấp |
| 10 | Hosting | **Cloudflare Pages** (web tĩnh) và **Cloudflare Workers** (relay), dùng gói miễn phí | Chi phí khoảng 0 ở quy mô nhỏ |
| 11 | Ngôn ngữ | Tiếng Việt mặc định, tiếng Anh | Thị trường đầu tiên là Việt Nam |

> ⚠️ Cần xác minh trước khi phát hành: giấy phép hiện tại của từng repo Scratch và TurboWarp, chính sách thương hiệu Scratch, nhãn hiệu và tên miền "MiniDev", điều khoản (độ tuổi, dữ liệu) của từng nhà cung cấp AI, hạn mức gói miễn phí hiện hành.

## 3. Hai loại AI

| Loại | Ví dụ | Tương thích Scratch gốc |
|---|---|---|
| **AI lúc soạn thảo** (trọng tâm) | Sinh, sửa, giải thích, gỡ lỗi khối; tạo asset | ✅ Kết quả chỉ là khối, asset và comment chuẩn |
| AI lúc chạy | Khối "hỏi AI" trong game | ❌ Chỉ làm ở giai đoạn 4, dưới dạng tùy chọn |

## 4. Trợ lý AI dạng agent (giống Claude Code)

### 4.1 Vòng lặp
Hiểu yêu cầu → **lập kế hoạch** (danh sách việc hiển thị cho trẻ) → gọi công cụ → **chạy thử và quan sát** → tự sửa → báo cáo và giải thích.

### 4.2 Đối chiếu với Claude Code

| Claude Code | MiniDev |
|---|---|
| Read / Grep | Đọc sprite, script (dạng DSL), biến, asset |
| Edit / Write | Thêm, sửa, xóa script; tạo biến và broadcast; đổi thuộc tính sprite |
| Bash / chạy test | Chạy thử project trên VM chạy ngầm, giả lập phím/chuột, đọc biến, chụp sân khấu |
| Todo list | Danh sách việc, đánh dấu từng bước khi xong |
| Plan mode | Đề xuất thiết kế game, trẻ duyệt rồi mới làm |
| Permission modes | "Hỏi trước khi sửa" / "Tự làm luôn" |
| Diff | Khối mới tô sáng, sprite mới có nhãn "mới", nút Chấp nhận/Hoàn tác |
| Checkpoint / rewind | Chụp lại project trước mỗi lượt AI làm |
| CLAUDE.md | Ghi chú project lưu thành **comment trên Stage** (đi kèm `.sb3`) |

### 4.3 Bộ công cụ (bản nháp)
- **Đọc:** `list_sprites`, `read_scripts`, `list_assets`, `get_runtime_state`
- **Sửa khối:** `add_script`, `edit_script`, `delete_script`, `create_variable`, `create_broadcast`, `set_sprite_props`
- **Asset:** `search_asset_library`, `create_sprite`, `generate_costume_svg`, `generate_image`, `edit_costume`, `remove_background`, `generate_backdrop`, `generate_sound`, `generate_voice`
- **Chạy thử:** `run_project`, `capture_stage`, `read_variables`, `get_errors`
- **Quản lý:** `update_todo`, `save_project_notes`, `checkpoint`, `ask_user`

Mọi công cụ sửa đổi đều đi qua **bộ kiểm tra hợp lệ**:
- **whitelist opcode** Scratch 3 chuẩn, cộng các extension chính thức;
- tham chiếu đúng (sprite, costume, âm thanh, biến, broadcast);
- asset đúng định dạng (SVG/PNG/JPG, WAV/MP3) và đúng giới hạn dung lượng.

### 4.4 DSL trung gian
- AI **không** sinh `project.json` trực tiếp. AI làm việc với một **DSL dạng văn bản** dựa trên cú pháp scratchblocks, hỗ trợ tiếng Việt và tiếng Anh.
- Package `sb3-dsl` chuyển đổi hai chiều DSL ⇄ khối.

### 4.5 Giáo dục
- **Các mức trợ giúp:** gợi ý bằng lời → dựng khung có chỗ trống → sinh đầy đủ kèm giải thích và câu đố nhỏ.
- Chế độ **"AI làm một nửa, con làm nốt"**.
- Lời giải thích lưu thành **comment Scratch**, đi kèm file.

### 4.6 Tối ưu chi phí và hiệu quả
- DSL gọn. Chỉ gửi ngữ cảnh của sprite liên quan. Dùng prompt caching khi nhà cung cấp hỗ trợ.
- Giới hạn số bước mỗi lượt (mặc định 15). Phụ huynh đặt giới hạn chi tiêu theo ngày.
- **Kho asset có sẵn trước, sinh mới sau:** đóng gói sẵn bộ asset CC0 (ví dụ Kenney), agent tìm trong kho trước khi vẽ.
- Model mạnh cho agent, model nhỏ hoặc rẻ cho kiểm duyệt, phân loại và đặt tên.
- Hiển thị token và chi phí ước tính cho mỗi lượt.

## 5. Nhà cung cấp AI

### 5.1 Các cách kết nối

| Cách | Giai đoạn | Ghi chú |
|---|---|---|
| **BYOK: Google Gemini (AI Studio)** | 1 | Có gói miễn phí. ⚠️ Ở gói miễn phí, dữ liệu có thể được dùng để cải thiện sản phẩm, nên phải cảnh báo |
| **BYOK: OpenAI-compatible** (Base URL + key) | 1 | Bao phủ Agnes AI, OpenRouter, Groq, DeepSeek, Mistral, Ollama, LM Studio... |
| **BYOK: Anthropic, OpenAI** | 1 | Chất lượng agent cao |
| **Preset Agnes AI** | 1 | `https://apihub.agnes-ai.com/v1`. Agent: `agnes-3.0-pro`; việc phụ: `agnes-3.0-flash`; ảnh: `agnes-image-2.5-flash` (dùng base64). Không có TTS/STT. ⚠️ Gọi công cụ và CORS chưa có tài liệu, cần kiểm thử. Không dùng `agnes-2.5-flash` (ngừng ngày 30/11/2026) |
| **OpenRouter OAuth** ("Kết nối tài khoản") | 2 | Một lần đăng nhập dùng được nhiều model, có các model miễn phí |
| **Model local: Ollama / LM Studio** | 2 (desktop) | Miễn phí hoàn toàn, riêng tư, chạy không cần mạng |
| Đăng nhập gói tiêu dùng (Gemini/ChatGPT/Claude) | Không làm | Không có cách chính thức. Lấy lại token của CLI là vi phạm điều khoản. Chỉ tích hợp khi nhà cung cấp mở chương trình chính thức |

### 5.2 Lộ trình "miễn phí" được khuyến nghị
1. **Mặc định:** phụ huynh hoặc giáo viên tạo key Gemini miễn phí ở AI Studio. Có hướng dẫn từng bước bằng tiếng Việt ngay trong ứng dụng.
2. **Desktop, không mạng hoặc cần riêng tư:** Ollama với model nhỏ (chất lượng thấp hơn, có cảnh báo).
3. **Thay thế:** OpenRouter, dùng các model miễn phí (giới hạn tốc độ thấp), hoặc các chương trình dùng thử như Agnes AI.
4. Mọi tính năng không cần AI (kéo thả, chạy, lưu/mở `.sb3`) **luôn miễn phí và dùng được khi không có AI**.

### 5.3 Năng lực tự thích ứng

| Năng lực | Khi model không có |
|---|---|
| Gọi công cụ | Không cho chọn làm model agent |
| Nhìn ảnh | Bỏ bước kiểm tra bằng hình, chỉ kiểm tra qua biến |
| Sinh ảnh | Dùng LLM vẽ SVG hoặc lấy từ kho CC0 |
| TTS | Giọng của hệ điều hành/trình duyệt, hoặc bỏ lồng tiếng |
| STT | Web Speech API (Chrome có tiếng Việt) |

- **Danh sách model đã kiểm thử:** chạy bộ 20 yêu cầu mẫu với từng model và gắn nhãn *Rất tốt / Dùng được / Không khuyến nghị*.
- **Tên model không cố định trong code.** Danh sách model là file cấu hình cập nhật được, và có cảnh báo khi model sắp ngừng.

### 5.4 An toàn key và trẻ em
- ⚠️ API của các nhà cung cấp thường yêu cầu người đăng ký từ 18 tuổi, nên **phụ huynh hoặc giáo viên cài đặt AI** qua **Chế độ phụ huynh** có mã PIN. Ở đó họ quản lý key, model, hạn mức và chế độ quyền.
- Key đi **thẳng từ máy người dùng tới nhà cung cấp**. Relay (nếu cần cho CORS) chỉ chuyển tiếp, không lưu, không ghi log.
- Desktop lưu key bằng `safeStorage` của hệ điều hành. Web mã hóa key trong trình duyệt, có tùy chọn **"Không ghi nhớ"** cho máy dùng chung.
- Key được che khi hiển thị. **Không bao giờ** ghi key vào `.sb3`, log hay báo cáo lỗi (có test tự động kiểm tra).
- **Kiểm duyệt hai chiều:** bộ lọc local (miễn phí) → model rẻ của chính người dùng → bộ lọc an toàn của nhà cung cấp.
- Từ chối nhân vật có bản quyền và ảnh người thật, gợi ý trẻ tự sáng tạo nhân vật riêng.

## 6. Web app và desktop

| Tính năng | Web | Desktop |
|---|---|---|
| Kéo thả, chạy | ✅ | ✅ |
| `.sb3` | Tải lên/tải xuống, lưu trong trình duyệt (IndexedDB) | Mở/lưu trực tiếp, liên kết loại file `.sb3` |
| Offline | Một phần (PWA) | Đầy đủ (trừ AI đám mây) |
| AI | BYOK, OAuth; relay nếu cần CORS | BYOK, OAuth, **Ollama**; gọi từ main process (không vướng CORS) |
| Phần cứng | Web Serial/Bluetooth (Chromium) | Serial trực tiếp |
| Cập nhật | Tự động | electron-updater |

**Ký số bộ cài:** đăng ký **SignPath Foundation** (chương trình ký số miễn phí cho dự án mã nguồn mở). Nếu chưa được duyệt, phát hành bản chưa ký kèm hướng dẫn vượt cảnh báo SmartScreen.

## 7. Kiến trúc

```
packages/ (dùng chung)
  editor · agent · sb3-dsl · asset-pipeline · ai-providers · platform · i18n · compat-tests
        │                                         │
  apps/web (adapter: IndexedDB, relay)     apps/desktop (adapter: file, safeStorage, serial, Ollama)
        │                                         │
        └──────────── gọi thẳng nhà cung cấp AI ──┘
                (apps/relay: Cloudflare Worker, không trạng thái, chỉ khi cần CORS)
  apps/server: chỉ có từ giai đoạn 3 (tài khoản, lớp học, kho asset dùng chung)
```

Nguyên tắc: mã lõi không biết nó chạy trên web hay desktop. Mọi khác biệt nằm trong `platform`.

## 8. Cấu trúc repo

```
minidev/
├── apps/
│   ├── web/              # SPA + PWA
│   ├── desktop/          # Electron
│   ├── relay/            # Cloudflare Worker chuyển tiếp CORS (không lưu, không log)
│   └── server/           # (giai đoạn 3)
├── packages/
│   ├── editor/           # Fork TurboWarp scratch-gui (git subtree) + bảng AI
│   ├── agent/            # Vòng lặp agent, công cụ, todo, checkpoint, chế độ quyền
│   ├── sb3-dsl/          # DSL ⇄ khối, whitelist, kiểm tra hợp lệ (MIT, tự viết theo đặc tả .sb3)
│   ├── asset-pipeline/   # SVG (SVGO), resize/nén, xóa nền, tâm xoay, âm thanh
│   ├── ai-providers/     # Adapter + bảng năng lực + danh sách model (file cấu hình)
│   ├── platform/         # Interface + adapter web/desktop
│   ├── asset-library/    # Kho asset CC0 đóng gói sẵn + chỉ mục tìm kiếm
│   ├── i18n/
│   └── compat-tests/     # Nạp .sb3 vào scratch-vm GỐC (headless) trong CI
├── docs/
└── .github/workflows/
```

**Công cụ:** npm workspaces (đổi từ pnpm để không phải cài thêm công cụ; có thể thêm Turborepo khi số package tăng), TypeScript cho code mới, `node:test`, Playwright (web và Electron) từ giai đoạn 1. Bản fork **không** nằm trong workspaces: nó có `package-lock.json` và cách build Webpack 4 riêng (`npm ci --prefix packages/editor`). Bản fork hiện là bản sao tại một commit upstream (ghi trong `NOTICE.md`), chưa dùng git subtree.

## 9. Giấy phép

| Thành phần | Giấy phép |
|---|---|
| `editor`, `agent`, `apps/*` | **GPL-3.0** (đã xác minh: phần chỉnh sửa của TurboWarp scratch-gui là GPL-3.0; mã gốc scratch-gui là BSD-3-Clause, phải giữ thông báo bản quyền) |
| `compat-tests` (chỉ dùng khi phát triển) | Dùng `@scratch/scratch-vm` chính thức, **AGPL-3.0-only** (đã xác minh). Không đóng gói vào sản phẩm |
| `sb3-dsl`, `asset-pipeline` | MIT hoặc Apache-2.0, nếu tự viết hoàn toàn và chỉ dùng scratch-vm trong phần test |
| Kho asset | Chỉ dùng asset CC0 hoặc tự sản xuất |

Nên nhờ người có chuyên môn rà soát trước khi phát hành công khai.

## 10. Lộ trình

Giả định nhân lực: 2 lập trình viên full-stack, 1 designer hoặc chuyên gia giáo dục bán thời gian.

### Giai đoạn 0: Chuẩn bị (2 tuần)
- Xác minh giấy phép, thương hiệu, tên miền.
- Dựng monorepo và CI. Fork TurboWarp. **Build editor nguyên bản trên web và Electron.**
- Thêm thương hiệu MiniDev, tiếng Việt mặc định, khóa tính năng không tương thích.
- ✅ **Hoàn thành khi:** web và desktop chạy được; `.sb3` lưu ra mở được trên Scratch gốc; CI xanh.

### Giai đoạn 1: Prototype AI (5–6 tuần)
- `sb3-dsl` (đặc tả, parser, chuyển đổi, whitelist, kiểm tra hợp lệ) và `compat-tests`.
- `ai-providers`: Gemini, OpenAI-compatible (kèm preset Agnes), Anthropic, OpenAI.
- `agent`: công cụ đọc, sửa khối, chạy thử, đọc biến, chụp sân khấu, vẽ SVG, todo.
- Bảng AI: chat, danh sách việc, xem trước khối dạng "mờ", Chấp nhận/Hoàn tác. Màn hình cài đặt AI có Chế độ phụ huynh cơ bản.
- Relay CORS (nếu cần).
- Kiểm thử Agnes: gọi công cụ, CORS, sinh ảnh base64.
- Thử với 5–10 trẻ.
- ✅ **Hoàn thành khi:** ít nhất 70% trong 20 yêu cầu mẫu tạo ra project chạy đúng và mở được trên Scratch gốc, với ít nhất một model miễn phí.

### Giai đoạn 2: MVP (3–4 tháng)
- Chế độ lập kế hoạch, chế độ quyền, checkpoint, ghi chú project, các mức trợ giúp.
- Kho asset CC0, model sinh ảnh (tùy chọn), xóa nền, hiệu ứng âm thanh, lồng tiếng, nhập bằng giọng nói.
- OpenRouter OAuth, Ollama (desktop), giới hạn chi tiêu, bảng model đã kiểm thử, kiểm duyệt hai chiều.
- Desktop Windows: mở file trực tiếp, offline, auto-update, ký số.
- Beta kín với 1–2 trường hoặc trung tâm.

### Giai đoạn 3: Ra mắt và bản cho trường học (2–3 tháng)
- `apps/server` (mở mã nguồn): tài khoản, lớp học, key của giáo viên dùng chung cho lớp, bảng điều khiển giáo viên, kho asset cộng đồng đã kiểm duyệt.
- Giáo án theo sách giáo khoa Tin học 4–5. Desktop macOS và Linux, bộ cài MSI.
- Chính sách quyền riêng tư và điều khoản theo luật bảo vệ dữ liệu cá nhân của Việt Nam.

### Giai đoạn 4: Mở rộng
- Khối ⇄ Python, phần cứng (micro:bit, Yolo:bit), khối AI lúc chạy (tùy chọn), MCP server "văn bản ⇄ `.sb3`", tối ưu cho máy tính bảng.

## 11. Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Gói miễn phí của nhà cung cấp thay đổi hoặc bị cắt | Hỗ trợ nhiều nhà cung cấp, có Ollama làm dự phòng, danh sách model cập nhật được |
| Model miễn phí yếu làm agent chạy sai | Bảng model đã kiểm thử, giới hạn tính năng theo năng lực, DSL kèm kiểm tra hợp lệ và tự sửa |
| AI làm hết thay trẻ | Các mức trợ giúp, chế độ gia sư, giáo viên khóa được |
| `.sb3` không tương thích | Whitelist, compat-tests trong CI |
| Lộ key, nội dung không phù hợp | Chế độ phụ huynh, lưu trữ an toàn, không log key, kiểm duyệt hai chiều |
| Bản fork khó bảo trì | Hạn chế sửa lõi, dùng git subtree, code mới nằm trong package riêng |

## 12. Nhật ký giai đoạn 0 (2026-11-28)

**Đã xong và đã kiểm chứng trên máy (Windows 11, Node 22.20):**
- Monorepo: `apps/desktop`, `packages/editor`, `packages/compat-tests`, `scripts/`, `assets/brand/`.
- Editor: TurboWarp scratch-gui (commit `9b2be3c`), build production thành công.
- Thương hiệu: tên MiniDev, logo và icon, manifest, tiêu đề trang, màu tím mặc định, trang quyền riêng tư của MiniDev, ẩn nút góp ý và link báo lỗi trỏ tới TurboWarp.
- Tiếng Việt mặc định (không theo ngôn ngữ trình duyệt; vẫn đổi được trong menu hoặc `?locale=`).
- Khóa tương thích (`src/lib/minidev/compat-lock.js`): 30 FPS, không nội suy, 480×360, giới hạn clone/hàng rào của Scratch, ẩn extension TurboWarp/custom/gallery, từ chối custom extension trong project. File lưu ghi `meta.platform.name = "MiniDev"`.
- Quyền riêng tư: biến đám mây tắt mặc định (trước đây kết nối máy chủ TurboWarp).
- Desktop: Electron 45, phục vụ editor qua giao thức `minidev://`, link ngoài mở bằng trình duyệt. Smoke test mở app thật, chụp màn hình: **đạt**.
- Kiểm thử tương thích: 7/7 **đạt**. Project lưu bằng MiniDev qua được bộ kiểm tra `scratch-parser`, chạy đúng trên `@scratch/scratch-vm` chính thức. Đã thử tắt khóa: 2 test khóa báo lỗi đúng như mong đợi.
- Test desktop (chặn đường dẫn thoát khỏi thư mục editor): 3/3 **đạt**.
- CI GitHub Actions (`.github/workflows/ci.yml`): build, test tương thích, smoke test desktop trên Windows. **Chưa chạy thật** vì repo chưa có remote.

**Còn lại / ghi chú:**
- Chưa commit (chờ chủ dự án đồng ý), chưa có remote GitHub.
- Kiểm tra nhãn hiệu và tên miền "MiniDev" (việc của chủ dự án).
- Một số chuỗi của TurboWarp chưa có tiếng Việt ("Settings", "Addons", "Find"...). Bổ sung trong `src/lib/minidev/translations.js`.
- Project nhập từ ngoài có thể dùng khối của extension "TurboWarp Blocks" (`tw`), vốn được tích hợp sẵn nên không bị chặn khi nạp. Bộ kiểm tra hợp lệ ở giai đoạn 1 sẽ cảnh báo trước khi lưu.
- Comment cấu hình TurboWarp trong project nhập vào vẫn được giữ nguyên khi lưu. Scratch bỏ qua nó (chỉ là comment), nhưng có thể dọn ở giai đoạn 1.
- Trang player (`index.html`) vẫn là trang chủ kiểu TurboWarp. Web chuyển `/` sang `editor.html` qua `_redirects` (Cloudflare Pages).
- Chưa đóng gói bộ cài desktop (electron-builder, ký số): giai đoạn 2.

## 13. Nhật ký giai đoạn 1

**2026-11-28: phần 1/4, thư viện `@minidev/sb3-dsl` (xong, đã kiểm thử)**
- DSL theo cú pháp scratchblocks tiếng Anh (AI dùng, trẻ không nhìn thấy). Đặc tả: `docs/DSL.md`.
- Danh mục 128 khối (Chuyển động, Hiển thị, Âm thanh, Sự kiện, Điều khiển, Cảm biến, Phép toán, Biến, Danh sách, Bút vẽ), cũng chính là whitelist.
- Biên dịch text → khối `.sb3`, dịch ngược khối → text, kiểm tra tên trang phục/âm thanh/nhân vật, lỗi có số dòng và gợi ý.
- Hàm làm việc trên project: đọc, thêm, thay, xóa script; `validateProject` phát hiện khối/extension Scratch không có.
- Test: 14 test đơn vị (mọi khối trong danh mục đều chuyển hai chiều ổn định) và 4 test chạy chương trình DSL trên scratch-vm chính thức, kiểm tra đúng kết quả.
- CI GitHub Actions: đạt cả 2 job (build/test trên Ubuntu, smoke test desktop trên Windows).
- Đổi so với kế hoạch: viết bằng JavaScript (ESM + JSDoc) thay vì TypeScript, để editor (Webpack 4) dùng trực tiếp được mà không cần thêm bước build.

**Tiếp theo:** phần 2 `ai-providers` (Gemini, OpenAI-compatible kèm preset Agnes, Anthropic, OpenAI), phần 3 `agent` (vòng lặp, công cụ, chạy thử), phần 4 bảng AI trong editor.

**2026-11-28: phần 2/4, thư viện `@minidev/ai-providers` (xong, đã kiểm thử với Gemini thật)**
- Một giao diện chung (chat + gọi công cụ + ảnh đầu vào) cho Gemini, các API chuẩn OpenAI (Agnes, OpenAI, OpenRouter, Ollama, tùy chọn khác) và Anthropic. Danh sách nhà cung cấp và model nằm trong `src/presets.js` (dữ liệu, dễ cập nhật).
- **Đổi so với kế hoạch:** tự viết adapter bằng `fetch` thay vì dùng Vercel AI SDK. Lý do: editor dùng Webpack 4 không đọc được cú pháp của SDK mới; cần kiểm soát chính xác việc gửi lại "chữ ký suy nghĩ" của Gemini 3; không thêm phụ thuộc nào.
- Lỗi được phân loại (sai key, hết hạn mức, quá tải, hết thời gian, bị chặn...) để giao diện hiện thông báo dễ hiểu cho trẻ; key luôn được xóa khỏi thông báo lỗi; key Gemini gửi qua header, không nằm trong URL.
- Thời gian chờ tối đa mỗi request (mặc định 90 giây); tự thử lại khi quá tải; **model dự phòng** và ghi nhớ model đang quá tải 10 phút.
- Kiểm thử thực tế với key Gemini (2026-11-28): `gemini-flash-latest` (bản 3.8) đang trả lỗi 503 "high demand" hoặc treo > 80 giây; `gemini-3.5-flash` với mức suy nghĩ "low" trả lời trong ~2–4 giây; các model `gemini-2.5-*` không còn cho người dùng mới. Thứ tự mặc định: `gemini-3.5-flash` → `gemini-flash-latest`; model phụ `gemini-flash-lite-latest`.
- Test: 15 test đơn vị (fetch giả), 3 test live với Gemini thật (`npm run test:live`, chỉ chạy khi có `GEMINI_API_KEY` trong `.env`), gồm vòng gọi công cụ hai lượt.

**2026-11-28: phần 3/4, `@minidev/agent` (xong, đã chạy với Gemini thật)**
- Vòng lặp agent làm việc trên **bản nháp**; chế độ "hỏi trước" (accept/reject) và "tự làm"; điểm khôi phục và hoàn tác; chế độ gợi ý (chỉ đọc). Tài liệu: `docs/AGENT.md`.
- 12 công cụ: bản đồ project, đọc script, tìm liên kết, thêm/thay/xóa script, tạo nhân vật và trang phục bằng SVG (có kiểm tra an toàn), chạy thử project, kế hoạch, ghi chú project, hỏi lại.
- Trí nhớ: bản đồ project dựng lại mỗi lượt, phát hiện thay đổi trẻ tự làm, ghi chú lưu trong `.sb3`, nén hội thoại (rút gọn rồi tóm tắt bằng model phụ). Thêm vào `sb3-dsl`: `projectMap`, `findReferences`, `diffProjects`.
- **Phát hiện khi chạy thật (2026-11-28):**
  - Gói miễn phí Gemini: `gemini-3.5-flash` chỉ **5 request/phút và 20 request/ngày**. Đã xử lý: tự chuyển model khi hết hạn mức ngày, chờ thay vì báo lỗi khi bị giới hạn theo phút, tự học giới hạn để giãn request. Thứ tự: `gemini-3.5-flash` → `gemini-flash-lite-latest` → `gemini-flash-latest`.
  - Gemma 4 qua Gemini API: lỗi hoặc không trả lời trong 60 giây; chưa dùng.
  - Prompt được chỉnh để gọi nhiều công cụ trong một lượt: từ **11 lượt gọi / 88 giây** xuống **2 lượt gọi / ~3 giây** mỗi yêu cầu.
  - Chạy thử trong Node không có renderer (chạm cạnh, va chạm không hoạt động): bộ chạy thử cảnh báo để AI không "sửa" nhầm. Editor (phần 4) sẽ chạy thử có renderer.
  - Chất lượng: `gemini-3.5-flash` viết đúng yêu cầu "đổi trang phục khi chạm cạnh"; Flash-Lite đổi trang phục mỗi bước và không chạy thử. Cần bộ 20 yêu cầu mẫu để đo chất lượng từng model (giai đoạn 1, trước khi phát hành).
- Test: 13 test agent (model giả), 2 test chạy thử trên scratch-vm chính thức, 1 test live 2 lượt với Gemini (đạt: giữ script trẻ tự viết, tạo nhân vật táo, biến điểm, `.sb3` hợp lệ).

**Tiếp theo:** phần 4, bảng AI trong editor (cài đặt nhà cung cấp và key, chat, kế hoạch, xem trước/chấp nhận, hoàn tác, chạy thử có renderer, hồ sơ người dùng).

**2026-11-28: phần 4/4, bảng "Bạn AI" trong editor (xong, đã chạy đầu-cuối với Gemini thật trong app desktop)**
- Bảng bên phải sân khấu (thu gọn được). Hiện: kế hoạch, các bước AI đang làm bằng lời dễ hiểu, câu trả lời có gạch đầu dòng/chữ đậm, thẻ "Thay đổi đã sẵn sàng" với nút **Dùng thay đổi này / Không, cảm ơn**, nút **Hoàn tác**, nút **Dừng**, đếm ngược khi bị giới hạn tốc độ, thông báo lỗi thân thiện (sai khóa, hết lượt miễn phí, mất mạng...).
- Cài đặt AI (cho phụ huynh/giáo viên, có thể khóa bằng PIN): nhà cung cấp, khóa API, model, chế độ hỏi trước/làm luôn, mức trợ giúp (làm cùng/chỉ gợi ý), tuổi của trẻ, nút kiểm tra kết nối.
- Khóa API: desktop mã hóa bằng hệ điều hành (Electron safeStorage, qua preload); web lưu trong trình duyệt, có tùy chọn chỉ giữ trong phiên cho máy dùng chung.
- Chạy thử trong editor dùng VM ẩn **có renderer**, nên chạm cạnh/va chạm kiểm tra được; WebGL được giải phóng sau mỗi lần chạy.
- Cửa sổ hẹp (< 1500 px): sân khấu tự chuyển cỡ nhỏ khi mở bảng. Đang tải project thì khóa ô nhập (tránh áp thay đổi vào nhầm project).
- Kiểm thử: test host đọc/ghi project trên VM của MiniDev; smoke test desktop kiểm tra có bảng AI và trang không bị tràn; test đầu-cuối thật (`MINIDEV_E2E_PROMPT`, chỉ chạy trên máy có khóa): gõ yêu cầu → Gemini viết khối, vẽ nhân vật táo → chấp nhận → khối xuất hiện trong vùng làm việc (7–99 giây tùy giới hạn miễn phí).
- Gemini gọi trực tiếp từ app được (không bị CORS chặn).

**Còn mở sau giai đoạn 1:**
- Hạn mức miễn phí Gemini rất thấp (khoảng 20 lượt/ngày mỗi model): một buổi học dùng hết. Cần: nhớ model đã hết lượt qua các lần mở app; cho phép đổi model giữa lượt khi hết hạn mức; hướng dẫn phụ huynh các lựa chọn khác (OpenRouter, Agnes...).
- Bộ 20 yêu cầu mẫu để chấm chất lượng từng model (Flash-Lite yếu hơn rõ rệt).
- Xem trước khối dạng "mờ" trước khi chấp nhận (hiện là danh sách thay đổi); nhập bằng giọng nói; lưu lịch sử chat theo project; đặt tên khối bằng ngôn ngữ của trẻ trong câu trả lời.
- ESLint của editor còn báo lỗi định dạng (độ dài dòng, JSDoc) ở các file MiniDev mới.

**2026-11-28: thử Agnes AI (khóa trong `.env`)**
- Khóa xem được 13 model. `agnes-3.0-pro`, `agnes-2.5-pro-theta`: "Insufficient user quota" (cần số dư). `agnes-3.0-flash`, `agnes-2.5-flash`: chạy, **gọi công cụ đúng** (vòng 2 lượt ~1,2 giây với 3.0 Flash).
- Preset Agnes: `agnes-3.0-pro` → `agnes-3.0-flash` (tự chuyển khi hết số dư); trạng thái "đã kiểm thử". Lỗi 403 "insufficient quota" giờ được hiểu là hết hạn mức, không phải sai khóa.
- Agent đầy đủ (2 lượt, có sửa tay ở giữa): **đạt**. Agnes Flash viết sai khối nhiều hơn Gemini nhưng tự sửa nhờ thông báo lỗi của DSL; cần 5–9 lần gọi/lượt (~80–90 giây), ~82 nghìn token đầu vào cho 2 lượt. Lượt đầu trả lời bằng tiếng Anh → đã thêm lời nhắc ngôn ngữ vào mỗi yêu cầu.
- Trong app desktop: **đạt**, ~9 giây, không bị CORS chặn, trả lời tiếng Việt. Còn lỗi nhỏ về chất lượng: xoay 180° mà không đặt kiểu xoay trái-phải (robot lộn ngược).
- Sửa thêm: kế hoạch hiện "undefined" khi model gửi sai định dạng (giờ nhận cả chuỗi và các tên trường khác).

**2026-11-28: Devi, khung chat co giãn, bỏ Ollama, kiểm tra các nhà cung cấp**
- Trợ lý AI tên **Devi** (giao diện và lời giới thiệu của AI).
- Khung chat **kéo giãn** bằng mép trái (chuột, cảm ứng, phím mũi tên; nhấp đúp về cỡ mặc định), từ 280 px tới **tối đa 50% cửa sổ**, nhớ độ rộng đã chọn.
- **Bố cục responsive** (`lib/minidev/ai/panel-layout.js`, có test): khung chat thành cột khi đủ chỗ (sân khấu lớn nếu vừa, nếu không thì nhỏ), nổi lên trên editor khi không đủ; khi đóng là thanh mỏng hoặc nút tròn. Vùng khối lệnh được co tới 480 px. Đo trong app ở 1024–1920 px: không tràn trang, khung chat ≤ 50%. Editor Scratch cần tối thiểu 1024 px chiều ngang (dưới mức đó trang cuộn ngang; điện thoại không được hỗ trợ). Kiểm tra bố cục chạy trong CI.
- **Bỏ Ollama** (mô hình chạy trên máy): không phù hợp với học sinh (cần máy mạnh, cài đặt phức tạp, chất lượng thấp). Thay cho mục "Model local" trong kế hoạch.
- **Kiểm tra các nhà cung cấp:** cả 5 (Gemini, Agnes, OpenAI, Anthropic, OpenRouter) đều cho gọi trực tiếp từ app và bản web (CORS) — không cần máy chủ trung gian. Gửi khóa sai → đều báo "sai khóa" (sửa: Gemini trả 400 cho khóa sai). Có khóa thật: Gemini (`gemini-flash-lite-latest` tốt; `gemini-3.5-flash` hết 20 lượt/ngày; `gemini-flash-latest` quá tải khi gọi công cụ) và Agnes (`agnes-3.0-flash` tốt; model pro cần số dư). Chưa thử gọi thật OpenAI/Anthropic/OpenRouter (chưa có khóa).
- Cài đặt: nút **"Tải danh sách model"** (chỉ model gọi được công cụ, model miễn phí lên đầu; OpenRouter 409, Gemini 32, Agnes 8); nhà cung cấp không có model mặc định thì bắt buộc chọn model.

**2026-11-28: ưu tiên model miễn phí; Devi vẽ hình bằng model ảnh**
- **Model miễn phí trước**: OpenRouter điền sẵn `openrouter/free` (bộ định tuyến chọn model miễn phí, hỗ trợ gọi công cụ) và khi chạy tự thêm tối đa 5 model miễn phí gọi được công cụ đang có; Agnes: `agnes-3.0-flash` → `agnes-2.5-flash` → `agnes-3.0-pro`; Gemini: mọi model chữ trong preset đều thuộc gói miễn phí. OpenAI/Anthropic không có model miễn phí. Ô Model trong Cài đặt **điền sẵn** model nên dùng (lưu là "mặc định" để sau này cập nhật được).
- **Vẽ hình bằng model ảnh** (`ai-providers/src/images.js`): ba kiểu gọi (Gemini, Agnes `/images/generations`, OpenRouter chat có đầu ra ảnh). Dịch vụ ảnh thử mọi model ảnh của mọi nhà cung cấp đã có khóa, **miễn phí trước**, model trả phí chỉ khi phụ huynh cho phép; model lỗi/bận được nghỉ và chuyển model khác; không có model nào thì Devi tự vẽ SVG.
- Thực tế (2026-11-28): Agnes `agnes-image-2.5-flash` / `2.1-flash` / `2.0-flash` vẽ miễn phí (~11–45 giây); Gemini không có gói miễn phí cho ảnh ("limit: 0"); OpenRouter không có model ảnh miễn phí.
- Xử lý ảnh (`agent/src/image-tools.js`, thuần pixel, có test; canvas trong editor): nhân vật — xóa nền bằng loang từ viền (giữ phần trắng bên trong như mắt), cắt sát, tối đa 280 px ở độ phân giải gấp đôi, PNG; phông nền — cắt 4:3, 960×720, JPEG. Lời mô tả được thêm phong cách chung (hoạt hình phẳng, viền đậm, màu tươi, nền trắng) để các hình hợp nhau.
- Công cụ `create_sprite` / `add_costume` nhận `picture` (mô tả) hoặc `svg`; `make_current` để hiện ngay phông/trang phục mới. Thay đổi trang phục/phông nền giờ được tính là thay đổi (trước đây một lượt chỉ thêm phông nền bị bỏ qua) và hiện trong thẻ thay đổi.
- Kiểm thử: PNG ở độ phân giải gấp đôi mở được trên scratch-vm chính thức; test live vẽ hình bằng Agnes; thử đầu-cuối trong app: mèo phi hành gia (139 giây) và rừng cổ tích + rồng con (33 giây), nền nhân vật được xóa sạch.

**2026-11-29: đếm giây, tối ưu thời gian vẽ, trang phục bằng AI theo quy tắc sprite sheet, nhân vật TeRa**
- **Đếm giây** cho mọi bước phải chờ: khung chat hiện "N giây (tổng M giây)" khi Devi làm việc và "Hoàn thành trong N giây" khi xong; thanh Devi trong tab Trang phục hiện "Đang vẽ... N giây" và "Vẽ xong trong N giây".
- **Thời gian vẽ** (đo với `agnes-image-2.5-flash`, mỗi kiểu 2 lần): tiếng Việt 11,0–11,7 giây; tiếng Anh 10,6–12,3 giây; có ảnh tham chiếu 11,0–11,4 giây → ngôn ngữ và độ dài mô tả không làm nhanh hơn; mỗi ảnh ~11 giây cố định. Vẫn dịch sang tiếng Anh (model làm theo tốt hơn; lời nhắn cho trẻ giữ tiếng Việt). Tăng tốc thật: **vẽ song song** mọi hình trong một lượt của Devi.
- **Tab Trang phục có "✨ Devi vẽ"**: "Trang phục mới" (tư thế mới để làm hoạt ảnh) và "Sửa trang phục này" (viết nhận xét, vd "đổi kính thành màu đỏ"); xem trước rồi "Dùng hình này / Không, cảm ơn"; hoàn tác lần sửa. Trang phục đang chọn được gửi làm **ảnh tham chiếu** để nhân vật đồng nhất (đã thử: tư thế nhảy và kính đỏ vẫn đúng TeRa). Devi trong khung chat cũng dùng trang phục hiện tại làm tham chiếu khi thêm trang phục cho nhân vật có sẵn.
- **Quy tắc Sprite Sheet** (`agent/src/sprite-rules.js`, có test), áp dụng mỗi lần tạo/sửa trang phục: ô (cell) đồng nhất giữa các frame (frame mới giữ đúng ô, bố cục và pivot của frame tham chiếu; nhân vật mới ô 256×256 — lũy thừa của 2); pivot (0,5; 1,0) cho nhân vật, (0,5; 0,5) cho hiệu ứng/đạn; lề 4 px; không cắt frame (trimmed = false); PNG 32-bit RGBA, alpha sạch; side view hướng E, lật bằng code (kiểu xoay trái-phải), không lật khi nhân vật bất đối xứng; tên `{category}_{entity}_{action}_{direction}_{frame}` (vd `char_tera_jump_S_01`), frame cùng hành động/hướng nằm liền nhau theo thứ tự. Phông nền giờ là PNG.
- **Nhân vật mặc định TeRa**: cô bé chibi đội mũ trùm tai thỏ, tóc nâu dài, tai nghe tím-xanh, áo hoodie trắng (theo bản thiết kế 8 hướng của người dùng). 2 frame PNG 256×256 `char_tera_idle_S_01`, `char_tera_wave_S_01` (tâm ở chân, bitmapResolution 2), vẽ bằng Agnes image rồi cắt nền và đặt vào ô theo luật sprite sheet.
- Sửa lỗi phát hiện khi thử: bảng vẽ không cập nhật sau khi sửa trang phục (giờ thay bằng trang phục mới cùng chỗ); addon "thư mục" của TurboWarp thay `reorderCostume` khiến trang phục không di chuyển (giờ di chuyển trên sprite); `ImageBitmap` đã đóng báo kích thước 0.

**2026-11-30: xem trước thay đổi của Devi ngay trong vùng kéo thả, chú thích giải thích code, TeRa mới**
- **Chú thích trong DSL**: `move (10) steps // Mỗi lần lặp đi 10 bước` → comment Scratch gắn vào khối (đặt bên phải đoạn khối, mở sẵn); dịch ngược cũng giữ chú thích; mở được trong Scratch gốc (compat test). Devi được dặn luôn chú thích khối mũ và các khối khó hiểu bằng ngôn ngữ của bé (< 80 ký tự).
- **Xem trước (chế độ hỏi trước)**: thay đổi hiện ngay trên vùng kéo thả: đoạn khối mới **mờ, viền tím nét đứt**; đoạn cũ sẽ bị thay/xoá **viền đỏ**; đoạn mới thay đoạn nào thì đặt **ngay bên phải** đoạn cũ với nhãn "thay đoạn bên trái" / "đoạn này sẽ BỊ THAY". Tự thu phóng để thấy hết, trả lại mức phóng của bé sau đó. Mỗi nhân vật có thay đổi có nút "Xem".
- **▶ Chạy thử** trước khi quyết định: nạp đúng bản nháp (không nhãn, không mờ) rồi bấm cờ xanh; "■ Dừng chạy thử" quay lại xem trước. "Không, cảm ơn" trả project cũ.
- Agent ghi `scriptLog` (thêm / thay đoạn nào / xoá) cho từng lượt; danh sách thay đổi ghi "Thay N đoạn khối của TeRa" thay vì "thêm + xoá".
- **TeRa mới** theo bản thiết kế của người dùng (xem mục nhân vật mặc định ở trên).

**2026-11-30 (2): lớp học 35-50 máy dùng chung AI; chú thích gọn hơn; đánh giá thư viện Python→Scratch**
- **Điều tiết request** (`ai-providers/src/pacing.js`), chạy độc lập trên từng máy (không cần máy chủ riêng):
  - Yêu cầu đầu tiên sau lúc nghỉ chờ ngẫu nhiên 0-2 s: cả lớp bấm "Gửi" cùng lúc vẫn đến máy chủ rải đều trong ~2 s.
  - Mỗi máy: các request cách nhau ≥ ~1 s (ngẫu nhiên 0,75-1,25×), tối đa 2 request cùng lúc (ảnh: cách ~2 s, tối đa 2).
  - Thích nghi: mỗi lần máy chủ báo bận / quá tải thì khoảng cách nhân đôi (tới 20 s), mỗi lần thành công giảm dần về bình thường.
  - Chờ sau lỗi = backoff mũ có "jitter" ngẫu nhiên: thử lại cùng model sau 1-2 s, 2-4 s...; model bận nghỉ ngẫu nhiên 20 s-3 phút (trước đây 10 phút → hết model rất nhanh khi cả lớp dùng). Retry-After của máy chủ được tôn trọng, cộng thêm phần ngẫu nhiên.
  - Chờ tối đa 150 s thay vì báo lỗi; bé thấy "Nhiều bạn đang dùng AI cùng lúc, Devi đang xếp hàng chờ đến lượt: N giây...".
  - Test mô phỏng 45 máy (`pacing.test.js`): bấm cùng lúc thì rải > 1,5 s; sau "busy" các máy thử lại rải > 15 s, không giây nào quá 6 máy, máy nào cũng nhận được trả lời.
- **Chú thích**: chỉ chú thích khối mũ và các cụm lệnh quan trọng (vòng lặp, điều kiện, gửi tin nhắn), khoảng 1-3 chú thích mỗi đoạn; không chú thích khối đơn giản.
- **Thư viện Python→Scratch**: không dùng. `scratch` (PyPI, 1.0.0, 2017) chỉ nói chuyện với Scratch 1.3 qua "remote sensors", không tạo khối. `pystage` chuyển **ngược** sb3→Python (và là thư viện game Python kiểu Scratch), không tạo .sb3. Cách hiện tại (DSL khớp 1-1 với khối, danh sách trắng 128 khối, kiểm tra từng dòng, test trên scratch-vm gốc) chính xác hơn.

**2026-11-30 (3): khối tự tạo (My Blocks) và kiểm tra lỗi cấp project — học từ goboscript, giữ DSL riêng**
- Đánh giá goboscript: ngôn ngữ riêng (không phải Python), AI ít biết; biên dịch cả project từ file nên không sửa từng đoạn được; struct/hàm sinh khối khó đọc cho trẻ; không có gói npm; tác giả đánh dấu project do AI làm. → Không tích hợp, chỉ học 2 điểm mạnh.
- DSL hỗ trợ `define tên (số) <đúng/sai>` (+ `run without screen refresh`) và lời gọi; biên dịch thành khối My Blocks thật, đọc ngược không mất gì; chạy đúng trên scratch-vm gốc (compat test).
- Viết lại định nghĩa giữ nguyên id đầu vào (lời gọi ở đoạn khác vẫn chạy); đổi tên → cảnh báo "FIX NOW" chỉ rõ đoạn cần sửa; xoá định nghĩa còn được gọi → từ chối.
- `checkProject`: tin nhắn gửi mà không ai nhận / nhận mà không ai gửi, biến dùng mà không bao giờ đặt giá trị, khối tự tạo không dùng, lời gọi khối không còn. Devi nhận các cảnh báo MỚI sau mỗi lần viết code và được dặn sửa lỗi thật.
- Lỗi AI hay gặp nhất (thử thật với Agnes): quên ngoặc quanh số trong phép tính `(0 - (độ cao))`. Parser nay chấp nhận số trần khi dòng không khớp nguyên văn (`days since 2000` vẫn đúng), và gợi ý "đặt cả biểu thức trong ngoặc" khi thiếu ngoặc ngoài.
- Sửa lỗi: chạy thử (run_project) trong editor không nạp được trang phục PNG (TeRa mới) → máy ảo chạy thử nay gắn BitmapAdapter như sân khấu thật.

**2026-11-30 (4): đối chiếu với scratch-blocks chính thức, thêm 9 khối ẩn chạy được**
- scratch-blocks (bản TypeScript, 28/11/2026) định nghĩa 171 khối. Câu chữ DSL khớp 112/112 khối có câu chữ chính thức (5 khác biệt chỉ là biểu tượng ↻ ↺ cờ %).
- 43 khối "thiếu": 23 đã có sẵn (menu, khối bóng, số/chữ/màu, khối tự tạo, tham số, biến); 9 khối Scratch 2 không làm gì trong Scratch 3 (scroll, stretch, hide all sprites, user id, align scene...) — **không thêm** vì AI dùng sẽ gây lỗi ngầm; 2 khối VM không chạy được (`data_listindexall/random`) — không thêm.
- **Thêm 9 khối** chạy thật trong scratch-vm chính thức nhưng bị Scratch ẩn khỏi hộp khối: `while`, `for each`, `all at once`, `counter` / `increment counter` / `clear counter`, `when this sprite touches`, `loud?`, `online?`. Danh mục: 137 khối. Bảng tra cho AI xếp chúng vào mục "Extra blocks" và dặn ưu tiên khối thường. Hộp khối MiniDev cũng hiện chúng để bé tìm được khối Devi dùng. Compat test chạy chúng trên scratch-vm gốc.

**2026-11-30 (5): giảm số lần gọi AI — đo bằng bộ 10 yêu cầu mẫu (Agnes, miễn phí)**
| | Trước | Sau (trung bình 2 lần đo) |
|---|---|---|
| Đúng | 9/10 | **10/10** (cả 2 lần) |
| Lần gọi AI / yêu cầu | 3,7 | **2,05** |
| Thời gian / yêu cầu | 25,8 s | **17 s** |
| Lỗi công cụ / 10 yêu cầu | 10 | **3,5** |
- Trả lời luôn khi làm việc (`reply`): code đúng, không cảnh báo thì kết thúc lượt, không gọi thêm.
- Tự sửa lỗi vặt không cần hỏi lại AI: thiếu `then`, thừa `end`, `-(x)`, `((x))`, biến viết `[x v]` trong ô số, lựa chọn viết `(wave)`, số trần, phép tính dính liền `(-1*(x))`, phép tính thiếu ngoặc ngoài, khối/biến nằm trong chữ `[Chào (answer)]` (lỗi ngầm: Scratch sẽ nói nguyên chữ) → `join`; cách viết tự nhiên `set direction to`, `when key (space v) pressed`, `wait (0.3)`.
- Gửi kèm code của project nhỏ (khỏi bước đọc); không bước nào chỉ để lập kế hoạch/ghi chú; nhận tên tham số viết nhầm; temperature 0,2; nhắc một lần khi AI nói "xong" mà chưa làm gì hoặc code bị từ chối mà chỉ trả lời bằng lời.
- Bộ đo: `npm run bench:agent -w @minidev/compat-tests -- agnes <nhãn>`.

**2026-11-30 (6): bộ đo độ chính xác 25 yêu cầu** — xem `docs/BENCHMARK.md`. Agnes 92% (→100% sau 2 sửa cuối), Gemini 100%; hành vi kiểm trên scratch-vm chính thức. Mục tiêu giai đoạn 1 (≥70%) đạt.

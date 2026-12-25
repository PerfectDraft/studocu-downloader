# Handoff — Studocu & Scribd PDF Downloader (Chrome Extension)

> Tài liệu bàn giao cho session/agent tiếp theo. Cập nhật: 2026-12-25.

## Tổng quan

Chrome extension (Manifest V3) tải tài liệu **Studocu** và **Scribd** ra PDF qua flow
`window.print()` → Save as PDF. Chạy từ tab thật của browser (Scribd trả "Client Challenge"
cho server-side fetch thường, nên phải inject vào tab).

- **Vị trí project:** `D:\UET\ProjectVibeCode\studocu-downloader` (đã chuyển từ `D:\Downloads\studocu-downloader`)
- **GitHub:** https://github.com/PerfectDraft/studocu-downloader (PUBLIC)
- **Version hiện tại:** 1.2.1 — tag `v1.2.1` → commit `e0d4fae`
- **Release:** `v1.2.1 — Scribd print fixes`, asset `studocu-downloader-v1.2.1.zip`
- **Tài khoản gh:** `PerfectDraft` (gh v2.92.0, HTTPS)

## Cấu trúc

| File | Vai trò |
|---|---|
| `manifest.json` | MV3, version 1.2.1, KHÔNG có content_scripts — inject qua popup |
| `popup.js` | Popup UI; inject `download.js` bằng `chrome.scripting.executeScript` (`files: ['download.js']`, `world: 'MAIN'`) tại ~dòng 256 |
| `download.js` | MAIN-world downloader: pipeline Scribd + Studocu, các fix bên dưới |
| `popup.html` / `popup.css` | UI popup, badge version đọc từ `chrome.runtime.getManifest()` |
| `devtools_snippet.js` | Snippet console độc lập (có Scribd support) để test nhanh không cần extension |
| `CHANGELOG.md` | 1.0.0 → 1.2.1 |
| `README.md` | "Current version: 1.2.1" |

## Pipeline Scribd (tóm tắt)

1. Phát hiện trang theo 4 chiến lược, tìm URL JSONP trang:
   `https://html.scribdassets.com/{docHash}/pages/{n}-{hash}.jsonp` (gzip)
2. Fetch JSONP từng trang **từ trong tab** (plain `fetch(url)`, KHÔNG credentials) → parse
   phần HTML sau dấu `(` (slice `start + 1`) — trong đó có `newpage` div với `text_layer` + `image_layer`.
3. Inject HTML vào trang, copy CSS của document, sửa `<img orig="...">` → `src`.
4. Kích thước trang 902×1167px; `text_layer` dùng tọa độ scale 5x.
5. In → PDF.

## Các fix quan trọng (đã verify)

### 1. Truncation — chỉ in ~20% đầu trang (v1.2.1, commit `b18ee8a`)
Chrome print rasterizer fragment theo geometry **chưa transform** của `text_layer`
(`paint transform: scale(0.2)`) → clip các span vượt page height.
**Fix:** đổi transform `scale()` thành layout `zoom` (đọc scale từ computed matrix).
Verify bằng headless Chrome print-to-pdf: transform → 7 trang, yMax=162pt, ~500 ký tự/trang;
zoom → 5 trang, yMax=821pt, ~2200 ký tự/trang.

### 2. Trang trắng cuối (v1.2.0/1.2.1)
`page-break-after: always` đặt trên universal selector → trang thừa.
**Fix:** chỉ đặt trên `.scribd-page` + reset `:last-child`.

### 3. Double-inject `EXT_VERSION` (commit `e0d4fae`)
MAIN world script có thể bị inject 2 lần; top-level `const` re-declare → throw
`Identifier 'EXT_VERSION' has already been declared`.
**Fix:** chuyển const vào trong IIFE.
Lưu ý: nếu user vẫn thấy lỗi này trong DevTools sau fix → khả năng cao là **entry cũ**
trong console/stack. Clear console ("Xoá tất cả") + F5 tab Scribd.

### 4. Blank PDF (v1.2.0)
- Fetch URL phải là plain `fetch(url)` không credentials.
- Parse JSONP: slice từ `start + 1`.

## CDN throttling (khi fetch test offline)

S3/Varnish trả 403 nếu burst hoặc dùng keep-alive pool.
**Workaround:** `https.Agent({ keepAlive: false })` +间隔 ~20-25s giữa các request.
5 trang test thật đã cache tại `C:\Users\cun\AppData\Local\Temp\opencode\jsonp-cache\1-5.html`.

## Artifacts test (Temp\opencode)

- `build5.js` / `t5-zoom.html` / `t5-zoom.pdf` — bản replica CSS chính xác của extension, chứng minh fix zoom
- `fetch1.js` — CDN fetcher per-page với `keepAlive: false`
- `pdfspans.py`, `pdfspans2.py`, `cmppdf.py` — phân tích span bằng pymupdf
- Headless Chrome: `C:\Users\cun\AppData\Local\Google\Chrome\Application\chrome.exe`
  với `--headless --no-pdf-header-footer --print-to-pdf --user-data-dir=...chrome-print-profile`

## Tài liệu tham chiếu

- Doc mục tiêu: Scribd 755993429, 21 trang 902×1167, docHash `5grd23xkowcvc7vj`
- PDF hỏng gốc của user: `D:\Downloads\Tóm Tắt Lịch Sử Đảng _ PDF.pdf` (24 trang, text chỉ trong top 20%, yMax≈175pt, 3 trang trắng cuối)
- PDF đúng kỳ vọng: **21 trang full-text**

## Quy ước release (semver)

patch = bugfix, minor = feature mới, major = breaking.
Release = bump `manifest.json` → cập nhật `CHANGELOG.md` → commit → tag `vX.Y.Z` → push
→ `gh release create` kèm zip (folder chứa manifest ở root, không lồng thư mục cha).

## Việc còn lại / TODO

- [ ] **Reload extension sau khi đổi path:** `chrome://extensions` → Remove → Load unpacked
      → `D:\UET\ProjectVibeCode\studocu-downloader` (folder cũ `StudocuDownload` v1.0.0 đã xoá)
- [ ] User xác nhận download thật trên tab Scribd ra **21 trang full** (chưa có confirmation)
- [ ] Optional: xoá block `[Scribd][DEBUG]` trong `download.js` (đánh dấu bằng comment)
- [ ] Optional: thêm `release.ps1` tự động hoá bump → commit → tag → zip → `gh release`

## Lưu ý môi trường

- Windows + PowerShell (không có `cd /d`, không có `rtk`); dùng `git -C <path>`
- `node -e` hỏng với dấu nháy `(["` — viết script ra file rồi chạy
- MCP chrome-devtools: `evaluate_script` cần `format: "script"` cho IIFE; `sourcePath`
  chỉ hoạt động dưới `C:\Users\cun`; screenshot full-page timeout trên trang rất cao
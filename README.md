# ⚡ Studocu & Scribd Downloader

A powerful, lightweight Chrome Extension (Manifest V3) and DevTools Snippet designed to remove watermarks and download complete documents from **Studocu** and **Scribd** as high-quality PDFs.

**Current version:** 1.2.1 — see [CHANGELOG.md](CHANGELOG.md)

> [!NOTE]
> This project was originally **vibe-coded** using **Antigravity**, the agentic AI coding assistant. Scribd support added via reverse engineering.

---

## ✨ Features

- 📄 **Scribd Support:** Download documents, presentations, and embeds from Scribd as PDF — no upload needed, no external service.
- 💧 **Watermark Remover:** Clears tracking cookies (`sd_docs`) on Studocu in a single click.
- 📄 **High-Quality PDF Export:** Fetches original page content directly from Scribd's JSONP endpoints or Studocu's Next.js state data.
- 📐 **Dynamic Scaling:** Computes precise aspect ratios and natural page dimensions on-the-fly.
- 🎨 **Premium UI/UX:** Modern popup with dynamic loading animations, Dark/Light modes, and document info display.
- 💻 **Console Snippet Alternative:** Includes `devtools_snippet.js` for running directly in DevTools.

---

## 🌐 Supported Domains

| Site | Domains |
|------|---------|
| **Studocu** | `studocu.com`, `studocu.vn`, `studocu.id`, `studeersnel.nl` |
| **Scribd** | `scribd.com`, `www.scribd.com` |

---

## 🚀 Installation

### Option A: Install as a Chrome Extension (Recommended)

1. **Clone or Download** this repository.
2. Open Chrome → `chrome://extensions/`
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** → select the project folder.

### Option B: Use the DevTools Snippet

1. Open a document page on Studocu or Scribd.
2. Open DevTools (`F12`) → **Console** tab.
3. Paste the contents of `devtools_snippet.js` and press `Enter`.

---

## 🛠️ How to Use

### Removing Watermarks (Studocu only)
1. Go to a Studocu document page.
2. Click the extension icon → **Remove Watermark**.
3. Cookies are cleared and the page reloads.

### Downloading as PDF
1. Open a document page (Studocu or Scribd).
2. Click the extension icon to see document info (title, pages, source).
3. Click **Download as PDF**.
4. In the print dialog, select **Save as PDF** as the destination.

---

## 🔬 Technical Details

### How Scribd Download Works

Scribd doesn't use `__NEXT_DATA__` like Studocu. Instead, it uses a **JSONP-based page system**:

1. **Page Discovery** — The extension tries 4 strategies in order:
   - `window.docManager.pages` — direct access to the page manager object
   - `addPage({...})` calls in inline `<script>` tags
   - `/document/{id}/token` endpoint — returns HTML with JSONP URLs
   - Full scan of all `<script>` tags for JSONP URL patterns

2. **JSONP URLs** — Each page has a URL like:
   ```
   https://html.scribdassets.com/{docHash}/pages/{pageNum}-{pageHash}.jsonp
   ```
   The JSONP response contains the page's HTML content wrapped in `window.pageN_callback(["..."])`.

3. **Image Fallback** — If JSONP fetch fails, falls back to:
   ```
   https://html.scribdassets.com/{docHash}/images/{pageNum}-{pageHash}.jpg
   ```

4. **PDF Assembly** — All page contents are assembled into a hidden container, then `window.print()` is called with `@media print` CSS to isolate only the document pages.

### How Studocu Download Works

1. Reads `window.__NEXT_DATA__.props.pageProps` for document metadata.
2. Fetches each page's HTML from Studocu's signed CDN URLs.
3. Calculates scale from the first page's natural vs. rendered dimensions.
4. Builds a hidden container and triggers `window.print()`.

### Manifest V3 Permissions

| Permission | Purpose |
|-----------|---------|
| `scripting` | Inject `download.js` into the page (MAIN world) |
| `activeTab` | Access the current tab for script injection |
| `cookies` | Read/remove Studocu watermark cookies |
| `storage` | Persist theme preference |

| Host Permission | Purpose |
|----------------|---------|
| `*.studocu.com`, `*.studocu.vn`, `*.studocu.id`, `*.studeersnel.nl` | Studocu document pages |
| `*.scribd.com` | Scribd document pages + token endpoint |
| `*.scribdassets.com` | Scribd page JSONP content + images |

---

## ⚠️ Limitations

- **Scribd books/audiobooks/podcasts** — Protected store items, not uploaded documents. May not work.
- **Scribd blurred pages** — Pages behind a paywall that Scribd hasn't loaded for your session may be missing.
- **Scribd text extraction** — The PDF is image-based (printed from the browser), so text may not be selectable in all cases.
- **Studocu Premium pages** — Pages beyond your free preview limit won't be included.

---

## ⚠️ Disclaimer & License

For educational purposes and personal archival only. Respect the copyright of content owners and authors.

Licensed under the [MIT License](LICENSE).
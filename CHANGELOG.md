# Changelog

All notable changes to this project are documented in this file.
Versions follow [Semantic Versioning](https://semver.org/).

## [1.2.1] — 2026-12-24

### Fixed

- **`Identifier 'EXT_VERSION' has already been declared`** — the
  script runs in the page's MAIN world and can be injected twice
  (reloading the extension without refreshing the tab). The version
  constant now lives inside the IIFE so re-injection is harmless.
- **Scribd text cut off at ~1/3 of each page** — the `text_layer` relies on
  `transform: scale(0.2)` over 5x-scaled coordinates; Chrome's print
  rasterizer fragments the layer by its untransformed geometry and clips
  spans whose raw position exceeds the page height. The transform is now
  converted to a layout `zoom` (scale read from the computed matrix), so
  spans land inside the page fragment and print fully.
- **3 trailing blank pages** — `page-break-after: always` was applied to
  every element inside the container (including `.newpage` and wrappers),
  overflowing extra blank pages. The break is now only on `.scribd-page`,
  with a `:last-child` reset.

## [1.2.0] — 2026-12-24

### Fixed

- **Scribd blank PDF** — two root causes, both in the JSONP fetch pipeline:
  - `fetch(url, { credentials: 'include' })` was rejected by the CDN
    (`Access-Control-Allow-Origin: *` cannot be combined with credentials),
    so every page fetch failed and the print container only had blank
    image fallbacks. Now fetched without credentials.
  - `text.indexOf('(["')` points at the `(`, not the `[` — the
    `JSON.parse` slice started one character too early and always threw.
    The slice now starts at `start + 1`.
- **Popup crash** on non-document tabs — `new URL(tab.url)` threw
  `TypeError: Invalid URL` for `chrome://` tabs and undefined URLs.
  Wrapped in try/catch everywhere.

### Added

- Extension version is now logged on startup (`[Downloader] ... v1.2.0`).
- Version badge in the popup footer, read from the manifest.
- This changelog.

## [1.1.0] — 2026-12-24

### Added

- **Scribd support** — download documents, presentations, and embeds as PDF
  via the same print-to-PDF flow. No upload, no external service.
  - 4-strategy page discovery: `window.docManager.pages` →
    `addPage({...})` parsing → `/document/{id}/token` → script-tag JSONP scan.
  - Raw JSONP page HTML injected into a print container, with the
    document's own CSS (`.newpage`, `.text_layer`) copied in and
    `<img orig="...">` rewritten to `src`
    (`html.scribd.com` → `html.scribdassets.com`).
  - Popup detects the site and shows a Source row (Studocu/Scribd).
- Manifest host permissions for `scribd.com` and `scribdassets.com`.
- Scribd support in `devtools_snippet.js`.

## [1.0.0] — 2026-12-23

### Added

- Initial release: Studocu watermark removal (clears the `sd_docs`
  tracking cookie) and Studocu PDF download via `window.print()`.
- Chrome extension (MV3) and DevTools console snippet.
- Popup UI with document info, light/dark themes.
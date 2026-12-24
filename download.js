// ============================================================
// Studocu & Scribd Downloader - Extension Script
// Executed automatically by the extension (MAIN world)
//
// Everything lives inside one IIFE: this file is injected into
// the page's MAIN world and can run more than once per page
// (e.g. after reloading the extension without a page reload),
// and a top-level `const` would throw "already been declared"
// on the second injection.
// ============================================================

(async () => {
  const EXT_VERSION = '1.2.1';
  console.log(`[Downloader] Studocu & Scribd Downloader v${EXT_VERSION}`);
  const hostname = window.location.hostname;
  const isScribd = /(^|\.)scribd\.com$/.test(hostname);
  const isStudocu = /(^|\.)(studocu\.com|studeersnel\.nl|studocu\.id|studocu\.vn)$/.test(hostname);

  if (isScribd) {
    await downloadScribd();
  } else if (isStudocu) {
    await downloadStudocu();
  } else {
    alert('Unsupported domain. Open a Studocu or Scribd document page.');
  }
})().catch(err => {
  console.error('[Downloader] Fatal error:', err);
  alert('Download failed: ' + (err.message || err));
});

// ============================================================
// SCRIBD DOWNLOADER
// ============================================================

async function downloadScribd() {
  // --- Extract document info ---
  const docIdMatch = window.location.pathname.match(/\/(?:document|doc|presentation|read|embeds)\/(\d+)/);
  if (!docIdMatch) {
    throw new Error('Could not find document ID in URL.');
  }
  const docId = docIdMatch[1];

  let pages = [];
  let docHash = null;
  let title = document.title.replace(/\s*[\|\–-]\s*Scribd.*$/i, '').trim();

  // --- Strategy 1: Read from docManager ---
  const dm = window.docManager || window.__docManager;
  if (dm && typeof dm.pages === 'object') {
    for (const [pageNum, pageData] of Object.entries(dm.pages)) {
      if (pageData && pageData.contentUrl) {
        const m = pageData.contentUrl.match(/html(?:2?-f)?\.scribdassets\.com\/([a-z0-9]+)\/pages\/(\d+)-([a-f0-9]+)\.jsonp/);
        if (m) {
          pages.push({
            pageNum: parseInt(m[2]),
            docHash: m[1],
            pageHash: m[3],
            origWidth: pageData.origWidth || 902,
            origHeight: pageData.origHeight || 1167,
          });
          docHash = m[1];
        }
      }
    }
  }

  // --- Strategy 2: Parse addPage() calls from inline scripts ---
  if (pages.length === 0) {
    const scripts = document.querySelectorAll('script:not([src])');
    const addPageRegex = /addPage\(\s*\{([\s\S]*?)\}\s*\)/g;
    const jsonpRegex = /https?:\/\/html(?:2?-f)?\.scribdassets\.com\/([a-z0-9]+)\/pages\/(\d+)-([a-f0-9]+)\.jsonp/;

    for (const script of scripts) {
      const text = script.textContent || '';
      let match;
      while ((match = addPageRegex.exec(text)) !== null) {
        const block = match[1];
        const pageNumMatch = block.match(/pageNum\s*:\s*(\d+)/);
        const wMatch = block.match(/origWidth\s*:\s*(\d+)/);
        const hMatch = block.match(/origHeight\s*:\s*(\d+)/);
        const urlMatch = block.match(jsonpRegex);

        if (pageNumMatch && urlMatch) {
          const pn = parseInt(pageNumMatch[1]);
          if (!pages.find(p => p.pageNum === pn)) {
            pages.push({
              pageNum: pn,
              docHash: urlMatch[1],
              pageHash: urlMatch[3],
              origWidth: wMatch ? parseInt(wMatch[1]) : 902,
              origHeight: hMatch ? parseInt(hMatch[1]) : 1167,
            });
            docHash = urlMatch[1];
          }
        }
      }
    }
  }

  // --- Strategy 3: Fetch from token endpoint ---
  if (pages.length === 0) {
    try {
      const tokenRes = await fetch(`/document/${docId}/token`, { credentials: 'include' });
      const tokenHtml = await tokenRes.text();

      const jsonpRegex = /https?:\/\/html(?:2?-f)?\.scribdassets\.com\/([a-z0-9]+)\/pages\/(\d+)-([a-f0-9]+)\.jsonp/g;
      let m;
      const seen = new Set();
      while ((m = jsonpRegex.exec(tokenHtml)) !== null) {
        const pn = parseInt(m[2]);
        if (!seen.has(pn)) {
          seen.add(pn);
          pages.push({
            pageNum: pn,
            docHash: m[1],
            pageHash: m[3],
            origWidth: 902,
            origHeight: 1167,
          });
          docHash = m[1];
        }
      }
    } catch (e) {
      console.warn('[Scribd] Token endpoint failed:', e);
    }
  }

  // --- Strategy 4: Scan all script tags for JSONP URLs ---
  if (pages.length === 0) {
    const allScripts = document.querySelectorAll('script');
    const jsonpRegex = /https?:\/\/html(?:2?-f)?\.scribdassets\.com\/([a-z0-9]+)\/pages\/(\d+)-([a-f0-9]+)\.jsonp/g;
    const seen = new Set();

    for (const script of allScripts) {
      const text = script.textContent || script.innerText || '';
      let m;
      while ((m = jsonpRegex.exec(text)) !== null) {
        const pn = parseInt(m[2]);
        if (!seen.has(pn)) {
          seen.add(pn);
          pages.push({
            pageNum: pn,
            docHash: m[1],
            pageHash: m[3],
            origWidth: 902,
            origHeight: 1167,
          });
          docHash = m[1];
        }
      }
    }
  }

  if (pages.length === 0) {
    throw new Error('No pages found. The document may not have loaded yet, or it may be a protected ebook.');
  }

  // Sort by page number
  pages.sort((a, b) => a.pageNum - b.pageNum);
  console.log(`[Scribd] Found ${pages.length} pages for doc ${docId}`);

  // --- Page dimensions ---
  // Scribd's newpage divs are 902x1167 with text_layer scale(0.2),
  // so the printed page is 90.2 x 116.7 px in CSS units.
  // A @page size of 90.2px x 116.7px = 0.94in x 1.22in, which renders
  // as a clean PDF page of exactly that size.
  const pageWidth = pages[0].origWidth;
  const pageHeight = pages[0].origHeight;
  console.log(`[Scribd] Page dimensions: ${pageWidth}x${pageHeight}`);

  // --- Fetch all page JSONP content ---
  const fetchPage = async (page) => {
    const hosts = [
      `https://html.scribdassets.com/${page.docHash}/pages/${page.pageNum}-${page.pageHash}.jsonp`,
      `https://html2-f.scribdassets.com/${page.docHash}/pages/${page.pageNum}-${page.pageHash}.jsonp`,
    ];

    for (const url of hosts) {
      try {
        // NOTE: no credentials! The CDN returns Access-Control-Allow-Origin: *,
        // which the browser rejects when the request is sent with
        // credentials: 'include'. A plain fetch works.
        const res = await fetch(url);
        if (!res.ok) {
          console.warn(`[Scribd] JSONP ${page.pageNum} host ${new URL(url).hostname}: HTTP ${res.status}`);
          continue;
        }

        const text = await res.text();

        // JSONP response: window.pageN_callback(["...escaped html..."]);
        // Robust extraction: find the first `(["` and last `"])`,
        // then JSON.parse the array to get the unescaped HTML.
        // NOTE: indexOf('(["') points at the "(" — the "[" is at start + 1.
        let html = null;
        const start = text.indexOf('(["');
        const end = text.lastIndexOf('"])');
        if (start !== -1 && end > start) {
          try {
            const arr = JSON.parse(text.slice(start + 1, end + 2));
            if (Array.isArray(arr) && typeof arr[0] === 'string') {
              html = arr[0];
            }
          } catch (e) {
            // JSON.parse failed, try manual unescape
          }
        }

        // Fallback: regex-based extraction
        if (!html) {
          const callbackMatch = text.match(/window\.page\d+_callback\(\["([\s\S]*)"\]\)/);
          if (callbackMatch) {
            html = callbackMatch[1]
              .replace(/\\n/g, '\n')
              .replace(/\\t/g, '\t')
              .replace(/\\"/g, '"')
              .replace(/\\\\/g, '\\')
              .replace(/\\'/g, "'");
          }
        }

        if (html) return html;

        // Raw HTML fallback (no callback wrapper)
        if (text.includes('<div') || text.includes('<img')) {
          console.warn(`[Scribd] JSONP ${page.pageNum}: raw HTML (no callback wrapper)`);
          return text;
        }

        console.warn(`[Scribd] JSONP ${page.pageNum}: no HTML found in response (length ${text.length})`);
      } catch (e) {
        console.warn(`[Scribd] JSONP ${page.pageNum} host error:`, e);
      }
    }
    return null;
  };

  console.log('[Scribd] Fetching page contents...');
  const pageContents = await Promise.all(pages.map(p => fetchPage(p)));
  console.log(`[Scribd] Fetched: ${pageContents.filter(c => c).length}/${pages.length} pages with content`);

  // --- Fix image tags in page HTML ---
  // Scribd's image_layer uses the `orig` attribute (no `src`), and the URL
  // is http:// on html.scribd.com. Convert orig -> src so the image loads.
  const fixImages = (html) => {
    return html.replace(
      /<img\b([^>]*?)\borig\s*=\s*["']([^"']+)["']([^>]*?)\/?>/gi,
      (match, before, origUrl, after) => {
        let url = origUrl;
        if (!/^https?:\/\//.test(url)) {
          url = 'https:' + (url.startsWith('//') ? url : '//' + url);
        }
        url = url.replace(/^http:\/\/html\.scribd\.com\//, 'https://html.scribdassets.com/');
        return `<img${before} src="${url}"${after}>`;
      }
    );
  };

  // --- Collect document CSS (the style tag that defines .newpage, .text_layer, div.ffN span) ---
  const docCssParts = [];
  for (const styleTag of document.querySelectorAll('style')) {
    const t = styleTag.textContent || '';
    if (t.includes('.newpage') && t.includes('.text_layer')) {
      docCssParts.push(t);
      break;
    }
  }
  // Fallback: any style tag with div.ffN span rules
  if (docCssParts.length === 0) {
    for (const styleTag of document.querySelectorAll('style')) {
      const t = styleTag.textContent || '';
      if (/div\.ff\d+\s+span/.test(t)) {
        docCssParts.push(t);
        break;
      }
    }
  }
  const docCss = docCssParts.join('\n');
  console.log(`[Scribd] Document CSS found: ${docCss ? docCss.length + ' chars' : 'NONE'}`);

  // --- Collect font faces from the FontFace API ---
  // Scribd registers document fonts (ff0..ff12) via FontFace objects.
  // Copy their family/src/weight/style so the print container can use them.
  const fontFaceCss = [];
  const seenFonts = new Set();
  for (const ff of document.fonts) {
    if (!/^ff\d+$/i.test(ff.family)) continue;
    const key = ff.family + '|' + ff.weight + '|' + ff.style;
    if (seenFonts.has(key)) continue;
    seenFonts.add(key);
    let src = ff.src || '';
    // src may be a string URL or a DOMStringList (multiple sources)
    if (src && typeof src === 'object') {
      if (src.url) src = src.url;
      else if (typeof src.length === 'number' && src[0]) src = src[0];
      else src = '';
    }
    if (typeof src === 'string' && src) {
      fontFaceCss.push(
        `@font-face { font-family: "${ff.family}"; font-weight: ${ff.weight || 'normal'}; font-style: ${ff.style || 'normal'}; src: ${src.startsWith('url(') ? src : `url("${src}")`}; }`
      );
    }
  }
  console.log(`[Scribd] Document font faces: ${fontFaceCss.length}`);

  // --- Build the document container ---
  const CONTAINER_ID = 'scribdtools-document-container';
  document.getElementById(CONTAINER_ID)?.remove();

  const container = document.createElement('div');
  container.id = CONTAINER_ID;

  let pagesHtml = '';
  let contentCount = 0;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const content = pageContents[i];

    if (content) {
      contentCount++;
      const fixedHtml = fixImages(content);
      pagesHtml += `<div class="scribd-page" data-page="${page.pageNum}">${fixedHtml}</div>`;
    } else {
      // No JSONP content — image-only fallback
      const imgUrl = `https://html.scribdassets.com/${page.docHash}/images/${page.pageNum}-${page.pageHash}.jpg`;
      pagesHtml += `<div class="scribd-page" data-page="${page.pageNum}" style="background:#fff;">
        <img src="${imgUrl}" style="width:100%;height:100%;object-fit:contain;display:block;">
      </div>`;
    }
  }
  console.log(`[Scribd] Built ${pages.length} pages (${contentCount} from JSONP content)`);

  container.innerHTML = `
    <div id="scribd-page-container">
      ${pagesHtml}
    </div>
  `;

  // --- CSS for printing ---
  const style = document.createElement('style');
  style.textContent = `
    #${CONTAINER_ID} { visibility: hidden; }

    @page {
      margin: 0;
      size: ${pageWidth}px ${pageHeight}px;
    }

    @media print {
      body > *:not(#${CONTAINER_ID}) { display: none !important; }
      #${CONTAINER_ID}, #${CONTAINER_ID} * {
        visibility: visible !important;
        box-shadow: none !important;
        border: none !important;
      }
      .scribd-page {
        page-break-after: always;
        break-after: always;
        break-inside: avoid;
        width: ${pageWidth}px;
        height: ${pageHeight}px;
        overflow: hidden;
        position: relative;
        background: #fff;
      }
      /* Without this reset the last page's break-after creates one or
         more trailing blank pages in the printed PDF. */
      .scribd-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
    }
  `;
  container.append(style);

  // --- Inject document CSS + font faces ---
  if (docCss) {
    const docStyle = document.createElement('style');
    docStyle.textContent = docCss;
    container.append(docStyle);
  }
  if (fontFaceCss.length > 0) {
    const fontStyle = document.createElement('style');
    fontStyle.textContent = fontFaceCss.join('\n');
    container.append(fontStyle);
  }

  document.body.append(container);

  // --- Convert the text_layer's paint transform to a layout zoom ---
  // Scribd's text_layer holds 5x-scaled coordinates and relies on
  // `transform: scale(0.2)`. On screen that renders fine, but Chrome's
  // print rasterizer fragments the layer by its untransformed geometry
  // and clips every span whose raw top exceeds the page height — only
  // the top ~1/3 of the text survived printing. `zoom` scales at layout
  // time, so the spans end up inside the page fragment and print fully.
  const tlProbe = container.querySelector('.text_layer');
  if (tlProbe) {
    let scale = 0.2;
    const tf = getComputedStyle(tlProbe).transform;
    const mat = tf && tf !== 'none' ? tf.match(/matrix\(([^)]+)\)/) : null;
    if (mat) {
      const vals = mat[1].split(',').map(Number);
      if (vals.length >= 1 && vals[0]) scale = vals[0];
    }
    const zoomStyle = document.createElement('style');
    zoomStyle.textContent = `#${CONTAINER_ID} .text_layer { transform: none !important; zoom: ${scale}; }`;
    container.append(zoomStyle);
    console.log(`[Scribd] text_layer transform -> zoom ${scale}`);
  }

  // --- Force all images to load ---
  console.log('[Scribd] Loading images...');
  const images = Array.from(container.querySelectorAll('img'));
  for (const img of images) {
    img.loading = 'eager';
  }

  await Promise.all(images.map(img =>
    img.complete ? Promise.resolve() : new Promise(r => {
      img.onload = img.onerror = r;
      setTimeout(r, 15000);
    })
  ));

  // --- Ensure document fonts are loaded ---
  await document.fonts?.ready;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // --- DEBUG: inspect the container before printing ---
  // (bỏ qua block này khi đã biết container render đúng)
  const firstScribdPage = container.querySelector('.scribd-page');
  const firstNewpage = container.querySelector('.newpage');
  const firstTextLayer = container.querySelector('.text_layer');
  console.log('[Scribd][DEBUG] Container state:');
  console.log('  .scribd-page count:', container.querySelectorAll('.scribd-page').length);
  console.log('  .newpage count:', container.querySelectorAll('.newpage').length);
  console.log('  .text_layer count:', container.querySelectorAll('.text_layer').length);
  console.log('  first .scribd-page rect:', firstScribdPage?.getBoundingClientRect());
  console.log('  first .newpage rect:', firstNewpage?.getBoundingClientRect());
  console.log('  first .text_layer rect:', firstTextLayer?.getBoundingClientRect());
  if (firstScribdPage) {
    const cs = getComputedStyle(firstScribdPage);
    console.log('  first .scribd-page computed: display=%s visibility=%s width=%s height=%s position=%s', cs.display, cs.visibility, cs.width, cs.height, cs.position);
  }
  if (firstNewpage) {
    const cs = getComputedStyle(firstNewpage);
    console.log('  first .newpage computed: display=%s visibility=%s width=%s height=%s position=%s contain=%s', cs.display, cs.visibility, cs.width, cs.height, cs.position, cs.contain);
  }
  if (firstTextLayer) {
    const cs = getComputedStyle(firstTextLayer);
    console.log('  first .text_layer computed: display=%s visibility=%s transform=%s width=%s height=%s', cs.display, cs.visibility, cs.transform, cs.width, cs.height);
  }

  // --- Print ---
  console.log('[Scribd] Opening print dialog...');
  const originalTitle = document.title;
  document.title = title || `Scribd Document ${docId}`;
  window.print();
  document.title = originalTitle;
}

// ============================================================
// STUDOCU DOWNLOADER (original)
// ============================================================

async function downloadStudocu() {
  // --- Extract data from Next.js ---
  const { documentAccess, pageDataList, seoData } = window.__NEXT_DATA__.props.pageProps;
  const { url, objectKey, signedQueryParams } = documentAccess;
  const params = signedQueryParams.global;

  const totalPages = pageDataList.length;

  // --- Fetch each page in parallel ---
  const pageRequests = pageDataList.map(async ({ pageHtml, pageNumber, pageHtmlWrapper }) => {
    if (!pageHtml) {
      const pageUrl = `${url}${objectKey}${pageNumber}.page${params}`;
      const backgroundFile = `bg${pageNumber.toString(16)}.png`;
      const backgroundUrl = `${url}${backgroundFile}${params}`;

      const res = await fetch(pageUrl);
      const text = await res.text();

      pageHtml = text.replace(backgroundFile, backgroundUrl);
    }

    return `${pageHtmlWrapper}${pageHtml}</div>`;
  });

  const pageContents = await Promise.all(pageRequests);

  // --- Calculate scale from the first page ---
  const firstPageEl = document.querySelector('div[data-page-index="0"] .page-content');
  const firstImage = firstPageEl.querySelector('img.bi');

  const wasHidden = firstPageEl.style.display === 'none';
  if (wasHidden) firstPageEl.style.display = 'block';
  const scaleX = firstImage.naturalWidth / firstImage.offsetWidth;
  const scaleY = firstImage.naturalHeight / firstImage.offsetHeight;
  if (wasHidden) firstPageEl.style.display = 'none';

  const pageWidth = firstImage.naturalWidth;
  const pageHeight = firstImage.naturalHeight;

  // --- Create container ---
  const CONTAINER_ID = 'studotools-document-container';
  document.getElementById(CONTAINER_ID)?.remove();

  const container = document.createElement('div');
  container.id = CONTAINER_ID;
  container.innerHTML = `
    <div class="p2hv" style="transform:scale(${scaleX},${scaleY});transform-origin:top left;">
      <div id="page-container">${pageContents.join('')}</div>
    </div>
  `;

  // --- CSS ---
  const style = document.createElement('style');
  style.textContent = `
    #${CONTAINER_ID} { visibility: hidden; }

    @page {
      margin: 0;
      size: ${pageWidth}px ${pageHeight}px;
    }

    @media print {
      body > *:not(#${CONTAINER_ID}) { display: none !important; }
      #${CONTAINER_ID}, #${CONTAINER_ID} * {
        visibility: visible !important;
        box-shadow: none !important;
        page-break-after: always;
        break-after: always;
        border: none !important;
      }
    }
  `;
  container.append(style);
  document.body.append(container);

  // --- Wait for images ---
  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(images.map(img =>
    img.complete ? Promise.resolve() : new Promise(r => { img.onload = img.onerror = r; })
  ));

  // --- Wait for fonts ---
  await document.fonts?.ready;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // --- Print ---
  const originalTitle = document.title;
  document.title = seoData.originalTitle;
  window.print();
  document.title = originalTitle;
}
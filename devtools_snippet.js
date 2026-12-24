// ============================================================
// Studocu & Scribd Downloader - DevTools Snippet
// Paste into the Console tab in DevTools, then press Enter
// ============================================================

(async () => {
  console.clear();
  console.log('[Downloader] Starting...');

  const hostname = window.location.hostname;
  const isScribd = /(^|\.)scribd\.com$/.test(hostname);
  const isStudocu = /(^|\.)(studocu\.com|studeersnel\.nl|studocu\.id|studocu\.vn)$/.test(hostname);

  if (isScribd) {
    await downloadScribd();
  } else if (isStudocu) {
    await downloadStudocu();
  } else {
    console.error('[Downloader] Unsupported domain. Open a Studocu or Scribd document page.');
  }
})().catch(err => {
  console.error('[Downloader] Fatal error:', err);
});

// ============================================================
// SCRIBD DOWNLOADER
// ============================================================

async function downloadScribd() {
  console.log('[Scribd] Starting download...');

  // --- Extract document info ---
  const docIdMatch = window.location.pathname.match(/\/(?:document|doc|presentation|read|embeds)\/(\d+)/);
  if (!docIdMatch) {
    console.error('[Scribd] Could not find document ID in URL.');
    return;
  }
  const docId = docIdMatch[1];
  console.log(`[Scribd] Document ID: ${docId}`);

  // --- Strategy 1: Read from docManager (if available in page) ---
  let pages = [];
  let docHash = null;
  let title = document.title.replace(/\s*[\|\–-]\s*Scribd.*$/i, '').trim();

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
            origWidth: pageData.origWidth || 900,
            origHeight: pageData.origHeight || 1337,
          });
          docHash = m[1];
        }
      }
    }
    console.log(`[Scribd] Found ${pages.length} pages from docManager`);
  }

  // --- Strategy 2: Find addPage calls in inline scripts ---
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
              origWidth: wMatch ? parseInt(wMatch[1]) : 900,
              origHeight: hMatch ? parseInt(hMatch[1]) : 1337,
            });
            docHash = urlMatch[1];
          }
        }
      }
    }
    console.log(`[Scribd] Found ${pages.length} pages from addPage calls`);
  }

  // --- Strategy 3: Fetch from token endpoint ---
  if (pages.length === 0) {
    console.log('[Scribd] Trying token endpoint...');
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
            origWidth: 900,
            origHeight: 1337,
          });
          docHash = m[1];
        }
      }
      console.log(`[Scribd] Found ${pages.length} pages from token endpoint`);
    } catch (e) {
      console.warn('[Scribd] Token endpoint failed:', e);
    }
  }

  // --- Strategy 4: Scan all script tags for JSONP URLs ---
  if (pages.length === 0) {
    console.log('[Scribd] Scanning page source for JSONP URLs...');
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
            origWidth: 900,
            origHeight: 1337,
          });
          docHash = m[1];
        }
      }
    }
    console.log(`[Scribd] Found ${pages.length} pages from script scan`);
  }

  if (pages.length === 0) {
    console.error('[Scribd] No pages found. Document may not have loaded or is a protected ebook.');
    return;
  }

  // Sort by page number
  pages.sort((a, b) => a.pageNum - b.pageNum);
  console.log(`[Scribd] Total pages: ${pages.length}`);

  const pageWidth = pages[0].origWidth;
  const pageHeight = pages[0].origHeight;

  // --- Fetch all page JSONP content in parallel ---
  const fetchPage = async (page) => {
    const hosts = [
      `https://html.scribdassets.com/${page.docHash}/pages/${page.pageNum}-${page.pageHash}.jsonp`,
      `https://html2-f.scribdassets.com/${page.docHash}/pages/${page.pageNum}-${page.pageHash}.jsonp`,
    ];

    for (const url of hosts) {
      try {
        const res = await fetch(url, { credentials: 'include' });
        if (res.ok) {
          const text = await res.text();
          // JSONP response: window.pageN_callback(["...html..."]);
          const callbackMatch = text.match(/window\.page\d+_callback\(\["([\s\S]*)"\]\)/);
          if (callbackMatch) {
            let html = callbackMatch[1];
            html = html.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
            return html;
          }
          return text;
        }
      } catch (e) {
        // Try next host
      }
    }
    return null;
  };

  console.log('[Scribd] Fetching page contents...');
  const pageContents = await Promise.all(pages.map(async (p, i) => {
    const content = await fetchPage(p);
    console.log(`[Scribd] Page ${p.pageNum}/${pages.length} ${content ? 'OK' : 'FAILED'}`);
    return content;
  }));

  // --- Build the document container ---
  const CONTAINER_ID = 'scribdtools-document-container';
  document.getElementById(CONTAINER_ID)?.remove();

  const container = document.createElement('div');
  container.id = CONTAINER_ID;

  let pagesHtml = '';
  for (let i = 0; i < pages.length; i++) {
    const content = pageContents[i];
    if (content) {
      const hasImg = /<img[^>]+(?:class="[^"]*(?:absimg|page-image)[^"]*"|src="[^"]*scribdassets\.com[^"]*\/images\/[^"]*\.jpg")/i.test(content);

      if (hasImg) {
        pagesHtml += `<div class="scribd-page" data-page="${pages[i].pageNum}" style="width:${pageWidth}px;height:${pageHeight}px;overflow:hidden;position:relative;">${content}</div>`;
      } else {
        pagesHtml += `<div class="scribd-page" data-page="${pages[i].pageNum}" style="width:${pageWidth}px;min-height:${pageHeight}px;overflow:hidden;position:relative;">${content}</div>`;
      }
    } else {
      const imgUrl = `https://html.scribdassets.com/${pages[i].docHash}/images/${pages[i].pageNum}-${pages[i].pageHash}.jpg`;
      pagesHtml += `<div class="scribd-page" data-page="${pages[i].pageNum}" style="width:${pageWidth}px;height:${pageHeight}px;overflow:hidden;">
        <img src="${imgUrl}" style="width:100%;height:100%;object-fit:contain;" onerror="this.parentElement.innerHTML='<p style=text-align:center;padding:40px>Page ${pages[i].pageNum} failed to load</p>'">
      </div>`;
    }
  }

  container.innerHTML = `
    <div id="scribd-page-container" style="transform-origin:top left;">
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
        page-break-after: always;
        break-after: always;
        border: none !important;
      }
      .scribd-page {
        page-break-after: always;
        break-after: always;
      }
    }
  `;
  container.append(style);
  document.body.append(container);

  // --- Calculate scale ---
  const pageContainer = document.getElementById('scribd-page-container');
  const firstPage = container.querySelector('.scribd-page');
  if (firstPage) {
    const rect = firstPage.getBoundingClientRect();
    const scaleX = pageWidth / rect.width;
    const scaleY = pageHeight / rect.height;
    if (Math.abs(scaleX - 1) > 0.05 || Math.abs(scaleY - 1) > 0.05) {
      pageContainer.style.transform = `scale(${scaleX},${scaleY})`;
    }
  }

  // --- Wait for images ---
  console.log('[Scribd] Waiting for images...');
  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(images.map(img =>
    img.complete ? Promise.resolve() : new Promise(r => { img.onload = img.onerror = r; })
  ));

  // --- Wait for fonts ---
  await document.fonts?.ready;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // --- Print ---
  console.log('[Scribd] Print dialog opened! Select "Save as PDF".');
  const originalTitle = document.title;
  document.title = title || `Scribd Document ${docId}`;
  window.print();
  document.title = originalTitle;
}

// ============================================================
// STUDOCU DOWNLOADER (original)
// ============================================================

async function downloadStudocu() {
  console.log('[Studocu] Starting download...');

  const { documentAccess, pageDataList, seoData } = window.__NEXT_DATA__.props.pageProps;
  const { url, objectKey, signedQueryParams } = documentAccess;
  const params = signedQueryParams.global;

  const totalPages = pageDataList.length;
  console.log(`[Studocu] Total pages: ${totalPages}`);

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

    console.log(`[Studocu] Loaded page ${pageNumber}/${totalPages}`);
    return `${pageHtmlWrapper}${pageHtml}</div>`;
  });

  const pageContents = await Promise.all(pageRequests);
  console.log('[Studocu] Finished loading all pages!');

  // --- Calculate scale ---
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
  console.log('[Studocu] Waiting for images...');
  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(images.map(img =>
    img.complete ? Promise.resolve() : new Promise(r => { img.onload = img.onerror = r; })
  ));

  // --- Wait for fonts ---
  console.log('[Studocu] Waiting for fonts...');
  await document.fonts?.ready;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // --- Print ---
  console.log('[Studocu] Print dialog opened!');
  const originalTitle = document.title;
  document.title = seoData.originalTitle;
  window.print();
  document.title = originalTitle;
}
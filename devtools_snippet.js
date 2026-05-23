// ============================================================
// Studocu Downloader - DevTools Snippet
// Paste into the Console tab in DevTools, then press Enter
// ============================================================

(async () => {
  // clear console
  console.clear();

  console.log('[Studocu] Starting...');

  // --- Extract data from Next.js ---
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

      // Replace background filename with full URL for correct image rendering
      pageHtml = text.replace(backgroundFile, backgroundUrl);
    }

    console.log(`[Studocu] Loaded page ${pageNumber}/${totalPages}`);
    return `${pageHtmlWrapper}${pageHtml}</div>`;
  });

  const pageContents = await Promise.all(pageRequests);
  console.log('[Studocu] Finished loading all pages!');

  // --- Calculate scale from the first page to ensure correct PDF aspect ratio ---
  const firstPageEl = document.querySelector('div[data-page-index="0"] .page-content');
  const firstImage = firstPageEl.querySelector('img.bi');

  // Temporarily display if hidden to read dimensions
  const wasHidden = firstPageEl.style.display === 'none';
  if (wasHidden) firstPageEl.style.display = 'block';
  const scaleX = firstImage.naturalWidth / firstImage.offsetWidth;
  const scaleY = firstImage.naturalHeight / firstImage.offsetHeight;
  if (wasHidden) firstPageEl.style.display = 'none'; // Hide again

  const pageWidth = firstImage.naturalWidth;
  const pageHeight = firstImage.naturalHeight;

  // --- Create container containing the entire document ---
  const CONTAINER_ID = 'studotools-document-container';
  document.getElementById(CONTAINER_ID)?.remove(); // Remove if already exists from previous runs

  const container = document.createElement('div');
  container.id = CONTAINER_ID;
  container.innerHTML = `
    <div class="p2hv" style="transform:scale(${scaleX},${scaleY});transform-origin:top left;">
      <div id="page-container">${pageContents.join('')}</div>
    </div>
  `;

  // --- CSS: hide by default, display only when printing ---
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

  // --- Wait for all images to finish loading ---
  console.log('[Studocu] Waiting for images to load...');
  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(images.map(img =>
    img.complete ? Promise.resolve() : new Promise(r => { img.onload = img.onerror = r; })
  ));

  // --- Wait for fonts to finish loading ---
  console.log('[Studocu] Waiting for fonts to load...');
  await document.fonts?.ready;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  // --- Print PDF ---
  console.log('[Studocu] Print dialog opened! Select "Save as PDF".');
  const originalTitle = document.title;
  document.title = seoData.originalTitle;
  window.print();
  document.title = originalTitle;
})();

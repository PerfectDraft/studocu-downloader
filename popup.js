document.addEventListener('DOMContentLoaded', () => {
  const themeToggle = document.getElementById('theme-toggle');
  const themeIcon = document.getElementById('theme-icon');
  const downloadBtn = document.getElementById('download-btn');
  const removeWatermarkBtn = document.getElementById('remove-watermark-btn');
  const statusEl = document.getElementById('status');
  const docInfoEl = document.getElementById('doc-info');
  const docTitleEl = document.getElementById('doc-title');
  const docPagesEl = document.getElementById('doc-pages');
  const docTypeEl = document.getElementById('doc-type');

  // Show extension version (from manifest) in the footer
  document.getElementById('ext-version').textContent =
    'v' + chrome.runtime.getManifest().version;

  // Load saved theme or use system preference
  chrome.storage.local.get(['theme'], (result) => {
    const isDark = result.theme === 'dark' || (!result.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) {
      document.body.classList.add('dark-mode');
      document.body.classList.remove('light-mode');
      setSunIcon();
    }
  });

  // Theme toggle logic
  themeToggle.addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    document.body.classList.toggle('light-mode');
    
    const isDark = document.body.classList.contains('dark-mode');
    chrome.storage.local.set({ theme: isDark ? 'dark' : 'light' });
    
    if (isDark) {
      setSunIcon();
    } else {
      setMoonIcon();
    }
  });

  function setMoonIcon() {
    themeIcon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
  }

  function setSunIcon() {
    themeIcon.innerHTML = '<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>';
  }

  function showStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = `status-msg ${type}`;
  }

  // Detect which site we're on
  function getSiteType(hostname) {
    if (/(^|\.)scribd\.com$/.test(hostname)) return 'scribd';
    if (/(^|\.)(studocu\.com|studeersnel\.nl|studocu\.id|studocu\.vn)$/.test(hostname)) return 'studocu';
    return null;
  }

  // Fetch document info immediately
  async function fetchDocumentInfo() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;
      
      let url;
      try {
        url = new URL(tab.url);
      } catch (e) {
        // tab.url might be undefined or chrome:// URL
        showStatus('Please navigate to a supported page (Studocu or Scribd).', 'error');
        downloadBtn.disabled = true;
        return;
      }

      const siteType = getSiteType(url.hostname);
      
      if (!siteType) {
        showStatus('Please navigate to a supported page (Studocu or Scribd).', 'error');
        downloadBtn.disabled = true;
        return;
      }

      if (siteType === 'studocu') {
        // Check if we can get info from the page (Next.js)
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: () => {
            try {
              const props = window.__NEXT_DATA__?.props?.pageProps;
              if (!props) return null;
              return {
                title: props.seoData?.originalTitle || document.title,
                pages: props.pageDataList?.length || 0
              };
            } catch (e) {
              return null;
            }
          }
        });

        const data = results[0]?.result;
        if (data) {
          docTitleEl.textContent = data.title;
          docTitleEl.title = data.title;
          docPagesEl.textContent = data.pages;
          docTypeEl.textContent = 'Studocu';
          docInfoEl.classList.remove('hidden');
          downloadBtn.disabled = false;
        } else {
          showStatus('Not a valid document page or page not fully loaded.', 'error');
          downloadBtn.disabled = true;
        }

      } else if (siteType === 'scribd') {
        // Check if we can get info from Scribd page
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: () => {
            try {
              // Try to get total pages from the page
              const totalPagesEl = document.querySelector('[data-e2e="total-pages"]');
              let pages = 0;
              if (totalPagesEl) {
                const text = totalPagesEl.textContent.replace('/', '').trim();
                pages = parseInt(text) || 0;
              }

              // Count addPage calls or JSONP URLs
              let jsonpCount = 0;
              const scripts = document.querySelectorAll('script:not([src])');
              const jsonpRegex = /html(?:2?-f)?\.scribdassets\.com\/[a-z0-9]+\/pages\/\d+-[a-f0-9]+\.jsonp/g;
              for (const script of scripts) {
                const text = script.textContent || '';
                const matches = text.match(jsonpRegex);
                if (matches) jsonpCount += matches.length;
              }

              // Also check docManager
              let dmPages = 0;
              const dm = window.docManager || window.__docManager;
              if (dm && typeof dm.pages === 'object') {
                dmPages = Object.keys(dm.pages).length;
              }

              const title = document.title
                .replace(/\s*[\|\–-]\s*Scribd.*$/i, '')
                .trim();

              return {
                title: title || document.title,
                pages: Math.max(pages, dmPages, jsonpCount)
              };
            } catch (e) {
              return null;
            }
          }
        });

        const data = results[0]?.result;
        if (data) {
          docTitleEl.textContent = data.title;
          docTitleEl.title = data.title;
          docPagesEl.textContent = data.pages || '?';
          docTypeEl.textContent = 'Scribd';
          docInfoEl.classList.remove('hidden');
          downloadBtn.disabled = false;
        } else {
          showStatus('Not a valid Scribd document page or page not fully loaded.', 'error');
          downloadBtn.disabled = true;
        }
      }
    } catch (err) {
      console.error(err);
    }
  }

  fetchDocumentInfo();

  // Remove watermark functionality (Studocu only)
  removeWatermarkBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;
      
      let url;
      try {
        url = new URL(tab.url);
      } catch (e) {
        showStatus('Failed to read tab URL.', 'error');
        return;
      }

      const siteType = getSiteType(url.hostname);

      if (siteType !== 'studocu') {
        showStatus('Watermark removal is only available on Studocu.', 'error');
        return;
      }
      
      // Get all cookies for the current domain
      const cookies = await chrome.cookies.getAll({ domain: url.hostname, name: 'sd_docs' });
      
      if (cookies.length === 0) {
        showStatus('Watermark already removed (no tracking cookie found).', 'success');
      } else {
        // Remove the cookies
        for (const cookie of cookies) {
          const protocol = cookie.secure ? 'https:' : 'http:';
          const cookieUrl = `${protocol}//${cookie.domain}${cookie.path}`;
          await chrome.cookies.remove({ url: cookieUrl, name: cookie.name, storeId: cookie.storeId });
        }
        
        showStatus('Watermark removed! Reloading page...', 'success');
        
        // Reload tab to apply changes
        setTimeout(() => {
          chrome.tabs.reload(tab.id);
        }, 1500);
      }
    } catch (err) {
      console.error(err);
      showStatus('Failed to remove watermark.', 'error');
    }
  });

  // Download functionality
  downloadBtn.addEventListener('click', async () => {
    downloadBtn.disabled = true;
    downloadBtn.classList.add('loading');
    
    // Changing icon to spinner temporarily
    const originalIcon = downloadBtn.querySelector('.btn-icon').innerHTML;
    downloadBtn.querySelector('.btn-icon').innerHTML = '<line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>';

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      let url;
      try {
        url = new URL(tab.url);
      } catch (e) {
        throw new Error('Please navigate to a supported page first.');
      }

      const siteType = getSiteType(url.hostname);
      
      if (!siteType) {
        throw new Error('Please navigate to a supported page first.');
      }

      // Execute script
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['download.js'],
        world: 'MAIN'
      });
      
      showStatus('Download triggered! Select "Save as PDF" in the print dialog.', 'success');
    } catch (err) {
      showStatus(err.message || 'An error occurred.', 'error');
    } finally {
      downloadBtn.disabled = false;
      downloadBtn.classList.remove('loading');
      downloadBtn.querySelector('.btn-icon').innerHTML = originalIcon;
    }
  });
});
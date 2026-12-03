const SMART_TV_UA_RE =
  /SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|BRAVIA|Android\s*TV|AFT[A-Z0-9]|FireTV|Silk\/.*TV|VIDAA|Hisense|Vewd|Opera\s*TV|HbbTV|CrKey|Roku|SonyCEBrowser|PHILIPS|AQUOS|Viera|LG Browser|MIBOX|Shield Android TV|GoogleTV|PlayStation|Xbox/i;

export function detectSmartTvBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  try {
    const params = new URLSearchParams(window.location.search);
    const override = params.get('tv');
    if (override === '1' || override === 'true') return true;
    if (override === '0' || override === 'false') return false;
  } catch {
    // ignore URL parse issues
  }

  const ua = navigator.userAgent || '';
  if (SMART_TV_UA_RE.test(ua)) {
    return true;
  }

  // Some Android TV / Google TV / box browsers identify as generic Android Linux without "Mobile"
  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) {
    const w = window.innerWidth || screen.width || 0;
    const h = window.innerHeight || screen.height || 0;
    if (w >= 900 && w > h) {
      return true;
    }
  }

  return false;
}

export function initSmartTvEnvironment(): boolean {
  if (typeof document === 'undefined') return false;
  const isTv = detectSmartTvBrowser();
  const root = document.documentElement;
  if (isTv) {
    root.setAttribute('data-smart-tv', 'true');
  } else {
    root.removeAttribute('data-smart-tv');
  }

  // Track short landscape TV/projection viewports (e.g. 960x540 or 1280x720) dynamically
  const syncViewportTraits = () => {
    const w = window.innerWidth || 0;
    const h = window.innerHeight || 0;
    const isShortLandscape = w >= 860 && h > 0 && h <= 760;
    if (isShortLandscape) {
      root.setAttribute('data-short-landscape', 'true');
    } else {
      root.removeAttribute('data-short-landscape');
    }
  };

  syncViewportTraits();
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', syncViewportTraits, { passive: true });
  }

  return isTv;
}

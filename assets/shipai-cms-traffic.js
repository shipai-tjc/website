import { configured, rpc } from './shipai-cms-connection.js';

const pages = {
  '': 'home', 'index.html': 'home', 'schedule.html': 'schedule',
  'history.html': 'history', 'testimonies.html': 'testimonies',
  'contact.html': 'contact', 'bible.html': 'bible', 'privacy.html': 'privacy'
};
const page = pages[location.pathname.split('/').pop()];
const visitorKey = 'shipai-visitor';
const preferenceKey = 'shipai-traffic-opt-out';
const sourceKey = 'shipai-traffic-source';
const now = Date.now();

function storageGet(storage, key) {
  try { return window[storage].getItem(key); } catch { return null; }
}

function visitorId() {
  try {
    const saved = JSON.parse(localStorage.getItem(visitorKey));
    if (saved?.id && saved.expires > now) return saved.id;
    const id = crypto.randomUUID();
    localStorage.setItem(visitorKey, JSON.stringify({ id, expires: now + 30 * 86400000 }));
    return id;
  } catch {
    return null;
  }
}

function sourceCategory() {
  if (!document.referrer) return 'direct';
  const { hostname } = new URL(document.referrer);
  if (hostname === location.hostname) return 'internal';
  if (/(^|\.)(google\.(com|[a-z]{2}|(com|co)\.[a-z]{2})|bing\.com|yahoo\.com|duckduckgo\.com)$/.test(hostname)) return 'search';
  if (/(^|\.)(facebook\.com|instagram\.com|threads\.net|line\.me|youtube\.com|youtu\.be)$/.test(hostname)) return 'social';
  return 'referral';
}

function visitSource() {
  let source = sourceCategory();
  try {
    const saved = JSON.parse(sessionStorage.getItem(sourceKey));
    if (source === 'internal' && saved?.expires > now) source = saved.source;
    sessionStorage.setItem(sourceKey, JSON.stringify({ source, expires: now + 30 * 60000 }));
  } catch {
    // A blocked browser store still allows a coarse source category.
  }
  return source;
}

const optOut = document.getElementById('traffic-opt-out');
const respectsPrivacy = navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true;
let optedOut = storageGet('localStorage', preferenceKey) === '1';
if (optOut && !respectsPrivacy) {
  const updateLabel = () => {
    optOut.textContent = optedOut ? '重新允許這個瀏覽器參與統計' : '讓這個瀏覽器退出統計';
  };
  updateLabel();
  optOut.hidden = false;
  optOut.addEventListener('click', () => {
    try {
      if (optedOut) localStorage.removeItem(preferenceKey);
      else {
        localStorage.setItem(preferenceKey, '1');
        localStorage.removeItem(visitorKey);
      }
      optedOut = !optedOut;
      updateLabel();
    } catch {
      optOut.textContent = '瀏覽器未允許儲存偏好設定';
    }
  });
}

if (page && configured && window.top === window && !respectsPrivacy && !optedOut) {
  rpc('visitor_record', { p_page: page, p_source: visitSource(), p_visitor: visitorId() }).catch(() => {});
}

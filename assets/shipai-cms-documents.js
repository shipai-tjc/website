import { configured, rpc } from './shipai-cms-connection.js';

export const pagePaths = {
  home: 'index.html', news: 'index.html', schedule: 'schedule.html',
  contact: 'contact.html', history: 'history.html', testimonies: 'testimonies.html', bible: 'bible.html'
};
const dataFiles = { news: 'news', history: 'history', testimonies: 'testimonies' };
const previewMode = window.parent !== window && new URLSearchParams(location.search).get('cms-preview') === '1';

const preview = previewMode && new Promise(resolve => {
  const timer = window.setTimeout(() => finish(null), 3500);
  function finish(data) {
    clearTimeout(timer);
    window.removeEventListener('message', receive);
    resolve(data);
  }
  function receive(event) {
    if (event.origin === location.origin && event.source === window.parent && event.data?.type === 'shipai-preview') {
      finish(event.data);
    }
  }
  window.addEventListener('message', receive);
  window.parent.postMessage({ type: 'shipai-preview-ready' }, location.origin);
});

export async function baseline(key) {
  const path = dataFiles[key] ? '../data/' + dataFiles[key] + '.json' : '../data/cms-defaults.json';
  const response = await fetch(new URL(path, import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error('讀不到網站原始內容。');
  const data = await response.json();
  return dataFiles[key] ? data : data[key];
}

export async function published(key) {
  if (preview && (await preview)?.key === key) return (await preview).content;
  if (!configured) return null;
  return rpc('published', { p_key: key }).catch(() => null);
}

export function safeUrl(value, imagesOnly = false) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value, document.baseURI);
    return (url.protocol === 'https:' || (!imagesOnly && url.origin === location.origin && url.protocol === 'http:'))
      && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

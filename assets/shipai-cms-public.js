import { analyticsEnabled, configured, rpc } from './shipai-cms-connection.js';
import { baseline, pagePaths, published, safeUrl } from './shipai-cms-documents.js';

const key = location.pathname.endsWith('/') ? 'home'
  : Object.keys(pagePaths).find(name => location.pathname.endsWith('/' + pagePaths[name]));
const previewMode = window.parent !== window && new URLSearchParams(location.search).get('cms-preview') === '1';

function text(selector, value) {
  const element = document.querySelector(selector);
  if (element && typeof value === 'string') element.textContent = value;
}

function renderHome(data) {
  const imageUrl = safeUrl(data.image, true);
  const hero = document.querySelector('.home-video-hero');
  if (hero && imageUrl) {
    const image = document.createElement('img');
    image.className = 'cms-home-photo';
    image.alt = data.imageAlt || '';
    image.src = imageUrl;
    image.addEventListener('load', () => {
      hero.querySelector('video')?.pause();
      hero.replaceChildren(image);
    }, { once: true });
  }
  text('#home-visit-title', data.visitTitle);
  text('#home-transport-title', data.transportTitle);
  const main = document.querySelector('main');
  const movable = { quick: '.home-quick-links', visit: '#visit', transport: '#transport', news: '#news' };
  if (Array.isArray(data.order) && data.order.length === 4 && new Set(data.order).size === 4
      && data.order.every(item => Object.hasOwn(movable, item))) {
    for (const item of data.order) main.append(document.querySelector(movable[item]));
  }
}

function renderSchedule(data) {
  text('.page-hero h1', data.title);
  for (const [name, columns] of [['schedule', 2], ['fellowship', 3], ['religious-education', 3]]) {
    if (!Array.isArray(data[name]) || !data[name].every(row => row && typeof row === 'object')) continue;
    const rows = data[name].map(row => {
      const element = document.createElement('tr');
      for (const field of ['name', 'time', 'note'].slice(0, columns)) {
        element.insertCell().textContent = row[field] || '';
      }
      return element;
    });
    document.querySelector('#' + name + ' tbody').replaceChildren(...rows);
  }
}

function renderHistory(data) {
  text('#history-title', data.pageTitle);
  text('#history-intro', data.intro);
  const paragraphs = String(data.content || '').split(/\n+/).filter(Boolean).map(value => {
    const element = document.createElement('p');
    element.textContent = value;
    return element;
  });
  document.querySelector('#history-content').replaceChildren(...paragraphs);
}

async function apply() {
  if (key === 'home') {
    const data = await published('home');
    if (data) renderHome(data);
  } else if (key === 'history') {
    renderHistory(await published(key) || await baseline(key));
  } else if (key === 'schedule' || key === 'contact') {
    const data = await published(key);
    if (key === 'schedule' && data) renderSchedule(data);
    if (key === 'contact' && data) {
      text('.page-hero h1', data.title);
      text('.hero-copy', data.intro);
      text('.section-head h2', data.formTitle);
    }
  }
}
apply().catch(() => {});

function visitSource() {
  if (!document.referrer) return 'direct';
  const hostname = new URL(document.referrer).hostname;
  if (hostname === location.hostname) return 'internal';
  if (/(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.com|duckduckgo\.com)$/.test(hostname)) return 'search';
  if (/(^|\.)(facebook\.com|instagram\.com|threads\.net|line\.me|youtube\.com|youtu\.be)$/.test(hostname)) return 'social';
  return 'referral';
}

if (key && configured && analyticsEnabled && !previewMode
    && navigator.doNotTrack !== '1' && navigator.globalPrivacyControl !== true) {
  rpc('record_view', { p_key: key, p_source: visitSource() }).catch(() => {});
}

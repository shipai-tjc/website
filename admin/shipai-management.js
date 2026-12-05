import { configured, rpc, setPassword, signIn, signOut, uploadPhoto } from '../assets/shipai-cms-connection.js';
import { baseline, pagePaths, safeUrl } from '../assets/shipai-cms-documents.js';

const $ = id => document.getElementById(id);
const labels = {
  home: '首頁', schedule: '崇拜與團契時間', contact: '聯絡頁', news: '最新消息',
  history: '教會沿革', testimonies: '生命見證', analytics: '瀏覽統計'
};
const roles = { viewer: '檢視者', editor: '編輯者', reviewer: '審核者', admin: '管理者' };
const sections = { quick: '常用入口', visit: '來訪資訊', transport: '交通方式', news: '最新消息' };
const sources = { direct: '直接或未知', search: '搜尋', social: '社群', referral: '其他網站', internal: '站內' };
const states = { published: '目前公開版本', draft: '編輯草稿', review: '待審核' };
const keys = Object.keys(sections);
const previewFrame = $('preview-frame');

let token;
let role;
let documentKey;
let record;
let working;
let previewData;
let dirty = false;
let generation = 0;

function create(tag, content) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  return element;
}

function action(label, run, primary = false) {
  const button = create('button', label);
  button.type = 'button';
  if (primary) button.className = 'primary';
  button.addEventListener('click', run);
  return button;
}

function canEdit() {
  return (role === 'editor' || role === 'admin') && record.state !== 'review';
}

function field(model, key, label, kind = 'text') {
  const wrapper = create('label', label);
  const input = create(kind === 'long' ? 'textarea' : 'input');
  if (kind === 'long') input.rows = 4;
  else input.type = kind;
  if (kind === 'checkbox') input.checked = Boolean(model[key]);
  else input.value = model[key] ?? '';
  input.addEventListener('input', () => {
    model[key] = kind === 'checkbox' ? input.checked : input.value;
    dirty = true;
  });
  wrapper.append(input);
  return wrapper;
}

function list(model, key, title, definition, initial = {}, extraFields) {
  const group = create('div');
  group.className = 'group';
  group.append(create('p', title));
  const entries = create('div');
  group.append(entries);
  function render(openIndex = -1) {
    entries.replaceChildren();
    model[key].forEach((item, index) => {
      const details = create('details');
      details.open = index === openIndex;
      const titleKey = definition[0][0];
      const summary = create('summary', item[titleKey] || '新增項目');
      const fields = create('div');
      fields.className = 'entry-fields';
      for (const [name, label, kind] of definition) fields.append(field(item, name, label, kind));
      if (extraFields) fields.append(extraFields(item));
      fields.addEventListener('input', () => { summary.textContent = item[titleKey] || '新增項目'; });
      const buttons = create('div');
      buttons.className = 'actions';
      for (const [distance, label] of [[-1, '上移'], [1, '下移']]) {
        const move = action(label, () => {
          const next = index + distance;
          [model[key][index], model[key][next]] = [model[key][next], model[key][index]];
          dirty = true;
          render(next);
          entries.children[next].querySelector('summary').focus();
        });
        move.disabled = index + distance < 0 || index + distance >= model[key].length;
        buttons.append(move);
      }
      buttons.append(action('移除', () => {
        model[key].splice(index, 1);
        dirty = true;
        render();
        (entries.children[index]?.querySelector('summary') || add).focus();
      }));
      fields.append(buttons);
      details.append(summary, fields);
      entries.append(details);
    });
  }
  const add = action('新增項目', () => {
    model[key].push({ ...initial });
    dirty = true;
    render(model[key].length - 1);
    entries.lastElementChild.querySelector('input,textarea').focus();
  });
  group.append(add);
  render();
  return group;
}

function photoControls(model, homepage = true) {
  const group = create('div');
  const input = create('input');
  const image = create('img');
  image.alt = '';
  image.className = 'photo';
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/webp';
  function thumbnail() {
    const src = safeUrl(model.image, true);
    image.hidden = !src;
    if (src) image.src = src;
    else image.removeAttribute('src');
  }
  const uploadLabel = create('label', homepage ? '上傳首頁照片' : '上傳公告圖片');
  uploadLabel.append(input);
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    await withLock(async () => {
      model.image = await uploadPhoto(file, token);
      dirty = true;
      thumbnail();
      refreshPreview();
      $('status').textContent = '照片已上傳，請儲存草稿。';
    });
    input.value = '';
  });
  thumbnail();
  group.append(image, uploadLabel, create('p', '僅上傳已確認可公開的照片。上傳後，知道網址的人即可開啟圖片。'),
    field(model, 'imageAlt', '照片替代文字'),
    action(homepage ? '恢復首頁影片' : '移除公告圖片', () => {
      model.image = '';
      dirty = true;
      thumbnail();
      refreshPreview();
    }));
  return group;
}

function orderControls(model) {
  const group = create('div');
  group.className = 'group';
  group.append(create('p', '首頁區塊順序'));
  const positions = model.order.map((key, index) => {
    const label = '位置 ' + (index + 1);
    const wrapper = create('label', label);
    const select = create('select');
    select.setAttribute('aria-label', label);
    for (const entry of keys) select.add(new Option(sections[entry], entry));
    select.value = key;
    select.addEventListener('change', () => {
      const previous = model.order.indexOf(select.value);
      [model.order[index], model.order[previous]] = [model.order[previous], model.order[index]];
      positions.forEach((position, slot) => { position.querySelector('select').value = model.order[slot]; });
      dirty = true;
    });
    wrapper.append(select);
    return wrapper;
  });
  group.append(...positions);
  return group;
}

function renderFields() {
  const model = working;
  const fields = $('fields');
  const scheduleFields = [['name','名稱'], ['time','時間']];
  const scheduleWithNote = [...scheduleFields, ['note','說明']];
  const build = {
    home: () => [photoControls(model), field(model, 'visitTitle', '來訪標題'),
      field(model, 'transportTitle', '交通標題'), orderControls(model)],
    schedule: () => [field(model,'title','頁面標題'), list(model,'schedule','崇拜聚會',scheduleFields),
      list(model,'fellowship','團契聚會',scheduleWithNote), list(model,'religious-education','宗教教育',scheduleWithNote)],
    contact: () => [field(model,'title','頁面標題'), field(model,'intro','介紹','long'), field(model,'formTitle','表單標題')],
    news: () => [field(model, 'visible', '在首頁顯示最新消息', 'checkbox'), list(model,'items','消息列表',[
      ['title','標題'], ['date','日期或標籤'], ['excerpt','摘要','long'], ['content','公告內文','long'], ['url','連結']
    ], {}, item => photoControls(item, false))],
    history: () => [field(model,'pageTitle','頁面標題'), field(model,'intro','導言','long'), field(model,'content','沿革內文','long')],
    testimonies: () => [list(model,'items','見證文章',[
      ['title','標題'], ['author','作者'], ['excerpt','搜尋摘要','long'], ['content','內文','long'],
      ['sourceUrl','原文連結'], ['image','照片網址'], ['imageAlt','照片替代文字']
    ], { slug: '' })]
  };
  fields.replaceChildren(...build[documentKey]());
  fields.disabled = !canEdit();
}

function refreshPreview() {
  previewData = { type: 'shipai-preview', key: documentKey, content: structuredClone(working) };
  const url = new URL('../' + pagePaths[documentKey], location.href);
  url.searchParams.set('cms-preview', '1');
  url.searchParams.set('v', String(Date.now()));
  if (documentKey === 'news') url.hash = 'news';
  if (documentKey === 'schedule') url.hash = 'schedule';
  previewFrame.src = url.href;
}

window.addEventListener('message', event => {
  if (event.origin === location.origin && event.source === previewFrame.contentWindow
      && event.data?.type === 'shipai-preview-ready' && previewData) {
    event.source.postMessage(previewData, location.origin);
  }
});

function validateChanges() {
  if (documentKey === 'news' || documentKey === 'testimonies') {
    for (const item of working.items) {
      if (!item.title?.trim()) throw new Error('消息和見證均需填寫標題。');
      for (const link of [item.url, item.sourceUrl, item.image]) {
        if (link && !safeUrl(link)) throw new Error('連結請使用有效的 HTTPS 或站內網址。');
      }
      if (documentKey === 'testimonies' && !item.slug) item.slug = 'testimony-' + crypto.randomUUID();
    }
  }
  if (documentKey === 'schedule') {
    for (const rows of [working.schedule, working.fellowship, working['religious-education']]) {
      if (rows.some(row => !row.name?.trim() || !row.time?.trim())) throw new Error('每一列都需要名稱和時間。');
    }
  }
  return working;
}

async function withLock(work) {
  const controls = [...$('workspace').querySelectorAll('button,select,input,textarea')];
  const disabled = controls.map(control => control.disabled);
  controls.forEach(control => { control.disabled = true; });
  try { await work(); }
  catch (error) { $('status').textContent = error.message; }
  finally { controls.forEach((control, index) => { control.disabled = disabled[index]; }); }
}

function change(operation, message) {
  return withLock(async () => {
    const body = { p_key: documentKey, p_revision: record.revision, p_action: operation };
    if (operation === 'save') body.p_content = validateChanges();
    await rpc('change', body, token);
    dirty = false;
    await openSection(documentKey);
    $('status').textContent = message;
  });
}

function renderActions() {
  const buttons = [];
  if (canEdit()) buttons.push(action('儲存草稿', () => change('save', '草稿已儲存。'), true));
  if (canEdit() && record.state === 'draft') {
    buttons.push(action('送交審核', () => {
      if (dirty) {
        $('status').textContent = '送審前請先儲存草稿。';
        return;
      }
      change('submit', '已送交審核。');
    }));
  }
  if (record.state === 'review' && (role === 'reviewer' || role === 'admin')) {
    buttons.push(action('核准並發布', () => change('publish', '已發布至官網。'), true),
      action('退回草稿', () => change('return', '已退回草稿。')));
  }
  $('actions').replaceChildren(...buttons);
}

const number = value => Number(value).toLocaleString('zh-TW');
const trafficPages = { home: '首頁', schedule: labels.schedule, contact: labels.contact,
  history: labels.history, testimonies: labels.testimonies, bible: '每日讀經', privacy: '隱私權政策' };

function statsTable(title, headers, values) {
  const table = create('table');
  table.createCaption().textContent = title;
  const heading = table.createTHead().insertRow();
  for (const label of headers) {
    const th = create('th', label);
    th.scope = 'col';
    heading.append(th);
  }
  const body = table.createTBody();
  for (const valuesRow of values) {
    const row = body.insertRow();
    for (const value of valuesRow) row.insertCell().textContent = value;
  }
  return table;
}

async function showStats(current) {
  $('view-total').textContent = '';
  $('view-tables').replaceChildren();
  const report = await rpc('visitor_report', { p_days: Number($('days').value) }, token);
  if (current !== generation) return;
  const counts = row => [number(row?.visitors ?? 0), number(row?.views ?? 0)];
  const page = $('traffic-page').value;
  const byPage = new Map(report.pages.map(row => [row.page, row]));
  const channels = page === 'all' ? report.sources : report.page_sources.filter(row => row.page === page);
  const bySource = new Map(channels.map(row => [row.source, row]));
  $('view-total').textContent = '全站訪客 ' + number(report.total.visitors) + ' 位，瀏覽 ' + number(report.total.views) + ' 次';
  $('view-tables').append(
    statsTable('各分頁瀏覽', ['分頁', '訪客', '瀏覽'], Object.entries(trafficPages)
      .map(([key, label]) => [label, ...counts(byPage.get(key))])),
    statsTable('流量來源', ['來源', '訪客', '瀏覽'], Object.entries(sources)
      .map(([key, label]) => [label, ...counts(bySource.get(key))]))
  );
}

async function openSection(key) {
  const current = ++generation;
  documentKey = key;
  dirty = false;
  previewData = null;
  previewFrame.removeAttribute('src');
  $('editor').hidden = true;
  $('analytics').hidden = key !== 'analytics';
  $('status').textContent = '載入中…';
  try {
    if (key === 'analytics') {
      await showStats(current);
      if (current === generation) $('status').textContent = '';
      return;
    }
    const next = await rpc('document', { p_key: key }, token);
    const data = next.working || next.live || await baseline(key);
    if (current !== generation) return;
    record = next;
    working = data;
    $('editor-title').textContent = labels[key];
    renderFields();
    renderActions();
    $('editor').hidden = false;
    $('status').textContent = states[record.state];
    refreshPreview();
  } catch (error) {
    if (current === generation) $('status').textContent = error.message;
  }
}

async function authorize(accessToken) {
  const member = await rpc('role', {}, accessToken);
  if (!Object.hasOwn(roles, member)) throw new Error('此帳號尚未獲得教會網站管理權限。');
  return member;
}

function enter(accessToken, member) {
  token = accessToken;
  role = member;
  $('identity').textContent = roles[role];
  $('login-status').textContent = '';
  $('login').hidden = true;
  $('workspace').hidden = false;
  $('section').value = 'home';
  openSection('home');
}

async function runLogin(form, execute) {
  const button = form.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  $('login-status').textContent = '處理中…';
  try { await execute(new FormData(form)); }
  catch (error) { $('login-status').textContent = error.message; }
  finally {
    button.disabled = false;
    form.elements.password.value = '';
  }
}

for (const [key, label] of Object.entries(labels)) $('section').add(new Option(label, key));
$('login-form').addEventListener('submit', event => {
  event.preventDefault();
  runLogin(event.currentTarget, async form => {
    const session = await signIn(form.get('email').trim(), form.get('password'));
    let member;
    try {
      member = await authorize(session.access_token);
    } catch (error) {
      await signOut(session.access_token).catch(() => {});
      throw error;
    }
    enter(session.access_token, member);
  });
});

const callback = new URLSearchParams(location.hash.slice(1));
let invitation = ['invite','recovery'].includes(callback.get('type')) ? callback.get('access_token') : null;
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
$('back-to-login').addEventListener('click', () => {
  if ($('password-form').querySelector('button').disabled) return;
  invitation = null;
  $('password-form').reset();
  $('password-form').hidden = true;
  $('login-form').hidden = false;
  $('login-status').textContent = '';
  $('login-form').elements.email.focus();
});
$('password-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!invitation) return;
  runLogin(event.currentTarget, async form => {
    const member = await authorize(invitation);
    await setPassword(form.get('password'), invitation);
    const accessToken = invitation;
    invitation = null;
    enter(accessToken, member);
  });
});

$('logout').addEventListener('click', async () => {
  if (!mayLeave()) return;
  const session = token;
  generation += 1;
  dirty = false;
  token = role = record = working = previewData = null;
  previewFrame.removeAttribute('src');
  $('fields').replaceChildren();
  $('workspace').hidden = true;
  $('login').hidden = false;
  $('password-form').hidden = true;
  $('login-form').hidden = false;
  $('login-status').textContent = '已登出。';
  await signOut(session).catch(() => {});
});

function mayLeave() {
  return !dirty || window.confirm('捨棄目前尚未儲存的修改？');
}
$('section').addEventListener('change', event => {
  if (mayLeave()) openSection(event.target.value);
  else event.target.value = documentKey;
});
$('reload').addEventListener('click', () => { if (mayLeave()) openSection(documentKey); });
for (const [key, label] of Object.entries(trafficPages)) $('traffic-page').add(new Option(label, key));
for (const id of ['days', 'traffic-page']) $(id).addEventListener('change', () => openSection('analytics'));
$('editor-form').addEventListener('submit', event => event.preventDefault());
$('preview-refresh').addEventListener('click', refreshPreview);
for (const mode of ['desktop','mobile']) {
  $('preview-' + mode).addEventListener('click', () => {
    previewFrame.classList.toggle('mobile', mode === 'mobile');
    for (const value of ['desktop','mobile']) $('preview-' + value).setAttribute('aria-pressed', value === mode);
  });
}
window.addEventListener('beforeunload', event => { if (dirty) event.preventDefault(); });

if (!configured) {
  $('login-status').textContent = '教會 CMS 尚未啟用。現有網站內容仍可透過 GitHub 編輯。';
  const fallback = create('a', '開啟 GitHub 管理');
  fallback.href = 'https://github.com/shipai-tjc/website';
  $('login').append(fallback);
} else {
  $('login-status').textContent = callback.has('error') ? '登入連結已失效，請向網站管理者索取新連結。' : '';
  $('password-form').hidden = !invitation;
  $('login-form').hidden = Boolean(invitation);
}

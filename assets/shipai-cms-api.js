const config = Object.freeze({
  url: 'https://xpepwbtbxotagzdwslhj.supabase.co',
  publishableKey: 'sb_publishable_wNsMnTTH_ANPsQR6PbNewA_LsYCc-4i',
  analytics: false
});
export const analyticsEnabled = config.analytics;
const baseUrl = /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(config.url || '') ? config.url : '';
export const configured = Boolean(baseUrl && /^sb_publishable_/.test(config.publishableKey));

async function request(path, { token, body, method = 'POST', mime = 'application/json' } = {}) {
  if (!configured) throw new Error('教會 CMS 尚未設定連線。');
  const headers = { apikey: config.publishableKey };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = mime;
  const response = await fetch(baseUrl + path, {
    method, headers, cache: 'no-store', credentials: 'omit',
    body: mime === 'application/json' ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(12000)
  }).catch(() => { throw new Error('無法連線，請確認網路後再試。'); });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.message || data?.error_description || data?.msg || '';
    const authError = {
      invalid_credentials: '電子郵件或密碼不正確。',
      email_not_confirmed: '請先完成電子郵件驗證。',
      otp_expired: '登入連結已失效，請向網站管理者索取新連結。',
      weak_password: '新密碼不符合安全要求，請改用較長且不易猜測的密碼。',
      same_password: '新密碼須與目前密碼不同。'
    };
    throw new Error(authError[data?.error_code || data?.code] || {
      CMS_FORBIDDEN: '此帳號沒有操作權限。',
      CMS_CONFLICT: '資料已有新版本，請重新載入後再繼續。',
      CMS_INVALID: '內容格式或大小超出允許範圍。'
    }[message] || (response.status === 401 ? '登入資訊錯誤或登入已到期。' :
      response.status === 429 ? '嘗試次數過多，請稍後再試。' : '連線失敗，請稍後重試。'));
  }
  return data;
}

export const rpc = (name, body, token) => request('/rest/v1/rpc/shipai_' + name, { body, token });
export const signIn = (email, password) =>
  request('/auth/v1/token?grant_type=password', { body: { email, password } });
export const signOut = token => request('/auth/v1/logout?scope=local', { token });

export async function uploadPhoto(file, token) {
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
  if (!extension || !file.size || file.size > 5 * 1024 * 1024) {
    throw new Error('請選擇 5 MB 以內的 JPG、PNG 或 WebP 圖片。');
  }
  const path = '/storage/v1/object/shipai-cms-images/' + crypto.randomUUID() + '.' + extension;
  await request(path, { token, body: file, mime: file.type });
  return baseUrl + path.replace('/object/', '/object/public/');
}
export const setPassword = (password, token) =>
  request('/auth/v1/user', { token, body: { password }, method: 'PUT' });

# 石牌教會網站管理

入口為 [網站管理](https://shipai.tjchurch.org.tw/admin/)。發布從教會專案的已核准版本讀取，首頁影片、聚會時間與其他頁面會先使用網站原有內容，直到有已核准的 CMS 版本。登入資訊保存在目前分頁的記憶體內，重新整理需再次登入。

## 啟用正式環境

1. 使用教會持有的 Supabase 帳號與專案。依照檔名順序在該專案套用 `supabase/migrations/` 內的遷移。
2. 在 Authentication 的 URL Configuration 設定 Site URL 及允許的回呼網址為 `https://shipai.tjchurch.org.tw/admin/`。關閉公開註冊。啟用並測試實際寄送邀請與重設密碼的郵件服務。邀請／復原連結須重新導向管理頁，以帶有 `type=invite` 或 `type=recovery` 的登入回呼開啟密碼設定。
3. 由教會管理者使用 Supabase Auth 發出邀請。建立使用者後，依 UUID 新增 CMS 角色。使用者需點開邀請連結並設定密碼。請勿在 GitHub 或聊天提供密碼。
4. 在 `assets/shipai-cms-connection.js` 設定教會專案 URL 和公開 API 金鑰（`sb_publishable_…`）。先在預覽部署驗證登入、草稿、審核及公開頁呈現，再部署至官網。正式測試帳號完成驗證後停用。
5. 瀏覽統計從部署日起累積，依台灣日期及來源分類。訪客以期間內的隨機瀏覽器識別碼去重，各分頁及來源的訪客數可能重疊。瀏覽器阻擋本機儲存時，只計瀏覽次數。資料保留 35 天，訪客可於隱私權政策頁退出。

新增管理者時，使用 Supabase Auth 顯示的 UUID 與電子郵件：

```sql
insert into public.tjc_cms_members (user_id, email, role)
values ('管理者的 Supabase Auth UUID', '管理者的電子郵件', 'admin');
```

`viewer` 可檢視，`editor` 可改稿並送審，`reviewer` 可核准或退回，`admin` 兼具編輯與審核權限。停用使用者時將其 CMS 成員的 `active` 設為 `false`。電子郵件更改時，由教會管理者同步更新成員資料。

首頁照片可替換首頁影片。最新消息可新增文字、網址與公告圖片，儲存草稿後送審。核准發布後，勾選「在首頁顯示最新消息」的版本會在首頁顯示。只上傳已取得公開授權的 JPG、PNG、WebP（每張 5 MB 以下）。上傳的檔案有公開網址，與頁面草稿分開管理。生命見證保留原有搜尋與文章連結。

聖經元素表與最新聚會影片依網站現有自動排程更新。已發布的網站內容由獨立資料庫保存，GitHub 則保存頁面程式與初始內容。

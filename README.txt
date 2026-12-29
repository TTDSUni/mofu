MOFU 沫芙｜女僕出勤手帳（v2.5.2）

專案結構（Cloudflare Workers）：
- worker.js                    ：Cloudflare Worker 後端代理、嚴格安全標頭、版本號長快取、/widget 路由與正式網域轉址
- wrangler.jsonc               ：Cloudflare Workers 設定檔與 Google Sheet 分頁 gid
- public/index.html            ：主頁面結構、PWA、班表卡產生器、手機桌面小工具（iPhone & Android）與 SEO/OG 標記
- public/styles.css            ：介面樣式（淺／深色活動色票、班表卡介面與 prefers-reduced-motion）
- public/theme-init.js         ：頁面載入前同步套用深淺色主題（防止閃白）
- public/qr.js                 ：純前端零相依 ISO/IEC 18004 QR Code 產生器
- public/card-generator.js     ：女僕端／客人版個人班表卡 Canvas 產生器（預設自選照片＋單週極簡、不上傳照片）
- public/widget.html / .css / .js：獨立極簡 `/widget` 班表小工具頁（Android 網頁小工具與內嵌用，支援 `?fav=`、`?theme=`、自動深淺色與離線快取）
- public/mofu-widget.js        ：iOS Scriptable 桌面與鎖定畫面小工具原始腳本（讀現有公開 API、自動深淺色、主推倒數、離線快取）
- public/mofu-widget.scriptable：可直接匯入 Scriptable 的 `.scriptable` 設定檔
- public/app.js                ：前端互動邏輯、別名搜尋篩選、CSV 解析、日曆匯出、賓果與離線／更新提示
- public/manifest.webmanifest  ：PWA 安裝設定檔
- public/sw.js                 ：PWA Service Worker（HTML & API 網路優先、版本化靜態檔快取優先）
- public/favicon.svg / .ico    ：純排版網站圖示
- public/icon-192.png / 512.png：主畫面與 Apple Touch 圖示
- public/og-image.png          ：純文字排版 1200×630 社群分享卡片
- public/robots.txt / sitemap.xml：搜尋引擎爬蟲規則與網站地圖

部署方式：
- 部署命令：npx wrangler deploy
- 改版更新快取：同步遞增 index.html / widget.html 的 ?v=2.5.2、app.js 的 APP_VERSION 與 sw.js 的 VERSION 即可。
- wrangler.jsonc 環境變數（vars）：
  * INDEX_GID    ：月份索引分頁 gid（必填，控制多月份班表對應）
  * EVENT_GID    ：活動索引分頁 gid（選填，未設定時不顯示活動功能）
  * SHIFT_GID    ：班別規則分頁 gid（選填，未設定時使用內建平假日規則）
  * MAID_GID     ：女僕檔案分頁 gid（選填，提供獸設、圖示、IG 與畢業隱藏狀態）
  * PUBLISHED_ID ：（選填）覆蓋 worker.js 預設的 Google 試算表發布 ID
- 必須在 Google 試算表「檔案 → 共用 → 發布到網路」將各分頁發布為 CSV。
- API 端點驗證：
  * /api/months                ：已登錄的月份清單（JSON）
  * /api/sheet?month=YYYY-MM   ：指定月份班表（CSV；未公布月份回 204）
  * /api/events                ：活動資料（CSV；未設定 EVENT_GID 回 204）
  * /api/shifts                ：班別時間規則（CSV；未設定 SHIFT_GID 回 204）
  * /api/maids                 ：女僕檔案資料（CSV；未設定 MAID_GID 回 204）

Google 試算表欄位說明：
1. 月份索引分頁（INDEX_GID）：月份,gid
   - 月份格式為 YYYY-MM，gid 為該月份分頁的純數字 ID。

2. 各月份班表分頁：日期,女僕,班別,假日班制（選填）,備註（選填）
   - 班別可用 + 合併同日多班（例如：早+中、早+晚）。
   - 假日班制可填「是」或「否」，用於國定假日套用假日班制；週三固定公休。
   - 備註（選填）：可填「最終出勤」、「代班」、「特裝」等，會顯示在今日／明日卡、當日彈窗、女僕個人出勤彈窗、.ics 匯出、Android /widget 與 iOS Scriptable 小工具。

3. 活動索引分頁（EVENT_GID）：活動名稱,開始日期,結束日期,顏色,備註
   - 單日活動：開始日期＝結束日期，或結束日期留空。
   - 活動週／跨月活動：填寫起訖日期（含當日）；可跨月份自動高亮。
   - 可用顏色：粉色、奶茶、紫色、黃色、綠色、藍色（其他值回退成粉色）。
   - 同日可有多個活動；月曆顯示最多 2 個，點開日期可看全部。

4. 班別規則分頁（SHIFT_GID）：適用範圍,開始日期,結束日期,班別,開始時間,結束時間,排序
   - 適用範圍支援：平日、假日、每日、指定日期（疊加或覆蓋同名班別）、特殊班制（整天完全改用該組規則，不套用平／假日預設；亦支援別名「指定日期(取代)」）。時間格式 HH:MM，跨日可填 24:00 以上。

5. 女僕檔案分頁（MAID_GID）：女僕,獸設,圖示,IG,狀態
   - IG 支援填入 @帳號、帳號或完整 Instagram 網址。
   - 狀態填入「畢業 / 已畢業 / 隱藏 / hidden / inactive / graduated」會自常駐名單與賓果隱藏，但保留歷史月曆班表。

注意事項：
- 網頁每五分鐘及重新聚焦（冷卻 30 秒）時自動同步資料，所有日期與倒數統一以台灣時間（UTC+8）計算。
- 所有安全標頭（含 HSTS、CSP 與靜態檔版本號長快取）皆由 worker.js 統一附加（搭配 run_worker_first: true）。
- 正式網域為 https://mofumaidcafe-unimade.com/；本機、區網 IP 與 Cloudflare Preview 網址不會觸發強制轉址。

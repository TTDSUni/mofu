MOFU v7 資料驅動班別

1. 在現有 Google Sheet 新增「班別規則」分頁，貼上 班別規則範本.csv 全部內容。
2. 透過「檔案 -> 共用 -> 發布到網路」，選擇該分頁並輸出 CSV。
3. 把新分頁網址中的 gid 填入 wrangler.jsonc 的 SHIFT_GID（保留你正式環境已設定的 INDEX_GID、EVENT_GID，不能用空字串覆蓋！）。
4. 將 worker.js / public/index.html 部署；如果現有設定已填妥，建議只在原有 wrangler.jsonc 增加 SHIFT_GID，而不是整份取代。
5. 先開 /api/shifts 確認輸出 CSV，再看 12/31 是否顯示 C 班。

規則類型：平日、假日、每日、指定日期。指定日期可用起迄日，該期間新增班次；如果班別代碼與基礎班相同，指定日期會覆寫該班的時間。
跨日時間用 25:00 表示隔日 01:00；週三仍固定公休（即使配置了規則）。
注意：未設定 SHIFT_GID 時只啟用基本平／假日班次，不會出現 C 班。

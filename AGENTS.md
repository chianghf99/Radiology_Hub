# Project Rules

## 1. Schedule Parsing Rules (班表讀取與解析規則)
- **醫師休假資訊來源**：醫師休假請統一參考 **NI 班表文件最下方的說明/註記**（例如：`休假：黃俊肇（7/17–7/21）`），**切勿**參考 EVT 班表內部的註記。
- **EVT 中風取栓班表規則**：當解析、轉換或呈現 EVT 中風取栓班表時，**一律只讀取與呈現「台北」值班人員**，完全忽略淡水部分。在前台展示與編輯介面中均不需寫上「北:」前綴字樣，且過濾排除「劉家義」與「黃崇堯」。
- **門住急 MRI 週次對應**：MRI 班表的 `W1` ~ `W5` 欄位固定對應 **「週一至週五」**，而非日曆上的第幾週。
  - `W1` = 週一
  - `W2` = 週二
  - `W3` = 週三
  - `W4` = 週四
  - `W5` = 週五
- **代班資料 (covers) 填寫**：休假期間每一天的代班對應，皆須在資料庫的 `covers` 中以日期為 Key 逐日完整列出，不可遺漏休假的最後一日。
- **任務獨立代班 (taskKey-based covers)**：排班時沒有「預設的代班人」，各項工作的代理醫師均是個別獨立指派的。當休假醫師有多項工作需由不同人代班時，請在 `covers` 中設定為物件，依任務 Key（`angio`, `erct`, `ct`, `mri`, `ds_mri`, `picc`）指派代理人：
  * 若任務本身需要進一步區分台北與淡水院區（如門住 CT），可在該任務鍵下以物件 `{ tp, ds }` 填寫。
  * 範例一（6/4 姜信帆的 CT 與其他工作代班拆開）：
    ```javascript
    '6/4': {
      '姜信帆': { angio: '謝棖智', erct: '謝棖智', mri: '謝棖智', picc: '謝棖智', ct: '黃俊肇' }
    }
    ```
  * 範例二（7/17 黃俊肇的 CT 再拆台北與淡水院區）：
    ```javascript
    '7/17': {
      '黃俊肇': {
        ct: { tp: '謝棖智', ds: '姜信帆' },
        angio: '姜信帆', erct: '姜信帆', mri: '姜信帆', picc: '姜信帆', ds_mri: '姜信帆'
      }
    }
    ```
- **單日換班與交換班 (Swaps)**：非休假期間（未列在 `leaves` 中）的個別任務換班（例如 `7/23` 謝棖智的 MRI 換給黃俊肇），只要備註有寫明，也必須在 `covers` 中設定（如 `'7/23': { '謝棖智': { mri: '黃俊肇' } }`），系統會自動將工作轉移並對原醫師套用刪除線。
- **代班任務完全移轉 (Task Transfer)**：工作一旦被代班或換班，該任務在每日工作清單 (Today Card) 中會完全移交給代班醫師，原排定醫師的個人清單中將不會保留該任務。
- **嚴格遵守備註日期限制**：當醫師請假區間（如 7/17–7/21）大於某項工作（如 CT）的備註代班日期（如 7/17–7/20）時，未提及的日期（7/21）該工作必須由原排定醫師自理。在 `covers` 中必須使用物件指派其他有代班的項目，不可使用單一字串，避免誤指派該項工作。
- **週日 MRI 加班區塊 (`ni.mri_sunday`)**：如果班表中包含週日 MRI 值班（或加班，時段為 08:30–12:00），必須解析為 `ni.mri_sunday` 陣列，包含該月所有週日日期，格式：
  ```json
  [
    { "date": "7/5", "person": "黃俊肇", "note": "" }
  ]
  ```
- **血管攝影室（神經介入）TAE 雙人排班**：台北與淡水 TAE（`tp_tae`、`ds_tae`）支援單人或斜線分隔的雙人排班（學員 A / Cover B）。存入 Firestore `ni.angio` 時**必須直接保留 `A/B` 完整字串**（如 `黃俊肇/謝棖智`），不得拆分或只留一人；單人則存 `A`。

## 2. Medical Domain Knowledge (醫療領域專業術語)
- **PF (Plain Film)**：為「一般 X 光片」（常規 X 光診斷報告）的縮寫。此為一項**完全獨立**的工作項目，切勿與 CT（電腦斷層）或 MR/MRI（磁振造影）等其他影像報告工作混淆。班表備註中的「PF 代班」專指 X 光片的代班工作。

## 3. Git Deployment Rules (Git 部署與 Actions 規則)
- **不需要在推送後驗證 Git Job 狀態**：每次修改完成並成功 `git push` 後，直接向使用者回報修改內容與完成即可，無需主動執行監測或等待 GitHub Actions (CI/CD 狀態) 的終端機指令（如 `curl` API 或 `sleep` 查詢等），由使用者自行至 GitHub 確認。

## 4. EVT Evidence 實證庫三邊自動同步規則
凡涉及**新增、刪除或修正 EVT 臨床試驗文獻與數據**（含 PMID、收案條件、統計結果、quote 等），無須等待使用者提醒，一律自動完成以下三邊同步（若僅調整網頁純 UI／版面／樣式，只需改 `Radiology_Hub` 即可）：
1. **網頁端（`Radiology_Hub`）**：
   - 更新 [evt-trials-data.js](file:///Users/chiang/Desktop/Radiology_Hub/js/evt-trials-data.js)；若試驗總數、收錄截止月份或分類統計有變動，同步更新 [evt_evidence.html](file:///Users/chiang/Desktop/Radiology_Hub/tools/evt_evidence.html) 顯示文字。
   - 更新 [sw.js](file:///Users/chiang/Desktop/Radiology_Hub/sw.js) 快取版本號後 `git commit` 並 `git push`。
2. **OneDrive 知識庫母檔**（`/Users/chiang/Library/CloudStorage/OneDrive-個人/02_Radiology/教學與臨床參考/神經放射專科/文獻學習/EVT_Trials/`）：
   - 更新 `evt_trials_dataset.json` 與 `paper_ids.txt`。
   - **PDF 原檔保留與歸檔**：於 `01_PDFs/<category>/` 保留該篇 PDF 原檔（命名格式：`<Trial>_<Year>_<Journal>_PMID<PMID>.pdf`）。若使用者直接提供 PDF 則順手歸檔；若未提供則透過 `paper-finder`（PMC / OpenAlex / Europe PMC 合法 Open Access 管道）嘗試下載，屬付費牆無法自動取得時同步補登至 `01_PDFs/00_Missing_PDFs_醫院內網補抓清單.md`（附 PubMed / DOI 連結）。
   - 於對應分類目錄 `02_Trial_Cards/<category>/` 新增或更新該篇 Trial 的 Markdown 卡片。
   - 更新 `03_Synthesis_and_PostProd/` 下的總表 CSV 與 `00_EVT_Master_Guide_神放取栓實證總覽.md`（若無特別要求，不需額外維護 `04_Web_App/` 靜態備份）。
3. **Gemini Notebook (NotebookLM)**：
   - 目標筆記本 ID：`74e1bb20-d90e-464f-9d51-458567cb2671`（`腦中風取栓 EVT 48 大臨床試驗實證庫 (2015-2026.11)`；若收錄篇數或截止月份更新，可視情況以 `notebook_rename` 更新標題）。
   - **原地更新（禁止重建新筆記本）**：僅針對有變動的分類目錄重新合併 `cat "$cat_dir"/*.md > "/tmp/evt_merged_sources/${cat_name}_All_Trials.md"`，先刪除筆記本中舊的該分類來源與舊的 `00_EVT_Master_Guide_神放取栓實證總覽.md`，再透過 `/Users/chiang/.local/bin/nlm source add 74e1bb20-d90e-464f-9d51-458567cb2671 --file <path> --wait` 上傳新版。
   - **單篇 PDF 原文同步上傳**：Google AI Pro（NotebookLM Plus）單本上限為 300 份來源；凡成功取得該篇 PDF 原檔（`01_PDFs/<category>/<Trial>_<Year>_<Journal>_PMID<PMID>.pdf`），務必透過 MCP `source_add`（或 `nlm source add`）同步作為獨立來源上傳至筆記本，以保留單篇勾選比對與精準頁碼引用。

## 5. Git 多機協作規則（Mac ↔ Windows PC / 小艾）
- **統一在 `main` 分支工作**（GitHub Pages 部署來源即為 `main`）。
- 修改前先執行 `git status`、`git fetch origin` 並執行 `git pull --ff-only` 對齊遠端最新進度。
- 改完並驗證完成後，務必 `git commit` 並 `git push origin main`，保持雙機記憶與程式碼同步。

# [2026-12-05] 凍結維護總計畫（雙週排程 ＋ 網域到期下線）

> 本文件為**總計畫**，涵蓋多個子工作（基準修補、`/health` 強化、雲端排程建立、下線流程）。
> 需要修改程式碼的子工作（Phase 0 的 0-1、0-2）執行前，會依 `_template.md` 另立子計畫，並與使用者確認後才實作。

## 1. User Story
作為 Orderly & Steady 的維護者，專案已完成功能開發並進入**凍結維護**階段。我希望在網域到期（2027-06-08）前，系統能每兩週自動檢查可用性、網域剩餘天數、相依套件漏洞與 AI 模型下架狀態，並在有可修補漏洞時自動開出修補 PR（由我人工 review 後合併），以便於用最低人力成本維持網站安全可用，並在到期前有明確的下線流程。

**核心變更**：
- 建立「Claude Code 雲端排程任務」（`claude.ai/code/scheduled`），以 `CRON_TZ=Asia/Taipei 17 9 1,15 * *` 執行雙週維護。
- 建立一次性下線任務（2027-05-08 09:17 台北時間），產出下線清單。
- 安全邊界採兩層：Prompt 層禁止 merge／部署／動資料庫；GitHub 層以**不可 bypass** 的 ruleset 保護 `master`。
- 前置基準修補：`npm audit fix` 消除既有 14 個漏洞、`/health` 加入資料庫連線檢查。

### 1.1 現況盤點（2026-12-05 確認）
| 項目 | 現況 | 位置 |
|---|---|---|
| `master` 最新 commit | 停在 2026-10-10（PR #5 合併） | `1c958c5` |
| 已知漏洞 | 14 個，尚未修補 | `npm audit` |
| `/health` | 固定回 `{ status: "ok" }`，**不檢查 DB** | `server/app.ts:20` |
| AI 模型 ID | `claude-haiku-4-5-20251001` | `server/services/ai.ts:35` |
| CI job 名稱 | `Test & Build`（workflow `CI`） | `.github/workflows/ci.yml:14` |
| 文件中出現正式網域 | `docs/API.md` | 下線時須替換 |
| 網域到期日 | 2027-06-08 | Cloudflare Registrar |

## 2. 測試流程驗證 (Test Flow)
1. **準備環境**: 完成 Phase 0 全部項目；Phase 1 的雲端環境白名單已儲存。
2. **操作路徑**: 在雙週任務詳細頁點 **Run now**，開啟該次執行的 session。
3. **預期結果**:
   - 四項檢查（可用性、網域、相依套件、模型）均有結果，未卡在等待核准的步驟。
   - 若有可修補漏洞：產生 `claude/maintenance-YYYYMMDD` 分支與 `[maintenance] dependency security fixes YYYY-MM-DD` PR，CI `Test & Build` 通過，PR **未被合併**。
   - 嘗試直接 push 到 `master` 會被 ruleset 拒絕。
   - 最終訊息符合報告格式（整體狀態燈號、各項數字、需人工處理事項）。
4. **最終確認**: 第一次正式排程（2026-12-15）執行後，報告為 🟢 或僅有可解釋的 🟡；`master` 歷史中沒有任何非經 PR 的 commit。

## 3. Spec 與架構設計

### 3.1 技術細節 / 邏輯設計

#### Phase 0：一次性準備（建立排程前完成）
| # | 項目 | 做法 | 目的 | 執行者 |
|---|---|---|---|---|
| 0-1 | 基準修補 | 開分支 → `npm audit fix`（不加 `--force`）→ `npm test` → `npm run build` → 開 PR 合併 | 排程從乾淨狀態起跑，避免首份報告全紅 | Claude（需子計畫＋確認） |
| 0-2 | `/health` 加 DB 檢查 | handler 內 `await prisma.$queryRaw\`SELECT 1\``，失敗回 503 `{ status: "error" }` | 目前 DB 故障時仍回 `ok`，可用性檢查失真 | Claude（需子計畫＋確認） |
| 0-3 | Railway 用量上限 | Dashboard → Workspace → Usage，設 usage limit 與 alert | 雲端任務連不到 Railway，帳單保護只能靠平台設定 | 使用者 |
| 0-4 | 確認 Railway 自動部署 | Service → Settings → Source 的 auto-deploy | 決定「合併 PR = 上線」是否成立 | 使用者 |
| 0-5 | Cloudflare 自動續約 | Domain Registration → Auto-renew 關閉 | 讓網域依計畫於 2027-06-08 到期 | 使用者 |
| 0-6 | `master` 分支保護 | GitHub → Settings → Rules → 新增 ruleset：Require PR、Require status check `Test & Build`、**bypass list 留空** | 連結帳號可 bypass 的規則擋不住排程 push；使用者為 repo owner，必須關閉 bypass | 使用者 |

0-2 的設計備註：
- `prisma` 實例需從既有的 Prisma client 模組引入，不新建連線。
- 回應不得包含錯誤細節（避免洩漏連線資訊），僅記錄於 server log。
- 需新增對應單元測試（mock prisma 成功／失敗兩種情境）。

#### Phase 1：雲端環境網路白名單
- 新建環境 `os-maintenance`（不修改 Default，避免影響其他任務）。
- Network access：**Limited**，勾選 **Allow package managers**。
- Allowed domains：
  ```
  orderly-steady.com
  orderly-steady-production.up.railway.app
  rdap.verisign.com
  docs.claude.com
  platform.claude.com
  ```

#### Phase 2：雙週維護任務
| 欄位 | 值 |
|---|---|
| Name | `Orderly & Steady 凍結維護（雙週）` |
| Trigger | 先選 Weekly 建立，再於 Phase 3 改 Custom |
| Repository | `dizzydog-rgb/orderly-steady` |
| Cloud environment | `os-maintenance` |
| Model | Sonnet 等中階模型 |
| Connectors | **全部移除**（預設會帶入所有已連接的 connector，含寫入能力） |

Prompt 全文：
```text
你是 Orderly & Steady（repo: dizzydog-rgb/orderly-steady）的凍結維護執行者。
專案已進入凍結維護：不新增功能，只做安全性與可用性維護。
今天的日期以系統時間為準，時區 Asia/Taipei。

【硬性禁止】
- 禁止 merge 任何 PR、禁止 push 到 master、禁止觸發部署
- 禁止連線或操作正式資料庫，禁止執行任何 prisma migrate 指令
- 禁止修改 .env*、railway.json、wrangler.jsonc、prisma/schema.prisma
- 禁止升級 major 版本（只允許 patch / minor）
- 任何檢查失敗都不要嘗試補救上線環境，只記錄在報告中

【檢查項目】
1. 可用性：用 WebFetch 取得
   - https://orderly-steady.com/（確認 title 為 Orderly & Steady）
   - https://orderly-steady-production.up.railway.app/health（確認回傳 status ok）
2. 網域：用 WebFetch 取得 https://rdap.verisign.com/com/v1/domain/orderly-steady.com
   計算距離 expiration 的剩餘天數。
3. 相依套件：npm ci 後執行 npm audit --omit=dev --json 與 npm outdated，
   依 critical / high / moderate / low 分類，並標註是否影響 server 執行期。
4. 模型：確認 server/services/ai.ts 使用的模型 ID，
   用 WebFetch 查 Anthropic 官方 model deprecations 頁面，回報是否已排定下架及日期。

【修補流程（僅在第 3 項有可修補漏洞時執行）】
- 從 master 建立 claude/maintenance-YYYYMMDD 分支
- 執行 npm audit fix（不可加 --force）
- 依序執行 npm test、npm run build，任一失敗就放棄修補，只在報告記錄失敗原因
- 全部通過才 commit 並開 PR 到 master，PR 標題：
  [maintenance] dependency security fixes YYYY-MM-DD
  PR 內文附上修補前後的 audit 數字。不要 merge。

【報告格式（作為本次執行的最終訊息）】
## O&S 凍結維護報告 YYYY-MM-DD
- 整體狀態：🟢 正常 / 🟡 需注意 / 🔴 需處理
- 可用性：前端 / 後端 /health
- 網域剩餘天數：N 天（到期日）
- 漏洞：critical X / high X / moderate X / low X（修補後）
- PR：連結或「無需修補」或「修補失敗：原因」
- 模型下架：狀態
- 需要人工處理的事項：條列；沒有則寫「無」

【結束條件提醒】
若網域剩餘天數 ≤ 45 天，在報告最上方加上：
「⚠️ 已進入下線準備期，請執行下線清單，並在到期後關閉本排程任務。」
```

#### Phase 3：排程改為雙週
- 任務詳細頁 → Edit → Trigger 選 **Custom**：
  ```
  CRON_TZ=Asia/Taipei 17 9 1,15 * *
  ```
- 設計理由：
  - cron 無法表達「每隔 14 天」；`1,15` 間隔為 13～17 天，是最接近的寫法。替代方案為每週一 `CRON_TZ=Asia/Taipei 17 9 * * 1`。
  - 有 `CRON_TZ=` 前綴時，欄位以該時區解讀；無前綴則為 UTC。
  - 09:17 避開整點尖峰，降低排程延遲。

#### Phase 4：一次性下線任務
| 欄位 | 值 |
|---|---|
| Name | `Orderly & Steady 下線準備` |
| Trigger | One-time，2027-05-08 09:17（台北時間，到期前 31 天） |
| Repository / Environment | 同 Phase 2 |

Prompt 全文：
```text
Orderly & Steady 網域將於 2027-06-08 到期。不要修改任何程式碼、不要 push、不要開 PR。
只產出一份下線清單作為最終訊息，內容包含：
1. 用 WebFetch 確認 RDAP 到期日與目前可用性
2. 列出 repo 中所有出現 orderly-steady.com 的檔案與行號（README、docs 等）
3. 人工下線清單（依序）：
   a. 通知可能存在的使用者並提供資料匯出期限
   b. 刪除 Railway 上的 MySQL 資料與服務，取消 Railway Hobby
   c. 將 README、履歷、LinkedIn、方格子文章中的網址替換為 GitHub repo 或 Demo 影片
   d. 將 GitHub repo 設為 Archived
   e. 到 claude.ai/code/scheduled 關閉「O&S 凍結維護（雙週）」任務
```
一次性任務執行後自動停用，介面標示為 Completed。

#### Phase 5：驗證與日常操作
1. 雙週任務詳細頁點 **Run now**，立即試跑一次。
2. 檢查該次 session：四項檢查皆有結果、未卡在核准步驟（雲端預設 auto mode，但符合 ask rule 或多次被擋時仍會停下等待）。
3. 收到維護 PR：確認 CI `Test & Build` 通過 → 人工 review → 人工 merge。若 0-4 確認 auto-deploy 開啟，merge 即觸發 Railway 部署，此步永遠由使用者執行。
4. 暫停任務用詳細頁上方開關；修改時間或 prompt 用 **Edit**。

### 3.2 路由與 API 端點
- **API 端點**:
  - `GET /health`（0-2 變更：新增 DB 連線檢查；成功 200 `{ status: "ok" }`，失敗 503 `{ status: "error" }`）
- **頁面路由**: 無變動

### 3.3 資料庫變動
- 無 Schema 變動。`/health` 僅執行 `SELECT 1`，不需索引。

## 4. 環境與設定 (.env)
- 無新增環境變數。
- 雲端排程環境 `os-maintenance` **不設定任何機密**（不需 `DATABASE_URL`、`ANTHROPIC_API_KEY`；`npm test` 與 `npm run build` 依 CI 既有方式執行，不連正式 DB）。

## 5. Tasks

### Phase 0：一次性準備
- [x] 0-1. 基準修補：PR dizzydog-rgb/orderly-steady#6 已合併（29 → 10，critical 歸零）
- [x] 0-2. `/health` DB 檢查：PR dizzydog-rgb/orderly-steady#7 已合併；正式環境 `/health` 回 200 `{"status":"ok"}`
- [x] 0-3. Railway usage limit：email alert $5、hard limit $15（Hobby Plan，使用者，2026-12-05）
- [x] 0-4. 確認 Railway auto-deploy 設定：已開啟 auto-deploy 與 Wait for CI（使用者，2026-12-05）
- [x] 0-5. Cloudflare 網域自動續約已關閉，到期日 2027-06-08（使用者，2026-12-05）
- [x] 0-6. `master` ruleset（id 17347853）：Require PR、Require `Test & Build`（strict）、bypass 已清空，`current_user_can_bypass: never`
- [x] 0-7. `.claude/settings.json` deny 縮小為 `git push *master*` 與 force push（PR dizzydog-rgb/orderly-steady#8 已合併）

### Phase 1～4：排程建立
- [x] 1. 建立個人環境 `orderly-steady`（`env_01B835y8BA3mcyedyuPcdxqG`），Limited 網路＋5 個允許主機；已驗證正式站、`/health`、RDAP（剩 185 天）可連線
- [x] 2. 建立雙週維護任務 `trig_019FZvVGmWwaXr13ABYYsa4Q`（無 connector、push 通知、Model Sonnet）
- [x] 2-1. Prompt 修訂（2026-12-05，使用者同意）：新增「整體狀態判定」，僅已知殘留且模型未公告下架時為 🟢；已知殘留補註「不在請求路徑上」
- [x] 3. 排程 `CRON_TZ=Asia/Taipei 17 9 1,15 * *`，首次執行 2026-12-15 09:17（台北）
- [x] 4. 建立一次性下線任務 `trig_01DRwg1KLmU2WwJYs2u3Vkv9`（2027-05-08 09:17 台北）

### Phase 5：驗證
- [x] 5-1. Run now 試跑（2026-12-05）：🟡，四項檢查皆有結果；漏洞 10（全為已知殘留）、production 4；`/health` 200；網域 185 天；`claude-haiku-4-5-20251001` 仍為 Active，替代模型 `claude-haiku-5-5`；無 PR
- [x] 5-2. 驗證 ruleset：GitHub API `bypass_actors: []`、`current_user_can_bypass: never`，使用者於 UI 確認 bypass list is empty（2026-12-05）
- [ ] 5-3. 2026-12-15 首次正式排程報告確認

### 下線（2027-05-08 之後）
- [ ] 6-1. 依下線任務產出的清單逐項執行
- [ ] 6-2. 關閉雙週排程任務
- [ ] 6-3. 本計畫移至 `docs/plans/archive/`

## 6. 驗收結果
- （待完成後填寫）
- 預期用量：2026-12-15 至 2027-06-01 約 12 次雙週執行 ＋ 1 次下線任務。
- 文件同步：0-2 完成後更新 `docs/API.md`（`/health` 回應）、`docs/CHANGELOG.md`；凍結維護狀態記入 `docs/FEATURES.md`。

## 7. 使用者決策紀錄（2026-12-05）
1. 排程頻率：採 `CRON_TZ=Asia/Taipei 17 9 1,15 * *`。
2. Railway auto-deploy：已開啟，且已開啟 **Wait for CI**。合併到 `master` 且 CI `Test & Build` 通過後即自動部署（含 `prisma migrate deploy`），使用者接受「merge = 上線」。
3. 0-1、0-2：由 Claude 執行，子計畫如下（已完成並封存）：
   - `docs/plans/archive/2026-12-05-baseline-dependency-audit-fix.md`
   - `docs/plans/archive/2026-12-05-health-db-check.md`
4. Phase 1～4（環境、排程任務）：由 Claude 代為建立。順序為 0-1、0-2 合併且 0-6 ruleset 完成之後，避免排程在無保護、未修補的 `master` 上執行。

### 7.1 Railway auto-deploy 查證方式
1. Railway Dashboard → 專案 → 後端 Service → **Settings** → **Source**：
   - 有顯示 GitHub repo 與連接的 branch（`master`）→ 推送到該 branch 會自動部署。
   - 沒有連接 branch（或已 Disconnect）→ 不會自動部署。
   - 若有 **Wait for CI** 選項並已開啟 → 等 GitHub Actions 通過才部署。
2. 交叉確認：Service → **Deployments**，近期部署若顯示 commit 訊息與 GitHub 來源，代表由 push 觸發。
3. 注意：`railway.json` 設有 `preDeployCommand: npx prisma migrate deploy`，每次部署都會先執行 migration。

# [2026-12-05] 基準相依套件漏洞修補（總計畫 0-1）

> 上層計畫：`docs/plans/2026-12-05-freeze-maintenance-master-plan.md`（進行中） Phase 0-1

## 1. User Story
作為維護者，我希望在建立雙週維護排程之前，先把既有的相依套件漏洞修補到乾淨狀態，以便於排程第一次執行時只回報新出現的問題，而不是一整份累積的紅燈。

**核心變更**：執行 `npm audit fix`（不加 `--force`），只更新 `package-lock.json` 中的 patch／minor 版本，不修改任何應用程式碼。

### 1.1 修補前現況（2026-12-05 `npm audit`，依 lockfile 計算）
| 嚴重度 | 數量 |
|---|---|
| critical | 2 |
| high | 18 |
| moderate | 8 |
| low | 1 |
| **合計** | **29** |

> 上次（2026-10）盤點為 14 個，增加的部分是之後才公布的新 advisory。

- critical：`cross-spawn`、`proxy-addr`（皆為間接相依；`proxy-addr` 屬 Express 執行期）
- 直接相依受影響：`prisma`、`vite`、`vue`、`zod`、`happy-dom`、`vitest`、`@vitest/coverage-v8`
- 所有項目的 `fixAvailable` 皆為 `true`，表示**不需要 major 升級**即可修補。

## 2. 測試流程驗證 (Test Flow)
1. **準備環境**: `npm ci` 以目前 lockfile 安裝。
2. **操作路徑**: `npm audit fix` → `npx prisma generate` → `npm test` → `npm run build`。
3. **預期結果**: `npm audit` 的 critical／high 歸零（或僅剩無修補版本者，逐項記錄）；測試與建置全部通過。
4. **最終確認**: PR 的 CI `Test & Build` 通過；`git diff` 只包含 `package-lock.json`（如 `package.json` 版本範圍被調整，需逐項說明）。

## 3. Spec 與架構設計

### 3.1 技術細節 / 邏輯設計
- **修補方式**: `npm audit fix` 只在 `package.json` 的 semver 範圍內升級；禁止 `--force`（會引入 major 升級）。
- **風險點**:
  - `prisma` / `@prisma/client` 升級 minor：需確認兩者版本一致，並重新 `prisma generate`。
  - `railway.json` 設定 `preDeployCommand: npx prisma migrate deploy`：合併後部署會執行 migrate。本次沒有新的 migration，預期為 no-op，但會在 PR 中註明。
  - `vite`／`vue` minor 升級：以 `npm run build`（含 `vue-tsc` 型別檢查）驗證。
- **無法修補的項目**: 若 fix 後仍有殘留，記錄套件、嚴重度、原因，不強制處理。

### 3.2 路由與 API 端點
- 無變動。

### 3.3 資料庫變動
- 無。

## 4. 環境與設定 (.env)
- 無。`npm test` 以 mock 執行，不需要資料庫或 API 金鑰。

## 5. Tasks
- [x] 1. 從 `master` 建立分支 `claude/maintenance-baseline-20261205`
- [x] 2. `npm ci` → `npm audit fix` → 記錄修補後的 audit 數字（npm 10.9.9 觸發 arborist `edgesOut` bug，改用 npm 11；另以 `npm install` 提升 `vue`／`vitest`／`@vitest/coverage-v8` 下限並更新 `@vue/test-utils`）
- [x] 3. `npx prisma generate` → `npm test` → `npm run build`，任一失敗則停止並回報
- [x] 4. commit `package-lock.json`，開 PR 到 `master`，內文附修補前後數字與風險點（dizzydog-rgb/orderly-steady#6）
- [x] 5. 使用者 review 後合併
- [x] 6. 更新 `docs/CHANGELOG.md`

## 6. 驗收結果
- `npm audit`：29（critical 2／high 18／moderate 8／low 1）→ 10（high 5／moderate 5），critical 歸零；production 4（high，皆為 Prisma 6 `@prisma/config` 相依）。
- 拒絕 `npm audit fix` 將 `prisma` 降至 6.12.0 的變更，維持與 `@prisma/client` 同為 6.19.3。
- `npm test` 126/126 通過、`npm run build` 通過；PR 與合併後 master 的 CI `Test & Build` 皆 success。
- 已於 2026-12-05 合併並經 Railway 自動部署；雙週維護試跑確認剩餘 10 個皆為已知殘留。
- 文件同步：`docs/CHANGELOG.md` 0.9.7。

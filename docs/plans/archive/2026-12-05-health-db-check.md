# [2026-12-05] `/health` 加入資料庫連線檢查（總計畫 0-2）

> 上層計畫：`docs/plans/2026-12-05-freeze-maintenance-master-plan.md`（進行中） Phase 0-2

## 1. User Story
作為維護者，我希望雙週排程呼叫 `/health` 時，能真實反映後端與資料庫是否可用，以便於資料庫故障（例如 Railway MySQL 停止、額度用盡）時，報告會亮紅燈，而不是誤報正常。

**核心變更**：`GET /health` 在回應前執行 `SELECT 1`；成功回 200 `{ status: "ok" }`，失敗回 503 `{ status: "error" }`。

## 2. 測試流程驗證 (Test Flow)
1. **準備環境**: 單元測試以 `vi.mock('../../db')` mock Prisma，不需真實資料庫。
2. **操作路徑**: `supertest` 對 `app` 發出 `GET /health`。
3. **預期結果**:
   - `$queryRaw` resolve → 200，body `{ status: "ok" }`
   - `$queryRaw` reject → 503，body `{ status: "error" }`，body 中**不含**錯誤訊息
4. **最終確認**: `npm test` 全數通過；本機啟動 DB 與後端後 `curl localhost:3100/health` 回 200，停止 MySQL 容器後回 503。

## 3. Spec 與架構設計

### 3.1 技術細節 / 邏輯設計
- **位置**: `server/app.ts:20` 的既有 handler（不另拆路由檔，邏輯僅數行）。
- **實作**:
  ```ts
  import prisma from "./db";

  app.get("/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok" });
    } catch (err) {
      console.error("[health] database check failed", err);
      res.status(503).json({ status: "error" });
    }
  });
  ```
- **設計考量**:
  - 沿用 `server/db.ts` 的 Prisma singleton，不另建連線。
  - 回應不帶錯誤細節，避免洩漏主機名稱或連線字串，細節只寫入 server log。
  - Express 5 會自動把 async handler 的 rejection 交給錯誤處理，但這裡明確 `try/catch`，確保固定回 503 而非預設 500。
  - 使用 tagged template `$queryRaw`（參數化），不使用 `$queryRawUnsafe`。
- **型別**: 回應型別 `{ status: "ok" | "error" }`，若前端未使用則不放入 `src/types/index.ts`。

### 3.2 路由與 API 端點
- `GET /health`：200 `{ status: "ok" }` ／ 503 `{ status: "error" }`

### 3.3 資料庫變動
- 無。`SELECT 1` 不觸及任何資料表。

## 4. 環境與設定 (.env)
- 無新增。

## 5. Tasks
- [x] 1. 修改 `server/app.ts` 的 `/health` handler
- [x] 2. 新增 `server/__tests__/routes/health.spec.ts`（成功、失敗兩種情境）
- [x] 3. `npm test`、`npm run build` 通過
- [x] 4. 更新 `docs/API.md`（`/health` 回應）與 `docs/CHANGELOG.md`
- [x] 5. 開 PR 到 `master`，使用者 review 後合併（dizzydog-rgb/orderly-steady#7）

## 6. 驗收結果
- `npm test` 128/128 通過（新增 2 項）、`tsc -p tsconfig.server.json` 與 `npm run build` 通過；PR 與合併後 master 的 CI `Test & Build` 皆 success。
- 正式環境 `GET /health` 回 200 `{"status":"ok"}`（2026-12-05 由本 session 與雙週維護試跑各確認一次）。
- 未執行：本機停止 MySQL 後以 curl 確認 503 的手動驗證（由單元測試覆蓋失敗情境）。
- 文件同步：`docs/API.md`（新增 503 回應）、`docs/CHANGELOG.md` 0.9.8。

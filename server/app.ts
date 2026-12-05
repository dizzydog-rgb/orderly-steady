import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import mealRoutes from "./routes/meals";
import authRoutes from "./routes/auth";
import foodDictionaryRoutes from "./routes/foodDictionary";
import foodOverrideRoutes from "./routes/foodOverrides";
import prisma from "./db";

export const app = express();

app.use(cors({ credentials: true, origin: process.env.FRONTEND_URL ?? "http://localhost:5173" }));
app.use(cookieParser());
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/meals", mealRoutes);
app.use("/api/food-dictionary", foodDictionaryRoutes);
app.use("/api/food-overrides", foodOverrideRoutes);

// 健康檢查：一併確認資料庫連線，失敗回 503。
// 回應不帶錯誤細節，避免洩漏主機名稱或連線字串；細節只寫入 server log。
app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  } catch (err) {
    console.error("[health] database check failed", err);
    res.status(503).json({ status: "error" });
  }
});

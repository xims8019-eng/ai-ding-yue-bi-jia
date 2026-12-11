// Vercel Serverless Function: 定时刷新触发（Vercel Cron）。
// 和新闻页 xin-wen-ye 一样的结构：GET /api/cron，配了 CRON_SECRET 时
// 必须带 Authorization: Bearer <CRON_SECRET>（Vercel 定时任务会自动带）。
//
// 注意一个已核实的限制：水獭 shuita.xyz 对服务器直连返回 Cloudflare 403，
// 只有浏览器能读到 llms.txt 全文。所以这条 cron 先尝试直读，读不到就
// 如实返回 {ok:false, reason:"shuita 403"}，不伪造成功；真正的刷新
// 由 Muse 定时任务（08:02 / 13:02 / 19:02 北京时间）用浏览器读到
// llms.txt 后 POST /api/refresh 完成，和新闻页 Muse 触发刷新的做法一样。
// vercel.json 里只留一条 08:02（北京时间）的 cron 做备份，和新闻页一样。

import { getDb, savePrices } from "../server/src/db.js";
import { missingRequiredSkus, parseLlms } from "../server/src/parseLlms.js";

export const maxDuration = 60;

function sendJson(res: any, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.authorization ?? "";
    if (auth !== `Bearer ${secret}`) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }
  }
  try {
    const r = await fetch("https://shuita.xyz/llms.txt", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        Accept: "text/plain,*/*",
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) {
      sendJson(res, 200, {
        ok: false,
        reason: `shuita llms.txt returned HTTP ${r.status} (Cloudflare block on server-side fetch); use Muse refresh via POST /api/refresh`,
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    const text = await r.text();
    const { products, meta } = parseLlms(text);
    if (products.length === 0) {
      sendJson(res, 200, { ok: false, reason: "parsed 0 products from llms.txt", updatedAt: new Date().toISOString() });
      return;
    }
    // 缺合成的 Gemini Pro 3个月属正常（库中已有卡保留）；核心 22 档缺一档不写。
    const missing = missingRequiredSkus(products);
    if (missing.length > 0) {
      sendJson(res, 200, {
        ok: false,
        reason: `missing required SKUs: ${missing.join(",")}`,
        count: products.length,
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    const updatedAt = new Date().toISOString();
    const db = getDb();
    if (!db) {
      sendJson(res, 200, {
        ok: false,
        reason: "no database configured; parsed but not stored — use Muse refresh (POST /api/refresh) or commit data/prices.json",
        count: products.length,
        sourceUpdatedLabel: meta.sourceUpdatedLabel,
        updatedAt,
      });
      return;
    }
    await savePrices(db, products, meta, updatedAt);
    sendJson(res, 200, { ok: true, count: products.length, sourceUpdatedLabel: meta.sourceUpdatedLabel, updatedAt });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    sendJson(res, 200, { ok: false, reason: message, updatedAt: new Date().toISOString() });
  }
}

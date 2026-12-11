// POST /api/refresh — Muse 定时刷新用的写入口（和新闻页 Muse 触发刷新一样）。
// Muse 用浏览器读到水獭 llms.txt 全文后，把原文或解析好的产品数组 POST 过来，
// 这里解析、写 Turso。没配数据库时返回 503，并提示改走 GitHub 提交 data/prices.json。
// 鉴权：生产环境必须配 REFRESH_SECRET（可与 CRON_SECRET 同值），
// 请求带 Authorization: Bearer <REFRESH_SECRET>；没配时拒绝写入。

import { getDb, savePrices } from "../server/src/db.js";
import { missingRequiredSkus, parseLlms, type PriceItem } from "../server/src/parseLlms.js";

export const maxDuration = 60;

function sendJson(res: any, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req: any): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  const text = Buffer.concat(chunks).toString("utf-8");
  if (!text) return {};
  return JSON.parse(text);
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }
  const secret = process.env.REFRESH_SECRET || process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.authorization ?? "";
    if (auth !== `Bearer ${secret}`) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }
  } else if (process.env.VERCEL_ENV === "production") {
    sendJson(res, 503, { error: "REFRESH_SECRET is not configured; set it in Vercel env vars" });
    return;
  }
  try {
    const body = await readBody(req);
    let products: PriceItem[];
    let meta: { shopCount: number | null; listingCount: number | null; sourceUpdatedLabel: string | null; updatedAt: string | null };
    let updatedAt: string = new Date().toISOString();
    if (typeof body.llmsText === "string" && body.llmsText.length > 100) {
      const parsed = parseLlms(body.llmsText);
      products = parsed.products;
      meta = parsed.meta;
      if (body.updatedAt) updatedAt = String(body.updatedAt);
    } else if (Array.isArray(body.products) && body.products.length > 0) {
      products = body.products as PriceItem[];
      meta = {
        shopCount: body.meta?.shopCount ?? null,
        listingCount: body.meta?.listingCount ?? null,
        sourceUpdatedLabel: body.meta?.sourceUpdatedLabel ?? null,
        updatedAt: null,
      };
      if (body.meta?.updatedAt) updatedAt = String(body.meta.updatedAt);
    } else {
      sendJson(res, 400, { error: "body must include llmsText or products[]" });
      return;
    }
    if (products.length === 0) {
      sendJson(res, 400, { error: "parsed 0 products" });
      return;
    }
    // 真实 llms 只有核心 22 档（缺合成的 Gemini Pro 3个月属正常，库中已有卡
    // 由 savePrices 只 upsert 不删除而保留）；其余 22 档缺一档拒绝整次写入。
    const missing = missingRequiredSkus(products);
    if (missing.length > 0) {
      sendJson(res, 400, { error: `missing required SKUs: ${missing.join(",")}`, count: products.length });
      return;
    }
    const db = getDb();
    if (!db) {
      sendJson(res, 503, {
        error: "no database configured; parsed but not stored — commit the snapshot as data/prices.json via GitHub instead",
        count: products.length,
      });
      return;
    }
    await savePrices(db, products, meta, updatedAt);
    sendJson(res, 200, { ok: true, count: products.length, sourceUpdatedLabel: meta.sourceUpdatedLabel, updatedAt });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    sendJson(res, 500, { error: message });
  }
}

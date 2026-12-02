// GET /api/prices — 返回核心 19 档的最新价格。
// 优先读 Turso（配了数据库时）；没配或库里没数据时，返回仓库里
// data/prices.json 的快照，页面照常显示，不会空着。

import { getDb, readPrices } from "../server/src/db.js";
import snapshot from "../data/prices.json" with { type: "json" };

export const maxDuration = 60;

function sendJson(res: any, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "s-maxage=60, stale-while-revalidate=300" });
  res.end(JSON.stringify(body));
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }
  try {
    const db = getDb();
    if (db) {
      const stored = await readPrices(db);
      if (stored) {
        sendJson(res, 200, { ...stored, source: "db" });
        return;
      }
    }
    sendJson(res, 200, { ...snapshot, source: "snapshot" });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // 库读失败也别让页面空着：回落到快照。
    try {
      sendJson(res, 200, { ...snapshot, source: "snapshot", dbError: message });
    } catch {
      sendJson(res, 500, { error: message });
    }
  }
}

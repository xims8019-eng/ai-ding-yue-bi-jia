// Turso / libSQL 存取，和新闻页 xin-wen-ye 同一套做法。
// 没配 TURSO_DATABASE_URL / TURSO_AUTH_TOKEN 时返回 null，
// 调用方改用仓库里的 data/prices.json 快照，页面照常显示。

import { createClient, type Client } from "@libsql/client";
import {
  CORE_SKUS,
  GEMINI_RESET_FLOOR_ISO,
  GEMINI_RESET_SKUS,
  type PriceItem,
  type PriceMeta,
} from "./parseLlms.js";

let client: Client | null | undefined;

export function getDb(): Client | null {
  if (client !== undefined) return client;
  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  if (!url || !token) {
    client = null;
    return null;
  }
  client = createClient({ url, authToken: token });
  return client;
}

export async function ensureTables(db: Client): Promise<void> {
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS prices (
      sku TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      lowest_price REAL NOT NULL,
      highest_price REAL,
      shop_count INTEGER NOT NULL,
      official_usd REAL,
      official_cny REAL,
      official_label TEXT,
      note TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS price_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL,
      lowest_price REAL NOT NULL,
      taken_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refresh_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      status TEXT NOT NULL,
      source_updated_label TEXT,
      shop_count INTEGER,
      listing_count INTEGER,
      updated_at TEXT NOT NULL
    );
  `);
}

export interface StoredPrices {
  products: (PriceItem & { prevPrice: number | null; weekLow: number | null; updatedAt: string })[];
  meta: PriceMeta & { updatedAt: string | null; status: string };
}

export async function savePrices(
  db: Client,
  products: PriceItem[],
  meta: PriceMeta,
  updatedAt: string,
): Promise<void> {
  await ensureTables(db);
  const prev = new Map<string, number>();
  const week = new Map<string, number>();
  const rows = await db.execute("SELECT sku, lowest_price FROM prices");
  for (const r of rows.rows) prev.set(String(r.sku), Number(r.lowest_price));
  const weekRows = await db.execute(
    "SELECT sku, MIN(lowest_price) AS low FROM price_snapshots WHERE taken_at >= datetime('now', '-7 days') GROUP BY sku",
  );
  for (const r of weekRows.rows) week.set(String(r.sku), Number(r.low));

  const tx = await db.transaction("write");
  try {
    for (const p of products) {
      await tx.execute({
        sql: `INSERT INTO prices (sku, name, brand, lowest_price, highest_price, shop_count, official_usd, official_cny, official_label, note, source_url, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(sku) DO UPDATE SET name=excluded.name, brand=excluded.brand, lowest_price=excluded.lowest_price, highest_price=excluded.highest_price, shop_count=excluded.shop_count, official_usd=excluded.official_usd, official_cny=excluded.official_cny, official_label=excluded.official_label, note=excluded.note, source_url=excluded.source_url, updated_at=excluded.updated_at`,
        args: [p.sku, p.name, p.brand, p.lowestPrice, p.highestPrice, p.shopCount, p.officialUsd, p.officialCny, p.officialLabel, p.note, p.sourceUrl, updatedAt],
      });
      await tx.execute({
        sql: "INSERT INTO price_snapshots (sku, lowest_price, taken_at) VALUES (?, ?, ?)",
        args: [p.sku, p.lowestPrice, updatedAt],
      });
    }
    // llms 头部统计偶尔解析不到时保留库中旧值，不覆盖成空（和 Space 版一致）。
    const oldState = await tx.execute("SELECT source_updated_label, shop_count, listing_count FROM refresh_state WHERE id = 1");
    const old = oldState.rows[0];
    await tx.execute({
      sql: `INSERT INTO refresh_state (id, status, source_updated_label, shop_count, listing_count, updated_at)
            VALUES (1, 'idle', ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET status='idle', source_updated_label=excluded.source_updated_label, shop_count=excluded.shop_count, listing_count=excluded.listing_count, updated_at=excluded.updated_at`,
      args: [
        meta.sourceUpdatedLabel ?? (old ? String(old.source_updated_label ?? "") || null : null),
        meta.shopCount ?? (old ? Number(old.shop_count) : null),
        meta.listingCount ?? (old ? Number(old.listing_count) : null),
        updatedAt,
      ],
    });
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

export async function readPrices(db: Client): Promise<StoredPrices | null> {
  await ensureTables(db);
  const rows = await db.execute("SELECT * FROM prices ORDER BY rowid");
  if (rows.rows.length === 0) return null;
  const state = await db.execute("SELECT * FROM refresh_state WHERE id = 1");
  const s = state.rows[0];
  const products = [];
  // 按核心 23 档展示顺序排，不按 rowid（3 个月合成档后插入时 rowid 在最后）。
  const order = Object.keys(CORE_SKUS);
  const sortedRows = [...rows.rows].sort(
    (a, b) => order.indexOf(String(a.sku)) - order.indexOf(String(b.sku)),
  );
  for (const r of sortedRows) {
    const sku = String(r.sku);
    // Gemini 三档 2026-12-12 换口径：prev / 7 天最低只算重置点之后的快照，
    // 旧口径 ¥9.23 / ¥5 不能带回来（和 Space 版 ingest 同一口径）。
    const reset = GEMINI_RESET_SKUS.has(sku);
    const prevRows = await db.execute({
      sql: reset
        ? "SELECT lowest_price FROM price_snapshots WHERE sku = ? AND datetime(taken_at) >= datetime(?) ORDER BY datetime(taken_at) DESC LIMIT 1 OFFSET 1"
        : "SELECT lowest_price FROM price_snapshots WHERE sku = ? ORDER BY datetime(taken_at) DESC LIMIT 1 OFFSET 1",
      args: reset ? [sku, GEMINI_RESET_FLOOR_ISO] : [sku],
    });
    const weekRows = await db.execute({
      sql: reset
        ? "SELECT MIN(lowest_price) AS low FROM price_snapshots WHERE sku = ? AND datetime(taken_at) >= datetime('now', '-7 days') AND datetime(taken_at) >= datetime(?)"
        : "SELECT MIN(lowest_price) AS low FROM price_snapshots WHERE sku = ? AND datetime(taken_at) >= datetime('now', '-7 days')",
      args: reset ? [sku, GEMINI_RESET_FLOOR_ISO] : [sku],
    });
    products.push({
      sku,
      name: String(r.name),
      brand: String(r.brand),
      lowestPrice: Number(r.lowest_price),
      highestPrice: r.highest_price === null ? null : Number(r.highest_price),
      shopCount: Number(r.shop_count),
      officialUsd: r.official_usd === null ? null : Number(r.official_usd),
      officialCny: r.official_cny === null ? null : Number(r.official_cny),
      officialLabel: r.official_label === null ? null : String(r.official_label),
      note: String(r.note ?? ""),
      sourceUrl: String(r.source_url),
      prevPrice: prevRows.rows[0] ? Number(prevRows.rows[0].lowest_price) : null,
      weekLow:
        weekRows.rows[0] && weekRows.rows[0].low !== null
          ? Math.min(Number(r.lowest_price), Number(weekRows.rows[0].low))
          : Number(r.lowest_price),
      updatedAt: String(r.updated_at),
    });
  }
  return {
    products,
    meta: {
      shopCount: s ? Number(s.shop_count) : null,
      listingCount: s ? Number(s.listing_count) : null,
      sourceUpdatedLabel: s ? String(s.source_updated_label ?? "") : null,
      updatedAt: s ? String(s.updated_at) : null,
      status: s ? String(s.status) : "idle",
    },
  };
}

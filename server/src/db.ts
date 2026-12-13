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
      updated_at TEXT NOT NULL,
      lowest_shop_name TEXT,
      lowest_shop_token TEXT,
      lowest_shop_price REAL,
      buy_url TEXT,
      buy_label TEXT,
      direct_shop_name TEXT,
      direct_shop_price REAL,
      direct_shop_url TEXT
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
  // 旧库迁移：prices 表补最低价店/直达/购买链接 8 列（2026-12-13 全面检查：
  // 此前 Turso 路径整组丢这组字段，配了库反而店名全空、直达全没）。
  const cols = await db.execute("PRAGMA table_info(prices)");
  const have = new Set(cols.rows.map((r) => String(r.name)));
  const add: [string, string][] = [
    ["lowest_shop_name", "TEXT"], ["lowest_shop_token", "TEXT"], ["lowest_shop_price", "REAL"],
    ["buy_url", "TEXT"], ["buy_label", "TEXT"],
    ["direct_shop_name", "TEXT"], ["direct_shop_price", "REAL"], ["direct_shop_url", "TEXT"],
  ];
  for (const [name, type] of add) {
    if (!have.has(name)) await db.execute(`ALTER TABLE prices ADD COLUMN ${name} ${type}`);
  }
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
  // 旧行留作店铺字段兜底：llmsText/cron 路径解析不出店铺字段时，
  // 价格没变就保留旧店铺信息；价格变了就清掉对不上的 lowestShopPrice
  // 并把主按钮退回水獭页（和 Space ingest 同口径），直达店保留待下次核实。
  const oldRows = await db.execute("SELECT * FROM prices");
  const oldBySku = new Map(oldRows.rows.map((r) => [String(r.sku), r]));

  const tx = await db.transaction("write");
  try {
    for (const p of products) {
      const old = oldBySku.get(p.sku);
      const hasShop = p.lowestShopName != null;
      const priceChanged = old != null && Number(old.lowest_price) !== p.lowestPrice;
      const lowestShopName = hasShop ? p.lowestShopName ?? null : old ? (old.lowest_shop_name as string | null) : null;
      const lowestShopToken = hasShop ? p.lowestShopToken ?? null : old ? (old.lowest_shop_token as string | null) : null;
      const lowestShopPrice = hasShop
        ? p.lowestShopPrice ?? null
        : old && !priceChanged
          ? (old.lowest_shop_price as number | null)
          : null;
      const buyUrl = hasShop
        ? p.buyUrl ?? p.sourceUrl
        : old && !priceChanged && old.buy_url
          ? String(old.buy_url)
          : p.sourceUrl;
      const buyLabel = hasShop ? p.buyLabel ?? "去购买" : buyUrl === p.sourceUrl ? "去购买" : String(old?.buy_label ?? "去店铺购买");
      const directShopName = p.directShopName !== undefined && hasShop ? p.directShopName : old ? (old.direct_shop_name as string | null) : null;
      const directShopPrice = p.directShopPrice !== undefined && hasShop ? p.directShopPrice : old ? (old.direct_shop_price as number | null) : null;
      const directShopUrl = p.directShopUrl !== undefined && hasShop ? p.directShopUrl : old ? (old.direct_shop_url as string | null) : null;
      await tx.execute({
        sql: `INSERT INTO prices (sku, name, brand, lowest_price, highest_price, shop_count, official_usd, official_cny, official_label, note, source_url, updated_at, lowest_shop_name, lowest_shop_token, lowest_shop_price, buy_url, buy_label, direct_shop_name, direct_shop_price, direct_shop_url)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(sku) DO UPDATE SET name=excluded.name, brand=excluded.brand, lowest_price=excluded.lowest_price, highest_price=excluded.highest_price, shop_count=excluded.shop_count, official_usd=excluded.official_usd, official_cny=excluded.official_cny, official_label=excluded.official_label, note=excluded.note, source_url=excluded.source_url, updated_at=excluded.updated_at, lowest_shop_name=excluded.lowest_shop_name, lowest_shop_token=excluded.lowest_shop_token, lowest_shop_price=excluded.lowest_shop_price, buy_url=excluded.buy_url, buy_label=excluded.buy_label, direct_shop_name=excluded.direct_shop_name, direct_shop_price=excluded.direct_shop_price, direct_shop_url=excluded.direct_shop_url`,
        args: [p.sku, p.name, p.brand, p.lowestPrice, p.highestPrice, p.shopCount, p.officialUsd, p.officialCny, p.officialLabel, p.note, p.sourceUrl, updatedAt, lowestShopName, lowestShopToken, lowestShopPrice, buyUrl, buyLabel, directShopName, directShopPrice, directShopUrl],
      });
      // 同一时点重复刷新不重复插快照，避免 prev 被同价快照顶掉、涨跌消失。
      const lastSnap = await tx.execute({
        sql: "SELECT lowest_price, taken_at FROM price_snapshots WHERE sku = ? ORDER BY datetime(taken_at) DESC LIMIT 1",
        args: [p.sku],
      });
      const last = lastSnap.rows[0];
      if (!last || String(last.taken_at) !== updatedAt || Number(last.lowest_price) !== p.lowestPrice) {
        await tx.execute({
          sql: "INSERT INTO price_snapshots (sku, lowest_price, taken_at) VALUES (?, ?, ?)",
          args: [p.sku, p.lowestPrice, updatedAt],
        });
      }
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
      lowestShopName: r.lowest_shop_name == null ? null : String(r.lowest_shop_name),
      lowestShopToken: r.lowest_shop_token == null ? null : String(r.lowest_shop_token),
      lowestShopPrice: r.lowest_shop_price == null ? null : Number(r.lowest_shop_price),
      buyUrl: r.buy_url == null ? String(r.source_url) : String(r.buy_url),
      buyLabel: r.buy_label == null ? "去购买" : String(r.buy_label),
      directShopName: r.direct_shop_name == null ? null : String(r.direct_shop_name),
      directShopPrice: r.direct_shop_price == null ? null : Number(r.direct_shop_price),
      directShopUrl: r.direct_shop_url == null ? null : String(r.direct_shop_url),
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
      shopCount: s && s.shop_count != null ? Number(s.shop_count) : null,
      listingCount: s && s.listing_count != null ? Number(s.listing_count) : null,
      sourceUpdatedLabel: s ? String(s.source_updated_label ?? "") : null,
      updatedAt: s ? String(s.updated_at) : null,
      status: s ? String(s.status) : "idle",
    },
  };
}

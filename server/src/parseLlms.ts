// 解析水獭 shuita.xyz 公开的 llms.txt。
// 只读公开行情，不爬卡网、不绕验证。llms.txt 每小时更新，
// 直接 curl 会被 Cloudflare 挡（403），所以刷新由 Muse 用浏览器读
// 到文本后 POST /api/refresh，或由 /api/cron 尝试直读（失败会如实返回）。

export interface PriceItem {
  sku: string;
  name: string;
  brand: string;
  lowestPrice: number;
  highestPrice: number | null;
  shopCount: number;
  officialUsd: number | null;
  officialCny: number | null;
  officialLabel: string | null;
  note: string;
  sourceUrl: string;
  // 最低价店铺（由 scripts/add-lowest-shops.mjs 从水獭 MCP
  // /api/mcp/sku/<SKU>.json 合并进来；数据库路径自 2026-12-13 起
  // 同步存这组字段，llms 解析本身不带店铺信息时 savePrices 保留旧值）。
  lowestShopName?: string | null;
  lowestShopToken?: string | null;
  lowestShopPrice?: number | null;
  buyUrl?: string | null;
  buyLabel?: string | null;
  directShopName?: string | null;
  directShopPrice?: number | null;
  directShopUrl?: string | null;
}

export interface PriceMeta {
  shopCount: number | null;
  listingCount: number | null;
  sourceUpdatedLabel: string | null;
  updatedAt: string | null;
}

export interface ParsedPrices {
  products: PriceItem[];
  meta: PriceMeta;
}

// 核心 23 档（和 Muse 空间版一致；Gemini Pro 3个月不在水獭 llms.txt 里，
// 由刷新时从 gemini_pro_short 有货 listings 按标题含“3个月”过滤后拼行传入，
// 真实 llms.txt 直读时只解析出 22 档，属正常）。官方价是 llms.txt 里写的美区月价，
// 固定不变也照原文取，解析不到时用这里的默认值补。
export const CORE_SKUS: Record<string, { name: string; brand: string; officialUsd: number | null; officialCny: number | null }> = {
  gpt_plus_topup: { name: "Plus 月付直充", brand: "ChatGPT", officialUsd: 20, officialCny: 133 },
  gpt_plus_month: { name: "Plus 月付成品号", brand: "ChatGPT", officialUsd: 20, officialCny: 133 },
  gpt_go: { name: "Go 月付", brand: "ChatGPT", officialUsd: 8, officialCny: 53 },
  gpt_plus_short: { name: "短效 Plus", brand: "ChatGPT", officialUsd: null, officialCny: null },
  gpt_plus_year: { name: "Plus 年卡", brand: "ChatGPT", officialUsd: null, officialCny: null },
  gpt_plus_topup_half: { name: "Plus 半价直充", brand: "ChatGPT", officialUsd: null, officialCny: null },
  gpt_pro_5x: { name: "Pro 100", brand: "ChatGPT", officialUsd: 100, officialCny: 666 },
  gpt_pro_20x: { name: "Pro 200", brand: "ChatGPT", officialUsd: 200, officialCny: 1332 },
  claude_pro: { name: "Claude Pro", brand: "Claude", officialUsd: 20, officialCny: 133 },
  claude_5x: { name: "Claude 5X", brand: "Claude", officialUsd: 100, officialCny: 666 },
  claude_20x: { name: "Claude 20X", brand: "Claude", officialUsd: 200, officialCny: 1332 },
  gemini_pro: { name: "Gemini Pro", brand: "Gemini", officialUsd: 19.99, officialCny: 133 },
  gemini_ultra: { name: "Gemini Ultra", brand: "Gemini", officialUsd: 99.99, officialCny: 666 },
  gemini_pro_short: { name: "短效 Gemini Pro", brand: "Gemini", officialUsd: null, officialCny: null },
  gemini_pro_3month: { name: "Gemini Pro 3个月", brand: "Gemini", officialUsd: null, officialCny: null },
  grok_super: { name: "Super Grok 月卡", brand: "Grok", officialUsd: 30, officialCny: 200 },
  grok_plus: { name: "Grok Plus 月卡", brand: "Grok", officialUsd: null, officialCny: null },
  grok_super_15x: { name: "SuperGrok 15x 月卡", brand: "Grok", officialUsd: null, officialCny: null },
  grok_heavy: { name: "Grok Heavy 月卡", brand: "Grok", officialUsd: 300, officialCny: 1998 },
  cursor_pro: { name: "Cursor Pro", brand: "Cursor", officialUsd: null, officialCny: null },
  cursor_ultra: { name: "Cursor Ultra", brand: "Cursor", officialUsd: null, officialCny: null },
  codex_credit: { name: "Codex 额度", brand: "Codex", officialUsd: null, officialCny: null },
  gpt_otp: { name: "接码号", brand: "接码", officialUsd: null, officialCny: null },
};

// 2026-12-12 06:34 起 Gemini 三档换口径（正规月卡 ¥95 / 短效有货最低 ¥30 /
// 3 个月合成档 ¥48）：此前的历史价是旧口径（¥9.23 / ¥5），算 prevPrice /
// 7 天最低时不能把它们带回来，只算这个时间点及之后的快照。
export const GEMINI_RESET_FLOOR_ISO = "2026-12-12T06:34:00+08:00";
export const GEMINI_RESET_SKUS = new Set(["gemini_pro", "gemini_pro_short", "gemini_pro_3month"]);

// 真实 llms.txt 只有核心 22 档（3 个月是合成档，缺它属正常，库中已有卡保留）；
// 其余 22 档缺一档就拒绝整次刷新，避免半份数据覆盖。
export const REQUIRED_SKUS = Object.keys(CORE_SKUS).filter((sku) => sku !== "gemini_pro_3month");
export function missingRequiredSkus(products: PriceItem[]): string[] {
  const have = new Set(products.map((p) => p.sku));
  return REQUIRED_SKUS.filter((sku) => !have.has(sku));
}

const LINE_RE =
  /\[([^\]]+)\]\(https:\/\/shuita\.xyz\/sku\/([a-z0-9_]+)\): 可买最低价 ¥([\d.]+)(?:，店内最高 ¥([\d.]+))?(?:，(\d+) 家卡网在售)?(?:；美区官方月价 \$([\d.]+)（约 ¥([\d.]+)）)?/;

export function parseLlms(text: string): ParsedPrices {
  const meta: PriceMeta = { shopCount: null, listingCount: null, sourceUpdatedLabel: null, updatedAt: null };
  const head = text.match(/(\d+) 家发卡网[^、]*、([\d,]+) 件在售商品/);
  if (head) {
    meta.shopCount = Number(head[1]);
    meta.listingCount = Number(head[2].replace(/,/g, ""));
  }
  const upd = text.match(/数据更新状态：([^\n。]+)/);
  if (upd) meta.sourceUpdatedLabel = upd[1].trim();

  // 行尾最后一个括号是商品说明，例如（ChatGPT Pro 5X（$100 档）账号或代充）——
  // 说明里可能还有一层括号，所以不能用 [^）]*，要按括号深度从行尾往回找。
  // 若最后一组括号是官方价（约 ¥N）则说明没有商品说明。
  const lastParenNote = (line: string): string => {
    const end = line.lastIndexOf("）");
    if (end === -1) return "";
    let depth = 0;
    for (let i = end; i >= 0; i--) {
      if (line[i] === "）") depth++;
      else if (line[i] === "（") {
        depth--;
        if (depth === 0) {
          const inner = line.slice(i + 1, end);
          return inner.startsWith("约 ¥") ? "" : inner;
        }
      }
    }
    return "";
  };

  const products: PriceItem[] = [];
  const seenSkus = new Set<string>();
  for (const line of text.split("\n")) {
    const m = line.match(LINE_RE);
    if (!m) continue;
    const sku = m[2];
    const core = CORE_SKUS[sku];
    if (!core || seenSkus.has(sku)) continue;
    const lowestPrice = Number(m[3]);
    if (!Number.isFinite(lowestPrice) || lowestPrice <= 0) continue;
    seenSkus.add(sku);
    // 行尾最后一个括号是商品说明，例如（ChatGPT Pro 5X（$100 档）账号或代充）——
    // 说明里可能还有一层括号，所以不能用 [^）]*，要按括号深度从行尾往回找。
    const note = lastParenNote(line);
    const officialUsd = m[6] ? Number(m[6]) : core.officialUsd;
    const officialCny = m[7] ? Number(m[7]) : core.officialCny;
    const sourceUrl =
      sku === "gemini_pro_3month" ? "https://shuita.xyz/sku/gemini_pro_short" : `https://shuita.xyz/sku/${sku}`;
    products.push({
      sku,
      name: core.name,
      brand: core.brand,
      lowestPrice,
      highestPrice: m[4] && Number(m[4]) >= lowestPrice ? Number(m[4]) : null,
      shopCount: m[5] ? Number(m[5]) : 0,
      officialUsd,
      officialCny,
      officialLabel: officialUsd ? `美区官方月价 $${officialUsd}` : null,
      note,
      sourceUrl,
      // 默认去水獭商品页；有最低价店铺数据时由 add-lowest-shops.mjs 覆盖。
      // 3 个月合成档没有自己的水獭页，buyUrl 必须跟 sourceUrl 一样映射到短效页，
      // 不能拼 /sku/gemini_pro_3month。
      lowestShopName: null,
      lowestShopToken: null,
      lowestShopPrice: null,
      buyUrl: sourceUrl,
      buyLabel: "去购买",
      directShopName: null,
      directShopPrice: null,
      directShopUrl: null,
    });
  }
  // 按 CORE_SKUS 的顺序排，缺失的档直接丢掉、不编数据。
  const order = Object.keys(CORE_SKUS);
  products.sort((a, b) => order.indexOf(a.sku) - order.indexOf(b.sku));
  return { products, meta };
}

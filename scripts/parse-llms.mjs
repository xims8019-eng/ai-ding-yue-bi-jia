// 本地刷新脚本：Muse 用浏览器读到水獭 llms.txt 全文后，存成 llms.txt，
// 再跑这个脚本生成 data/prices.json，提交到 GitHub，Vercel 自动重新部署。
// 用法：bun scripts/parse-llms.mjs /tmp/llms.txt
// 和 server/src/parseLlms.ts 是同一套解析规则，保持一致。
import { readFileSync, writeFileSync } from "node:fs";

const CORE = {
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
  // 水獭 llms.txt 没有单独的 3 个月 SKU：这一档由刷新时从 gemini_pro_short
  // 的有货 listings 按标题含“3个月”过滤后，拼一行同格式文本进 llms 文件再解析
  // （只算 in_stock、标题明确 3 个月，排除学生 12 个月/年卡/18 个月/无货低价档）。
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

const LINE_RE = /\[([^\]]+)\]\(https:\/\/shuita\.xyz\/sku\/([a-z0-9_]+)\): 可买最低价 ¥([\d.]+)(?:，店内最高 ¥([\d.]+))?(?:，(\d+) 家卡网在售)?(?:；美区官方月价 \$([\d.]+)（约 ¥([\d.]+)）)?/;

const file = process.argv[2];
if (!file) {
  console.error("用法：bun scripts/parse-llms.mjs /path/to/llms.txt");
  process.exit(1);
}
const text = readFileSync(file, "utf-8");
const meta = { shopCount: null, listingCount: null, sourceUpdatedLabel: null, status: "idle", updatedAt: null, source: "shuita.xyz/llms.txt" };
const head = text.match(/(\d+) 家发卡网[^、]*、([\d,]+) 件在售商品/);
if (head) {
  meta.shopCount = Number(head[1]);
  meta.listingCount = Number(head[2].replace(/,/g, ""));
}
const upd = text.match(/数据更新状态：([^\n。]+)/);
if (upd) {
  meta.sourceUpdatedLabel = upd[1].trim();
  // "12月2日 15:32 更新" -> ISO（年份取当前年；1 月读到 12 月标签时回退一年）
  const m = meta.sourceUpdatedLabel.match(/(\d+)月(\d+)日 (\d+):(\d+)/);
  if (m) {
    const now = new Date();
    let year = now.getFullYear();
    if (Number(m[1]) === 12 && now.getMonth() === 0) year -= 1;
    if (Number(m[1]) === 1 && now.getMonth() === 11) year += 1;
    meta.updatedAt = `${year}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}T${m[3].padStart(2, "0")}:${m[4].padStart(2, "0")}:00+08:00`;
  }
}
const prev = JSON.parse(readFileSync(new URL("../data/prices.json", import.meta.url), "utf-8"));
const prevMap = new Map(prev.products.map((p) => [p.sku, p.lowestPrice]));
const history = JSON.parse(readFileSync(new URL("../data/history.json", import.meta.url), "utf-8"));
// Gemini 三档 2026-12-12 06:34 换口径（¥95/¥30/¥48）：prev / 7 天最低只算
// 重置点之后的快照，旧口径 ¥9.23/¥5 不能带回来（和 Space 版同一口径）。
const RESET_FLOOR = Date.parse("2026-12-12T06:34:00+08:00");
const RESET_SKUS = new Set(["gemini_pro", "gemini_pro_short", "gemini_pro_3month"]);
const baseYear = meta.updatedAt ? Number(meta.updatedAt.slice(0, 4)) : new Date().getFullYear();
const snapshotTime = (label) => {
  const m = String(label ?? "").match(/(\d+)月(\d+)日 (\d+):(\d+)/);
  if (!m) return null;
  // 历史标签只有月日：与当前快照同年，12 月标签出现在 1 月快照里时算上一年。
  let year = baseYear;
  const curMonth = meta.updatedAt ? Number(meta.updatedAt.slice(5, 7)) : null;
  if (curMonth === 1 && Number(m[1]) === 12) year -= 1;
  return Date.parse(`${year}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}T${m[3].padStart(2, "0")}:${m[4].padStart(2, "0")}:00+08:00`);
};
const nowMs = meta.updatedAt ? Date.parse(meta.updatedAt) : null;
const prevMs = prev.meta?.updatedAt ? Date.parse(prev.meta.updatedAt) : null;
// 行尾最后一个括号是商品说明，例如（ChatGPT Pro 5X（$100 档）账号或代充）——
// 说明里可能还有一层括号，所以不能用 [^）]*，要按括号深度从行尾往回找。
// 若最后一组括号是官方价（约 ¥N）则说明没有商品说明。
const lastParenNote = (line) => {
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

const products = [];
const seenSkus = new Set();
for (const line of text.split("\n")) {
  const m = line.match(LINE_RE);
  if (!m || !CORE[m[2]] || seenSkus.has(m[2])) continue;
  const sku = m[2];
  const core = CORE[sku];
  const note = lastParenNote(line);
  const lowest = Number(m[3]);
  if (!Number.isFinite(lowest) || lowest <= 0) continue;
  seenSkus.add(sku);
  // 7 天最低只算最近 7 天内的快照（此前取全部历史，Dec3 的低点会一直挂着，
  // 和 Space 版对不上）；Gemini 三档再叠加重置点过滤。
  const weekAgo = nowMs !== null ? nowMs - 7 * 24 * 3600 * 1000 : null;
  const weekLow = Math.min(
    lowest,
    ...(nowMs === null ? [] : history.snapshots
      .filter((s) => {
        const t = snapshotTime(s.label);
        if (t === null) return false;
        if (weekAgo !== null && t < weekAgo) return false;
        if (RESET_SKUS.has(sku) && t < RESET_FLOOR) return false;
        return true;
      }))
      .map((s) => s.prices[sku])
      .filter((v) => typeof v === "number"),
  );
  const prevPrice =
    RESET_SKUS.has(sku) && (prevMs === null || prevMs < RESET_FLOOR)
      ? null
      : prevMap.has(sku)
        ? prevMap.get(sku)
        : null;
  products.push({
    sku,
    name: core.name, // 显示名用短名，llms 标题是 SEO 长标题
    brand: core.brand,
    lowestPrice: lowest,
    highestPrice: m[4] && Number(m[4]) >= lowest ? Number(m[4]) : null,
    shopCount: m[5] ? Number(m[5]) : 0,
    officialUsd: m[6] ? Number(m[6]) : core.officialUsd,
    officialCny: m[7] ? Number(m[7]) : core.officialCny,
    officialLabel: m[6] ? `美区官方月价 $${m[6]}` : core.officialUsd ? `美区官方月价 $${core.officialUsd}` : null,
    note,
    sourceUrl: sku === "gemini_pro_3month" ? "https://shuita.xyz/sku/gemini_pro_short" : `https://shuita.xyz/sku/${sku}`,
    prevPrice,
    weekLow,
    updatedAt: meta.updatedAt,
  });
}
const order = Object.keys(CORE);
products.sort((a, b) => order.indexOf(a.sku) - order.indexOf(b.sku));
const missingSkus = order.filter((sku) => !seenSkus.has(sku));
if (products.length !== 23 || missingSkus.length > 0) {
  console.error(
    `只解析到 ${products.length} 档（缺 ${missingSkus.join("、") || "无"}），预期 23 档（含拼入的 Gemini Pro 3个月行），先别提交，检查 llms.txt 是不是没读全`,
  );
  process.exit(1);
}
writeFileSync(new URL("../data/prices.json", import.meta.url), JSON.stringify({ meta, products }));
const prices = Object.fromEntries(products.map((p) => [p.sku, p.lowestPrice]));
if (history.snapshots[history.snapshots.length - 1]?.label !== meta.sourceUpdatedLabel) {
  history.snapshots.push({ label: meta.sourceUpdatedLabel, prices });
}
history.snapshots = history.snapshots.slice(-30);
writeFileSync(new URL("../data/history.json", import.meta.url), JSON.stringify(history));
console.log(`解析到 ${products.length} 档，来源 ${meta.sourceUpdatedLabel}，已写 data/prices.json（店铺字段已清空，记得接着跑 bun scripts/add-lowest-shops.mjs）`);

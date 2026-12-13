// 把 data/lowest-shops.json（从水獭 MCP /api/mcp/sku/<SKU>.json 读到的
// 最低价店铺）合并进 data/prices.json，给卡片加“最低价店”和直达店铺链接。
// 用法：先跑 bun scripts/parse-llms.mjs /tmp/llms.txt 生成新快照，
// 再跑 bun scripts/add-lowest-shops.mjs
// （lowest-shops.json 要先按 MCP 最新数据手更新，见 README“去购买是怎么跳的”）。
// 规则：
// - lowest.price 必须和快照的 lowestPrice 一致，否则退出，不悄悄写错价。
// - 最低价店本身就是独立域名（token 形如 aicc98.com）且 verified 时，
//   buyUrl 直接指向该店铺，buyLabel 为“去店铺购买”。
// - 否则 buyUrl 仍是水獭商品页；若有 verified 的 direct 店，
//   另给 directShopUrl（卡片上显示“直达 <店名> ¥<价>”）。
// - direct 未验证（verified: false）或没有时，不生成直达链接。
import { readFileSync, writeFileSync } from "node:fs";

const DOMAIN_RE = /^[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}$/;

const pricesPath = new URL("../data/prices.json", import.meta.url);
const shopsPath = new URL("../data/lowest-shops.json", import.meta.url);
const data = JSON.parse(readFileSync(pricesPath, "utf-8"));
const shops = JSON.parse(readFileSync(shopsPath, "utf-8")).shops;

for (const p of data.products) {
  const entry = shops[p.sku];
  if (!entry || !entry.lowest) {
    console.error(`缺少 ${p.sku} 的最低价店铺数据，先更新 data/lowest-shops.json`);
    process.exit(1);
  }
  if (entry.lowest.price !== p.lowestPrice) {
    console.error(`${p.sku} 最低价对不上：快照 ¥${p.lowestPrice}，MCP 最低价店 ¥${entry.lowest.price}，先核对再跑`);
    process.exit(1);
  }
  p.lowestShopName = entry.lowest.name;
  p.lowestShopToken = entry.lowest.token;
  p.lowestShopPrice = entry.lowest.price;
  p.directShopName = null;
  p.directShopPrice = null;
  p.directShopUrl = null;
  const lowestIsDomain = DOMAIN_RE.test(entry.lowest.token) && entry.lowest.verified === true && !entry.lowest.usdt_only && entry.lowest.token !== "theyulin.com";
  if (lowestIsDomain) {
    // 最低价店自己就是独立站：去购买直达该店，水獭比价页作备选。
    // 但 USDT 专付的最低价店除外：用户用支付宝/微信付款，不能把它当成可直达的正常买价。
    p.buyUrl = `https://${entry.lowest.token}`;
    p.buyLabel = "去店铺购买";
  } else {
    p.buyUrl = p.sourceUrl;
    p.buyLabel = "去购买";
    const d = entry.direct;
    if (d && d.verified && DOMAIN_RE.test(d.token) && d.token !== "theyulin.com" && !d.usdt_only) {
      p.directShopName = d.name;
      p.directShopPrice = d.price;
      p.directShopUrl = `https://${d.token}`;
    }
  }
}

writeFileSync(pricesPath, JSON.stringify(data));
console.log(`已给 ${data.products.length} 档加上最低价店和购买链接`);
for (const p of data.products) {
  console.log(`- ${p.sku}: 最低价店 ${p.lowestShopName} ¥${p.lowestShopPrice}，${p.buyLabel} ${p.buyUrl}${p.directShopUrl ? `，直达 ${p.directShopName} ¥${p.directShopPrice} ${p.directShopUrl}` : ""}`);
}

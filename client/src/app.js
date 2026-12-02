// 前端只读数据：先问 /api/prices（配了 Turso 时是库里最新数据），
// 失败就读构建时拷进来的 data/prices.json 快照，页面不会空着。
const BRANDS = ["全部", "ChatGPT", "Claude", "Gemini", "Grok", "Cursor", "Codex"];
let all = [];
let meta = {};
let brand = "全部";
let view = "card";

const $ = (id) => document.getElementById(id);
const fmt = (n) => "¥" + Number(n).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function save(p) {
  if (p.officialCny == null || p.lowestPrice == null) return null;
  return p.officialCny - p.lowestPrice;
}
function dropPct(p) {
  if (p.prevPrice == null || !p.prevPrice) return null;
  return ((p.prevPrice - p.lowestPrice) / p.prevPrice) * 100;
}

async function load() {
  try {
    const r = await fetch("/api/prices", { cache: "no-store" });
    if (!r.ok) throw new Error("api " + r.status);
    const d = await r.json();
    all = d.products || [];
    meta = d.meta || {};
    if (d.source) $("meta-line").textContent += `（本次数据：${d.source === "db" ? "数据库最新" : "仓库快照"}）`;
  } catch {
    const r = await fetch("./data/prices.json", { cache: "no-store" });
    const d = await r.json();
    all = d.products || [];
    meta = d.meta || {};
  }
  renderStats();
  renderChips();
  render();
}

function renderStats() {
  $("stat-total").textContent = all.length;
  $("stat-stock").textContent = `${all.length} / ${all.length}`;
  $("stat-shops").textContent = meta.shopCount ?? "–";
  $("stat-updated").textContent = meta.sourceUpdatedLabel ? meta.sourceUpdatedLabel.replace(" 更新", "") : "–";
}

function renderChips() {
  const box = $("chips");
  box.innerHTML = "";
  for (const b of BRANDS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip" + (brand === b ? " active" : "");
    btn.textContent = b;
    btn.onclick = () => { brand = b; renderChips(); render(); };
    box.appendChild(btn);
  }
}

function filtered() {
  const q = $("search").value.trim().toLowerCase();
  let list = all.filter((p) => (brand === "全部" || p.brand === brand));
  if (q) list = list.filter((p) => (p.name + p.brand + p.sku).toLowerCase().includes(q));
  if ($("only-drop").checked) list = list.filter((p) => dropPct(p) !== null && dropPct(p) > 0);
  const sort = $("sort").value;
  const arr = [...list];
  if (sort === "save") arr.sort((a, b) => (save(b) ?? -1e9) - (save(a) ?? -1e9));
  else if (sort === "drop") arr.sort((a, b) => (dropPct(b) ?? -1e9) - (dropPct(a) ?? -1e9));
  else arr.sort((a, b) => a.lowestPrice - b.lowestPrice);
  return arr;
}

function render() {
  const list = filtered();
  $("count").textContent = `共 ${all.length} 档商品 · 当前显示 ${list.length} 档`;
  const dot = $("filter-dot");
  const active = $("sort").value !== "low" || $("only-drop").checked;
  dot.classList.toggle("hidden", !active);
  const box = $("list");
  box.className = view === "list" ? "cards list-view" : "cards";
  box.innerHTML = "";
  if (!list.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "没有符合条件的商品，换个筛选试试。";
    box.appendChild(p);
    return;
  }
  for (const p of list) {
    const card = document.createElement("article");
    card.className = "card";
    const s = save(p);
    const d = dropPct(p);
    const week = p.weekLow != null && p.weekLow < p.lowestPrice ? `<span class="low7">7 天最低 ¥${p.weekLow}</span>` : (p.weekLow === p.lowestPrice ? `<span class="low7">7 天最低</span>` : "");
    const buyUrl = p.buyUrl || p.sourceUrl;
    const buyLabel = p.buyLabel || "去购买";
    // 主按钮直达店铺时，备选链回水獭比价页；主按钮是水獭页时，
    // 有已验证的独立站就多一条“直达店铺”小链接。
    const altBuy =
      buyUrl !== p.sourceUrl
        ? `<a class="alt-buy" href="${p.sourceUrl}" target="_blank" rel="noopener">水獭比价</a>`
        : p.directShopUrl
          ? `<a class="alt-buy" href="${p.directShopUrl}" target="_blank" rel="noopener">直达 ${esc(p.directShopName)} ¥${p.directShopPrice}</a>`
          : "";
    const shopName = esc(p.lowestShopName) || "—";
    card.innerHTML = `
      <div class="top-row"><span class="src">水獭</span><span class="brand-tag">${p.brand}</span></div>
      <h2>${p.name}</h2>
      <p class="note">${p.note || ""}</p>
      <div class="price"><small>¥</small>${Number(p.lowestPrice).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</div>
      <div class="meta-line">
        <span class="badge">有货 ${p.shopCount} 家</span>
        ${p.officialLabel ? `<span>${p.officialLabel}（约 ¥${p.officialCny}）</span>` : ""}
        ${s !== null && s > 0 ? `<span>比官方省 ¥${s}</span>` : ""}
        ${d !== null && d !== 0 ? `<span>较上次 ${d > 0 ? "跌" : "涨"} ${Math.abs(d).toFixed(1)}%</span>` : ""}
        ${week}
      </div>
      <div class="bottom-row"><span class="shop">最低价店：${shopName}</span><span class="buy-wrap">${altBuy}<a class="buy" href="${buyUrl}" target="_blank" rel="noopener">${buyLabel}</a></span></div>`;
    box.appendChild(card);
  }
}

$("search").addEventListener("input", render);
$("sort").addEventListener("change", render);
$("only-drop").addEventListener("change", render);
$("filter-toggle").addEventListener("click", () => {
  $("filter-row").classList.toggle("hidden");
  $("filter-toggle").firstChild.textContent = $("filter-row").classList.contains("hidden") ? "筛选" : "收起";
});
$("view-card").addEventListener("click", () => { view = "card"; $("view-card").classList.add("active"); $("view-list").classList.remove("active"); render(); });
$("view-list").addEventListener("click", () => { view = "list"; $("view-list").classList.add("active"); $("view-card").classList.remove("active"); render(); });
$("refresh").addEventListener("click", async () => {
  $("refresh-note").textContent = "正在重新读取…（真正刷新每天 08:02 / 13:02 / 19:02 由定时任务做）";
  await load();
  $("refresh-note").textContent = "已重新读取当前最新数据。";
});

load();

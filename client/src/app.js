// 前端只读数据：先问 /api/prices（配了 Turso 时是库里最新数据），
// 失败就读构建时拷进来的 data/prices.json 快照，页面不会空着。
// 版式按 Winey 抖音视频里的截图重做（2026-12-02）：
// 截图 1：AI聚合比价空间主页（四格统计、搜索+筛选、商品快筛、计数行）；
// 截图 2：按商品筛选后的逐条报价卡（店铺标签、红色大价、有货徽标、观察时间、绿色去购买）；
// 截图 3–4：aiprice.club 的商品详情页（价格对比、渠道报价表、形态分栏、店铺行）。
// 本站只覆盖 23 档核心商品的最低价摘要，不是全量 6,477 条报价，
// 所以卡片按档展示最低价那条报价，详情页的渠道表只列已核实的最低价店和直达店，
// 全量渠道在水獭原商品页看。绝不编造没有的报价、店铺或库存数。
const CHIPS = [
  { label: "GPT Plus", test: (p) => p.sku.startsWith("gpt_plus") },
  { label: "Claude Pro", test: (p) => p.sku === "claude_pro" },
  { label: "Claude Max 20x", test: (p) => p.sku === "claude_20x" },
  { label: "Gemini Pro", test: (p) => p.name.includes("Gemini Pro") },
  { label: "Grok", test: (p) => p.sku.startsWith("grok_") },
  { label: "Cursor", test: (p) => p.sku.startsWith("cursor_") },
  { label: "Codex", test: (p) => p.sku === "codex_credit" },
  { label: "接码", test: (p) => p.sku === "gpt_otp" },
];
// 交付形态：按商品本身归类（直充 = 代充），不是逐店核实；
// 详情页的形态分栏只按这个归类过滤已列出的渠道行。
const FORM_BY_SKU = {
  gpt_plus_topup: "代充", gpt_plus_month: "成品号", gpt_go: "代充",
  gpt_plus_short: "短效", gpt_plus_year: "代充", gpt_plus_topup_half: "代充",
  gpt_pro_5x: "代充", gpt_pro_20x: "代充", gpt_otp: "接码",
  claude_pro: "代充", claude_5x: "代充", claude_20x: "代充",
  gemini_pro: "卡密", gemini_ultra: "卡密", gemini_pro_short: "短效", gemini_pro_3month: "短效",
  grok_super: "代充", grok_plus: "代充", grok_super_15x: "代充",
  grok_heavy: "代充", cursor_pro: "代充", cursor_ultra: "代充",
  codex_credit: "代充",
};
const FORMS = ["全部", "成品号", "代充", "卡密", "短效", "接码"];
const DOMAIN_RE = /^[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}$/;

let all = [];
let meta = {};
let chip = null; // 当前选中的商品快筛，没有就是全部
let view = "card";
let detailSku = null;
let detailForm = "全部";
let detailQuery = "";
let detailOnlyStock = true;
let detailOnlyStandard = true;
let savedScroll = 0; // 进详情前列表的滚动位置，返回时恢复

const $ = (id) => document.getElementById(id);
// 金额统一 2 位小数（¥5.00、¥93.50），和 Space 侧一致，也避免浮点尾巴。
const fmt = (n) => n == null || !Number.isFinite(Number(n)) ? "—" : "¥" + Number(n).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// 多关键词搜索：空格分词，每词都要命中（「Gemini 3个月」能搜到 Gemini Pro 3个月）。
const normQ = (q) => q.toLowerCase().replace(/三个月|三月/g, "3个月");
const matchQuery = (hay, q) => normQ(q).split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
// 算出来的金额（官方价 − 最低价这类浮点差值）一律保留 2 位小数，
// 否则 200 − 150.48 会渲染成 ¥49.52000000000001。
const money2 = (n) => "¥" + Number(n).toFixed(2);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 平台标签：按店铺 token 的形态推断（截图里链动小铺 / 16688 / 自建站就是这么标的）。
// token 是域名 → 自建站；S+数字 → 16688；全大写数字的平台码 → 链动小铺；
// 其他认不出的不标平台，只留“水獭”。
function platformTag(token) {
  if (!token) return "";
  if (DOMAIN_RE.test(token)) return "自建站";
  if (/^S\d+$/.test(token)) return "16688";
  if (/^[A-Z0-9]{5,}$/.test(token)) return "链动小铺";
  return "";
}

function save(p) {
  if (p.officialCny == null || p.lowestPrice == null) return null;
  return p.officialCny - p.lowestPrice;
}
function dropPct(p) {
  if (p.prevPrice == null || !p.prevPrice) return null;
  return ((p.prevPrice - p.lowestPrice) / p.prevPrice) * 100;
}
function updatedLabel() {
  return meta.sourceUpdatedLabel ? meta.sourceUpdatedLabel.replace(" 更新", "") : "–";
}

async function load() {
  if (!all.length) $("list").innerHTML = '<p class="empty">正在读取价格…</p>';
  try {
    const r = await fetch("/api/prices", { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error("api " + r.status);
    const d = await r.json();
    all = d.products || [];
    meta = d.meta || {};
    // 数据来源标注每次覆盖更新（先快照后数据库时不能一直写仓库快照）。
    if (d.source) {
      const el = $("meta-line");
      el.textContent = el.textContent.replace(/（本次数据：[^）]*）$/, "") +
        `（本次数据：${d.source === "db" ? "数据库最新" : "仓库快照"}）`;
    }
  } catch {
    try {
      const r = await fetch("./data/prices.json", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error("snapshot " + r.status);
      const d = await r.json();
      all = d.products || [];
      meta = d.meta || {};
    } catch {
      // 两条路都失败时给明确提示和重试入口，不留空白页。
      if (!all.length) {
        $("list").innerHTML = '<p class="empty">价格读取失败，检查网络后重试。<br /><button type="button" class="clear-btn" id="retry-load">重新读取</button></p>';
        $("retry-load").addEventListener("click", () => load().then(route));
        $("count").textContent = "价格读取失败";
      } else {
        // 已有数据时刷新失败不能静默：明说仍在显示哪一时点的数据。
        $("refresh-note").textContent = `刷新失败，仍显示 ${updatedLabel()} 的数据。`;
      }
      return false;
    }
  }
  renderStats();
  renderChips();
  render();
  return true;
}

function renderStats() {
  $("stat-total").textContent = meta.listingCount != null
    ? Number(meta.listingCount).toLocaleString("zh-CN") : all.length;
  $("stat-shops").textContent = meta.shopCount ?? "–";
  $("stat-stock").textContent = `${all.filter((p) => p.shopCount > 0).length} / ${all.length}`;
  $("stat-updated").textContent = updatedLabel();
}

function renderChips() {
  const box = $("chips");
  box.innerHTML = "";
  for (const c of CHIPS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip" + (chip === c.label ? " active" : "");
    btn.setAttribute("aria-pressed", String(chip === c.label));
    btn.textContent = c.label;
    btn.onclick = () => { chip = chip === c.label ? null : c.label; renderChips(); render(); };
    box.appendChild(btn);
  }
}

function filtered() {
  const q = $("search").value.trim().toLowerCase();
  let list = all;
  if (chip) {
    const c = CHIPS.find((x) => x.label === chip);
    if (c) list = list.filter(c.test);
  }
  if (q) list = list.filter((p) => matchQuery(
    [p.name, p.brand, p.sku, p.note || "", p.lowestShopName || "", p.directShopName || "", FORM_BY_SKU[p.sku] || "", p.lowestShopToken || "", (p.directShopUrl || "").replace(/^https?:\/\//, "")].join(" ").toLowerCase(), q));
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
  const total = meta.listingCount != null ? Number(meta.listingCount).toLocaleString("zh-CN") : all.length;
  $("count").textContent = `共 ${total} 件商品 · 当前显示 ${list.length} 档`;
  $("page").textContent = "第 1 / 1 页";
  const dot = $("filter-dot");
  const active = $("sort").value !== "low" || $("only-drop").checked;
  dot.classList.toggle("hidden", !active);
  const box = $("list");
  box.className = view === "list" ? "cards list-view" : "cards";
  box.innerHTML = "";
  if (!list.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.innerHTML = '没有符合条件的商品，换个筛选试试。<br /><button type="button" class="clear-btn" id="clear-filter">清除筛选</button>';
    box.appendChild(p);
    $("clear-filter").addEventListener("click", () => {
      $("search").value = ""; chip = null; $("only-drop").checked = false;
      renderChips(); render();
    });
    return;
  }
  for (const p of list) box.appendChild(cardEl(p));
}

function cardEl(p) {
  const card = document.createElement("article");
  card.className = "card";
  const s = save(p);
  const d = dropPct(p);
  // 7 天最低有值就一定显示数值（weekLow == lowestPrice 时数值就是现价），
  // 绝不只渲染一个没有数字的“7 天最低”空标签。
  const week = p.weekLow != null ? `<span class="low7">7 天最低 ${fmt(p.weekLow)}</span>` : "";
  const buyUrl = p.buyUrl || p.sourceUrl;
  const buyLabel = p.buyLabel || "去购买";
  // 主按钮直达店铺时，备选链回水獭比价页；主按钮是水獭页时，
  // 有已验证的独立站就多一条“直达店铺”小链接。
  const altBuy =
    buyUrl !== p.sourceUrl
      ? `<a class="alt-buy" href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">水獭比价</a>`
      : p.directShopUrl
        ? `<a class="alt-buy" href="${esc(p.directShopUrl)}" target="_blank" rel="noopener">直达 ${esc(p.directShopName)} ${fmt(p.directShopPrice)}</a>`
        : "";
  const platform = platformTag(p.lowestShopToken);
  const shopName = esc(p.lowestShopName) || "—";
  card.innerHTML = `
    <div class="tags-row">
      ${platform ? `<span class="platform-tag">${platform}</span>` : ""}
      <span class="src">水獭</span>
      <span class="product-pill">${esc(p.name)}</span>
    </div>
    <h2>${esc(p.name)}</h2>
    ${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}
    <div class="price-row">
      <div class="price"><small>¥</small>${Number(p.lowestPrice).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
      ${p.shopCount > 0 ? `<span class="badge">有货 ${p.shopCount} 家</span>` : `<span class="badge">暂无有货店</span>`}
    </div>
    <div class="shop-row">
      <div class="shop-info">
        <b>${shopName}</b>
        <span>观察于 ${esc(updatedLabel())}</span>
      </div>
      <a class="buy" href="${esc(buyUrl)}" target="_blank" rel="noopener">${esc(buyLabel)}</a>
    </div>
    <div class="card-foot">
      <span class="foot-meta">
        ${p.officialLabel ? `<span>${esc(p.officialLabel)}（约 ${fmt(p.officialCny)}）</span>` : ""}
        ${s !== null && s > 0 ? `<span>比官方省 ${money2(s)}</span>` : ""}
        ${s !== null && s < 0 ? `<span class="over-official">比官方贵 ${money2(-s)}</span>` : ""}
        ${d !== null && Math.abs(d) >= 0.05 ? `<span>较上次 ${d > 0 ? "跌" : "涨"} ${Math.abs(d).toFixed(1)}%</span>` : ""}
        ${week}
      </span>
      <span class="foot-links">${altBuy}<a class="detail-link" href="#/sku/${esc(p.sku)}">查看渠道报价 →</a></span>
    </div>`;
  card.querySelector(".detail-link").addEventListener("click", () => { savedScroll = window.scrollY; });
  card.addEventListener("click", (e) => {
    if (e.target.closest("a, button")) return;
    savedScroll = window.scrollY;
    location.hash = `#/sku/${p.sku}`;
  });
  return card;
}

// ---- 商品详情页（截图 3–4：aiprice.club 的价格对比 + 渠道报价表）----
// 渠道行只列本站已核实的两个：最低价店、直达店（和最低价店不同店时才另列一行）。
// 全量渠道没有逐店数据，不编，最后一行链去水獭原商品页看全部。
function channelsOf(p) {
  const form = FORM_BY_SKU[p.sku] || "代充";
  const rows = [{
    shop: p.lowestShopName, token: p.lowestShopToken, price: p.lowestPrice,
    url: p.buyUrl || p.sourceUrl, label: p.buyLabel || "去购买",
    form, standard: true, stock: true, note: p.note || "", kind: "最低价店",
  }];
  if (p.directShopUrl && p.directShopName !== p.lowestShopName) {
    rows.push({
      shop: p.directShopName, token: p.directShopUrl.replace(/^https?:\/\//, "").replace(/\/$/, ""),
      price: p.directShopPrice, url: p.directShopUrl, label: "去购买",
      form, standard: true, stock: true, note: p.note || "", kind: "已验证直达店",
    });
  }
  return rows;
}

function openDetail(sku) {
  const p = all.find((x) => x.sku === sku);
  detailSku = p ? sku : null;
  if (!p) { closeDetail(); return; }
  detailForm = "全部";
  detailQuery = "";
  detailOnlyStock = true;
  detailOnlyStandard = true;
  $("list").classList.add("hidden");
  document.querySelector("header.top").classList.add("hidden");
  document.querySelector("footer").classList.add("hidden");
  const d = $("detail");
  d.classList.remove("hidden");
  renderDetail(p);
  window.scrollTo(0, 0);
}

function closeDetail() {
  detailSku = null;
  $("detail").classList.add("hidden");
  $("detail").innerHTML = "";
  $("list").classList.remove("hidden");
  document.querySelector("header.top").classList.remove("hidden");
  document.querySelector("footer").classList.remove("hidden");
  if (location.hash.startsWith("#/sku/")) history.replaceState(null, "", location.pathname + location.search);
  // 回到进详情前列表的位置，不用从头翻。
  requestAnimationFrame(() => window.scrollTo(0, savedScroll));
}

function renderDetail(p) {
  const d = $("detail");
  // 详情页只列本站已核实的渠道行（channelsOf 最多 2 行），下面所有计数
  // 都以这份已列清单为准，不再用全量 shopCount 充当已列数；
  // 水獭的全量渠道数只在括号里注明，并链去水獭原页看全部。
  const allRows = channelsOf(p);
  const rows = allRows.filter((r) => {
    if (detailOnlyStock && !r.stock) return false;
    if (detailOnlyStandard && !r.standard) return false;
    if (detailForm !== "全部" && r.form !== detailForm) return false;
    if (detailQuery) {
      const hay = [r.shop || "", r.token || "", r.note, r.form, p.name].join(" ").toLowerCase();
      if (!matchQuery(hay, detailQuery)) return false;
    }
    return true;
  });
  // 只显示有渠道行的形态 tab，0 计数的 tab 点进去只有空状态，不留死控件。
  const tabs = FORMS
    .map((f) => ({ f, n: f === "全部" ? allRows.length : allRows.filter((r) => r.form === f).length }))
    .filter(({ f, n }) => f === "全部" || n > 0)
    .map(({ f, n }) => `<button type="button" class="tab${detailForm === f ? " active" : ""}" data-form="${f}" aria-pressed="${detailForm === f}">${f}<span class="tab-n">${n}</span></button>`)
    .join("");
  d.innerHTML = `
    <div class="detail-top">
      <a class="back-link" href="#/">← 返回卡网比价</a>
      <div class="detail-chips">
        <span class="d-chip">${esc(p.brand)}</span>
        <span class="d-chip">${esc(p.name)}</span>
        ${p.officialLabel ? `<span class="d-chip">官方订阅价 ${esc(p.officialLabel)}（约 ${fmt(p.officialCny)}）</span>` : ""}
      </div>
      <h1>${esc(p.name)} <span class="detail-title-suffix">价格对比</span></h1>
      <p class="detail-stats">有货最低 <b class="detail-low">${fmt(p.lowestPrice)}</b>　本站已核实 ${allRows.length} 个渠道（水獭共 ${p.shopCount} 家有货）</p>
      <p class="detail-meta">已列 ${allRows.length} 家 · 最近更新 ${esc(updatedLabel())}</p>
      <button type="button" class="share-btn" id="share-btn">分享</button>
    </div>
    <div class="channel-table">
      <h2>渠道报价表</h2>
      <input id="detail-search" type="search" aria-label="筛选渠道" placeholder="筛选渠道，如店名、代充、质保" value="${esc(detailQuery)}" autocomplete="off" />
      <div class="tabs">${tabs}</div>
      <div class="channel-rows">
        ${rows.length ? rows.map((r) => {
          const platform = platformTag(r.token);
          const initial = (r.shop || "?").trim().charAt(0);
          return `<div class="channel-row">
            <div class="channel-shop">
              <span class="avatar">${esc(initial)}</span>
              <div>
                <b>${esc(r.shop)}</b>
                <span class="channel-sub">${platform ? platform + " / " : ""}${esc(r.token || "")}</span>
                <span class="channel-sub">${esc(r.kind || "水獭收录")} · 标准商品</span>
              </div>
            </div>
            <div class="channel-main">
              <span class="form-pill">${esc(r.form)}</span>
              <span class="channel-title">${esc(p.name)}${r.note ? ` ${esc(r.note)}` : ""}</span>
            </div>
            <div class="channel-buy">
              <span class="channel-price">${fmt(r.price)}</span>
              <a class="buy" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.label)}</a>
              <span class="badge">有货</span>
            </div>
          </div>`;
        }).join("") : `<p class="empty">没有符合条件的渠道报价，去水獭查看全部渠道。<br /><button type="button" class="clear-btn" id="clear-detail-filter">清除筛选</button></p>`}
      </div>
      <p class="detail-more">本站只列了已核实的 ${allRows.length} 家渠道报价，全量 ${p.shopCount} 家渠道报价请去水獭原商品页看：<a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">在水獭查看全部渠道 →</a></p>
    </div>`;
  d.querySelector(".back-link").addEventListener("click", (e) => { e.preventDefault(); closeDetail(); });
  const clearDetail = d.querySelector("#clear-detail-filter");
  if (clearDetail) clearDetail.addEventListener("click", () => {
    detailForm = "全部"; detailQuery = ""; detailOnlyStock = true; detailOnlyStandard = true;
    renderDetail(p);
  });
  d.querySelector("#share-btn").addEventListener("click", async () => {
    const btn = d.querySelector("#share-btn");
    const url = location.origin + location.pathname + `#/sku/${p.sku}`;
    try {
      await navigator.clipboard.writeText(url);
      btn.textContent = "已复制链接 ✓";
    } catch {
      // 剪贴板不可用时把链接显示在按钮下方供长按复制，不塞进按钮撑爆布局。
      btn.textContent = "复制失败，长按下方链接复制";
      let tip = d.querySelector(".share-url");
      if (!tip) { tip = document.createElement("p"); tip.className = "share-url"; btn.after(tip); }
      tip.textContent = url;
    }
    setTimeout(() => { btn.textContent = "分享"; }, 2500);
  });
  const ds = d.querySelector("#detail-search");
  let composing = false;
  ds.addEventListener("compositionstart", () => { composing = true; });
  ds.addEventListener("compositionend", (e) => { composing = false; detailQuery = e.target.value.trim().toLowerCase(); renderDetail(p); const s2 = d.querySelector("#detail-search"); s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); });
  ds.addEventListener("input", (e) => {
    if (composing || e.isComposing) return; // 中文组字期间不重渲染，避免打断输入法
    const pos = e.target.selectionStart;
    detailQuery = e.target.value.trim().toLowerCase();
    renderDetail(p);
    const s2 = d.querySelector("#detail-search");
    s2.focus();
    try { s2.setSelectionRange(pos, pos); } catch { s2.setSelectionRange(s2.value.length, s2.value.length); }
  });
  d.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { detailForm = t.dataset.form; renderDetail(p); }));
}

function route() {
  // 数据还没加载完时不做路由判定，等 load().then(route) 再处理，
  // 否则 openDetail 找不到商品会把 #/sku/ 深链清掉。
  if (!all.length) return;
  const m = location.hash.match(/^#\/sku\/([\w-]+)$/);
  if (m) openDetail(m[1]);
  else if (detailSku) closeDetail();
}

$("search").addEventListener("input", render);
$("sort").addEventListener("change", render);
$("only-drop").addEventListener("change", render);
$("filter-toggle").addEventListener("click", () => {
  $("filter-row").classList.toggle("hidden");
  const open = !$("filter-row").classList.contains("hidden");
  $("filter-toggle").firstChild.textContent = open ? "收起" : "筛选";
  $("filter-toggle").setAttribute("aria-expanded", String(open));
});
function setView(v) {
  view = v;
  $("view-card").classList.toggle("active", v === "card");
  $("view-list").classList.toggle("active", v === "list");
  $("view-card").setAttribute("aria-pressed", String(v === "card"));
  $("view-list").setAttribute("aria-pressed", String(v === "list"));
  render();
}
$("view-card").addEventListener("click", () => setView("card"));
$("view-list").addEventListener("click", () => setView("list"));
$("refresh").addEventListener("click", async () => {
  const btn = $("refresh");
  btn.disabled = true;
  $("refresh-note").textContent = "正在重新读取…（真正刷新每天 08:02 / 13:02 / 19:02 由定时任务做）";
  const ok = await load();
  btn.disabled = false;
  // 这里只是重读当前快照，不是抓了新价：写明快照时间，别写“最新数据”误导人。
  if (ok) $("refresh-note").textContent = `已重新读取当前快照（${updatedLabel()}）。`;
});
// 回到顶部：滚过一屏多才出现，避免挡内容。
const toTop = $("to-top");
const syncToTop = () => toTop.classList.toggle("hidden", window.scrollY < 600);
window.addEventListener("scroll", syncToTop, { passive: true });
syncToTop();
toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
window.addEventListener("hashchange", route);

load().then(route);

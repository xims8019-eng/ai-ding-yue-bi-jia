# AI订阅比价（Vercel 版）

个人 AI 订阅比价页，和新闻页 [xin-wen-ye](https://github.com/xims8019-eng/xin-wen-ye) 同一套做法：
GitHub 仓库 + Vercel 部署，`vercel.json`、`/api/cron`、`/api/refresh`、Turso（可选）、
`sin1` 区域、`maxDuration 300`，每天 08:02 / 13:02 / 19:02（北京时间）刷新。

## 数据来源（只用公开行情，不爬卡网）

- 唯一来源：水獭 shuita.xyz 公开的 `llms.txt`（每小时更新，无需 key）。
- 核心 19 档：ChatGPT Plus 直充 / 成品号 / Go / 短效 / Pro 5X / 20X，
  Claude Pro / Max 5X / 20X，Gemini Pro / Ultra / 短效，
  Grok Plus / Super / 15x / Heavy，Cursor Pro / Ultra，Codex 额度。
- 每档只展示最低价摘要（可买最低价、在售店数、店内最高价、美区官方价）
  并链回水獭原商品页；水獭的使用条款欢迎摘要和引用（请注明水獭并附原文链接），
  本站不做整站复制、不参与交易、不担保任何渠道。
- 最低价常对应短效 / 共享 / 短质保等不同规格，页面上已写明“同规格再比”。

## 去购买是怎么跳的（2026-12-02 修的 Cloudflare 拦截问题）

根因：链接本身没坏，`shuita.xyz/sku/<SKU>` 用浏览器读文本是通的，
但 Cloudflare 会间歇性把浏览器访问也挡掉（“Sorry, you have been blocked”，
无验证框），服务器直连更是每次 403。所以只链水獭页，买家时不时就撞墙。

修法：每张卡片现在标出**最低价店名**，购买分三档（数据在
`data/lowest-shops.json`，由 `scripts/add-lowest-shops.mjs` 合并进快照）：

- 最低价店本身就是独立域名（如 Claude Pro 的 ai猪猪侠 `aizzx.me`、
  Gemini Ultra 的 AICC数卡商城 `aicc98.com`）：「去购买」改成
  「去店铺购买」，直达该店；卡片另给一条「水獭比价」小链接。
- 最低价店是平台内编号、没独立站时：「去购买」仍去水獭商品页；
  若有已验证的独立站且有货（如 Gemini Pro 直达 AICC数卡商城 ¥12.88），
  卡片多一条「直达 <店名> ¥<价>」小链接。
- 没验证过的独立站不直连：Claude Max 5X 的三羊商城 `3sun.cc`
  只返回 JS 壳、没看到真实商品，所以只留水獭链接；Cursor Ultra
  的 MCP 列表里没有任何独立站，也只留水獭链接。
- 直达店只挑非 USDT 专付的（用户用支付宝 / 微信付款），
  且只在合并前逐档核对过：MCP 最低价店的价 = llms.txt 的可买最低价。

页脚也写了提示：水獭弹 Sorry, you have been blocked 时刷新页面、
换 Edge 或过一会儿再试，拦截是间歇性的。

刷新时要先更新 `data/lowest-shops.json`（按 MCP
`https://shuita.xyz/api/mcp/sku/<SKU>.json` 里第一条 in_stock 报价），
再跑 `bun scripts/parse-llms.mjs /tmp/llms.txt` 和
`bun scripts/add-lowest-shops.mjs`；两脚本会校验最低价是否对得上，
对不上就退出、不写错价。注意：数据库路径（`server/src/db.ts`）暂不存
最低价店字段——没配 Turso 时页面走快照，不受影响；以后配了库，
`/api/refresh` 写库时这几个字段会丢，需要再给 prices 表加列。

## 结构（对照新闻页）

| 新闻页 xin-wen-ye | 本仓库 |
|---|---|
| `vercel.json`（build + 1 条 08:02 cron + sin1 + maxDuration 300） | 一样，见 `vercel.json` |
| `api/cron.ts`（Vercel 定时触发服务端刷新） | 一样，见 `api/cron.ts` |
| `api/action.ts`（Muse / 手动触发） | 对应 `api/refresh.ts`（POST，Muse 定时刷新用） |
| `server/src`（刷新逻辑） | `server/src/parseLlms.ts` + `db.ts` |
| Turso / libSQL | 一样，可选；没配也能跑（见下） |
| `client/`（`build.mjs` → `client/dist`） | 一样，纯 HTML/CSS/JS（不用 React，构建更轻） |

## 刷新是怎么跑的（重要：先读懂再动手）

水獭对服务器直连返回 Cloudflare 403，只有浏览器能读到 `llms.txt` 全文
（2026-12-02 多次实测：curl 直连 403，浏览器打开正常）。
所以刷新分两条线，和新闻页 Muse 触发 + Vercel cron 备份的做法一样：

1. **主线 — Muse 定时刷新（08:02 / 13:02 / 19:02 北京时间）**
   Muse 用浏览器读 `https://shuita.xyz/llms.txt`，把全文 POST 到
   `POST /api/refresh`（带 `Authorization: Bearer <REFRESH_SECRET>`），
   服务端解析后写 Turso；或者跑 `bun scripts/parse-llms.mjs llms.txt`
   生成 `data/prices.json` 后提交到 GitHub，Vercel 自动重新部署。
   没配数据库时，只走 GitHub 提交这一条线也能跑。
2. **备份 — Vercel 定时任务（每天 08:02 北京时间，即 `2 0 * * *` UTC）**
   `GET /api/cron` 先尝试直读水獭；读不到就如实返回
   `{ok:false, reason:"shuita 403"}`，不伪造成功。配了数据库且直读成功时，
   它会把解析结果写库。

页面本身不依赖刷新成功才显示：`/api/prices` 优先读 Turso，
没配库或库里没数据时返回仓库里 `data/prices.json` 的快照，并标明来源。

## 部署（Vercel，需要在浏览器里点几下，Muse 不能代点）

1. 在 GitHub 新建一个公开空仓库，名字就叫 `ai-ding-yue-bi-jia`
   （仓库创建这一步 GitHub App 没权限代办，只能人点：github.com/new）。
2. 把本仓库的文件推上去（Muse 的 GitHub 推送可以做）。
3. 打开 Vercel → Add New → Project → Import Git Repository，
   选 `xims8019-eng/ai-ding-yue-bi-jia` → Import。
   Vercel 会自动读 `vercel.json`（构建命令、输出目录、定时任务、sin1 区域）。
4. 环境变量（Settings → Environment Variables，可选但建议配）：
   - `TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN`：和新闻页一样在 Turso 建库后填，
     不配也能跑快照。
   - `CRON_SECRET`、`REFRESH_SECRET`：各填一个随机长字符串（两个可以同值），
     配了之后 `/api/cron` 和 `/api/refresh` 才认 Bearer 口令。
5. 点 Deploy。部署成功后的地址一般是
   `https://ai-ding-yue-bi-jia.vercel.app`，在浏览器里打开核对：
   顶部四格、19 档价格、去购买能跳水獭原页。
6. 以后 Muse 每天三次刷新按上面第 1 条做；用户在 Windows 上用 Codex
   打开部署好的网址核对结果，和新闻页一样。

## 本地开发

```bash
bun install
bun run build        # 生成 client/dist
bun run typecheck
# 解析一次水獭文本（先把 llms.txt 存到本地）：
bun scripts/parse-llms.mjs /tmp/llms.txt
```

## 当前快照

`data/prices.json` 是 2026-12-02 19:33 从水獭抓的行情：
171 家店、12,136 件在售。核对过的几个价：Gemini Pro ¥12.30
（15:32 还是 ¥12.88）、Plus 月付直充 ¥87.55、Plus 成品号 ¥50、
Claude Pro ¥145、Gemini Ultra ¥135、Grok Heavy ¥650（15:32 是 ¥1080）、
Cursor Pro ¥35.69（15:32 是 ¥210）、Cursor Ultra ¥1205。

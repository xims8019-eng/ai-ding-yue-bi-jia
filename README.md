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

`data/prices.json` 是 2026-12-02 15:32 从水獭抓的行情：
172 家店、12,065 件在售。核对过的几个价：Gemini Pro ¥12.88、
Plus 月付直充 ¥85（早上 08:34 还是 ¥105.6）、Plus 成品号 ¥50、
Claude Pro ¥145、Gemini Ultra ¥135。

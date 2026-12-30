# AI订阅比价（Vercel 版）

个人 AI 订阅比价页，和新闻页 [xin-wen-ye](https://github.com/xims8019-eng/xin-wen-ye) 同一套做法：
GitHub 仓库 + Vercel 部署，`vercel.json`、`/api/cron`、`/api/refresh`、Turso（可选）、
`sin1` 区域、`maxDuration 300`，每天 08:02 / 13:02 / 19:02（北京时间）刷新。

## 数据来源（只用公开行情，不爬卡网）

- 唯一来源：水獭 shuita.xyz 公开的 `llms.txt`（每小时更新，无需 key）。
- 核心 23 档：ChatGPT Plus 直充 / 成品号 / Go / 短效 / Pro 100 / 200，
  Claude Pro / Max 5X / 20X，Gemini Pro / Ultra / 短效 / Pro 3个月（合成档，
  从短效页标题含“3个月”的有货 listings 过滤），
  Grok Plus / Super / 15x / Heavy，Cursor Pro / Ultra，Codex 额度，
  Plus 年卡 / 半价直充，接码号。
- 每档只展示最低价摘要（可买最低价、在售店数、店内最高价、美区官方价）
  并链回水獭原商品页；水獭的使用条款欢迎摘要和引用（请注明水獭并附原文链接），
  本站不做整站复制、不参与交易、不担保任何渠道。
- 最低价常对应短效 / 共享 / 短质保等不同规格，页面上已写明“同规格再比”。

## 版式（2026-12-02 按 Winey 抖音视频截图重做）

用户发了视频里 4 张截图，要求“做成和这个视频一模一样的”。
两轮云端浏览器打开抖音都撞上登录弹窗（“登录后免费畅享高清视频”，
点 X / Esc / 点框外都关不掉），视频本身没放出来，所以重做以 4 张截图为准：

- 截图 1（AI聚合比价空间主页）：标题改成「AI聚合比价空间」，
  副标题一字不差；四格统计改成商品总数（水獭在售总数 12,136）、
  覆盖店铺（171）、有货商品（22 / 22，22 档核心商品全有货）、
  数据更新时间；搜索框占位文案、筛选按钮（带红点）、
  计数行「共 12,136 件商品 · 当前显示 N 档」+ 右侧「第 1 / 1 页」。
- 快筛芯片改成按商品：GPT Plus / Claude Pro / Claude Max 20x /
  Gemini Pro / Grok / Cursor / Codex，选中变绿，再点取消。
  视频里第三行还有接码 / 虚拟卡 / 中转站，接码号已补进本站
  （单独一个「接码」芯片）；虚拟卡 / 中转站水獭总表里没有，
  **没加死芯片**（点了是空列表，骗人）。
- 截图 2（逐条报价卡）：卡片改成标签行（平台黑标 + 水獭 + 商品名圆角标）
  → 商品名 → 红色大价 + 右侧「有货 N 家」绿徽标
  → 店铺名加粗 +「观察于 + 快照时间」→ 右侧绿色去购买按钮；
  官方价 / 比官方省 / 涨跌 / 7 天最低和直达店铺小链接收到卡片底部，
  另加「查看渠道报价 →」进详情页。
  平台黑标是按店铺 token 形态推断的：域名 → 自建站，S+数字 →
  16688，全大写数字平台码 → 链动小铺（截图 2、3、4 里就是这么标的），
  认不出的不标，不编平台名。卡片按档展示该档最低价那条报价，
  不是全量 6,477 条逐条报价（本站只做 23 档最低价摘要，见上）。
- 截图 3–4（aiprice.club 商品详情页）：点卡片进详情页，
  有返回链接、品牌 / 商品 / 官方订阅价芯片、「{商品} 价格对比」大标题、
  有货最低价 + 渠道数、分享按钮、「渠道报价表」（搜索框、
  只看标准商品 / 只看有货勾选、形态分栏：全部 / 成品号 / 代充 / 卡密 / 短效）、
  渠道行（店铺首字头像、店名、平台 / 域名、形态标、商品名、红色价、
  绿色前往购买、有货徽标）。渠道行只列本站已核实的最低价店和直达店
  （形态按商品本身归类，直充 = 代充，不是逐店核实），
  全量渠道不编，最后一行链去水獭原商品页看全部。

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
对不上就退出、不写错价。数据库路径（`server/src/db.ts`）自 2026-12-13 起同步存最低价店/直达/购买
链接字段（旧库自动加列迁移）；llms 解析不带店铺信息时，价格没变保留旧店铺
信息、价格变了清掉对不上的最低价店价并把主按钮退回水獭页。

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
   顶部四格、22 档价格、去购买能跳水獭原页。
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

`data/prices.json` 是 2026-12-30 18:22 从水獭抓的行情：
266 家店、33,856 件在售，23 档。核对过的几个价：Gemini Ultra ¥514
（希思罗AI，土区卡充一个月质保订阅，上一版 ¥368.74 加菲猫的千层饼，直达 AICC ¥668）、
Pro 200 ¥875.5（哈基米的AI小屋，直达 AICC ¥1038.88）、
Pro 100 ¥580（秋九一卡网，卡充 CDK 一个月质保订阅、仅 USDT 主按钮走水獭，
上一版 ¥576.8 源头AI，直达 AICC ¥638.8）、
Claude 5X ¥750.44（ai跑起来，直达云端小铺 ¥899）、
Claude 20X ¥1498.65（哈基米的AI小屋，直达闪购狐 ¥1899）、
短效 Plus ¥9.27（十二AI，带 rt 带帐密已接码质保 1h，上一版 ¥8.95 chiyu，直达云端小铺 ¥58）、
Plus 年卡 ¥1280（沐风小铺，usdt_only，主按钮走水獭，直达 AI-MEMBER ¥1350）、
Go ¥26（小新，usdt_only，主按钮走水獭，直达 AI-MEMBER ¥37）、
Codex 额度 ¥38.23（大个儿，官方充值 100 额度充个人账号，
上一版 ¥6.05 速速上车ai源头专卖，直达 AICC ¥72.8）、
短效 Gemini Pro ¥22.25（小跳蛙AI，1 个月成品质保首登，上一版 ¥20.9 速速上车ai源头专卖，
直达 ai猪猪侠 ¥26，主按钮走水獭）、
Gemini Pro ¥80.34（加菲猫的千层饼，一个月成品质保一个月订阅，直达 ai猪猪侠代开通 ¥104.5）、
Gemini Pro 3个月 ¥43.26（店铺 IZXNXB0I，单买显式 3 个月最低、三个月成品号
高质量自动发货不包反重力、在售，上一版 ¥78 闪购狐；
合格显式 3 个月共 4 条，次低 ¥66.85 幻境MirageAI 质保首登，
直达闪购狐 ¥78 协议开通不质保；部分不满 1 个月 ¥47.59/3-18 个月 ¥48.88/
1 个月到 3 个月随机 ¥49.44 未计入，无 50 个起批发合格项）、
Plus 月付直充 ¥91.67（小奶娃AI，限老号续费质保 25 天特殊续费档，直达 AI-MEMBER ¥112）、
Plus 成品号 ¥52.43（阿尔法智选，双质保 28 天，上一版 ¥51.4 同店，直达 ai猪猪侠 ¥60）、
Claude Pro ¥132.99（小跳蛙AI，仅 USDT，主按钮走水獭，直达 AI-MEMBER ¥138.97）、
Grok Heavy ¥1270（秋九一卡网，usdt_only，主按钮走水獭，直达 ai猪猪侠 ¥1360）、
Grok Super ¥118.45（Ai小伙计，半价优惠号才能买的 Premium 4x；直达仍无）、
Grok Plus ¥49（解郁杂货店，主按钮走水獭，直达 ai猪猪侠 ¥62）、
Grok 15x ¥413.79（汤姆AI源头专卖，直达 ai猪猪侠 ¥712）、
Cursor Pro ¥35.69（AI OPC，有货 8 家，直达月饼店铺质保档 ¥210）、
Cursor Ultra ¥1222.1（boji1334yd）、
Plus 半价直充 ¥56（HuaBF，水獭标 usdt_only，主按钮走水獭，直达 AICC ¥78.86）、
接码号 ¥0.52（狗儿，上一版 ¥0.82 同店，直达 AICC ¥3.98）。
注：本轮与 12-30 12:34 相比变动 8 档（Pro 100/短效 Plus/Codex 额度/Plus 成品号/
接码号/Gemini Ultra/短效 Gemini Pro/Gemini Pro 3个月），
变动档最低店用商品页核对（3 个月档经实时浏览器展开 109 行核对，
合格 4 条），其余最低/直达店沿用 12-30 12:34 核对；
水獭 MCP JSON 仍只回 3 条 shop_floors 且价格与 llms 不一致。

## 自动更新停滞复盘（2026-12-18 修）

停滞原因：三个 Muse 定时任务（08:02/13:02/19:02）此前只是
space_action，只调用 Space 的 refreshPrices，从不更新 Vercel；
Vercel 自己的 cron 直连水獭必吃 Cloudflare 403。所以 Vercel
快照停在 2026-12-13 手动推送版，Space 靠 refreshPrices 后台
任务更新到 12-16 后也静默失败（12-17/18 两天没新快照），
3 个月合成档更是一直停在 12-13。2026-12-18 起三个定时任务
改为 agent 任务：每次用 browser.open 读 llms.txt + 23 档 MCP
JSON + gemini_pro_short 商品页标题（合成 3 个月档），ingest
Space 并校正最低价/直达店，再更新本仓库 data/ 三个文件推
GitHub，最后 curl /api/prices 与 Space getPrices 逐档核对；
成功静默，失败或快照仍旧才报。受水獭 403 限制，服务器直连
仍不可靠，自动更新依赖 Muse 定时任务能读到水獭页面，
不保证每一轮都成功，但失败不再静默。

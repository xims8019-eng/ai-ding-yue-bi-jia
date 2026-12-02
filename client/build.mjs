// 和新闻页 client/build.mjs 一样的思路：把 client/src 的静态文件
// 拷到 client/dist（vercel.json 的 outputDirectory），再把
// data/prices.json 一起拷过去，供 /api/prices 出错时前端直接读快照。
//
// 另外：app.js / styles.css 按内容哈希改名（app.<hash>.js），index.html
// 里同步改引用。之前这两个文件是固定文件名，浏览器或 CDN 缓存住旧版
// 后，重新部署完首次打开仍会跑旧代码（详情页一度显示旧版的 11 行渠道
// 和“价格走势”标签，刷新后才变成新版的 2 行），文件名带哈希后每次
// 部署都是新地址，旧包再也不可能被命中。
import { cp, mkdir, rm, readFile, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "client", "dist");

const hashOf = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 8);

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, "data"), { recursive: true });
await cp(path.join(root, "client", "src"), out, { recursive: true });
await cp(path.join(root, "data", "prices.json"), path.join(out, "data", "prices.json"));

const appHash = hashOf(await readFile(path.join(out, "app.js")));
const cssHash = hashOf(await readFile(path.join(out, "styles.css")));
await rename(path.join(out, "app.js"), path.join(out, `app.${appHash}.js`));
await rename(path.join(out, "styles.css"), path.join(out, `styles.${cssHash}.css`));
const html = await readFile(path.join(out, "index.html"), "utf8");
await writeFile(
  path.join(out, "index.html"),
  html.replace("./app.js", `./app.${appHash}.js`).replace("./styles.css", `./styles.${cssHash}.css`),
);
console.log(`built ${out} (app.${appHash}.js, styles.${cssHash}.css)`);

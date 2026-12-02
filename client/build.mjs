// 和新闻页 client/build.mjs 一样的思路：把 client/src 的静态文件
// 拷到 client/dist（vercel.json 的 outputDirectory），再把
// data/prices.json 一起拷过去，供 /api/prices 出错时前端直接读快照。
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "client", "dist");

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, "data"), { recursive: true });
await cp(path.join(root, "client", "src"), out, { recursive: true });
await cp(path.join(root, "data", "prices.json"), path.join(out, "data", "prices.json"));
console.log(`built ${out}`);

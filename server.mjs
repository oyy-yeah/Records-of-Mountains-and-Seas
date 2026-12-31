import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, basename, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";

const ROOT = dirname(fileURLToPath(import.meta.url));
const UP = join(ROOT, "uploads"), OUT = join(ROOT, "output");
await mkdir(UP, { recursive: true }); await mkdir(OUT, { recursive: true });
try{const {readdir,stat,unlink}=await import("node:fs/promises");
 for(const f of await readdir(OUT)){if(!f.startsWith("film-"))continue;
  const st=await stat(join(OUT,f));
  if(Date.now()-st.mtimeMs>7*864e5)await unlink(join(OUT,f));}}catch{}

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
const DB = join(ROOT, "data.json");
let db = existsSync(DB) ? JSON.parse(readFileSync(DB, "utf8"))
  : { users: {}, media: [], storyboard: [], drafts: [], invites: (process.env.SHJ_INVITES || "SHJ-2026,SHANHAI,WELCOME").split(",") };
let media = db.media, storyboard = db.storyboard;
let saveTimer=null;
const save = () => { db.media = media; db.storyboard = storyboard;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>writeFile(DB, JSON.stringify(db)).catch(()=>{}),300); };
process.on('SIGTERM',()=>{try{writeFileSync(DB,JSON.stringify(db))}catch{}process.exit(0)});
const hash = (s, salt="") => createHash("sha256").update(salt + s).digest("hex");
const tokens = new Map();
const newToken = (user) => { const k = createHash("sha256")
  .update(String(Date.now()) + Math.random()).digest("hex"); tokens.set(k, user); return k; };
db.aiUsage ??= 0;
const AI = { baseURL: process.env.SHJ_AI_BASE || "", apiKey: process.env.SHJ_AI_KEY || "",
  model: process.env.SHJ_AI_MODEL || "", limit: 10 };
const aiGate = (res) => {
  if (!AI.apiKey) { json(res, { error: "AI 未配置，联系管理员" }, 503); return false; }
  if (db.aiUsage >= AI.limit) { json(res, { error: "ai额度快空啦 联系管理员充钱" }, 402); return false; }
  return true; };
const aiCharge = (cost) => { db.aiUsage = +(db.aiUsage + cost).toFixed(4); save(); };
const MIME = { ".html": "text/html", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".png": "image/png", ".webp": "image/webp" };
const run = (args) => new Promise((res) => execFile("ffmpeg", args, () => res()));
const json = (res, o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };

function tagByName(name) {
  const t = [];
  for (const [k, v] of Object.entries({ 海: "海湾", 山: "山地", 营: "营地", 日出: "日出", 日落: "日落", 夜: "夜景", 人: "人物", 吃: "美食", 城: "城市", 桥: "桥梁" }))
    if (name.includes(k)) t.push(v);
  return t.length ? t : ["旅途"];
}
async function thumb(m) {
  const out = join(OUT, m.id + ".jpg");
  await run(m.type === "video"
    ? ["-y", "-ss", "1", "-i", join(UP, m.name), "-frames:v", "1", "-vf", "scale=480:-1", out]
    : ["-y", "-i", join(UP, m.name), "-vf", "scale=480:-1", out]);
}
function parseMultipart(buf, boundary) {
  const parts = [], sep = Buffer.from("--" + boundary);
  let start = buf.indexOf(sep);
  while (start !== -1) {
    const headEnd = buf.indexOf("\r\n\r\n", start);
    if (headEnd === -1) break;
    const head = buf.slice(start, headEnd).toString();
    const next = buf.indexOf(sep, headEnd);
    if (next === -1) break;
    const name = /filename="([^"]*)"/.exec(head)?.[1];
    if (name) parts.push({ name, data: buf.slice(headEnd + 4, next - 2) });
    start = next;
  }
  return parts;
}

createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  if (u.pathname.startsWith("/api/")
    && !["/api/login", "/api/register"].includes(u.pathname)
    && !tokens.has(req.headers["x-token"] || ""))
    return json(res, { error: "未登录" }, 401);
  const me = tokens.get(req.headers["x-token"] || "") || "";
  const myMedia = () => media.filter(m => (!m.owner || m.owner === me) && !m.deleted);
  try {
    if (u.pathname === "/" || u.pathname === "/map.html") {
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-cache" });
      return res.end(await readFile(join(ROOT, "public", u.pathname === "/" ? "index.html" : "map.html")));
    }
    if (u.pathname.startsWith("/output/") || u.pathname.startsWith("/uploads/")) {
      if (!tokens.has(req.headers["x-token"] || u.searchParams.get("t") || ""))
        return json(res, { error: "未登录" }, 401);
      const dir = u.pathname.startsWith("/output/") ? OUT : UP;
      const file = join(dir, basename(u.pathname));
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": "private, max-age=86400" });
      return res.end(await readFile(file));
    }
    if (u.pathname === "/api/media") return json(res, myMedia());
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (u.pathname === "/api/upload") {
      const boundary = /boundary=(.+)$/.exec(req.headers["content-type"] || "")?.[1];
      const added = [];
      for (const part of parseMultipart(body, boundary)) {
        const name = Date.now() + "_" + part.name.replace(/[^\w.\u4e00-\u9fa5-]/g, "_");
        await writeFile(join(UP, name), part.data);
        const m = { id: randomUUID().slice(0, 8), owner: me, name,
          type: /\.(mp4|mov|webm)$/i.test(name) ? "video" : "image",
          time: Date.now(), tags: tagByName(part.name) };
        media.push(m); added.push(m); await thumb(m);
      }
      media.sort((a, b) => a.time - b.time); save();
      return json(res, added);
    }
    if (u.pathname === "/api/align") {
      const { narration } = JSON.parse(body.toString());
      const sentences = String(narration).split(/[。！？\n]+/).map(s => s.trim()).filter(Boolean);
      storyboard = sentences.map((s, i) => {
        const scored = media.map(m => ({ m, score: m.tags.reduce((a, t) => a + (s.includes(t) ? 1 : 0), 0) }))
          .sort((a, b) => b.score - a.score);
        const pick = scored[0]?.score > 0 ? scored[0].m : media[i % Math.max(media.length, 1)];
        return { sentence: s, mediaId: pick?.id ?? null };
      });
      save(); return json(res, storyboard);
    }
    if (u.pathname === "/api/render") {
      if (!storyboard.length) return json(res, { error: "先生成分镜" }, 400);
      const pace = Math.min(8, Math.max(1, JSON.parse(body.toString() || "{}").pace || 3));
      const parts = [];
      for (let i = 0; i < storyboard.length; i++) {
        const m = media.find(x => x.id === storyboard[i].mediaId); if (!m) continue;
        const part = join(OUT, `part${i}.mp4`);
        const sub = storyboard[i].sentence.replace(/[':\\]/g, " ");
        const FONT = ["C:/Windows/Fonts/msyh.ttc","/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
          "/System/Library/Fonts/PingFang.ttc"].find(f=>existsSync(f)) || "";
        const vf = `scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,drawtext=${FONT?`fontfile='${FONT.replace(/:/g,'\\:')}':`:''}text='${sub}':fontsize=36:fontcolor=white:borderw=2:x=(w-text_w)/2:y=h-80`;
        await run(m.type === "video"
          ? ["-y", "-t", String(pace + 1), "-i", join(UP, m.name), "-vf", vf, "-an", "-r", "30", part]
          : ["-y", "-loop", "1", "-t", String(pace), "-i", join(UP, m.name), "-vf", vf, "-r", "30", part]);
        parts.push(part);
      }
      const list = join(OUT, "list.txt");
      await writeFile(list, parts.map(p => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
      await run(["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", join(OUT, "film-" + me + ".mp4")]);
      return json(res, { film: "/output/film-" + me + ".mp4" });
    }

    if (u.pathname === "/api/chat") {
      const { messages } = JSON.parse(body.toString());
      if (!aiGate(res)) return;
      const { baseURL, apiKey, model } = AI;
      const r = await fetch(baseURL.replace(/\/$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + apiKey },
        body: JSON.stringify({ model, messages }),
      });
      const d = await r.json();
      aiCharge(0.02);
      return json(res, { text: d.choices?.[0]?.message?.content || d.error?.message || "无响应",
        warn: db.aiUsage >= AI.limit * 0.8 ? "ai额度快空啦 联系管理员充钱" : "" });
    }
    if (u.pathname === "/api/tag") {
      const { id } = JSON.parse(body.toString());
      const m = media.find(x => x.id === id && (!x.owner || x.owner === me));
      if (!m) return json(res, { error: "素材不存在" }, 404);
      if (!aiGate(res)) return;
      const { baseURL, apiKey, model } = AI;
      const img = await readFile(join(OUT, m.id + ".jpg"));
      const r = await fetch(baseURL.replace(/\/$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + apiKey },
        body: JSON.stringify({ model, messages: [{ role: "user", content: [
          { type: "text", text: "为这张旅行照片打标，只输出3-5个中文标签，用顿号分隔，涵盖地点类型、场景、活动、情绪。" },
          { type: "image_url", image_url: { url: "data:image/jpeg;base64," + img.toString("base64") } },
        ] }] }),
      });
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content || "";
      aiCharge(0.05);
      if (text) m.tags = text.split(/[、,，\s]+/).filter(Boolean).slice(0, 5);
      return json(res, m);
    }

    if (u.pathname === "/api/register") {
      const { name, pass, invite } = JSON.parse(body.toString());
      if (!/^[\w\u4e00-\u9fa5]{3,16}$/.test(name || ""))
        return json(res, { error: "用户名3-16位，字母数字下划线或中文" }, 400);
      if (!pass || pass.length < 6 || pass.length > 32)
        return json(res, { error: "密码6-32位" }, 400);
      if (!invite || !/^[A-Za-z0-9-]{4,20}$/.test(invite.trim()))
        return json(res, { error: "邀请码格式不正确" }, 400);
      if (db.users[name]) return json(res, { error: "用户名已存在" }, 409);
      const i = db.invites.indexOf((invite || "").trim().toUpperCase());
      if (i < 0) return json(res, { error: "邀请码无效" }, 403);
      db.invites.splice(i, 1);
      db.users[name] = name + ":" + hash(pass, name); save();
      return json(res, { ok: true, token: newToken(name) });
    }
    if (u.pathname === "/api/login") {
      const { name, pass } = JSON.parse(body.toString());
      if (!name || !pass) return json(res, { error: "填用户名和密码" }, 400);
      if (!db.users[name]) return json(res, { error: "账号不存在，先注册" }, 404);
      const ok = db.users[name] === name + ":" + hash(pass || "", name)
        || db.users[name] === hash(pass || "");
      return ok ? json(res, { ok: true, token: newToken(name) })
        : json(res, { error: "密码错误" }, 401);
    }
    if (u.pathname === "/api/highlight") {
      const { id } = JSON.parse(body.toString());
      const m = media.find(x => x.id === id);
      if (!m || m.type !== "video") return json(res, { error: "仅视频" }, 400);
      const frames = [];
      for (let i = 0; i < 6; i++) {
        const f = join(OUT, `${m.id}-h${i}.jpg`);
        await run(["-y", "-ss", String(i * 2), "-i", join(UP, m.name),
          "-frames:v", "1", "-vf", "scale=160:-1", f]);
        try { frames.push({ t: i * 2, size: (await readFile(f)).length }); } catch {}
      }
      frames.sort((a, b) => b.size - a.size);
      m.highlight = frames.slice(0, 3).map(f => f.t).sort((a, b) => a - b);
      save(); return json(res, m);
    }
    if (u.pathname === "/api/timeline") {
      const nodes = {};
      for (const m of myMedia()) {
        const d = new Date(m.time);
        const key = `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:00`;
        (nodes[key] ||= []).push(m.id);
      }
      return json(res, Object.entries(nodes).map(([time, ids]) => ({ time, count: ids.length })));
    }
    if (u.pathname === "/api/draft") {
      const d = JSON.parse(body.toString());
      d.owner = me; db.drafts = [d, ...db.drafts.filter(x => !(x.owner === me && x.title === d.title))].slice(0, 100);
      save(); return json(res, db.drafts);
    }
    if (u.pathname === "/api/drafts") return json(res, db.drafts.filter(x => !x.owner || x.owner === me));
    if (u.pathname === "/api/adjust") {
      const { cmd } = JSON.parse(body.toString());
      let pace = null;
      if (/快/.test(cmd)) pace = 2;
      if (/慢/.test(cmd)) pace = 5;
      const kw = ["海湾", "山地", "营地", "夜景", "人物", "美食"].find(k => cmd.includes(k));
      if (kw && /多|加/.test(cmd)) {
        const extra = media.filter(m => m.tags.includes(kw))
          .map(m => ({ sentence: kw, mediaId: m.id }));
        const have = new Set(storyboard.map(x => x.mediaId));
        storyboard = [...storyboard, ...extra.filter(x => !have.has(x.mediaId))]; save();
      }
      return json(res, { pace, storyboard });
    }

    if (u.pathname === "/api/trip") {
      const stops = [...new Set(myMedia().flatMap(m => m.tags))].slice(0, 6);
      return json(res, { title: myMedia().length ? "我的旅程" : "",
        mediaCount: myMedia().length, stops,
        routes: [] });
    }

    if (u.pathname === "/api/password") {
      const { oldPass, newPass } = JSON.parse(body.toString());
      const ok = db.users[me] === me + ":" + hash(oldPass || "", me)
        || db.users[me] === hash(oldPass || "");
      if (!ok) return json(res, { error: "旧密码错误" }, 401);
      if (!newPass || newPass.length < 6 || newPass.length > 32)
        return json(res, { error: "新密码6-32位" }, 400);
      db.users[me] = me + ":" + hash(newPass, me); save();
      return json(res, { ok: true });
    }
    if (u.pathname === "/api/config")
      return json(res, { amapKey: process.env.SHJ_AMAP_KEY || "", amapSecret: process.env.SHJ_AMAP_SECRET || "" });

    if (u.pathname === "/api/plans") {
      db.plans ??= [];
      if (req.method === "POST") {
        const plan = JSON.parse(body.toString());
        plan.id = plan.id || randomUUID().slice(0, 8);
        plan.owner = me;
        db.plans = [plan, ...db.plans.filter(x => x.id !== plan.id)];
        save();
      }
      return json(res, db.plans.filter(x => x.owner === me && !x.deleted));
    }

    if (u.pathname === "/api/trash") {
      db.plans ??= [];
      const { kind, id, action } = JSON.parse(body.toString() || "{}");
      const list = kind === "plan" ? db.plans : media;
      const item = list.find(x => x.id === id && (!x.owner || x.owner === me));
      if (item) { item.deleted = action !== "restore"; save(); }
      return json(res, {
        media: media.filter(m => m.deleted && (!m.owner || m.owner === me)),
        plans: db.plans.filter(x => x.deleted && x.owner === me) });
    }
    json(res, { error: "not found" }, 404);
  } catch (e) { json(res, { error: String(e) }, 500); }
}).listen(3210, () => console.log("山海记 http://localhost:3210"));

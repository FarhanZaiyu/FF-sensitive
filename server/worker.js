// FF Sensitive — config server. /config = app config (sensi, settings, HUD, tips, pricing, bank).
// /admin and /paid pages are served from this repo (server/web) so they update with a git push.
import RAW from "./cfg.txt";
const DEFAULT = JSON.parse(RAW);
const WEB = "https://raw.githubusercontent.com/FarhanZaiyu/FF-sensitive/main/server/web/";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,x-admin-key" };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS } });
function same(a, b) { a = String(a || ""); b = String(b || ""); if (a.length !== b.length || !a) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const ok = (req, env) => same(req.headers.get("x-admin-key"), env.ADMIN_KEY);
function validate(c) {
  if (!c || typeof c !== "object") return "Config must be an object";
  for (const k of ["tiers", "styles", "fingers", "game_settings"]) if (!c[k] || typeof c[k] !== "object") return "Missing " + k;
  for (const t of ["low", "mid", "high"]) if (!c.tiers[t]) return "Missing tier " + t;
  if (!Array.isArray(c.hud)) return "hud must be a list";
  if (JSON.stringify(c).length > 200000) return "Config too big";
  return null;
}
async function page(name) {
  const r = await fetch(WEB + name + "?v=" + Math.floor(Date.now() / 60000), { cf: { cacheTtl: 60 } });
  if (!r.ok) return new Response("Page not available", { status: 502 });
  return new Response(r.body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" } });
}
// App usage for the owner's App Stats (D1 zh-stats, shared with zh-apps). One count per app open (config fetch).
async function countOpen(req, env) {
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const raw = (req.headers.get("cf-connecting-ip") || "") + "|" + (req.headers.get("user-agent") || "");
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ff|" + raw));
  const uid = [...new Uint8Array(h)].slice(0, 10).map(b => b.toString(16).padStart(2, "0")).join("");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO daily(app,day,kind,n) VALUES('ff',?,'open',1) ON CONFLICT(app,day,kind) DO UPDATE SET n=n+1").bind(day),
    env.DB.prepare("INSERT OR IGNORE INTO users(app,day,uid) VALUES('ff',?,?)").bind(day, uid),
    env.DB.prepare("INSERT OR IGNORE INTO seen(app,uid,first) VALUES('ff',?,?)").bind(uid, day),
  ]);
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname;
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if ((p === "/config" || p === "/") && req.method === "GET" && env.DB && req.headers.get("origin") !== url.origin) ctx.waitUntil(countOpen(req, env).catch(() => {}));
    if (p === "/config" || p === "/") { const c = await env.KV.get("config", "json"); return json(Object.assign({}, DEFAULT, c || {})); }
    if (p.startsWith("/img/")) {
      const v = await env.KV.get("img:" + p.slice(5), "arrayBuffer");
      if (!v) return new Response("Not found", { status: 404 });
      return new Response(v, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000", ...CORS } });
    }
    if (p === "/admin") return page("admin.html");
    if (p === "/paid") return page("paid.html");
    if (p === "/api/check" && req.method === "POST") return ok(req, env) ? json({ ok: true }) : json({ error: "Wrong admin key" }, 401);
    if (p === "/api/config" && req.method === "POST") {
      if (!ok(req, env)) return json({ error: "Wrong admin key" }, 401);
      let c; try { c = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
      const e = validate(c); if (e) return json({ error: e }, 400);
      c.version = (Number(c.version) || 0) + 1;
      c.updated_at = new Date().toISOString().slice(0, 10);
      await env.KV.put("config", JSON.stringify(c));
      return json({ ok: true, version: c.version });
    }
    if (p === "/api/reset" && req.method === "POST") { if (!ok(req, env)) return json({ error: "Wrong admin key" }, 401); await env.KV.delete("config"); return json({ ok: true }); }
    if (p === "/api/hud-image" && req.method === "POST") {
      if (!ok(req, env)) return json({ error: "Wrong admin key" }, 401);
      const b = await req.arrayBuffer();
      if (!b.byteLength || b.byteLength > 900000) return json({ error: "Image must be under 900 KB" }, 400);
      const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
      await env.KV.put("img:" + id, b);
      return json({ url: url.origin + "/img/" + id });
    }
    return new Response("Not found", { status: 404 });
  },
};

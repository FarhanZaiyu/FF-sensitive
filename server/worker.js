// FF Sensitive — online config for the app (sensitivity, settings, HUD codes, tips).
// GET /config        → current config JSON (the app reads this on every launch)
// GET /admin         → admin page (needs the admin key, typed into the page)
// POST /api/config   → save config (header x-admin-key)
// POST /api/hud-image → upload a HUD screenshot (stored in KV, served at /img/<id>)
import DEFAULT from "./default-config.json";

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

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (p === "/config" || p === "/") {
      const c = await env.KV.get("config", "json");
      return json(c || DEFAULT);
    }
    if (p.startsWith("/img/")) {
      const v = await env.KV.get("img:" + p.slice(5), "arrayBuffer");
      if (!v) return new Response("Not found", { status: 404 });
      return new Response(v, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000", ...CORS } });
    }
    if (p === "/admin") return new Response(ADMIN, { headers: { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY" } });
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
    if (p === "/api/reset" && req.method === "POST") {
      if (!ok(req, env)) return json({ error: "Wrong admin key" }, 401);
      await env.KV.delete("config"); return json({ ok: true });
    }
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

const ADMIN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FF Sensitive Admin</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#0a0604;color:#ffe9d6}
header{padding:18px 16px;background:linear-gradient(135deg,#ff5a00,#ffb000);color:#1a0a00}
header h1{margin:0;font-size:20px}header p{margin:4px 0 0;font-size:13px}
main{padding:14px;max-width:720px;margin:auto}
.card{background:#1a0f0a;border:1px solid #ff6a1a55;border-radius:14px;padding:14px;margin:12px 0}
h2{font-size:16px;margin:0 0 10px;color:#ffb000}
label{display:block;font-size:12px;color:#ffcc99;margin:8px 0 3px}
input,select,textarea{width:100%;padding:10px;border-radius:10px;border:1px solid #ff6a1a66;background:#0f0805;color:#fff;font-size:15px}
.grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
button{padding:12px 14px;border:0;border-radius:12px;font-weight:700;font-size:15px;background:linear-gradient(135deg,#ff5a00,#ffb000);color:#1a0a00;width:100%;margin-top:10px}
button.sec{background:#2a1a10;color:#ffcc99;border:1px solid #ff6a1a66}
.hud{border:1px solid #ff6a1a44;border-radius:12px;padding:10px;margin:8px 0}
.hud img{max-width:100%;border-radius:8px}
.msg{position:fixed;left:12px;right:12px;bottom:12px;padding:12px;border-radius:12px;background:#ffb000;color:#1a0a00;font-weight:700;display:none;text-align:center}
.hide{display:none}
</style></head><body>
<header><h1>🔥 FF Sensitive — Admin</h1><p>Free Fire update vandha, inga sensitivity/settings/HUD maathi Save pannunga. App-la ellaarukkum thaanaave update aagum.</p></header>
<main>
<div id="login" class="card"><h2>Admin key</h2><input id="key" type="password" placeholder="Admin key"><button onclick="login()">Open</button></div>
<div id="app" class="hide">
<div class="card"><h2>Update details</h2>
<label>Update name</label><input id="update_name">
<label>Notice (app home-la kaattum)</label><input id="notice">
<label>Max sensitivity in game</label><input id="max" type="number"></div>
<div id="tiers"></div>
<div id="settings"></div>
<div class="card"><h2>HUD codes</h2><div id="huds"></div>
<h2 style="margin-top:14px">+ Puthu HUD</h2>
<label>Name</label><input id="h_name" placeholder="Eg: Pro 4-finger rush">
<div class="grid2"><div><label>Fingers</label><select id="h_f"><option>2</option><option>3</option><option selected>4</option></select></div>
<div><label>Style</label><select id="h_s"><option value="rush">Rush</option><option value="balanced">Balanced</option><option value="sniper">Sniper</option><option value="pro">Pro</option></select></div></div>
<label>HUD code (Free Fire → Settings → Custom HUD → Share)</label><textarea id="h_code" rows="3"></textarea>
<label>Screenshot (optional)</label><input id="h_img" type="file" accept="image/*">
<button class="sec" onclick="addHud()">+ Add HUD</button></div>
<div class="card"><h2>Training tips</h2><div id="tips"></div><button class="sec" onclick="cfg.tips.push({title:'',text:''});drawTips()">+ Add tip</button></div>
<button onclick="save()">💾 Save & push to all apps</button>
<button class="sec" onclick="if(confirm('Reset to default?'))api('/api/reset',{}).then(()=>load())">Reset to default</button>
</div></main><div class="msg" id="msg"></div>
<script>
let K="",cfg=null;const KEYS=[["general","General"],["red_dot","Red Dot"],["scope2x","2x Scope"],["scope4x","4x Scope"],["sniper","Sniper"],["free_look","Free Look"]];
const $=id=>document.getElementById(id);
function toast(t){const m=$("msg");m.textContent=t;m.style.display="block";setTimeout(()=>m.style.display="none",2500)}
async function api(p,b,raw){const r=await fetch(p,{method:"POST",headers:{"x-admin-key":K,...(raw?{}:{"content-type":"application/json"})},body:raw?b:JSON.stringify(b)});const d=await r.json();if(!r.ok)throw new Error(d.error||"Error");return d}
async function login(){K=$("key").value.trim();try{await api("/api/check",{});sessionStorage.k=K;$("login").classList.add("hide");$("app").classList.remove("hide");load()}catch(e){toast(e.message)}}
if(sessionStorage.k){$("key").value=sessionStorage.k;login()}
async function load(){cfg=await (await fetch("/config",{cache:"no-store"})).json();$("update_name").value=cfg.update_name||"";$("notice").value=cfg.notice||"";$("max").value=cfg.max||100;drawTiers();drawSettings();drawHud();drawTips()}
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}
function drawTiers(){$("tiers").innerHTML=["low","mid","high"].map(t=>'<div class="card"><h2>'+esc(cfg.tiers[t].label)+' — sensitivity</h2><div class="grid">'+KEYS.map(([k,n])=>'<div><label>'+n+'</label><input type="number" value="'+cfg.tiers[t][k]+'" onchange="cfg.tiers[\\''+t+'\\'].'+k+'=+this.value"></div>').join("")+'</div></div>').join("")}
const SK=[["graphics","Graphics"],["fps","FPS"],["shadow","Shadow"],["high_res","High Res"],["aim_precision","Aim Precision"],["auto_pickup","Auto Pickup"],["quick_switch","Quick Weapon Switch"],["vibration","Vibration"]];
function drawSettings(){$("settings").innerHTML='<div class="card"><h2>Game settings per phone</h2>'+["low","mid","high"].map(t=>'<label style="color:#ffb000;font-weight:700">'+esc(cfg.tiers[t].label)+'</label><div class="grid">'+SK.map(([k,n])=>'<div><label>'+n+'</label><input value="'+esc(cfg.game_settings[t][k])+'" onchange="cfg.game_settings[\\''+t+'\\'].'+k+'=this.value"></div>').join("")+'</div>').join("")+'</div>'}
function drawHud(){$("huds").innerHTML=cfg.hud.length?cfg.hud.map((h,i)=>'<div class="hud"><b>'+esc(h.name)+'</b> · '+h.fingers+'-finger · '+esc(h.style)+(h.img?'<br><img src="'+esc(h.img)+'">':'')+'<br><small style="word-break:break-all">'+esc(h.code)+'</small><button class="sec" onclick="cfg.hud.splice('+i+',1);drawHud()">Delete</button></div>').join(""):'<p style="color:#ffcc99">Innum HUD illa.</p>'}
async function addHud(){const name=$("h_name").value.trim(),code=$("h_code").value.trim();if(!name||!code)return toast("Name + code venum");let img="";const f=$("h_img").files[0];if(f){try{img=(await api("/api/hud-image",await shrink(f),true)).url}catch(e){return toast(e.message)}}cfg.hud.unshift({id:Date.now().toString(36),name,fingers:+$("h_f").value,style:$("h_s").value,code,img});$("h_name").value=$("h_code").value="";$("h_img").value="";drawHud();toast("Added — Save pannunga")}
function shrink(f){return new Promise(r=>{const i=new Image();i.onload=()=>{const s=Math.min(1,1280/Math.max(i.width,i.height));const c=document.createElement("canvas");c.width=i.width*s;c.height=i.height*s;c.getContext("2d").drawImage(i,0,0,c.width,c.height);c.toBlob(r,"image/jpeg",.8)};i.src=URL.createObjectURL(f)})}
function drawTips(){$("tips").innerHTML=cfg.tips.map((t,i)=>'<div class="hud"><input value="'+esc(t.title)+'" placeholder="Title" onchange="cfg.tips['+i+'].title=this.value"><textarea rows="2" onchange="cfg.tips['+i+'].text=this.value">'+esc(t.text)+'</textarea><button class="sec" onclick="cfg.tips.splice('+i+',1);drawTips()">Delete</button></div>').join("")}
async function save(){cfg.update_name=$("update_name").value;cfg.notice=$("notice").value;cfg.max=+$("max").value||100;try{const d=await api("/api/config",cfg);cfg.version=d.version;toast("Saved ✅ v"+d.version+" — ellaa apps-layum update aagum")}catch(e){toast(e.message)}}
</script></body></html>`;

// FF Sensitive — by M.A.M Farhan (The ZH Creative)
import * as THREE from "./three.module.min.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NATIVE = typeof window.FFS !== "undefined";
const store = {
  get(k, d) { try { const v = localStorage.getItem("ffs_" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ffs_" + k, JSON.stringify(v)); } catch {} },
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const vib = ms => { try { NATIVE && FFS.vibrate(ms); } catch {} };

// ---------------- state ----------------
const S = {
  cfg: store.get("cfg", null) || window.FFS_DEFAULT,
  device: null, tier: "mid",
  style: store.get("style", "balanced"), fingers: String(store.get("fingers", "4")), game: store.get("game", "ff"),
  sound: store.get("sound", true), lite: store.get("lite", null), hudFilter: "all",
  calib: store.get("calib", 1), premium: store.get("premium", false), premiumUntil: store.get("premium_until", null), lastOrder: null,
};
const FN = "https://ntabqyjhrfhjybzuuzem.supabase.co/functions/v1/ffs-api", PK = "sb_publishable_w4ThDCkjCDMtYe5PVfDGvQ_gXJZxQ5j";
S.uid = (() => { if (NATIVE) { try { return FFS.uid(); } catch {} } let u = store.get("uid", ""); if (!/^[a-f0-9]{32}$/.test(u)) { u = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join(""); store.set("uid", u); } return u; })();
const pricing = () => Object.assign({ enabled: false, lkr: 299, usd: 3.99, days: 7 }, S.cfg.pricing || {});
const locked = () => pricing().enabled && !S.premium;
async function fn(body) {
  const ctl = new AbortController(); setTimeout(() => ctl.abort(), 20000);
  const r = await fetch(FN, { method: "POST", headers: { apikey: PK, "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Network error"); return d;
}
function setPremium(d) {
  const was = S.premium;
  S.premium = !!d.premium; S.premiumUntil = d.premium_until || null; S.lastOrder = d.last_order || null;
  store.set("premium", S.premium); store.set("premium_until", S.premiumUntil);
  try { NATIVE && FFS.setPremium(S.premium); } catch {}
  return S.premium && !was;
}
async function syncUser(hello) {
  try {
    const d = await fn({ action: hello ? "hello" : "status", uid: S.uid, model: S.device ? ((S.device.brand ? S.device.brand + " " : "") + S.device.model) : "" });
    const gained = setPremium(d);
    if (gained) { SFX.power(); vib(80); toast("👑 Premium unlocked! Enjoy 🔥"); closePay(); }
    return d;
  } catch { return null; }
}

// ---------------- sound (WebAudio, no files) ----------------
let AC = null, master = null;
function ac() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = .5; master.connect(AC.destination); } catch { return null; } }
  if (AC.state === "suspended") AC.resume();
  return AC;
}
function tone(f, d = .06, type = "square", v = .12, f2 = null, delay = 0) {
  if (!S.sound || !ac()) return;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + d + .02);
}
function noise(d = .5, from = 400, to = 4000, v = .25, delay = 0) {
  if (!S.sound || !ac()) return;
  const t = AC.currentTime + delay, len = Math.floor(AC.sampleRate * d), b = AC.createBuffer(1, len, AC.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = b; f.type = "bandpass"; f.Q.value = 2; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  s.connect(f); f.connect(g); g.connect(master); s.start(t);
}
const SFX = {
  key: () => tone(900 + Math.random() * 700, .025, "square", .05),
  blip: () => tone(1500, .05, "sine", .1),
  ok: () => { tone(880, .07, "square", .08); tone(1320, .09, "square", .08, null, .07); },
  sweep: () => { tone(200, .9, "sawtooth", .05, 1800); noise(.9, 300, 5000, .12); },
  lock: () => { tone(1760, .12, "sine", .15); tone(2637, .25, "sine", .12, null, .1); },
  whoosh: () => noise(.45, 6000, 300, .3),
  power: () => { tone(110, .8, "sawtooth", .12, 880); tone(220, .8, "square", .06, 1760, .05); noise(.8, 200, 8000, .18); },
  tap: () => tone(600, .04, "triangle", .1, 900),
  copy: () => { tone(1200, .05, "sine", .12); tone(1800, .08, "sine", .12, null, .05); },
};

// ---------------- device ----------------
function readDevice() {
  if (NATIVE) { try { return JSON.parse(FFS.device()); } catch {} }
  const ua = navigator.userAgent, m = ua.match(/Android [\d.]+; ([^;)]+)/);
  return { brand: "", model: m ? m[1].replace(/ Build.*/, "") : "Unknown phone", soc: "", cores: navigator.hardwareConcurrency || 4, cpuMaxMhz: 0,
    ramGB: navigator.deviceMemory || 4, hz: 60, maxHz: 60, width: Math.round(screen.width * devicePixelRatio), height: Math.round(screen.height * devicePixelRatio),
    dpi: Math.round(160 * devicePixelRatio), android: (ua.match(/Android ([\d.]+)/) || [])[1] || "-", lowRam: false };
}
function scoreDevice(d) {
  let s = 0;
  s += d.ramGB >= 11 ? 3 : d.ramGB >= 7.5 ? 2 : d.ramGB >= 5.5 ? 1.2 : d.ramGB >= 3.5 ? .5 : 0;
  s += d.maxHz >= 120 ? 2 : d.maxHz >= 90 ? 1 : 0;
  s += d.cpuMaxMhz >= 3000 ? 2 : d.cpuMaxMhz >= 2400 ? 1 : d.cpuMaxMhz ? 0 : .5;
  s += d.cores >= 8 ? .5 : 0;
  if (/snapdragon 8|sm8\d|dimensity 9|dimensity 8|tensor|exynos 2[1-4]|apple/i.test(d.soc || "")) s += 1.5;
  return s;
}
const tierOf = d => { const s = scoreDevice(d); return s >= 5.5 ? "high" : s >= 2.6 ? "mid" : "low"; };

// ---------------- config ----------------
async function loadConfig() {
  const url = NATIVE ? FFS.configUrl() : "https://ff-sensitive.zhsurprise.workers.dev/config";
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { cache: "no-store", signal: ctl.signal });
    if (r.ok) { const c = await r.json(); if (c && c.tiers) { S.cfg = c; store.set("cfg", c); } }
  } catch {}
}
const KEYS = [["general", "General"], ["red_dot", "Red Dot"], ["scope2x", "2x Scope"], ["scope4x", "4x Scope"], ["sniper", "Sniper Scope"], ["free_look", "Free Camera Button"]];
// Free Fire uses a 0-200 slider. Older configs were written on a 0-100 scale; those get scaled up.
const SCALE = 200;
function computeSensi() {
  const c = S.cfg, base = c.tiers[S.tier] || c.tiers.mid, st = (c.styles || {})[S.style] || {}, fg = (c.fingers || {})[S.fingers] || {};
  const k2 = SCALE / Math.max(50, Math.min(SCALE, +c.max || 100)), cal = S.calib || 1;
  const out = {};
  for (const [k] of KEYS) out[k] = Math.max(1, Math.min(SCALE, Math.round(((base[k] || 0) + (st[k] || 0) + (fg[k] || 0)) * k2 * cal)));
  out.fire_button = fg.fire_button || 52;
  return out;
}

// ---------------- 3D background ----------------
const G = { renderer: null, scene: null, cam: null, embers: null, ring: null, ring2: null, phone: null, laser: null, logo: null, mode: "splash", t: 0, tilt: { x: 0, y: 0 } };
function init3D() {
  const lite = S.lite;
  const canvas = $("#bg3d");
  let r;
  try { r = new THREE.WebGLRenderer({ canvas, antialias: !lite, alpha: false, powerPreference: lite ? "low-power" : "high-performance" }); }
  catch { canvas.style.display = "none"; return; }
  r.setPixelRatio(Math.min(devicePixelRatio, lite ? 1 : 2));
  r.setSize(innerWidth, innerHeight, false);
  r.setClearColor(0x050201);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0302, .045);
  const cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, .1, 100);
  cam.position.set(0, 0, 9);
  scene.add(new THREE.AmbientLight(0xff9050, .5));
  const pl = new THREE.PointLight(0xff6a00, 60, 30); pl.position.set(0, -2, 4); scene.add(pl);
  const pl2 = new THREE.PointLight(0xffc040, 30, 30); pl2.position.set(3, 4, 5); scene.add(pl2);

  // embers (rising fire sparks)
  const N = lite ? 260 : 900, pos = new Float32Array(N * 3), spd = new Float32Array(N), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - .5) * 22; pos[i * 3 + 1] = (Math.random() - .5) * 20; pos[i * 3 + 2] = (Math.random() - .5) * 14 - 3;
    spd[i] = .01 + Math.random() * .035;
    const c = new THREE.Color().setHSL(.02 + Math.random() * .1, 1, .5 + Math.random() * .2); col.set([c.r, c.g, c.b], i * 3);
  }
  const eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); eg.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const sprite = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(.25, "rgba(255,200,120,.9)"); g.addColorStop(1, "rgba(255,80,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const embers = new THREE.Points(eg, new THREE.PointsMaterial({ size: lite ? .16 : .13, map: sprite, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  embers.userData.spd = spd; scene.add(embers);

  // crosshair rings
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xffb060, emissive: 0xff5a00, emissiveIntensity: 1.6, metalness: .6, roughness: .3 });
  const ring = new THREE.Group();
  const tor = new THREE.Mesh(new THREE.TorusGeometry(2.6, .07, 12, lite ? 64 : 140, Math.PI * 1.55), ringMat); tor.rotation.z = .3; ring.add(tor);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.12, .7, .12), ringMat); const a = i * Math.PI / 2; b.position.set(Math.sin(a) * 3.05, Math.cos(a) * 3.05, 0); b.rotation.z = -a; ring.add(b); }
  const dot = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffffff })); ring.add(dot);
  scene.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(3.6, .025, 8, lite ? 64 : 160), new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: .45 }));
  ring2.rotation.x = 1.1; scene.add(ring2);

  // logo plate
  const tex = new THREE.TextureLoader().load("img/logo.jpg"); tex.colorSpace = THREE.SRGBColorSpace;
  const logo = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, .18), [
    new THREE.MeshStandardMaterial({ color: 0x331000, emissive: 0x220800 }), new THREE.MeshStandardMaterial({ color: 0x331000, emissive: 0x220800 }),
    new THREE.MeshStandardMaterial({ color: 0x331000, emissive: 0x220800 }), new THREE.MeshStandardMaterial({ color: 0x331000, emissive: 0x220800 }),
    new THREE.MeshBasicMaterial({ map: tex }), new THREE.MeshStandardMaterial({ color: 0x1a0600, emissive: 0x401000 })]);
  logo.visible = false; scene.add(logo);

  // 3D phone for scan
  const phone = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, .22), new THREE.MeshStandardMaterial({ color: 0x15110f, metalness: .8, roughness: .25 }));
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 4.15), new THREE.MeshBasicMaterial({ color: 0x0b5a2c })); scr.position.z = .115;
  const grid = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2.24, 4.44, .26, 4, 8, 1)), new THREE.LineBasicMaterial({ color: 0x39ff88, transparent: true, opacity: .9 }));
  phone.add(body, scr, grid);
  const laser = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .05), new THREE.MeshBasicMaterial({ color: 0x39ff88, transparent: true, opacity: .95, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  laser.position.z = .3; phone.add(laser);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .5), new THREE.MeshBasicMaterial({ color: 0x39ff88, transparent: true, opacity: .18, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  laser.add(glow);
  phone.visible = false; phone.position.y = -.4; scene.add(phone);

  Object.assign(G, { renderer: r, scene, cam, embers, ring, ring2, phone, laser, logo });
  addEventListener("resize", () => { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); r.setSize(innerWidth, innerHeight, false); });
  addEventListener("pointermove", e => { G.tilt.x = (e.clientX / innerWidth - .5); G.tilt.y = (e.clientY / innerHeight - .5); });
  let last = performance.now();
  const loop = now => {
    const dt = Math.min(.05, (now - last) / 1000); last = now; G.t += dt;
    if (!document.hidden) frame(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
function frame(dt) {
  const { embers, ring, ring2, phone, laser, logo, cam, t } = G;
  const p = embers.geometry.attributes.position, sp = embers.userData.spd;
  const boost = G.mode === "scan" ? 3 : 1;
  for (let i = 0; i < sp.length; i++) {
    let y = p.array[i * 3 + 1] + sp[i] * boost * 60 * dt; let x = p.array[i * 3] + Math.sin(t * 1.3 + i) * .004;
    if (y > 10) { y = -10; x = (Math.random() - .5) * 22; }
    p.array[i * 3] = x; p.array[i * 3 + 1] = y;
  }
  p.needsUpdate = true;
  ring.rotation.z += dt * (G.mode === "scan" ? 2.4 : .35);
  ring.rotation.y = Math.sin(t * .6) * .35;
  ring2.rotation.z -= dt * .2;
  if (G.mode === "splash") { ring.position.lerp(new THREE.Vector3(0, 2.15, -2), .05); ring.scale.lerp(new THREE.Vector3(.62, .62, .62), .05); }
  else if (G.mode === "scan") { ring.position.lerp(new THREE.Vector3(0, -.6, -1.5), .08); ring.scale.lerp(new THREE.Vector3(1.25, 1.25, 1.25), .08); }
  else { ring.position.lerp(new THREE.Vector3(2.6, -3.4, -7), .04); ring.scale.lerp(new THREE.Vector3(.9, .9, .9), .04); }
  phone.visible = G.mode === "scan";
  if (phone.visible) { phone.rotation.y = Math.sin(t * 1.4) * .6; phone.rotation.x = Math.sin(t * .9) * .15; laser.position.y = Math.sin(t * 3) * 2.1; }
  logo.visible = G.mode === "scan";
  if (logo.visible) { logo.position.set(0, 3.3, -3); logo.scale.setScalar(.55); logo.rotation.y = t * 1.5; }
  cam.position.x += (G.tilt.x * 1.2 - cam.position.x) * .04;
  cam.position.y += (-G.tilt.y * 1.0 - cam.position.y) * .04;
  cam.lookAt(0, 0, 0);
  G.renderer.render(G.scene, cam);
}

// ---------------- screens ----------------
let current = "splash";
function show(id) {
  const prev = $(".screen.active");
  if (prev) { prev.classList.remove("shown"); setTimeout(() => prev.classList.remove("active"), 300); }
  const el = $("#s-" + id);
  setTimeout(() => { el.classList.add("active"); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("shown"))); }, prev ? 280 : 0);
  current = id; G.mode = id === "scan" ? "scan" : id === "main" || id === "setup" ? "main" : "splash";
  SFX.whoosh();
}
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2200); }
function copy(text, msg = "Copied ✅") {
  try { if (NATIVE) FFS.copy(text); else navigator.clipboard.writeText(text); } catch {}
  SFX.copy(); vib(25); toast(msg);
}

// ---------------- scan sequence ----------------
async function runScan() {
  show("scan");
  const term = $("#term"), fill = $("#pfill"), pct = $("#ppct");
  term.innerHTML = ""; $("#granted").classList.add("hidden");
  const d = S.device = readDevice();
  S.tier = tierOf(d);
  if (S.lite === null) { S.lite = S.tier === "low" || d.lowRam; store.set("lite", S.lite); }
  const cfgP = loadConfig();
  const lines = [
    ["> FF_SENSITIVE " + (NATIVE ? "v" + FFS.version() : "web") + " // init", ""],
    ["> Connecting to device core...", ""],
    ["  [OK] Brand ........ " + (d.brand || "-").toUpperCase(), "ok"],
    ["  [OK] Model ........ " + d.model, "ok"],
    ["  [OK] Chipset ...... " + (d.soc || "-"), "ok"],
    ["  [OK] CPU .......... " + d.cores + " cores" + (d.cpuMaxMhz ? " @ " + (d.cpuMaxMhz / 1000).toFixed(2) + " GHz" : ""), "ok"],
    ["  [OK] RAM .......... " + d.ramGB + " GB", "ok"],
    ["  [OK] Display ...... " + d.width + "x" + d.height + " · " + d.maxHz + "Hz", "ok"],
    ["  [OK] Android ...... " + d.android, "ok"],
    ["> Free Fire ........ " + (d.ffInstalled || d.ffMaxInstalled ? "DETECTED" : "not found (ok)"), d.ffInstalled || d.ffMaxInstalled ? "ok" : "warn"],
    ["> Syncing latest update sensi...", ""],
    ["> Calculating touch response matrix...", ""],
    ["> Device class: " + ({ low: "BUDGET", mid: "MID-RANGE", high: "FLAGSHIP" })[S.tier], "hi"],
    ["> SENSI PROFILE LOCKED ✔", "ok"],
  ];
  SFX.sweep();
  for (let i = 0; i < lines.length; i++) {
    const [txt, cls] = lines[i];
    const div = document.createElement("div"); if (cls) div.className = cls; term.appendChild(div);
    const cur = document.createElement("span"); cur.className = "cur";
    for (let j = 0; j < txt.length; j++) { div.textContent = txt.slice(0, j + 1); div.appendChild(cur); if (j % 2 === 0) SFX.key(); await sleep(S.lite ? 6 : 12); }
    cur.remove(); if (cls === "ok") SFX.blip(); if (i === 10) await cfgP;
    term.scrollTop = term.scrollHeight;
    const p = Math.round((i + 1) / lines.length * 100); fill.style.width = p + "%"; pct.textContent = p + "%";
    if (i % 4 === 3) { SFX.sweep(); vib(15); }
    await sleep(110);
  }
  SFX.lock(); vib(60);
  $("#granted").classList.remove("hidden"); SFX.power();
  await sleep(1400);
  store.set("scanned", { tier: S.tier, device: d, at: Date.now() });
  setupScreen();
}

// ---------------- setup ----------------
function pick(groupSel, val, key) {
  if (key === "style" && locked() && val !== "balanced") { val = "balanced"; S.style = "balanced"; }
  $$(groupSel + " .card3d").forEach(b => {
    b.classList.toggle("sel", b.dataset.v === String(val));
    const lk = key === "style" && locked() && b.dataset.v !== "balanced";
    b.classList.toggle("locked", lk);
  });
  $$(groupSel + " .card3d").forEach(b => b.onclick = () => {
    if (b.classList.contains("locked")) { SFX.tap(); openPay(); return; }
    S[key] = b.dataset.v; store.set(key, b.dataset.v); pick(groupSel, b.dataset.v, key); SFX.tap(); vib(12);
  });
}
function setupScreen() {
  const d = S.device;
  $("#devLine").textContent = `${d.brand ? d.brand + " " : ""}${d.model} · ${d.ramGB}GB · ${d.maxHz}Hz → ${S.cfg.tiers[S.tier].label}`;
  pick("#styleCards", S.style, "style"); pick("#fingerCards", S.fingers, "fingers"); pick("#gameCards", S.game, "game");
  show("setup");
}

// ---------------- visuals (original SVG illustrations) ----------------
const svgWrap = (w, h, body) => `<svg class="visual" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><defs>
<linearGradient id="gf" x1="0" x2="1"><stop offset="0" stop-color="#ff2a00"/><stop offset=".6" stop-color="#ff8a00"/><stop offset="1" stop-color="#ffd23f"/></linearGradient>
<filter id="gl"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${body}</svg>`;
function sensiVisual(v) {
  const max = SCALE;
  let rows = "";
  KEYS.forEach(([k, n], i) => {
    const y = 58 + i * 40, w = 210 * v[k] / max;
    rows += `<text x="20" y="${y + 5}" fill="#e8d2c0" font-size="14" font-family="Raj" font-weight="700">${n}</text>
<rect x="120" y="${y - 6}" width="210" height="10" rx="5" fill="#2a1710"/><rect x="120" y="${y - 6}" width="${w}" height="10" rx="5" fill="url(#gf)" filter="url(#gl)"/>
<circle cx="${120 + w}" cy="${y - 1}" r="9" fill="#fff" stroke="#ff8a00" stroke-width="3"/>
<rect x="344" y="${y - 12}" width="40" height="22" rx="6" fill="#1a0d08" stroke="#ff8a00"/><text x="364" y="${y + 4}" fill="#fff" font-size="13" text-anchor="middle" font-family="Orb">${v[k]}</text>`;
  });
  return svgWrap(400, 300, `<rect width="400" height="300" rx="14" fill="#0d0603"/>
<rect x="0" y="0" width="400" height="32" rx="14" fill="#1d0c05"/><text x="20" y="21" fill="#ffb300" font-size="13" font-family="Orb">SETTINGS › SENSITIVITY</text>
<g transform="translate(372 16)"><circle r="9" fill="none" stroke="#ffb300" stroke-width="2"/><circle r="3" fill="#ffb300"/></g>${rows}`);
}
function stepVisual() {
  const box = (x, label, icon, hl) => `<g transform="translate(${x} 20)"><rect width="104" height="86" rx="14" fill="${hl ? "#3a1505" : "#1a0b05"}" stroke="${hl ? "#ffb300" : "#5a2a10"}" stroke-width="2"/>
<text x="52" y="46" font-size="30" text-anchor="middle">${icon}</text><text x="52" y="72" fill="#ffd9a8" font-size="12" text-anchor="middle" font-family="Raj" font-weight="700">${label}</text></g>`;
  const arr = x => `<path d="M${x} 63 l14 0 m-6 -6 l6 6 l-6 6" stroke="#ff8a00" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  return svgWrap(380, 126, box(6, "Game open", "🎮") + arr(114) + box(138, "⚙️ Settings", "⚙️") + arr(246) + box(270, "Sensitivity", "🎯", true));
}
function settingsVisual(gs) {
  const rows = [["Graphics", ["Smooth", "Standard", "Ultra"], gs.graphics], ["FPS", ["Normal", "High", "Ultra"], gs.fps], ["Shadow", ["Off", "On"], gs.shadow], ["High Res", ["Off", "On"], gs.high_res]];
  let b = "";
  rows.forEach(([n, opts, cur], i) => {
    const y = 52 + i * 52;
    b += `<text x="18" y="${y + 6}" fill="#e8d2c0" font-size="14" font-family="Raj" font-weight="700">${n}</text>`;
    opts.forEach((o, j) => { const x = 120 + j * 88, on = String(cur).toLowerCase() === o.toLowerCase();
      b += `<rect x="${x}" y="${y - 14}" width="80" height="30" rx="9" fill="${on ? "url(#gf)" : "#1d0f08"}" stroke="${on ? "#ffd23f" : "#4a2412"}" ${on ? 'filter="url(#gl)"' : ""}/><text x="${x + 40}" y="${y + 5}" fill="${on ? "#1a0600" : "#a88"}" font-size="12" text-anchor="middle" font-family="Orb">${o}</text>`; });
  });
  return svgWrap(400, 262, `<rect width="400" height="262" rx="14" fill="#0d0603"/><text x="18" y="22" fill="#ffb300" font-size="13" font-family="Orb">SETTINGS › BASIC</text>${b}`);
}
function hudVisual(f) {
  // generic landscape phone with thumb positions — original illustration, not a game screenshot
  const btn = (x, y, r, label, finger) => `<g><circle cx="${x}" cy="${y}" r="${r}" fill="rgba(255,138,0,.18)" stroke="#ff8a00" stroke-width="2"/><text x="${x}" y="${y + 4}" fill="#ffd9a8" font-size="10" text-anchor="middle" font-family="Raj" font-weight="700">${label}</text>${finger ? `<circle cx="${x + r * .6}" cy="${y - r * .6}" r="9" fill="#ffd23f"/><text x="${x + r * .6}" y="${y - r * .6 + 4}" font-size="10" text-anchor="middle" font-family="Orb" fill="#1a0600">${finger}</text>` : ""}</g>`;
  const L = { 2: [["MOVE", 1], ["FIRE", 2], ["SCOPE", 2], ["JUMP", 2], ["CROUCH", 2]], 3: [["MOVE", 1], ["FIRE", 3], ["SCOPE", 2], ["JUMP", 2], ["CROUCH", 3]], 4: [["MOVE", 1], ["FIRE", 3], ["SCOPE", 4], ["JUMP", 2], ["CROUCH", 4]] }[f] || [];
  return svgWrap(400, 200, `<rect x="4" y="4" width="392" height="192" rx="26" fill="#0d0603" stroke="#5a2a10" stroke-width="3"/><rect x="18" y="16" width="364" height="168" rx="14" fill="#140804"/>
${btn(80, 130, 34, "MOVE", L[0]?.[1])}${btn(320, 120, 30, "FIRE", L[1]?.[1])}${btn(345, 60, 20, "SCOPE", L[2]?.[1])}${btn(262, 150, 20, "JUMP", L[3]?.[1])}${btn(262, 92, 18, "CROUCH", L[4]?.[1])}
<text x="200" y="36" fill="#ffb300" font-size="12" text-anchor="middle" font-family="Orb">${f}-FINGER LAYOUT</text>
<text x="200" y="190" fill="#8d6a55" font-size="9" text-anchor="middle" font-family="Raj">Numbers = which finger (1 left thumb, 2 right thumb, 3 left index, 4 right index)</text>`);
}
function dragVisual() {
  return svgWrap(400, 220, `<rect width="400" height="220" rx="14" fill="#0d0603"/>
<g transform="translate(200 30)" fill="#3a1d10" stroke="#ff8a00" stroke-width="2"><circle cx="0" cy="22" r="20"/><rect x="-28" y="46" width="56" height="80" rx="14"/><rect x="-24" y="128" width="20" height="46" rx="8"/><rect x="4" y="128" width="20" height="46" rx="8"/></g>
<text x="250" y="56" fill="#ffd23f" font-size="12" font-family="Orb">HEAD</text><text x="250" y="120" fill="#a88" font-size="12" font-family="Orb">BODY</text>
<g filter="url(#gl)"><g><animateTransform attributeName="transform" type="translate" values="200 120;200 120;200 52;200 52" keyTimes="0;.35;.6;1" dur="2.2s" repeatCount="indefinite"/>
<circle r="16" fill="none" stroke="#ff2d2d" stroke-width="3"/><path d="M-26 0h14M12 0h14M0 -26v14M0 12v14" stroke="#ff2d2d" stroke-width="3"/><circle r="3" fill="#fff"/></g></g>
<g><animateTransform attributeName="transform" type="translate" values="330 180;330 180;330 140;330 140" keyTimes="0;.35;.6;1" dur="2.2s" repeatCount="indefinite"/><text font-size="30">👆</text></g>
<text x="20" y="206" fill="#e8d2c0" font-size="13" font-family="Raj" font-weight="700">Body-la aim → fire press → mela chinna swipe = HEADSHOT</text>`);
}

// ---------------- pages ----------------
function renderSensi() {
  const v = computeSensi(), c = S.cfg, d = S.device;
  const gameName = S.game === "max" ? "FF MAX" : "Free Fire";
  const textAll = `🔥 FF Sensitive (${c.update_name})\n📱 ${d.model}\n` + KEYS.map(([k, n]) => `${n}: ${v[k]}`).join("\n") + `\nFire button size: ${v.fire_button}%\n— by M.A.M Farhan`;
  $("#p-sensi").innerHTML = `
<div class="panel"><h3>🎯 Unga perfect sensi</h3>
<div><span class="chip">${esc(c.tiers[S.tier].label)}</span><span class="chip">${esc((c.styles[S.style] || {}).label || S.style)}</span><span class="chip">${S.fingers} fingers</span><span class="chip">${gameName}</span></div>
${KEYS.map(([k, n]) => `<div class="sbar"><div class="row"><span class="nm">${n}</span><span class="val" data-to="${v[k]}">0</span></div><div class="track"><div class="fill" data-w="${v[k] / SCALE * 100}"></div></div></div>`).join("")}
<div class="srow"><span>🔥 Fire button size</span><b>${v.fire_button}%</b></div>
<div class="btnrow"><button class="btn fire sm" id="cpAll">📋 COPY ALL</button><button class="btn ghost" id="shareS">📤 Share</button></div>
<div class="btnrow"><button class="btn ghost" id="reSetup">✏️ Style maathu</button><button class="btn ghost" id="openGame">🎮 ${gameName} open</button></div></div>
<div class="panel"><h3>🖼️ Game-la ippadi set pannunga</h3>${sensiVisual(v)}${stepVisual()}
<ol class="steps"><li>${gameName} open pannunga</li><li>Mela right corner <b>⚙️ Settings</b> tap pannunga</li><li><b>Sensitivity</b> tab-ku ponga</li><li>Sensitivity pakkathula irukkura <b>HIGH / MEDIUM</b> dropdown preset-a nambaadheenga. Keezha ovvoru slider-ayum (0–200) mela irukka same number-ku <b>+ / −</b> vechu set pannunga</li><li>Training ground-la 10 nimisham test pannunga. Thalaiya thaandi ponaa 10 kammi, varalaiyaa 10 koottunga (illa keezha Sensi test pannunga)</li></ol></div>
<div class="panel"><h3>🧪 Sensi test — unga finger-ku match pannunga</h3>
<p>Red dot (thalai) varum. Box-la enga venaalum thottu <b>oru swipe</b>-la crosshair-a adhu mela kondu ponga, appuram viral edunga. 6 round. Unga swipe vechu mela irukkura ellaa numbers-um auto-aa adjust aagum.</p>
<div class="cal" id="calBox"><canvas id="calCv"></canvas><div class="calmsg" id="calMsg">START TEST tap pannunga</div></div>
<div class="btnrow"><button class="btn fire sm" id="calGo">▶ START TEST</button>${S.calib !== 1 ? `<button class="btn ghost" id="calReset">↺ Reset (${S.calib > 1 ? "+" : ""}${Math.round((S.calib - 1) * 100)}%)</button>` : ""}</div></div>
${locked() ? `<div class="panel" style="text-align:center"><h3 style="justify-content:center">👑 Rush / Sniper sensi venumaa?</h3><p>Premium-la ellaa styles, HUD codes, full settings, no ads.</p><button class="btn fire sm" data-pay>UNLOCK PREMIUM</button></div>` : ""}
<p class="mini" style="text-align:center">Sensi data: ${esc(c.update_name)} · updated ${esc(c.updated_at || "")}</p>`;
  requestAnimationFrame(() => {
    $$("#p-sensi .fill").forEach((f, i) => setTimeout(() => { f.style.width = f.dataset.w + "%"; SFX.blip(); }, 120 + i * 140));
    $$("#p-sensi .val").forEach((el, i) => { const to = +el.dataset.to; let n = 0; setTimeout(() => { const h = setInterval(() => { n = Math.min(to, n + Math.ceil(to / 18)); el.textContent = n; if (n >= to) clearInterval(h); }, 40); }, 120 + i * 140); });
  });
  bindPay($("#p-sensi"));
  $("#cpAll").onclick = () => copy(textAll, "Sensi copied ✅");
  $("#shareS").onclick = () => { SFX.tap(); if (NATIVE) FFS.share(textAll); else copy(textAll); };
  $("#reSetup").onclick = () => { SFX.tap(); setupScreen(); };
  bindCalib(v);
  $("#openGame").onclick = () => { SFX.tap(); if (!(NATIVE && FFS.openGame(S.game === "max"))) toast(gameName + " install pannala"); };
}
// ---------------- sensi test (calibration) ----------------
// Simulates the in-game camera: the crosshair moves by finger travel x (General / 200).
// Overshooting the target means the sensi is too fast for this player's swipe, undershooting means too slow.
function bindCalib(v) {
  const box = $("#calBox"), cv = $("#calCv"), msg = $("#calMsg"), go = $("#calGo");
  if (!box) return;
  const rs = $("#calReset");
  if (rs) rs.onclick = () => { SFX.tap(); S.calib = 1; store.set("calib", 1); renderSensi(); toast("Sensi reset ✅"); };
  const ctx = cv.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
  let W = 0, H = 0, run = null;
  const size = () => { W = box.clientWidth; H = box.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  const gain = () => 1.6 * v.general / SCALE;
  function draw(st) {
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(255,138,0,.12)"; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    if (!st) return;
    const t = st.t; // target head
    ctx.fillStyle = "rgba(255,45,45,.18)"; ctx.beginPath(); ctx.arc(t.x, t.y, 22, 0, 7); ctx.fill();
    ctx.fillStyle = "#ff2d2d"; ctx.beginPath(); ctx.arc(t.x, t.y, 9, 0, 7); ctx.fill();
    const c = st.c; ctx.strokeStyle = st.hit ? "#3dff8a" : "#ffd23f"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(c.x, c.y, 13, 0, 7); ctx.moveTo(c.x - 22, c.y); ctx.lineTo(c.x - 8, c.y); ctx.moveTo(c.x + 8, c.y); ctx.lineTo(c.x + 22, c.y);
    ctx.moveTo(c.x, c.y - 22); ctx.lineTo(c.x, c.y - 8); ctx.moveTo(c.x, c.y + 8); ctx.lineTo(c.x, c.y + 22); ctx.stroke();
  }
  function nextRound() {
    const st = run; st.c = { x: W / 2, y: H / 2 }; st.hit = false; st.moved = false;
    const a = Math.random() * Math.PI * 2, d = Math.min(W, H) * (0.28 + Math.random() * 0.14);
    st.t = { x: W / 2 + Math.cos(a) * d, y: H / 2 + Math.sin(a) * d * 0.8 };
    st.d = Math.hypot(st.t.x - W / 2, st.t.y - H / 2);
    msg.textContent = `Round ${st.ratios.length + 1}/6 — oru swipe-la red dot mela!`;
    draw(st);
  }
  function finish() {
    const r = run.ratios.slice().sort((a, b) => a - b), med = (r[2] + r[3]) / 2;
    run = null; go.disabled = false;
    const f = Math.max(0.85, Math.min(1.15, 1 / med));
    const before = S.calib || 1, after = Math.max(0.8, Math.min(1.2, +(before * f).toFixed(3)));
    const pct = Math.round((f - 1) * 100);
    if (Math.abs(pct) <= 4) { msg.textContent = "🎯 PERFECT! Unga sensi already match aagudhu."; SFX.power(); vib(60); return; }
    S.calib = after; store.set("calib", after);
    SFX.power(); vib(60);
    toast(pct < 0 ? `Over-swipe → sensi ${-pct}% kammi panniyaachu ✅` : `Under-swipe → sensi ${pct}% koottiyaachu ✅`);
    renderSensi();
  }
  let last = null;
  cv.onpointerdown = e => { if (!run || run.busy) return; cv.setPointerCapture(e.pointerId); last = { x: e.clientX, y: e.clientY }; run.moved = false; };
  cv.onpointermove = e => {
    if (!run || !last || run.busy) return;
    const g = gain(); run.c.x += (e.clientX - last.x) * g; run.c.y += (e.clientY - last.y) * g; last = { x: e.clientX, y: e.clientY };
    run.moved = true; run.hit = Math.hypot(run.c.x - run.t.x, run.c.y - run.t.y) < 18; draw(run);
  };
  cv.onpointerup = cv.onpointercancel = () => {
    if (!run || !last || run.busy) return; last = null;
    if (!run.moved) return;
    const ux = (run.t.x - W / 2) / run.d, uy = (run.t.y - H / 2) / run.d;
    const proj = (run.c.x - W / 2) * ux + (run.c.y - H / 2) * uy, ratio = Math.max(0.3, Math.min(2.5, proj / run.d));
    run.ratios.push(ratio);
    const off = Math.round((ratio - 1) * 100);
    msg.textContent = Math.abs(off) <= 8 ? "✅ Super!" : off > 0 ? `⬆ ${off}% thaandi poachu` : `⬇ ${-off}% kammi`;
    run.hit ? SFX.blip() : SFX.tap(); vib(25);
    run.busy = true;
    setTimeout(() => { if (!run) return; run.busy = false; if (run.ratios.length >= 6) finish(); else nextRound(); }, 650);
  };
  go.onclick = () => { ac(); SFX.tap(); size(); run = { ratios: [] }; go.disabled = true; nextRound(); };
  size(); draw(null);
}
const LOCK_HTML = what => `<div class="panel lockp"><div class="lk3d">🔒</div><h3 style="justify-content:center">${what} — Premium</h3>
<p style="text-align:center">Unlock pannaa ellaa premium features-um kidaikkum:</p>
<p class="perks">✅ Rush &amp; Sniper sensi<br>✅ Full game settings guide<br>✅ Pro HUD codes library<br>✅ Training + warm-up timer<br>✅ No ads</p>
<button class="btn fire big" style="margin:8px auto 0;display:block" data-pay>👑 UNLOCK — LKR ${pricing().lkr} / $${pricing().usd}</button>
<p class="mini" style="text-align:center">${pricing().days} naal premium · Bank transfer or PayPal / Card</p></div>`;
function bindPay(root) { $$("[data-pay]", root).forEach(b => b.onclick = () => { SFX.tap(); openPay(); }); }
function renderSettings() {
  if (locked()) { $("#p-settings").innerHTML = LOCK_HTML("Settings guide"); bindPay($("#p-settings")); return; }
  const gs = S.cfg.game_settings[S.tier], v = computeSensi();
  const rows = [["Graphics", gs.graphics], ["FPS", gs.fps], ["Shadow", gs.shadow], ["High Res", gs.high_res], ["Aim Precision", gs.aim_precision], ["Auto Pickup", gs.auto_pickup], ["Quick Weapon Switch", gs.quick_switch], ["Vibration", gs.vibration], ["Fire button size", v.fire_button + "%"]];
  $("#p-settings").innerHTML = `
<div class="panel"><h3>⚙️ Best settings — ${esc(S.cfg.tiers[S.tier].label)}</h3>
${rows.map(([n, val]) => `<div class="srow"><span>${n}</span><b>${esc(val)}</b></div>`).join("")}
<div class="btnrow"><button class="btn fire sm" id="cpSet">📋 COPY SETTINGS</button></div></div>
<div class="panel"><h3>🖼️ Visual guide</h3>${settingsVisual(gs)}
<ol class="steps"><li>⚙️ Settings → <b>Basic</b> tab-la Graphics, FPS, Shadow set pannunga</li><li><b>Controls</b> tab-la Aim Precision = ${esc(gs.aim_precision)}, Quick Weapon Switch = ${esc(gs.quick_switch)}</li><li>Custom HUD-la Fire button size ${v.fire_button}%-ku maathunga</li><li>Phone heat aana, Graphics-a oru level kammi pannunga</li></ol></div>
<div class="panel"><h3>🔋 Lag illaama vilayaada</h3><p>• Battery saver OFF, background apps close<br>• WiFi irundha WiFi use pannunga<br>• Charge-la vachi vilayaadaadheenga (heat → FPS drop)<br>• Phone storage 2GB+ free vachirunga</p></div>`;
  $("#cpSet").onclick = () => copy(`⚙️ FF Settings (${S.device.model})\n` + rows.map(([n, v2]) => `${n}: ${v2}`).join("\n") + "\n— FF Sensitive by M.A.M Farhan", "Settings copied ✅");
}
// HUD codes: official ones from the config (admin) + community ones from the API (users submit, admin approves).
S.huds = store.get("huds", []);
S.hudForm = false;
async function loadHuds() {
  try { const d = await fn({ action: "hud_list" }); S.huds = d.huds || []; store.set("huds", S.huds); if ($(".tab.active")?.dataset.p === "hud") renderHud(); } catch {}
}
function allHuds() {
  const off = (S.cfg.hud || []).map((h, i) => ({ ...h, key: "o" + (h.id || i), official: true, copies: null }));
  const com = (S.huds || []).map(h => ({ ...h, key: "c" + h.id }));
  const top = com.filter(h => h.copies >= 5).slice(0, 3).map(h => h.key);
  return off.concat(com).map(h => ({ ...h, trending: top.includes(h.key) }));
}
function renderHud() {
  if (locked()) { $("#p-hud").innerHTML = LOCK_HTML("HUD codes"); bindPay($("#p-hud")); return; }
  const all = allHuds();
  const list = all.filter(h => S.hudFilter === "all" || String(h.fingers) === S.hudFilter || h.style === S.hudFilter);
  const f = S.hudForm;
  $("#p-hud").innerHTML = `
<div class="panel"><h3>🕹️ Real HUD codes</h3><p>Ellaa codes-um real players Free Fire-la irundhu share pannadhu. Adhigam copy aanadhu mela varum.</p>
<ol class="steps"><li>Pidicha HUD-la <b>📋 COPY CODE</b> amukkunga</li><li>Free Fire → ⚙️ Settings → <b>Controls</b> → <b>Custom HUD</b> open pannunga</li><li>HUD code / import option-la paste panni <b>Apply / Save</b> pannunga</li></ol></div>
<div class="panel"><h3>📤 Unga HUD share pannunga</h3>
${f ? `<label class="mini">HUD peyar</label><input class="inp" id="hfName" maxlength="50" placeholder="Eg: 4 finger rush pro">
<div class="grid2"><div><label class="mini">Fingers</label><select class="inp" id="hfF">${[2, 3, 4, 5, 6].map(n => `<option ${n == S.fingers ? "selected" : ""}>${n}</option>`).join("")}</select></div>
<div><label class="mini">Style</label><select class="inp" id="hfS"><option value="rush">Rush</option><option value="balanced" selected>Balanced</option><option value="sniper">Sniper</option><option value="pro">Pro</option></select></div></div>
<label class="mini">HUD code (Free Fire Custom HUD-la irundhu copy pannunga)</label><textarea class="inp" id="hfCode" rows="3"></textarea>
<label class="mini">HUD screenshot (kandippa podunga — approve aaga easy)</label><input class="inp" id="hfImg" type="file" accept="image/*"><img id="hfPrev" class="hidden" style="width:100%;border-radius:10px;margin-top:6px" alt="">
<div class="btnrow"><button class="btn fire sm" id="hfSend">📤 SUBMIT</button><button class="btn ghost" id="hfCancel">Cancel</button></div>
<p class="mini">Admin check panni approve pannadhum ellaarukkum theriyum.</p>`
  : `<p>Unga custom HUD-a ellaarum use pannattum! Code + screenshot anuppunga.</p><button class="btn fire sm" id="hfOpen">📤 SHARE MY HUD</button>`}</div>
<div class="filters">${[["all", "All"], ["2", "2 Finger"], ["3", "3 Finger"], ["4", "4 Finger"], ["5", "5 Finger"], ["rush", "Rush"], ["sniper", "Sniper"], ["pro", "Pro"]].map(([k, n]) => `<button data-f="${k}" class="${S.hudFilter === k ? "on" : ""}">${n}</button>`).join("")}</div>
${list.length ? list.map((h, i) => `<div class="hudcard"><div class="in"><h3 style="font-family:Orb;font-size:14px;margin:0 0 8px;color:#ffb300">${esc(h.name)}</h3>
<div>${h.official ? `<span class="chip">✅ Official</span>` : ""}${h.trending ? `<span class="chip" style="background:#ff4d00;color:#fff">🔥 Trending</span>` : ""}</div>
${h.img ? `<img src="${esc(h.img)}" alt="HUD screenshot" loading="lazy" data-zoom="${esc(h.img)}">` : hudVisual(h.fingers)}
<div><span class="chip">${esc(h.fingers)} finger</span><span class="chip">${esc(h.style)}</span>${h.copies != null ? `<span class="chip">📋 ${h.copies} copies</span>` : ""}</div>
<div class="code">${esc(h.code)}</div>
<div class="btnrow"><button class="btn fire sm" data-copy="${i}">📋 COPY CODE</button></div></div></div>`).join("")
    : `<div class="panel empty">Indha category-la innum HUD codes varala. Neenga muthal-aa unga HUD-a share pannunga 🔥<br>Adhuvarai keezha irukka layout guide try pannunga 👇</div>`}
<div class="panel"><h3>📐 ${S.fingers}-finger layout guide</h3>${hudVisual(+S.fingers || 4)}<p>Fire button size: <b>${computeSensi().fire_button}%</b>. Scope button-a fire button-ku konjam mela vachaa quick scope easy.</p></div>`;
  $$("#p-hud .filters button").forEach(b => b.onclick = () => { S.hudFilter = b.dataset.f; SFX.tap(); renderHud(); });
  $$("#p-hud [data-copy]").forEach(b => b.onclick = () => {
    const h = list[+b.dataset.copy]; copy(h.code, "HUD code copied ✅ Free Fire-la paste pannunga");
    const card = b.closest(".in"); card.style.transform = "rotateY(360deg)"; setTimeout(() => card.style.transform = "", 600);
    if (!h.official && h.id) { const done = store.get("hud_copied", {}); if (!done[h.id]) { done[h.id] = 1; store.set("hud_copied", done); fn({ action: "hud_copy", id: h.id }).catch(() => {}); } }
  });
  $$("#p-hud [data-zoom]").forEach(im => im.onclick = () => { if (NATIVE) { try { FFS.openUrl(im.dataset.zoom); } catch {} } else open(im.dataset.zoom, "_blank"); });
  const op = $("#hfOpen"); if (op) op.onclick = () => { SFX.tap(); S.hudForm = true; renderHud(); };
  const cn = $("#hfCancel"); if (cn) cn.onclick = () => { SFX.tap(); S.hudForm = false; renderHud(); };
  let shot = "";
  const fi = $("#hfImg"); if (fi) fi.onchange = async () => { const file = fi.files[0]; if (!file) return; try { shot = await shrinkImg(file); $("#hfPrev").src = shot; $("#hfPrev").classList.remove("hidden"); SFX.blip(); } catch { toast("Photo open aagala"); } };
  const sd = $("#hfSend"); if (sd) sd.onclick = async () => {
    const name = $("#hfName").value.trim(), code = $("#hfCode").value.trim();
    if (name.length < 2) return toast("HUD-ku oru peyar kudunga");
    if (code.length < 4) return toast("HUD code paste pannunga");
    sd.disabled = true; sd.textContent = "⏳ Sending...";
    try {
      await fn({ action: "hud_submit", uid: S.uid, name, code, fingers: +$("#hfF").value, style: $("#hfS").value, img: shot });
      S.hudForm = false; SFX.power(); vib(60); toast("✅ Anuppiyaachu! Admin approve pannadhum varum 🔥"); renderHud();
    } catch (e) { sd.disabled = false; sd.textContent = "📤 SUBMIT"; toast(e.message); }
  };
}
function renderTrain() {
  if (locked()) { $("#p-train").innerHTML = LOCK_HTML("Training"); bindPay($("#p-train")); return; }
  $("#p-train").innerHTML = `
<div class="panel"><h3>🎯 Headshot eppadi? (watch)</h3>${dragVisual()}</div>
${(S.cfg.tips || []).map(t => `<div class="panel"><h3>🔥 ${esc(t.title)}</h3><p>${esc(t.text)}</p></div>`).join("")}
<div class="panel"><h3>⏱️ Daily routine timer</h3><p id="tmrTxt">10 nimisham warm-up — start pannunga</p><div class="btnrow"><button class="btn fire sm" id="tmrBtn">▶ START 10:00</button></div></div>`;
  let h = null;
  $("#tmrBtn").onclick = () => {
    SFX.tap();
    if (h) { clearInterval(h); h = null; $("#tmrBtn").textContent = "▶ START 10:00"; return; }
    const plan = [[180, "Dummy headshot"], [180, "Moving target"], [120, "Scope practice"], [120, "Jump + shoot"]];
    let i = 0, left = plan[0][0];
    const tick = () => {
      $("#tmrTxt").innerHTML = `<b style="color:#ffb300;font-family:Orb">${plan[i][1]}</b> — ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      if (--left < 0) { i++; SFX.lock(); vib(200); if (i >= plan.length) { clearInterval(h); h = null; $("#tmrTxt").textContent = "Warm-up mudinjichu 🔥 Ippo match ready!"; $("#tmrBtn").textContent = "▶ START 10:00"; return; } left = plan[i][0]; }
    };
    tick(); h = setInterval(tick, 1000); $("#tmrBtn").textContent = "■ STOP";
  };
}
function renderAbout() {
  const d = S.device;
  $("#p-about").innerHTML = `
<div class="panel"><div class="dev"><img src="img/logo.jpg" alt=""><div><b>FF Sensitive</b><span class="mini">Developer: <b style="display:inline;font-size:14px">M.A.M Farhan</b></span><br><span class="mini">by The ZH Creative · ${NATIVE ? "v" + esc(FFS.version()) : "web"}</span></div></div></div>
<div class="panel"><h3>👑 Premium</h3>
${pricing().enabled || S.premium ? `<div class="srow"><span>Status</span><b>${S.premium ? "ACTIVE" : "FREE"}</b></div>${S.premium ? `<div class="srow"><span>Valid till</span><b>${new Date(S.premiumUntil).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</b></div>` : ""}<div class="btnrow"><button class="btn fire sm" data-pay>${S.premium ? "🔁 RENEW" : "👑 UNLOCK PREMIUM"}</button></div>` : `<p>Ippo ellaa features-um FREE 🎉</p>`}
<div class="srow"><span>User ID</span><b style="font-family:Mono;font-size:11px" id="uidB">${S.uid.slice(0, 8)}…</b></div>
<div class="btnrow"><button class="btn ghost" id="cpUid">📋 User ID copy</button></div></div>
<div class="panel"><h3>📱 Unga phone</h3>
${[["Model", (d.brand ? d.brand + " " : "") + d.model], ["Chipset", d.soc || "-"], ["RAM", d.ramGB + " GB"], ["Screen", d.width + "x" + d.height + " · " + d.maxHz + "Hz"], ["Class", S.cfg.tiers[S.tier].label]].map(([a, b]) => `<div class="srow"><span>${a}</span><b>${esc(b)}</b></div>`).join("")}
<div class="btnrow"><button class="btn ghost" id="rescan">🔄 Re-scan</button><button class="btn ghost" id="refresh">☁️ Update check</button></div></div>
<div class="panel"><h3>⚙️ App settings</h3>
<div class="toggle"><span>🔊 Sound effects</span><button class="sw ${S.sound ? "on" : ""}" id="swSound" aria-label="Sound"></button></div>
<div class="toggle"><span>⚡ Lite mode (budget phones)</span><button class="sw ${S.lite ? "on" : ""}" id="swLite" aria-label="Lite mode"></button></div></div>
<div class="panel"><p style="font-size:13px">FF Sensitive is an independent fan tool. Not affiliated with, endorsed or sponsored by Garena or Free Fire. Sensitivity values are recommendations — app game files-ayo account-ayo thodaadhu.</p></div>`;
  bindPay($("#p-about"));
  $("#cpUid").onclick = () => copy(S.uid, "User ID copied ✅");
  $("#rescan").onclick = () => runScan();
  $("#refresh").onclick = async () => { SFX.sweep(); toast("Checking..."); const v = S.cfg.version; await loadConfig(); renderAll(); toast(S.cfg.version !== v ? "Puthu update vandhuduchu 🔥" : "Already latest ✅"); };
  $("#swSound").onclick = e => { S.sound = !S.sound; store.set("sound", S.sound); e.target.classList.toggle("on", S.sound); $("#soundBtn").textContent = S.sound ? "🔊" : "🔇"; SFX.tap(); };
  $("#swLite").onclick = e => { S.lite = !S.lite; store.set("lite", S.lite); e.target.classList.toggle("on", S.lite); toast("App restart aana apply aagum"); };
}
function renderAll() {
  const c = S.cfg;
  $("#topDev").textContent = `${S.premium ? "👑 PREMIUM · " : ""}${S.device.model} · ${c.update_name}`;
  const n = $("#notice"); if (c.notice) { n.textContent = "📢 " + c.notice; n.classList.remove("hidden"); } else n.classList.add("hidden");
  renderSensi(); renderSettings(); renderHud(); renderTrain(); renderAbout();
}
function openTab(p) {
  $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.p === p));
  $$(".page").forEach(pg => pg.classList.toggle("active", pg.id === "p-" + p));
  if (p === "sensi") renderSensi();
}

// ---------------- payment sheet ----------------
let payMode = "bank", agreedTerms = false;
const TERMS = "https://zh-terms.zhsurprise.workers.dev/";
// Terms tick before paying; the accept time is kept on zh-terms as proof of the order
function agreed(method) {
  if (!agreedTerms) { const l = $("#agreeL"); if (l) { l.classList.add("need"); l.scrollIntoView({ block: "center" }); } toast("Mudhalla refund box-ah tick pannunga"); return false; }
  try { fetch(TERMS + "accept", { method: "POST", keepalive: true, body: JSON.stringify({ product: "ff", ref: S.uid, method }) }).catch(() => {}); } catch {}
  return true;
}
function openPay() {
  const p = pricing(), b = S.cfg.bank || {}, sh = $("#paySheet");
  const pending = S.lastOrder && S.lastOrder.status === "pending";
  sh.innerHTML = `<div class="sheet"><button class="x" id="payX" aria-label="Close">✕</button>
<div class="crown">👑</div><h2>FF Sensitive PREMIUM</h2><p class="mini">${p.days} naal · ellaa features · no ads</p>
<div class="ptabs"><button data-m="bank" class="${payMode === "bank" ? "on" : ""}">🇱🇰 Bank<br><b>LKR ${p.lkr}</b></button><button data-m="pp" class="${payMode === "pp" ? "on" : ""}">🌍 PayPal / Card<br><b>$${p.usd}</b></button></div>
<label class="agree" id="agreeL"><input type="checkbox" id="agree"><span>Idhu digital product. Premium unlock aana aprom refund illa. <a href="#" id="termsA">Terms</a></span></label>
<div id="payBody"></div></div>`;
  const body = $("#payBody");
  $("#agree").checked = agreedTerms;
  $("#agree").onchange = () => { agreedTerms = $("#agree").checked; $("#agreeL").classList.remove("need"); };
  $("#termsA").onclick = e => { e.preventDefault(); const u = TERMS + "ff"; if (NATIVE) FFS.openUrl(u); else window.open(u, "_blank"); };
  if (payMode === "bank") {
    body.innerHTML = pending ? `<div class="panel"><h3>⏳ Slip check aagudhu</h3><p>Unga slip kidaichiduchu. Admin check panni unlock pannuvaanga (perumbaalum sila mani nerathula). App-a thirumba open pannaa thaanaave unlock aagum.</p><button class="btn ghost" id="payNew">Innoru slip anuppa</button></div>` : `
<div class="panel"><h3>1️⃣ Indha account-ku LKR ${p.lkr} anuppunga</h3>
<div class="srow"><span>Bank</span><b>${esc(b.name || "")}</b></div><div class="srow"><span>Name</span><b>${esc(b.holder || "")}</b></div>
<div class="srow"><span>Account</span><b id="accNo">${esc(b.account || "")}</b></div>
<div class="btnrow"><button class="btn ghost" id="cpAcc">📋 Account no copy</button></div></div>
<div class="panel"><h3>2️⃣ Slip photo upload pannunga</h3>
<input id="payName" class="inp" placeholder="Unga name (optional)" maxlength="60">
<label class="upl"><input type="file" id="slipIn" accept="image/*" hidden><span id="slipLbl">📷 Slip photo select pannunga</span></label>
<img id="slipPrev" class="hidden" alt="slip preview">
<button class="btn fire big" id="slipSend" style="margin-top:10px">📤 SEND SLIP</button></div>`;
    const nb = $("#payNew"); if (nb) nb.onclick = () => { S.lastOrder = null; openPay(); };
    const ca = $("#cpAcc"); if (ca) ca.onclick = () => copy(b.account || "", "Account no copied ✅");
    let slip = null;
    const si = $("#slipIn"); if (si) si.onchange = async () => {
      const f = si.files[0]; if (!f) return;
      slip = await shrinkImg(f); $("#slipPrev").src = slip; $("#slipPrev").classList.remove("hidden"); $("#slipLbl").textContent = "✅ Slip ready — maatha tap pannunga"; SFX.blip();
    };
    const ss = $("#slipSend"); if (ss) ss.onclick = async () => {
      if (!slip) return toast("Mudhalla slip photo select pannunga");
      if (!agreed("bank")) return;
      ss.disabled = true; ss.textContent = "Sending…";
      try { await fn({ action: "bank_order", uid: S.uid, name: $("#payName").value, slip }); SFX.lock(); vib(40); toast("Slip anuppiyaachu ✅"); S.lastOrder = { status: "pending" }; openPay(); }
      catch (e) { toast(e.message); ss.disabled = false; ss.textContent = "📤 SEND SLIP"; }
    };
  } else {
    body.innerHTML = `<div class="panel"><h3>💳 PayPal or Debit / Credit card</h3>
<p>PayPal page open aagum. PayPal account illanaa <b>"Pay with Debit or Credit Card"</b> select pannunga. Pay pannadhum premium thaanaave unlock aagum.</p>
<button class="btn big" id="ppGo" style="background:#ffc439;color:#111;margin-top:8px">Pay $${p.usd} with PayPal / Card</button>
<p class="mini" style="text-align:center">Pay panni app-ku thirumba vaanga — thaanaave check aagum.</p></div>`;
    $("#ppGo").onclick = async () => {
      if (!agreed("paypal")) return;
      const g = $("#ppGo"); g.disabled = true; g.textContent = "Opening PayPal…"; SFX.tap();
      try { const d = await fn({ action: "pp_create", uid: S.uid }); if (NATIVE) FFS.openUrl(d.approve_url); else window.open(d.approve_url, "_blank"); g.textContent = "Pay panniteenga-naa app thaanaave unlock aagum ✅"; }
      catch (e) { toast("PayPal start aagala. Bank transfer try pannunga."); g.disabled = false; g.textContent = "Pay $" + p.usd + " with PayPal / Card"; }
    };
  }
  $$(".ptabs button", sh).forEach(t => t.onclick = () => { payMode = t.dataset.m; SFX.tap(); openPay(); });
  $("#payX").onclick = closePay;
  sh.classList.remove("hidden"); requestAnimationFrame(() => sh.classList.add("on"));
}
function closePay() { const sh = $("#paySheet"); if (!sh) return; sh.classList.remove("on"); setTimeout(() => sh.classList.add("hidden"), 250); }
function shrinkImg(f) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => { const s = Math.min(1, 1400 / Math.max(i.width, i.height)); const c = document.createElement("canvas"); c.width = i.width * s; c.height = i.height * s; c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); res(c.toDataURL("image/jpeg", .78)); }; i.onerror = rej; i.src = URL.createObjectURL(f); });
}

// ---------------- old app (signed with the retired key): ask to delete it ----------------
function checkOldApp() {
  if (!NATIVE || typeof FFS.oldAppInstalled !== "function") return;
  try { if (!FFS.oldAppInstalled()) return; } catch { return; }
  const sh = $("#updSheet"); if (!sh || upd.open) return;
  sh.innerHTML = `<div class="sheet upd"><div class="crown">🔒</div><h2>Pazhaya app-ah delete pannunga</h2>
<div class="panel"><p>Pudhu FF Sensitive install aagiduchu ✅ Unga phone safety-ku pazhaya app inimel vendaam.</p></div>
<div class="btnrow" style="justify-content:center"><button class="btn fire" id="oldDel">DELETE OLD APP</button><button class="btn ghost" id="oldLater">Later</button></div></div>`;
  sh.classList.remove("hidden"); requestAnimationFrame(() => sh.classList.add("on")); upd.open = true;
  $("#oldDel").onclick = () => { SFX.tap(); try { FFS.removeOldApp(); } catch {} closeUpd(); };
  $("#oldLater").onclick = () => { SFX.tap(); closeUpd(); };
}

// ---------------- app update (checks GitHub releases on open) ----------------
const REL_API = "https://api.github.com/repos/FarhanZaiyu/FF-Sensitive/releases/latest";
const upd = { open: false, force: false, busy: false };
async function checkUpdate() {
  if (!NATIVE || typeof FFS.versionCode !== "function") return;
  let cur = 0; try { cur = +FFS.versionCode(); } catch { return; }
  let rel;
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(REL_API, { cache: "no-store", signal: ctl.signal, headers: { accept: "application/vnd.github+json" } });
    if (!r.ok) return; rel = await r.json();
  } catch { return; }
  const latest = +((String(rel.tag_name || "").match(/(\d+)$/) || [])[1] || 0);
  const asset = (rel.assets || []).find(a => /^FF-Sensitive-v[\d.]+\.apk$/i.test(a.name || ""));
  if (!latest || !asset || latest <= cur) return;
  const u = Object.assign({ force: false, min_build: 0, notes: "" }, S.cfg.update || {});
  upd.force = !!u.force || cur < (+u.min_build || 0);
  const mb = asset.size ? (asset.size / 1048576).toFixed(1) + " MB" : "";
  const sh = $("#updSheet");
  sh.innerHTML = `<div class="sheet upd"><div class="crown">🚀</div><h2>Puthu update vandhirukku!</h2>
<p class="mini">v1.0.${cur} → <b style="color:var(--fire2)">v1.0.${latest}</b>${mb ? " · " + mb : ""}</p>
<div class="panel"><p>${esc(u.notes || "Puthu sensi, fixes & features. Best result-ku ippave update pannunga 🔥")}</p>${upd.force ? `<p class="mini" style="color:#ff6a4d">⚠️ Indha update kandippa venum. Update pannaama app use panna mudiyaadhu.</p>` : ""}</div>
<div class="updbar hidden" id="updBar"><div id="updFill"></div></div><p class="mini" id="updMsg" style="text-align:center"></p>
<div class="btnrow" style="justify-content:center"><button class="btn fire" id="updGo">⬇ UPDATE NOW</button>${upd.force ? "" : `<button class="btn ghost" id="updLater">Later</button>`}</div></div>`;
  sh.classList.remove("hidden"); requestAnimationFrame(() => sh.classList.add("on")); upd.open = true;
  SFX.power(); vib(50);
  $("#updGo").onclick = () => {
    if (upd.busy) { try { FFS.retryInstall(); } catch {} return; }
    SFX.tap(); upd.busy = true; $("#updGo").textContent = "⏳ Downloading...";
    $("#updBar").classList.remove("hidden"); $("#updMsg").textContent = "Download aagudhu... app-a close pannaadheenga";
    try { FFS.installUpdate(asset.browser_download_url); } catch { window.ffsUpd("error", 0, "bridge"); }
  };
  const later = $("#updLater"); if (later) later.onclick = () => { SFX.tap(); closeUpd(); };
}
function closeUpd() { const sh = $("#updSheet"); upd.open = false; sh.classList.remove("on"); setTimeout(() => sh.classList.add("hidden"), 250); }
window.ffsUpd = (state, p, msg) => {
  const go = $("#updGo"), m = $("#updMsg"), f = $("#updFill");
  if (!go) return;
  if (state === "progress") { if (p >= 0) { f.style.width = p + "%"; go.textContent = `⏳ ${p}%`; } }
  else if (state === "need_perm") { m.innerHTML = "Settings-la <b>\"Allow from this source\"</b> ON pannitu back vaanga 👇"; go.textContent = "🔓 Permission kudunga"; }
  else if (state === "perm_denied") { m.textContent = "Permission kudukkala. Install panna adhu venum — thirumba try pannunga."; go.textContent = "🔁 INSTALL"; }
  else if (state === "installing") { f.style.width = "100%"; m.textContent = "Android install screen-la \"Update\" / \"Install\" amukkunga ✅"; go.textContent = "🔁 INSTALL AGAIN"; SFX.power(); }
  else if (state === "error") { upd.busy = false; m.textContent = "Download fail aachu (" + (msg || "network") + "). Internet check panni thirumba try pannunga."; go.textContent = "🔁 RETRY"; }
};

// ---------------- boot ----------------
function boot() {
  if (S.lite) document.body.classList.add("lite");
  init3D();
  $("#s-splash").classList.add("shown");
  $("#soundBtn").textContent = S.sound ? "🔊" : "🔇";
  $("#splashUpd").textContent = "🔥 " + (S.cfg.update_name || "");
  $("#startBtn").onclick = () => { ac(); SFX.tap(); vib(20); runScan(); };
  $("#genBtn").onclick = async () => {
    SFX.power(); vib(40); show("main"); renderAll(); openTab("sensi"); store.set("done", true);
  };
  $$(".tab").forEach(t => t.onclick = () => { SFX.tap(); vib(8); openTab(t.dataset.p); });
  $("#soundBtn").onclick = () => { S.sound = !S.sound; store.set("sound", S.sound); $("#soundBtn").textContent = S.sound ? "🔊" : "🔇"; SFX.tap(); };
  // returning user: skip straight to results (config refresh in background)
  const prev = store.get("scanned", null);
  if (prev && store.get("done", false)) {
    S.device = readDevice(); S.tier = tierOf(S.device);
    $("#startBtn").querySelector("span").textContent = "🎯 OPEN MY SENSI";
    $("#startBtn").onclick = () => { ac(); SFX.power(); show("main"); renderAll(); openTab("sensi"); };
    loadConfig().then(() => { if (current === "main") renderAll(); checkUpdate().then(checkOldApp); });
  } else loadConfig().then(checkUpdate);
  S.device = S.device || readDevice();
  syncUser(true).then(() => { if (current === "main") renderAll(); loadHuds(); });
  window.ffsResume = () => syncUser(false).then(d => { if (d && current === "main") renderAll(); });
  window.ffsBack = () => {
    if (upd.open) { if (!upd.force) closeUpd(); return true; }
    if (!$("#paySheet").classList.contains("hidden")) { closePay(); return true; }
    if (current === "main") { const act = $(".tab.active").dataset.p; if (act !== "sensi") { openTab("sensi"); return true; } return false; }
    if (current === "setup") { show("splash"); return true; }
    if (current === "scan") return true;
    return false;
  };
}
boot();

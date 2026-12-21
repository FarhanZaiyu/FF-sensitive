// FF Sensitive — premium API (users, weekly premium, bank-slip orders, PayPal + card, admin unlock)
// + community HUD codes (users submit, admin approves, copy counter).
// Deployed as Supabase edge function "ffs-api" (verify_jwt off: the app has no login; admin calls are checked
// against the FF Sensitive config server's admin key). Uses the same PayPal secrets as ZH Invites.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const CFG_URL = "https://ff-sensitive.zhsurprise.workers.dev";
const CLIENT_ID = Deno.env.get("PAYPAL_CLIENT_ID") ?? "";
const SECRET = Deno.env.get("PAYPAL_SECRET") ?? "";
const PP = (Deno.env.get("PAYPAL_ENV") ?? "live") === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const UID = /^[a-f0-9]{32}$/;

type Pricing = { enabled: boolean; lkr: number; usd: number; days: number };
async function pricing(): Promise<Pricing> {
  const r = await fetch(CFG_URL + "/config", { cache: "no-store" });
  const c = await r.json();
  const p = c?.pricing ?? {};
  return { enabled: !!p.enabled, lkr: Number(p.lkr) || 299, usd: Number(p.usd) || 3.99, days: Math.max(1, Math.min(60, Number(p.days) || 7)) };
}
async function isAdmin(req: Request) {
  const k = req.headers.get("x-admin-key") ?? "";
  if (!k) return false;
  const r = await fetch(CFG_URL + "/api/check", { method: "POST", headers: { "x-admin-key": k } });
  return r.ok;
}
async function ppToken() {
  const r = await fetch(PP + "/v1/oauth2/token", { method: "POST", headers: { Authorization: "Basic " + btoa(CLIENT_ID + ":" + SECRET), "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error("PayPal auth failed");
  return d.access_token as string;
}
async function userRow(uid: string) {
  const { data } = await db.from("ffs_users").select("*").eq("uid", uid).maybeSingle();
  return data;
}
const active = (u: { premium_until?: string | null } | null) => !!u?.premium_until && new Date(u.premium_until).getTime() > Date.now();
const HUD_STYLES = ["rush", "balanced", "sniper", "pro"];
const hudImg = (p: string | null) => p ? db.storage.from("ffs-huds").getPublicUrl(p).data.publicUrl : null;
const hudOut = (h: any) => ({ id: h.id, name: h.name, fingers: h.fingers, style: h.style, code: h.code, img: hudImg(h.img_path), copies: h.copies, created_at: h.created_at, status: h.status, model: h.ffs_users?.model ?? null });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch (_e) { return json({ error: "Bad request" }, 400); }
  const action = String(b.action ?? "");
  try {
    // ---------- app ----------
    if (action === "hello" || action === "status") {
      const uid = String(b.uid ?? "");
      if (!UID.test(uid)) return json({ error: "Bad uid" }, 400);
      if (action === "hello") {
        await db.from("ffs_users").upsert({ uid, model: String(b.model ?? "").slice(0, 80) || null, country: String(b.country ?? "").slice(0, 8) || null, last_seen: new Date().toISOString() }, { onConflict: "uid" });
      }
      const u = await userRow(uid);
      const { data: pend } = await db.from("ffs_orders").select("id,status,created_at").eq("uid", uid).order("created_at", { ascending: false }).limit(1);
      return json({ premium: active(u), premium_until: u?.premium_until ?? null, last_order: pend?.[0] ?? null });
    }
    if (action === "bank_order") {
      const uid = String(b.uid ?? "");
      if (!UID.test(uid) || !(await userRow(uid))) return json({ error: "Bad uid" }, 400);
      const img = String(b.slip ?? "");
      const m = img.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
      if (!m) return json({ error: "Slip photo venum" }, 400);
      const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      if (bytes.length > 1_500_000) return json({ error: "Photo romba periyadhu" }, 400);
      const { count } = await db.from("ffs_orders").select("id", { count: "exact", head: true }).eq("uid", uid).eq("status", "pending");
      if ((count ?? 0) >= 3) return json({ error: "Munnadi anuppina slip check aagitu irukku. Konjam wait pannunga." }, 429);
      const p = await pricing();
      const path = uid + "/" + Date.now() + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
      const up = await db.storage.from("ffs-slips").upload(path, bytes, { contentType: "image/" + m[1] });
      if (up.error) return json({ error: "Upload failed" }, 500);
      const { error } = await db.from("ffs_orders").insert({ uid, method: "bank", amount: p.lkr, currency: "LKR", payer_name: String(b.name ?? "").slice(0, 60) || null, slip_path: path, days: p.days });
      if (error) return json({ error: "Order failed" }, 500);
      return json({ ok: true });
    }
    if (action === "pp_create") {
      const uid = String(b.uid ?? "");
      if (!UID.test(uid) || !(await userRow(uid))) return json({ error: "Bad uid" }, 400);
      if (!CLIENT_ID || !SECRET) return json({ error: "PayPal is not configured" }, 503);
      const p = await pricing();
      const amount = p.usd.toFixed(2);
      const token = await ppToken();
      const ret = CFG_URL + "/paid?uid=" + uid;
      const r = await fetch(PP + "/v2/checkout/orders", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "PayPal-Request-Id": crypto.randomUUID() },
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [{ reference_id: "ffs", custom_id: uid + "|" + amount + "|" + p.days, description: "FF Sensitive Premium (" + p.days + " days)", amount: { currency_code: "USD", value: amount } }],
          payment_source: { paypal: { experience_context: { brand_name: "FF Sensitive", user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING", landing_page: "GUEST_CHECKOUT", return_url: ret, cancel_url: ret + "&cancel=1" } } },
        }),
      });
      const d = await r.json();
      const link = (d?.links ?? []).find((l: { rel: string }) => l.rel === "payer-action" || l.rel === "approve");
      if (!r.ok || !d.id || !link) return json({ error: "PayPal start aagala" }, 502);
      return json({ id: d.id, approve_url: link.href });
    }
    if (action === "pp_capture") {
      const uid = String(b.uid ?? ""), orderId = String(b.order ?? "");
      if (!UID.test(uid) || !/^[A-Z0-9]{6,30}$/i.test(orderId)) return json({ error: "Bad request" }, 400);
      const token = await ppToken();
      const H = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
      const r = await fetch(PP + "/v2/checkout/orders/" + orderId + "/capture", { method: "POST", headers: H, body: "{}" });
      let d = await r.json();
      if (!r.ok) { const g = await fetch(PP + "/v2/checkout/orders/" + orderId, { headers: H }); d = await g.json(); if (!g.ok) return json({ error: "Payment confirm aagala" }, 502); }
      const pu = d?.purchase_units?.[0], cap = pu?.payments?.captures?.[0];
      const [cuid, amt, days] = String(pu?.custom_id ?? cap?.custom_id ?? "").split("|");
      const ok = d?.status === "COMPLETED" && cap?.status === "COMPLETED" && cuid === uid && cap?.amount?.currency_code === "USD" && Number(cap?.amount?.value) === Number(amt) && Number(amt) > 0;
      if (!ok) return json({ error: "Payment complete aagala" }, 402);
      const { data: dup } = await db.from("ffs_orders").select("id").eq("paypal_id", cap.id).limit(1);
      if (!dup?.length) {
        const nd = Math.max(1, Math.min(60, Number(days) || 7));
        await db.from("ffs_orders").insert({ uid, method: "paypal", amount: Number(amt), currency: "USD", paypal_id: cap.id, payer_name: d?.payer?.email_address ?? null, status: "approved", days: nd, decided_at: new Date().toISOString() });
        await db.rpc("ffs_extend", { p_uid: uid, p_days: nd });
      }
      const u = await userRow(uid);
      return json({ ok: true, premium_until: u?.premium_until });
    }

    // ---------- community HUD ----------
    if (action === "hud_list") {
      const { data } = await db.from("ffs_huds").select("*").eq("status", "approved").order("copies", { ascending: false }).order("created_at", { ascending: false }).limit(150);
      return json({ huds: (data ?? []).map(hudOut) });
    }
    if (action === "hud_copy") {
      const id = Number(b.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: "Bad id" }, 400);
      const { data } = await db.rpc("ffs_hud_copy", { p_id: id });
      return json({ ok: true, copies: data ?? null });
    }
    if (action === "hud_submit") {
      const uid = String(b.uid ?? "");
      if (!UID.test(uid) || !(await userRow(uid))) return json({ error: "Bad uid" }, 400);
      const name = String(b.name ?? "").trim().slice(0, 50), code = String(b.code ?? "").trim();
      const fingers = Number(b.fingers), style = HUD_STYLES.includes(String(b.style)) ? String(b.style) : "balanced";
      if (name.length < 2) return json({ error: "HUD-ku oru peyar venum" }, 400);
      if (code.length < 4 || code.length > 3000) return json({ error: "HUD code sariyaa illa" }, 400);
      if (![2, 3, 4, 5, 6].includes(fingers)) return json({ error: "Fingers 2-6" }, 400);
      const { count } = await db.from("ffs_huds").select("id", { count: "exact", head: true }).eq("uid", uid).eq("status", "pending");
      if ((count ?? 0) >= 3) return json({ error: "Munnadi anuppina HUD check aagitu irukku. Konjam wait pannunga." }, 429);
      const { data: dup } = await db.from("ffs_huds").select("id").eq("code", code).neq("status", "rejected").limit(1);
      if (dup?.length) return json({ error: "Indha HUD code already irukku 👍" }, 409);
      let img_path: string | null = null;
      const img = String(b.img ?? "");
      if (img) {
        const m = img.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
        if (!m) return json({ error: "Screenshot format sari illa" }, 400);
        const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
        if (bytes.length > 1_500_000) return json({ error: "Screenshot romba periyadhu" }, 400);
        img_path = crypto.randomUUID() + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
        const up = await db.storage.from("ffs-huds").upload(img_path, bytes, { contentType: "image/" + m[1] });
        if (up.error) return json({ error: "Upload failed" }, 500);
      }
      const { error } = await db.from("ffs_huds").insert({ uid, name, fingers, style, code, img_path });
      if (error) return json({ error: "Save failed" }, 500);
      return json({ ok: true });
    }

    // ---------- admin ----------
    if (action.startsWith("admin_")) {
      if (!(await isAdmin(req))) return json({ error: "Wrong admin key" }, 401);
      const now = new Date().toISOString();
      if (action === "admin_stats") {
        const d7 = new Date(Date.now() - 7 * 864e5).toISOString(), d1 = new Date(Date.now() - 864e5).toISOString();
        const c = async (q: any) => (await q).count ?? 0;
        const base = () => db.from("ffs_users").select("uid", { count: "exact", head: true });
        return json({
          users: await c(base()),
          active_24h: await c(base().gte("last_seen", d1)),
          active_7d: await c(base().gte("last_seen", d7)),
          premium: await c(base().gt("premium_until", now)),
          pending: await c(db.from("ffs_orders").select("id", { count: "exact", head: true }).eq("status", "pending")),
          huds_pending: await c(db.from("ffs_huds").select("id", { count: "exact", head: true }).eq("status", "pending")),
        });
      }
      if (action === "admin_orders") {
        const st = ["pending", "approved", "rejected"].includes(String(b.status)) ? String(b.status) : "pending";
        const { data } = await db.from("ffs_orders").select("*, ffs_users(model,premium_until)").eq("status", st).order("created_at", { ascending: false }).limit(50);
        const out = [];
        for (const o of data ?? []) {
          let slip = null;
          if (o.slip_path) { const s = await db.storage.from("ffs-slips").createSignedUrl(o.slip_path, 3600); slip = s.data?.signedUrl ?? null; }
          out.push({ ...o, slip });
        }
        return json({ orders: out });
      }
      if (action === "admin_decide") {
        const id = Number(b.id), approve = !!b.approve;
        const { data: o } = await db.from("ffs_orders").select("*").eq("id", id).maybeSingle();
        if (!o) return json({ error: "Order not found" }, 404);
        if (o.status !== "pending") return json({ error: "Already " + o.status }, 409);
        await db.from("ffs_orders").update({ status: approve ? "approved" : "rejected", decided_at: now }).eq("id", id);
        let until = null;
        if (approve) { const r = await db.rpc("ffs_extend", { p_uid: o.uid, p_days: o.days || 7 }); until = r.data; }
        return json({ ok: true, premium_until: until });
      }
      if (action === "admin_premium_users") {
        const { data } = await db.from("ffs_users").select("uid,model,premium_until,last_seen").gt("premium_until", now).order("premium_until", { ascending: true }).limit(100);
        return json({ users: data ?? [] });
      }
      if (action === "admin_find") {
        const q = String(b.q ?? "").toLowerCase().replace(/[^a-f0-9]/g, "");
        if (q.length < 4) return json({ users: [] });
        const { data } = await db.from("ffs_users").select("uid,model,premium_until,last_seen").like("uid", q + "%").limit(10);
        return json({ users: data ?? [] });
      }
      if (action === "admin_extend") {
        const uid = String(b.uid ?? ""), days = Math.max(1, Math.min(365, Number(b.days) || 7));
        if (!UID.test(uid)) return json({ error: "Bad uid" }, 400);
        await db.from("ffs_orders").insert({ uid, method: "admin", status: "approved", days, decided_at: now });
        const r = await db.rpc("ffs_extend", { p_uid: uid, p_days: days });
        return json({ ok: true, premium_until: r.data });
      }
      if (action === "admin_huds") {
        const st = ["pending", "approved", "rejected"].includes(String(b.status)) ? String(b.status) : "pending";
        const { data } = await db.from("ffs_huds").select("*, ffs_users(model)").eq("status", st).order("created_at", { ascending: false }).limit(100);
        return json({ huds: (data ?? []).map(hudOut) });
      }
      if (action === "admin_hud_decide") {
        const id = Number(b.id), approve = !!b.approve;
        const { data: h } = await db.from("ffs_huds").select("id,status").eq("id", id).maybeSingle();
        if (!h) return json({ error: "HUD not found" }, 404);
        await db.from("ffs_huds").update({ status: approve ? "approved" : "rejected", decided_at: now }).eq("id", id);
        return json({ ok: true });
      }
      if (action === "admin_hud_delete") {
        const id = Number(b.id);
        const { data: h } = await db.from("ffs_huds").select("id,img_path").eq("id", id).maybeSingle();
        if (!h) return json({ error: "HUD not found" }, 404);
        if (h.img_path) await db.storage.from("ffs-huds").remove([h.img_path]);
        await db.from("ffs_huds").delete().eq("id", id);
        return json({ ok: true });
      }
      if (action === "admin_hud_add") {
        const name = String(b.name ?? "").trim().slice(0, 50), code = String(b.code ?? "").trim();
        const fingers = Number(b.fingers), style = HUD_STYLES.includes(String(b.style)) ? String(b.style) : "balanced";
        if (name.length < 2 || code.length < 4 || code.length > 3000 || ![2, 3, 4, 5, 6].includes(fingers)) return json({ error: "Name, code, fingers check pannunga" }, 400);
        let img_path: string | null = null;
        const img = String(b.img ?? "");
        if (img) {
          const m = img.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
          if (!m) return json({ error: "Screenshot format sari illa" }, 400);
          const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
          img_path = crypto.randomUUID() + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
          const up = await db.storage.from("ffs-huds").upload(img_path, bytes, { contentType: "image/" + m[1] });
          if (up.error) return json({ error: "Upload failed" }, 500);
        }
        await db.from("ffs_huds").insert({ name, fingers, style, code, img_path, status: "approved", decided_at: now });
        return json({ ok: true });
      }
      if (action === "admin_lock") {
        const uid = String(b.uid ?? "");
        if (!UID.test(uid)) return json({ error: "Bad uid" }, 400);
        await db.from("ffs_users").update({ premium_until: null }).eq("uid", uid);
        return json({ ok: true });
      }
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: "Server error: " + (e instanceof Error ? e.message : "unknown") }, 500);
  }
});

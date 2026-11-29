import crypto from "node:crypto";
import { SEED } from "./seed.mjs";

class HttpErr extends Error { constructor(s, m) { super(m); this.s = s; } }
const J = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const scrypt = (p, s) => new Promise((res, rej) => crypto.scrypt(String(p), s, 32, (e, k) => (e ? rej(e) : res(k))));
const hashPin = async (pin) => { const s = crypto.randomBytes(16).toString("hex"); return s + ":" + (await scrypt(pin, s)).toString("hex"); };
const checkPin = async (pin, rec) => {
  if (!rec) return false;
  const [s, h] = rec.split(":"), k = await scrypt(pin, s), b = Buffer.from(h, "hex");
  return b.length === k.length && crypto.timingSafeEqual(k, b);
};
const hmac = (d, sec) => crypto.createHmac("sha256", sec).update(d).digest("base64url");
const sign = (p, sec) => { const d = Buffer.from(JSON.stringify(p)).toString("base64url"); return d + "." + hmac(d, sec); };
const verify = (t, sec) => {
  try {
    const [d, m] = t.split("."), e = hmac(d, sec), a = Buffer.from(m), b = Buffer.from(e);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const p = JSON.parse(Buffer.from(d, "base64url").toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
};
const sha = (x) => crypto.createHash("sha256").update(String(x)).digest();
const nn = (x) => { x = Number(x); return Number.isFinite(x) && x > 0 ? x : 0; };
const ni = (x) => Math.floor(nn(x));
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const S_KEYS = ["target", "step", "pen", "minKpi", "pay100", "avT", "avR", "apT", "avP", "ioMin", "ioP", "ioR", "selfT"];

function cleanCfg(S, P) {
  const o = {};
  for (const k of S_KEYS) o[k] = nn(S[k]);
  o.target = Math.max(1, o.target); o.step = Math.max(1, o.step);
  o.tiers = (Array.isArray(S.tiers) ? S.tiers : []).slice(0, 10).map((t) => [ni(t[0]), nn(t[1])]);
  if (!Array.isArray(P) || P.length > 300) throw new HttpErr(400, "Daftar produk tidak valid");
  const seen = new Set();
  const prods = P.map((x) => {
    const id = String(x.id || "");
    if (!ID.test(id) || seen.has(id)) throw new HttpErr(400, "ID produk tidak valid");
    seen.add(id);
    return { id, n: String(x.n || "-").slice(0, 80), p: nn(x.p), i: nn(x.i) };
  });
  return { S: o, P: prods };
}

export function createHandler({ store, env }) {
  const get = (k) => store.get(k, { type: "json" });
  const put = (k, v) => store.setJSON(k, v);
  const allPM = async () => {
    const ks = (await store.list({ prefix: "pm:" })).blobs.map((b) => b.key);
    return Promise.all(ks.map(async (k) => ({ id: k.slice(3), ...(await get(k)) })));
  };
  const strip = ({ pin, ...r }) => r;
  const locked = async (key) => { const f = await get("fail:" + key); return !!(f && f.until > Date.now()); };
  const bad = async (key) => {
    const f = (await get("fail:" + key)) || { c: 0 };
    f.c = (f.until && f.until < Date.now() ? 0 : f.c) + 1;
    if (f.c >= 5) { f.until = Date.now() + 10 * 60 * 1000; f.c = 0; }
    await put("fail:" + key, f);
  };
  const clearFail = (key) => store.delete("fail:" + key);

  function cleanPatch(p, admin, S, P) {
    const o = {}, ids = new Set(P.map((x) => x.id));
    if (p.q && typeof p.q === "object") { o.q = {}; for (const [k, v] of Object.entries(p.q)) if (ids.has(k) && ni(v) > 0) o.q[k] = ni(v); }
    if ("av" in p) o.av = ni(p.av);
    if ("ap" in p) o.ap = ni(p.ap);
    if (p.io && typeof p.io === "object") o.io = { r: ni(p.io.r), e: ni(p.io.e), w: ni(p.io.w) };
    if ("target" in p) { if (!admin && S.selfT === 0) throw new HttpErr(403, "Target dikunci oleh Admin"); o.target = nn(p.target); }
    if (admin) {
      if (typeof p.name === "string" && p.name.trim()) o.name = p.name.trim().slice(0, 80);
      if ("base" in p) o.base = nn(p.base);
    }
    return o;
  }
  const newPM = async (name, pin) => ({ name, base: SEED.base, q: {}, av: 0, ap: 0, io: { r: 0, e: 0, w: 0 }, pin: await hashPin(pin) });

  return async (req) => {
    try {
      const sec = env.SESSION_SECRET;
      if (!sec || sec.length < 16) throw new HttpErr(500, "Server belum dikonfigurasi: isi SESSION_SECRET (minimal 16 karakter) di Netlify.");
      const path = new URL(req.url).pathname.replace(/^\/api/, "") || "/", m = req.method;
      let body = {};
      if (m !== "GET" && m !== "DELETE") { try { body = await req.json(); } catch { body = {}; } }
      const tok = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
      const sess = tok ? verify(tok, sec) : null;
      const needAuth = () => { if (!sess) throw new HttpErr(401, "Sesi berakhir, silakan login lagi"); return sess; };
      const token = (r, id) => { const exp = Date.now() + 12 * 3600 * 1000; return { token: sign({ r, id, exp }, sec), exp, role: r, id }; };

      if (path === "/public" && m === "GET") {
        const cfg = await get("cfg"), pm = await allPM();
        return J(200, {
          ready: !!cfg && pm.length > 0, adminSet: !!(cfg && cfg.adminHash),
          names: pm.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
          info: cfg ? { target: cfg.S.target, tier0: cfg.S.tiers[0] ? cfg.S.tiers[0][0] : 30, avT: cfg.S.avT } : null,
        });
      }

      if (path === "/setup" && m === "POST") {
        const code = env.ADMIN_SETUP_CODE;
        if (!code) throw new HttpErr(500, "Server belum dikonfigurasi: isi ADMIN_SETUP_CODE di Netlify.");
        if (await locked("setup")) throw new HttpErr(429, "Terlalu banyak percobaan. Coba lagi 10 menit.");
        if (!crypto.timingSafeEqual(sha(body.code || ""), sha(code))) { await bad("setup"); throw new HttpErr(403, "Kode setup salah"); }
        const pin = String(body.pin || "");
        if (pin.length < 6) throw new HttpErr(400, "PIN Admin minimal 6 karakter");
        let cfg = await get("cfg");
        if (cfg && cfg.adminHash) throw new HttpErr(409, "Setup sudah pernah dilakukan");
        cfg = cfg || { S: SEED.S, P: SEED.P };
        cfg.adminHash = await hashPin(pin);
        await put("cfg", cfg);
        if (!(await allPM()).length)
          for (let i = 0; i < SEED.names.length; i++) await put("pm:u" + String(i + 1).padStart(2, "0"), await newPM(SEED.names[i], SEED.defaultPin));
        await clearFail("setup");
        return J(200, token("a"));
      }

      if (path === "/login" && m === "POST") {
        const role = body.role === "a" ? "a" : "p", id = String(body.id || "");
        if (role === "p" && !ID.test(id)) throw new HttpErr(400, "Promotor tidak valid");
        const key = role === "a" ? "admin" : "p-" + id;
        if (await locked(key)) throw new HttpErr(429, "Terlalu banyak PIN salah. Coba lagi dalam 10 menit.");
        const rec = role === "a" ? ((await get("cfg")) || {}).adminHash : ((await get("pm:" + id)) || {}).pin;
        if (!(await checkPin(body.pin || "", rec))) { await bad(key); throw new HttpErr(401, "PIN salah"); }
        await clearFail(key);
        return J(200, token(role, role === "p" ? id : undefined));
      }

      const s = needAuth(), cfg = await get("cfg");
      if (!cfg) throw new HttpErr(409, "Data belum disetup");

      if (path === "/state" && m === "GET") {
        const all = (await allPM()).map(strip);
        return J(200, { cfg: { S: cfg.S, P: cfg.P }, promotors: s.r === "a" ? all : all.filter((x) => x.id === s.id) });
      }

      let mm;
      if ((mm = path.match(/^\/promotor\/([A-Za-z0-9_-]+)$/)) && m === "PUT") {
        const id = mm[1], admin = s.r === "a";
        if (!admin && s.id !== id) throw new HttpErr(403, "Tidak boleh mengubah data promotor lain");
        const cur = await get("pm:" + id);
        if (!cur) throw new HttpErr(404, "Promotor tidak ditemukan");
        const patch = cleanPatch(body, admin, cfg.S, cfg.P);
        if (!admin && typeof body.newPin === "string") {
          if (body.newPin.length < 4 || body.newPin.length > 32) throw new HttpErr(400, "PIN minimal 4 karakter");
          patch.pin = await hashPin(body.newPin);
        }
        await put("pm:" + id, { ...cur, ...patch });
        return J(200, { ok: true });
      }

      if (s.r !== "a") throw new HttpErr(403, "Hanya Admin");
      if (path === "/promotor" && m === "POST") {
        const name = String(body.name || "").trim().slice(0, 80);
        if (!name) throw new HttpErr(400, "Nama wajib diisi");
        const id = "u" + Date.now().toString(36);
        await put("pm:" + id, await newPM(name, SEED.defaultPin));
        return J(200, { id });
      }
      if ((mm = path.match(/^\/promotor\/([A-Za-z0-9_-]+)$/)) && m === "DELETE") { await store.delete("pm:" + mm[1]); return J(200, { ok: true }); }
      if ((mm = path.match(/^\/promotor\/([A-Za-z0-9_-]+)\/reset-pin$/)) && m === "POST") {
        const cur = await get("pm:" + mm[1]);
        if (!cur) throw new HttpErr(404, "Promotor tidak ditemukan");
        await put("pm:" + mm[1], { ...cur, pin: await hashPin(SEED.defaultPin) });
        return J(200, { ok: true });
      }
      if (path === "/cfg" && m === "PUT") {
        const next = { ...cfg };
        if (body.S) Object.assign(next, cleanCfg(body.S, body.P || cfg.P));
        if (body.adminPin !== undefined) {
          if (String(body.adminPin).length < 6) throw new HttpErr(400, "PIN Admin minimal 6 karakter");
          next.adminHash = await hashPin(String(body.adminPin));
        }
        await put("cfg", next);
        return J(200, { ok: true });
      }
      throw new HttpErr(404, "Tidak ditemukan");
    } catch (e) {
      if (e instanceof HttpErr) return J(e.s, { error: e.message });
      console.error(e);
      return J(500, { error: "Kesalahan server" });
    }
  };
}

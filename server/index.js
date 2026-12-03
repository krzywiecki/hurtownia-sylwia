// Hurtownia Sylwia – site, ordering app API and /admin.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import { storage, ownedKey } from "./storage.js";
import { sendOrderMail, mailConfigured } from "./mail.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = process.env.PORT || 8080;
const { ADMIN_PASSWORD } = process.env;
// Comma-separated logins, all sharing ADMIN_PASSWORD. Matched case-insensitively.
const ADMIN_USERS = (process.env.ADMIN_USERS || "Dominik,Kasia,Sylwia,Dominika,Krzysiek")
  .split(",").map(u => u.trim().toLowerCase()).filter(Boolean);

// ---------- catalog (products.json, kept in memory) ----------
const KEY = "products.json";
let catalog = await storage.readJSON(KEY);
const seed = JSON.parse(await fs.readFile(path.join(ROOT, "data/products.json"), "utf8"));
if (!catalog) {
  catalog = seed;
  await storage.writeJSON(KEY, catalog);
  console.log(`Seeded ${KEY} in ${storage.kind} storage from data/products.json`);
} else if ((seed.version || 1) > (catalog.version || 1)) {
  // A newer seed is merged into the live catalog once: products edited in /admin keep their
  // edits (the seed only fills in a missing photo), products only
  // in the seed are added, products only in the live catalog stay.
  const live = Object.fromEntries(catalog.products.map(p => [p.id, p]));
  const inSeed = new Set(seed.products.map(p => p.id));
  const products = seed.products.map(p => {
    if (!live[p.id]) return p;
    const o = { ...live[p.id] };
    if (!o.img && p.img) o.img = p.img;
    // One-time fixes (e.g. a rename) listed in the seed under the version that introduced them.
    for (const [v, fix] of Object.entries(seed.overrides || {}))
      if (+v > (catalog.version || 1) && fix[p.id]) Object.assign(o, fix[p.id]);
    // Stars come from the seed only the first time (version 3); after that /admin owns them.
    if ((catalog.version || 1) < 3) { delete o.featured; if (p.featured) o.featured = true; }
    return o;
  }).concat(catalog.products.filter(p => !inSeed.has(p.id)));
  const ids = new Set(catalog.categories.map(c => c.id));
  const categories = [...catalog.categories, ...seed.categories.filter(c => !ids.has(c.id))];
  const units = [...new Set([...catalog.units, ...seed.units])];
  const next = { ...catalog, version: seed.version, categories, units, products };
  await storage.writeJSON(`backups/products-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, catalog);
  await storage.writeJSON(KEY, next);
  catalog = next;
  console.log(`Merged data/products.json version ${seed.version} into ${KEY}`);
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "produkt";

function cleanCategories(list) {
  if (!Array.isArray(list) || !list.length || list.length > 50) throw new Error("Nieprawidłowa lista działów");
  const ids = new Set();
  return list.map(c => {
    const name = String(c.name ?? "").trim().slice(0, 40);
    if (!name) throw new Error("Każdy dział musi mieć nazwę");
    let id = /^[a-z0-9-]{1,40}$/.test(c.id ?? "") ? c.id : slug(name);   // ids never change once created
    if (id === "fav") id = "fav-1";   // reserved by the ordering app ("Twoje produkty")
    if (ids.has(id)) { let n = 2; while (ids.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    ids.add(id);
    return { id, name, icon: String(c.icon ?? "").trim().slice(0, 8) || "🛒" };
  });
}

function cleanProducts(list, categories) {
  if (!Array.isArray(list) || list.length > 1000) throw new Error("Nieprawidłowa lista produktów");
  const cats = new Set(categories.map(c => c.id));
  const ids = new Set();
  return list.map(p => {
    const name = String(p.name ?? "").trim().slice(0, 80);
    if (!name) throw new Error("Każdy produkt musi mieć nazwę");
    if (!cats.has(p.cat)) throw new Error(`${name}: nieznana kategoria`);
    if (!catalog.units.includes(p.unit)) throw new Error(`${name}: nieznana jednostka`);
    const img = String(p.img ?? "").trim();
    if (img && !(img.startsWith("/") && !img.startsWith("//")) && !ownedKey(img)) throw new Error(`${name}: nieprawidłowy adres zdjęcia`);
    let id = /^[a-z0-9-]{1,40}$/.test(p.id ?? "") ? p.id : slug(name);   // ids never change once created
    if (ids.has(id)) { let n = 2; while (ids.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    ids.add(id);
    const out = { id, cat: p.cat, name, emoji: String(p.emoji ?? "").trim().slice(0, 8) || "🥬", img, unit: p.unit };
    if (p.peeled) out.peeled = true;
    if (p.hidden) out.hidden = true;
    if (p.featured) out.featured = true;
    return out;
  });
}

// Product list on asortyment.html – rendered from the live catalog (same markup as tools/build.py).
// Only starred ("featured") products are shown there – independent of `hidden`, which only
// takes a product out of the ordering app.
function productListHtml() {
  return catalog.categories.map(c => {
    const items = catalog.products.filter(p => p.cat === c.id && p.featured);
    if (!items.length) return "";
    const tiles = items.map(p => `
          <figure class="pl-item">${p.img ? `<img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy">` : `<span class="pl-emoji" aria-hidden="true">${esc(p.emoji)}</span>`}${p.peeled ? '<span class="pl-badge">obrane</span>' : ""}<figcaption>${esc(p.name)}</figcaption></figure>`).join("");
    return `
      <h3 class="pl-cat">${c.id === "obrane" ? "Warzywa obierane" : esc(c.name)}</h3>
      <div class="pl-grid">${tiles}
      </div>`;
  }).join("");
}

// ---------- app ----------
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// ---- public API ----
// Public catalog for the ordering app: hidden products are left out.
const publicCatalog = () => ({ ...catalog, products: catalog.products.filter(p => !p.hidden) });
app.get("/api/products", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.json(publicCatalog());
});

const recent = new Map(); // ip -> timestamps, simple anti-spam
function rateLimited(ip) {
  const now = Date.now(), list = (recent.get(ip) || []).filter(t => now - t < 10 * 60_000);
  list.push(now); recent.set(ip, list);
  return list.length > 10;
}

// Validated order fields from a client. `known` = items of the order being edited, so products
// removed from the catalog since can stay in an old order.
function orderFields(b, known = []) {
  b = b || {};
  const byId = Object.fromEntries([...known, ...catalog.products.filter(p => !p.hidden)].map(p => [p.id, p]));
  const company = String(b.company ?? "").trim().slice(0, 120);
  if (!company) throw new Error("Podaj nazwę lokalu / firmy.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.delivery ?? "")) throw new Error("Wybierz dzień dostawy.");
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 300)
    .filter(i => byId[i?.id] && Number(i.qty) > 0 && Number(i.qty) <= 100000)
    .map(i => ({ id: i.id, name: byId[i.id].name, unit: byId[i.id].unit, qty: +Number(i.qty).toFixed(2), note: String(i.note ?? "").trim().slice(0, 200) }));
  if (!items.length) throw new Error("Zamówienie jest puste.");
  return {
    company, phone: String(b.phone ?? "").trim().slice(0, 30),
    delivery: b.delivery, time: String(b.time ?? "").slice(0, 10), note: String(b.note ?? "").trim().slice(0, 1000),
    items,
  };
}

app.post("/api/orders", express.json({ limit: "100kb" }), async (req, res) => {
  if (rateLimited(req.ip)) return res.status(429).json({ error: "Za dużo zamówień w krótkim czasie. Zadzwoń do nas." });
  let fields;
  try { fields = orderFields(req.body); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  const now = new Date();
  const order = {
    id: `${now.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex")}`,
    createdAt: now.toISOString(),
    ...fields,
  };
  // Keep a copy first – if the e-mail fails, the order is still recoverable.
  try { await storage.writeJSON(`orders/${order.createdAt.slice(0, 7)}/${order.id}.json`, order); }
  catch (e) { console.error("order save failed", e); }
  try {
    await sendOrderMail(order);
  } catch (e) {
    console.error("order mail failed", order.id, e);
    return res.status(502).json({ error: "Nie udało się wysłać zamówienia. Spróbuj ponownie albo zadzwoń: 782 272 727." });
  }
  res.json({ ok: true, id: order.id });
});

// ---- admin (login form + signed session cookie) ----
// Cookie = "<user>.<expires>.<hmac>". The key is derived from ADMIN_PASSWORD, so changing the password logs everyone out.
const SESSION_DAYS = 180;
const sessionKey = () => crypto.createHash("sha256").update(`admin-session|${ADMIN_PASSWORD}`).digest();
const sign = data => crypto.createHmac("sha256", sessionKey()).update(data).digest("base64url");
const same = (a, b) => { const x = Buffer.from(a || ""), y = Buffer.from(b || ""); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const cookie = (req, name) => (req.get("cookie") || "").split(/;\s*/).find(c => c.startsWith(`${name}=`))?.slice(name.length + 1);
function sessionUser(req) {
  const [user, exp, sig] = decodeURIComponent(cookie(req, "adm") || "").split(".");
  if (!user || !(+exp > Date.now()) || !ADMIN_USERS.includes(user) || !same(sig, sign(`${user}.${exp}`))) return null;
  return user;
}
function adminAuth(req, res, next) {
  if (!ADMIN_PASSWORD) return res.status(503).send("Panel wyłączony: ustaw ADMIN_PASSWORD.");
  if (sessionUser(req)) return next();
  if (req.originalUrl.startsWith("/api/")) return res.status(401).json({ error: "Zaloguj się ponownie." });
  res.redirect(303, "/admin/login");
}
// Admin API calls must carry this header: browsers can't add it cross-site without CORS, which blocks CSRF.
const sameOrigin = (req, res, next) => req.get("x-admin") === "1" ? next() : res.status(403).json({ error: "forbidden" });

const loginFails = new Map(); // ip -> timestamps of failed logins
app.get("/admin/login", (req, res) => {
  if (ADMIN_PASSWORD && sessionUser(req)) return res.redirect(303, "/admin/");
  res.set("Cache-Control", "no-store").sendFile(path.join(ROOT, "admin/login.html"));
});
app.post("/admin/login", express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).send("Panel wyłączony: ustaw ADMIN_PASSWORD.");
  const now = Date.now(), fails = (loginFails.get(req.ip) || []).filter(t => now - t < 15 * 60_000);
  if (fails.length >= 10) return res.redirect(303, "/admin/login?e=limit");
  const user = String(req.body?.user ?? "").trim().toLowerCase();
  if (!(ADMIN_USERS.includes(user) & same(String(req.body?.pass ?? ""), ADMIN_PASSWORD))) {
    fails.push(now); loginFails.set(req.ip, fails);
    return res.redirect(303, "/admin/login?e=1");
  }
  loginFails.delete(req.ip);
  const exp = now + SESSION_DAYS * 86400_000;
  res.cookie("adm", `${user}.${exp}.${sign(`${user}.${exp}`)}`, {
    httpOnly: true, sameSite: "lax", secure: req.secure, path: "/", maxAge: SESSION_DAYS * 86400_000, encode: String,
  });
  res.redirect(303, "/admin/");
});
app.post("/admin/logout", (req, res) => {
  res.clearCookie("adm", { path: "/" }).redirect(303, "/admin/login");
});
// Public bits of the panel: login page styles and the home-screen app (manifest is fetched without cookies).
app.get(["/admin/admin.css", "/admin/manifest.webmanifest"], (req, res) =>
  res.set("Cache-Control", "no-cache").sendFile(path.join(ROOT, "admin", path.basename(req.path))));
app.use("/admin/icons", express.static(path.join(ROOT, "admin/icons"), { maxAge: "1d" }));

app.use("/admin", adminAuth, express.static(path.join(ROOT, "admin"), { cacheControl: false, setHeaders: r => r.set("Cache-Control", "no-store") }));
app.use("/api/admin", adminAuth, sameOrigin);

app.get("/api/admin/products", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(catalog);
});

app.put("/api/admin/products", express.json({ limit: "1mb" }), async (req, res) => {
  let products, categories;
  try {
    categories = req.body?.categories === undefined ? catalog.categories : cleanCategories(req.body.categories);
    products = cleanProducts(req.body?.products, categories);
  } catch (e) { return res.status(400).json({ error: e.message }); }
  const before = catalog;
  const next = { ...catalog, categories, products };
  await storage.writeJSON(KEY, next);
  await storage.writeJSON(`backups/products-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, before).catch(e => console.error("backup failed", e));
  catalog = next;
  // Remove uploaded photos that no product uses any more.
  const used = new Set(products.map(p => p.img));
  for (const p of before.products) {
    const k = ownedKey(p.img);
    if (k && !used.has(p.img)) storage.remove(k).catch(e => console.error("image delete failed", k, e));
  }
  res.json(catalog);
});

// Orders of one month (YYYY-MM), newest first. Order files never change, so they're cached.
// Folders are named by UTC month, the list by Polish month – so an order placed just after midnight
// on the 1st sits in the previous month's folder. Read both and filter.
const orderCache = new Map();
const plMonth = iso => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }).slice(0, 7);
const prevMonth = m => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
app.get("/api/admin/orders", async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month ?? "") ? req.query.month : plMonth(new Date().toISOString());
  try {
    const keys = (await Promise.all([month, prevMonth(month)].map(m => storage.list(`orders/${m}/`)))).flat().filter(k => k.endsWith(".json"));
    const orders = await Promise.all(keys.map(async k => {
      if (!orderCache.has(k)) orderCache.set(k, await storage.readJSON(k));
      return orderCache.get(k);
    }));
    res.json({ month, orders: orders.filter(o => o && plMonth(o.createdAt) === month).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  } catch (e) {
    console.error("orders list failed", e);
    res.status(500).json({ error: "Nie udało się wczytać zamówień." });
  }
});

// Edit / delete one order. Its file lives at orders/<YYYY-MM of createdAt>/<id>.json.
async function findOrder(req, res) {
  const { month, id } = req.params;
  if (!/^\d{4}-\d{2}$/.test(month) || !/^[0-9]{8}-[0-9a-f]{6}$/.test(id)) { res.status(400).json({ error: "Złe zamówienie" }); return null; }
  const key = `orders/${month}/${id}.json`;
  const order = await storage.readJSON(key);
  if (!order) { res.status(404).json({ error: "Nie ma takiego zamówienia (może ktoś je usunął)." }); return null; }
  return { key, order };
}
app.put("/api/admin/orders/:month/:id", express.json({ limit: "100kb" }), async (req, res) => {
  const found = await findOrder(req, res); if (!found) return;
  let fields;
  try { fields = orderFields(req.body, found.order.items); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  const order = { ...found.order, ...fields, editedAt: new Date().toISOString() };
  await storage.writeJSON(found.key, order);
  orderCache.set(found.key, order);
  res.json(order);
});
app.delete("/api/admin/orders/:month/:id", async (req, res) => {
  const found = await findOrder(req, res); if (!found) return;
  // Keep a copy, just in case.
  await storage.writeJSON(`deleted-orders/${req.params.month}/${req.params.id}.json`, { ...found.order, deletedAt: new Date().toISOString() });
  await storage.remove(found.key);
  orderCache.delete(found.key);
  res.json({ ok: true });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
app.post("/api/admin/upload", upload.single("photo"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Brak pliku" });
  try {
    const buf = await sharp(req.file.buffer).rotate()
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer();
    const name = slug(String(req.body?.name || "zdjecie"));
    const url = await storage.putImage(`products/${name}-${Date.now().toString(36)}.webp`, buf);
    res.json({ url });
  } catch (e) {
    console.error("upload failed", e);
    res.status(400).json({ error: "To nie wygląda na zdjęcie (JPG, PNG, WEBP, HEIC)." });
  }
});

// ---- local photo storage (dev only) ----
if (storage.kind === "local") app.use("/media", express.static(storage.root, { maxAge: "1h" }));

// ---- site ----
app.get("/opinia", (req, res) => res.redirect(302, "https://search.google.com/local/writereview?placeid=ChIJ8XX8RaUSD0cRr04WY6m689s"));

const htmlPage = /^\/([a-z0-9-]+\.html)?$/;
app.get(htmlPage, async (req, res, next) => {
  const file = req.path === "/" ? "index.html" : req.path.slice(1);
  let html;
  try { html = await fs.readFile(path.join(ROOT, file), "utf8"); } catch { return next(); }
  if (file === "asortyment.html") {
    html = html.replace(/(<!--products:start-->)[\s\S]*?(<!--products:end-->)/, `$1${productListHtml()}\n      $2`);
  }
  res.set("Cache-Control", "no-cache").type("html").send(html);
});

const pub = { maxAge: "1h", setHeaders: (res, p) => { if (/\.(html|webmanifest)$|sw\.js$/.test(p)) res.set("Cache-Control", "no-cache"); } };
for (const dir of ["css", "fonts", "img", "js", "zamow", "certyfikaty"]) app.use(`/${dir}`, express.static(path.join(ROOT, dir), pub));
for (const f of ["robots.txt", "sitemap.xml"]) app.get(`/${f}`, (req, res) => res.sendFile(path.join(ROOT, f)));

app.use((req, res) => res.status(404).type("html").send('<!doctype html><meta charset="utf-8"><title>Nie znaleziono</title><p style="font-family:sans-serif;padding:40px">Nie ma takiej strony. <a href="/">Wróć na stronę główną</a>.</p>'));

app.listen(PORT, () => console.log(`Listening on :${PORT} · storage: ${storage.kind} · mail: ${mailConfigured ? "gmail" : "console only"} · admin: ${ADMIN_PASSWORD ? "on" : "off"}`));

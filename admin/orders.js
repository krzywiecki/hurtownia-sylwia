/* Admin: switching between Produkty / Zamówienia and the order list. */
(() => {
  "use strict";
  const $orders = document.getElementById("orders");
  const $monthName = document.getElementById("monthName");
  const $next = document.getElementById("nextMonth");
  const $status = document.getElementById("status");
  const FORMS = { karton: ["karton", "kartony", "kartonów"], doniczka: ["doniczka", "doniczki", "doniczek"], "pęczek": ["pęczek", "pęczki", "pęczków"], szt: ["szt.", "szt.", "szt."] };
  const few = q => Number.isInteger(q) && q % 10 >= 2 && q % 10 <= 4 && (q % 100 < 10 || q % 100 >= 20);
  const unit = (u, q) => FORMS[u] ? FORMS[u][q === 1 ? 0 : few(q) ? 1 : 2] : u;
  const num = n => Number(n).toLocaleString("pl-PL", { maximumFractionDigits: 2 });
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const day = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" }); };
  const stamp = iso => new Date(iso).toLocaleString("pl-PL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const thisMonth = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }).slice(0, 7);
  let month = thisMonth;
  let orders = [];
  let catalog = null;     // products, for adding items while editing
  const UNIT_SHORT = { kg: "kg", karton: "kart.", szt: "szt.", "opak.": "opak.", "pęczek": "pęcz.", doniczka: "don.", l: "l" };
  const monthOf = o => o.createdAt.slice(0, 7);
  const toast = msg => { const t = document.getElementById("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 4000); };
  const renderAll = () => {
    $orders.innerHTML = orders.length ? orders.map(card).join("") : `<p class="emptycat">W tym miesiącu nie było zamówień przez aplikację.</p>`;
  };

  // Keep the sticky department bar right under the header, whatever its height.
  const head = document.querySelector(".top");
  const setHead = () => document.documentElement.style.setProperty("--head-h", `${head.offsetHeight}px`);
  addEventListener("resize", setHead); setHead();

  function show() {
    const view = location.hash === "#zamowienia" ? "zamowienia" : "produkty";
    document.querySelectorAll("[data-view]").forEach(a => { if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.getElementById("view-produkty").hidden = view !== "produkty";
    document.getElementById("view-zamowienia").hidden = view !== "zamowienia";
    $status.style.visibility = view === "produkty" ? "" : "hidden";
    if (view === "zamowienia") load();
  }
  addEventListener("hashchange", show);

  const shift = (m, d) => { const [y, mo] = m.split("-").map(Number); const t = new Date(y, mo - 1 + d, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`; };
  document.getElementById("prevMonth").addEventListener("click", () => { month = shift(month, -1); load(); });
  $next.addEventListener("click", () => { month = shift(month, 1); load(); });

  async function load() {
    const [y, m] = month.split("-").map(Number);
    $monthName.textContent = new Date(y, m - 1, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
    $next.disabled = month >= thisMonth;
    $orders.innerHTML = `<p class="muted">Wczytywanie…</p>`;
    try {
      const r = await fetch(`/api/admin/orders?month=${month}`, { headers: { "x-admin": "1" }, cache: "no-store" });
      if (r.status === 401) { location.href = "/admin/login"; return; }
      const body = await r.json();
      if (!r.ok) throw new Error(body.error);
      orders = body.orders;
      renderAll();
    } catch (e) {
      $orders.innerHTML = `<p class="emptycat">Nie udało się wczytać zamówień. Odśwież stronę.</p>`;
    }
  }

  function card(o) {
    return `<article class="order" data-id="${o.id}">
      <h3>${esc(o.company)}</h3>
      <div class="when">Dostawa: ${esc(day(o.delivery))}${o.time ? `, od ${esc(o.time)}` : ""}</div>
      <div class="meta">
        ${o.phone ? `<span>📞 <a href="tel:${esc(o.phone.replace(/\s/g, ""))}">${esc(o.phone)}</a></span>` : ""}
        <span>Złożone: ${esc(stamp(o.createdAt))}</span>
      </div>
      ${o.note ? `<p class="note">💬 ${esc(o.note)}</p>` : ""}
      <table>${o.items.map(i => `<tr><td>${esc(i.name)}${i.note ? `<small>${esc(i.note)}</small>` : ""}</td><td class="qty">${num(i.qty)} ${esc(unit(i.unit, i.qty))}</td></tr>`).join("")}</table>
      ${o.editedAt ? `<p class="edited">Zmieniane: ${esc(stamp(o.editedAt))}</p>` : ""}
      <div class="tools">
        <button type="button" data-oact="edit" data-id="${o.id}">✏️ Zmień zamówienie</button>
        <button type="button" class="del" data-oact="del" data-id="${o.id}">Usuń zamówienie</button>
      </div>
    </article>`;
  }

  // ---- editing ----
  const itemRow = i => `<div class="oitem" data-id="${esc(i.id)}" data-name="${esc(i.name)}" data-unit="${esc(i.unit)}">
      <span class="oname">${esc(i.name)}</span>
      <label class="oqty"><input type="text" inputmode="decimal" value="${esc(String(i.qty).replace(".", ","))}" data-i="qty" aria-label="Ilość"> ${esc(UNIT_SHORT[i.unit] || i.unit)}</label>
      <input type="text" value="${esc(i.note)}" data-i="note" maxlength="200" placeholder="uwagi (opcjonalnie)" aria-label="Uwagi do produktu">
      <button type="button" class="ox" data-oact="rmitem" aria-label="Usuń z zamówienia" title="Usuń z zamówienia">✕</button>
    </div>`;

  async function edit(o) {
    if (!catalog) catalog = (await (await fetch("/api/products", { cache: "no-store" })).json()).products;
    const el = $orders.querySelector(`.order[data-id="${o.id}"]`);
    el.classList.add("editing");
    el.innerHTML = `
      <div class="oform">
        <label>Firma / lokal<input type="text" data-o="company" value="${esc(o.company)}" maxlength="120"></label>
        <label>Telefon<input type="text" data-o="phone" value="${esc(o.phone)}" maxlength="30" inputmode="tel"></label>
        <label>Dzień dostawy<input type="date" data-o="delivery" value="${esc(o.delivery)}"></label>
        <label>Od godziny<input type="time" data-o="time" value="${esc(o.time)}"></label>
        <label class="wide">Uwagi do zamówienia<textarea data-o="note" maxlength="1000" rows="2">${esc(o.note)}</textarea></label>
      </div>
      <h4>Produkty</h4>
      <div class="oitems">${o.items.map(itemRow).join("")}</div>
      <label class="oadd">Dodaj produkt<select data-oact="additem"><option value="">— wybierz —</option>${catalog.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>
      <div class="tools">
        <button type="button" class="primary" data-oact="save" data-id="${o.id}">Zapisz zmiany</button>
        <button type="button" data-oact="cancel">Anuluj</button>
      </div>`;
    el.querySelector("[data-o=company]").focus();
  }

  async function save(o, el, btn) {
    const val = k => el.querySelector(`[data-o=${k}]`).value;
    const items = [...el.querySelectorAll(".oitem")].map(r => ({ id: r.dataset.id, qty: Number(r.querySelector("[data-i=qty]").value.replace(",", ".")), note: r.querySelector("[data-i=note]").value }));
    if (items.some(i => !(i.qty > 0))) return toast("Wpisz ilość większą od zera (albo usuń produkt ✕).");
    if (!items.length) return toast("Zamówienie musi mieć choć jeden produkt. Żeby usunąć całe zamówienie, użyj „Usuń zamówienie”.");
    btn.disabled = true; btn.textContent = "Zapisuję…";
    try {
      const r = await fetch(`/api/admin/orders/${monthOf(o)}/${o.id}`, { method: "PUT", headers: { "x-admin": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ company: val("company"), phone: val("phone"), delivery: val("delivery"), time: val("time"), note: val("note"), items }) });
      if (r.status === 401) { location.href = "/admin/login"; return; }
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || `Błąd ${r.status}`);
      orders[orders.indexOf(o)] = body;
      renderAll();
      toast("Zapisano ✓");
    } catch (e) {
      toast(`Nie zapisano: ${e.message}`);
      btn.disabled = false; btn.textContent = "Zapisz zmiany";
    }
  }

  async function remove(o) {
    if (!confirm(`Na pewno usunąć zamówienie od „${o.company}” (dostawa ${day(o.delivery)})?`)) return;
    try {
      const r = await fetch(`/api/admin/orders/${monthOf(o)}/${o.id}`, { method: "DELETE", headers: { "x-admin": "1" } });
      if (r.status === 401) { location.href = "/admin/login"; return; }
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Błąd ${r.status}`);
      orders = orders.filter(x => x !== o);
      renderAll();
      toast("Zamówienie usunięte.");
    } catch (e) { toast(`Nie usunięto: ${e.message}`); }
  }

  $orders.addEventListener("click", e => {
    const b = e.target.closest("[data-oact]"); if (!b || b.tagName === "SELECT") return;
    const el = b.closest(".order"), o = orders.find(x => x.id === el?.dataset.id);
    const act = b.dataset.oact;
    if (act === "edit") edit(o);
    if (act === "del") remove(o);
    if (act === "cancel") renderAll();
    if (act === "rmitem") b.closest(".oitem").remove();
    if (act === "save") save(o, el, b);
  });
  $orders.addEventListener("change", e => {
    if (e.target.dataset.oact !== "additem" || !e.target.value) return;
    const el = e.target.closest(".order"), p = catalog.find(x => x.id === e.target.value);
    e.target.value = "";
    const existing = el.querySelector(`.oitem[data-id="${CSS.escape(p.id)}"] [data-i=qty]`);
    if (existing) { existing.focus(); existing.select(); return toast(`„${p.name}” już jest w zamówieniu – zmień ilość.`); }
    el.querySelector(".oitems").insertAdjacentHTML("beforeend", itemRow({ id: p.id, name: p.name, unit: p.unit, qty: 1, note: "" }));
    const q = el.querySelector(`.oitem[data-id="${CSS.escape(p.id)}"] [data-i=qty]`); q.focus(); q.select();
  });

  // Light / dark switch (same setting as the website).
  const $theme = document.getElementById("themebtn");
  const syncTheme = () => {
    const dark = document.documentElement.dataset.theme === "dark";
    $theme.textContent = dark ? "☀️" : "🌙";
    $theme.title = $theme.ariaLabel = dark ? "Jasny wygląd" : "Ciemny wygląd";
  };
  $theme.addEventListener("click", () => { window.siteTheme?.set(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); syncTheme(); });
  new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  syncTheme();

  show();
})();

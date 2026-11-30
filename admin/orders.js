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
  const thisMonth = new Date().toISOString().slice(0, 7);
  let month = thisMonth;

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
      const body = await r.json();
      if (!r.ok) throw new Error(body.error);
      $orders.innerHTML = body.orders.length ? body.orders.map(card).join("") : `<p class="emptycat">W tym miesiącu nie było zamówień przez aplikację.</p>`;
    } catch (e) {
      $orders.innerHTML = `<p class="emptycat">Nie udało się wczytać zamówień. Odśwież stronę.</p>`;
    }
  }

  function card(o) {
    return `<article class="order">
      <h3>${esc(o.company)}</h3>
      <div class="when">Dostawa: ${esc(day(o.delivery))}${o.time ? `, od ${esc(o.time)}` : ""}</div>
      <div class="meta">
        ${o.phone ? `<span>📞 <a href="tel:${esc(o.phone.replace(/\s/g, ""))}">${esc(o.phone)}</a></span>` : ""}
        <span>Złożone: ${esc(stamp(o.createdAt))}</span>
      </div>
      ${o.note ? `<p class="note">💬 ${esc(o.note)}</p>` : ""}
      <table>${o.items.map(i => `<tr><td>${esc(i.name)}${i.note ? `<small>${esc(i.note)}</small>` : ""}</td><td class="qty">${num(i.qty)} ${esc(unit(i.unit, i.qty))}</td></tr>`).join("")}</table>
    </article>`;
  }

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

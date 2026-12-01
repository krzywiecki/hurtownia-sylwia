/* Hurtownia Sylwia – client ordering PWA. Catalog from /api/products, orders sent to /api/orders
   (e-mailed to the shop); order history stays on the device. */
(async () => {
  "use strict";

  const KEY = { orders: "sylwia.orders.v1", cart: "sylwia.cart.v1", profile: "sylwia.profile.v1", catalog: "sylwia.catalog.v1" };

  // ---------- catalog (managed in /admin) ----------
  let catalog;
  try {
    const r = await fetch("/api/products", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    catalog = await r.json();
    try { localStorage.setItem(KEY.catalog, JSON.stringify(catalog)); } catch { /* storage unavailable */ }
  } catch {
    try { catalog = JSON.parse(localStorage.getItem(KEY.catalog)); } catch { /* none saved */ }
  }
  if (!catalog?.products) {
    document.getElementById("view").innerHTML = `<h1>Brak połączenia</h1><p class="muted">Nie udało się wczytać listy produktów. Sprawdź internet i odśwież stronę albo zadzwoń: <a href="tel:+48782272727">782 272 727</a>.</p>`;
    return;
  }
  const PRODUCTS = catalog.products, CATEGORIES = catalog.categories;

  const byId = Object.fromEntries(PRODUCTS.map(p => [p.id, p]));
  const $view = document.getElementById("view");
  const $bar = document.getElementById("cartbar");
  const $sheet = document.getElementById("sheet");
  const $toast = document.getElementById("toast");

  // ---------- storage ----------
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

  let orders = load(KEY.orders, []);          // newest first
  let cart = load(KEY.cart, { items: {}, delivery: null, time: "8:00", note: "" });
  let profile = { company: "", phone: "", ...load(KEY.profile, {}) };
  const persistCart = () => { save(KEY.cart, cart); renderBar(); };

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = n => Number(n).toLocaleString("pl-PL", { maximumFractionDigits: 2 });
  const unitLabel = (u, q) => {
    if (u === "karton") return q === 1 ? "karton" : (q % 10 >= 2 && q % 10 <= 4 && (q % 100 < 10 || q % 100 >= 20) ? "kartony" : "kartonów");
    if (u === "doniczka") return q === 1 ? "doniczka" : (q % 10 >= 2 && q % 10 <= 4 && (q % 100 < 10 || q % 100 >= 20) ? "doniczki" : "doniczek");
    if (u === "pęczek") return q === 1 ? "pęczek" : (q % 10 >= 2 && q % 10 <= 4 && (q % 100 < 10 || q % 100 >= 20) ? "pęczki" : "pęczków");
    return u;
  };
  const qtyText = (q, u) => `${num(q)} ${unitLabel(u, q)}`;
  const pic = (p, extra = "") => `<div class="pic ${extra}">${p.img ? `<img src="${p.img}" alt="" loading="lazy">` : `<span aria-hidden="true">${p.emoji}</span>`}${p.peeled && !extra ? '<span class="peeled">obrane</span>' : ""}</div>`;
  const cartLines = () => Object.entries(cart.items).filter(([id]) => byId[id]);
  const toast = msg => { $toast.textContent = msg; $toast.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("show"), 2200); };

  const dayName = d => d.toLocaleDateString("pl-PL", { weekday: "long" });
  const dateShort = d => d.toLocaleDateString("pl-PL", { day: "numeric", month: "long" });
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fromIso = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const workday = d => d.getDay() % 6 !== 0; // Mon–Fri, deliveries only on business days
  const addDays = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };

  // ---------- "smart" memory: built from saved orders ----------
  function memory() {
    const last = {}, count = {};
    for (const o of orders) {               // newest first → first hit is the latest qty
      for (const it of o.items) {
        if (!(it.id in last)) last[it.id] = it;
        count[it.id] = (count[it.id] || 0) + 1;
      }
    }
    const favourites = Object.keys(count).filter(id => byId[id]).sort((a, b) => count[b] - count[a]);
    return { last, count, favourites };
  }

  function loadOrderIntoCart(order) {
    cart.items = {};
    for (const it of order.items) if (byId[it.id]) cart.items[it.id] = { qty: it.qty, note: it.note || "" };
    persistCart();
  }

  // ---------- router ----------
  let catState = { cat: null, q: "" };
  let justSent = null;
  function route() {
    const h = location.hash.replace(/^#\/?/, "");
    const [page, arg] = h.split("/");
    if (page === "katalog") renderCatalog();
    else if (page === "koszyk") renderCart();
    else if (page === "zamowienie" && arg) renderOrder(arg);
    else renderHome();
    renderBar();
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

  // ---------- views ----------
  function renderHome() {
    const last = orders[0];
    const hello = profile.company ? `Dzień dobry, ${esc(profile.company)}!` : "Dzień dobry!";
    let html = `<h1>${hello}</h1><p class="muted">Co dziś zamawiamy?</p>`;

    if (last) {
      const shown = last.items.slice(0, 6);
      html += `<section class="card repeat stack">
        <div class="label">Twoje ostatnie zamówienie</div>
        <div class="muted small">${dateShort(new Date(last.createdAt))} · ${last.items.length} poz.</div>
        <ul>${shown.map(it => `<li><span>${esc(byId[it.id]?.name || it.name)}</span><b>${qtyText(it.qty, it.unit)}</b></li>`).join("")}
        ${last.items.length > shown.length ? `<li class="muted"><span>…i ${last.items.length - shown.length} więcej</span></li>` : ""}</ul>
        <button class="btn btn-green" data-act="repeat" data-id="${last.id}">↻ Zamów to samo</button>
        <p class="muted small" style="margin:0">Ilości możesz zmienić przed wysłaniem.</p>
      </section>`;
    }

    html += `<div class="stack" style="margin-top:16px">
      <a href="#/katalog" class="btn ${last ? "btn-ghost" : "btn-red"}">${cartLines().length ? "Dokończ zamówienie" : "+ Nowe zamówienie"}</a>
    </div>`;

    if (orders.length) {
      html += `<h2>Historia zamówień</h2>` + orders.slice(0, 15).map(o => `
        <a class="card history-item" href="#/zamowienie/${o.id}">
          <div><div class="when">${dateShort(new Date(o.createdAt))}</div>
          <div class="muted small">${o.items.length} poz. · dostawa ${dayName(fromIso(o.delivery))} ${dateShort(fromIso(o.delivery))}</div></div>
          <span class="chev" aria-hidden="true">›</span>
        </a>`).join("");
    } else {
      html += `<p class="muted center" style="margin-top:28px">Twoje zamówienia pojawią się tutaj.<br>Następnym razem wystarczy jedno kliknięcie, żeby zamówić to samo.</p>`;
    }
    const th = window.siteTheme ? siteTheme.get() : "light";
    html += `<div class="theme"><div class="muted small">Motyw</div><div class="seg" role="group" aria-label="Motyw aplikacji">
      ${[["light", "Jasny"], ["dark", "Ciemny"], ["system", "Systemowy"]].map(([v, l]) =>
        `<button type="button" data-theme-set="${v}" aria-pressed="${th === v}">${l}</button>`).join("")}
    </div></div>`;
    $view.innerHTML = html;
  }

  function renderCatalog() {
    const mem = memory();
    const cats = [...(mem.favourites.length ? [{ id: "fav", name: "Twoje produkty", icon: "⭐" }] : []), ...CATEGORIES];
    if (!catState.cat || !cats.some(c => c.id === catState.cat)) catState.cat = cats[0].id;

    const showBanner = !cartLines().length && orders.length;
    $view.innerHTML = `
      <div class="searchbar">
        <input class="search" type="search" placeholder="Szukaj, np. pomidor" value="${esc(catState.q)}" aria-label="Szukaj produktu" enterkeyhint="search">
        <div class="cats" role="toolbar" aria-label="Kategorie">${cats.map(c =>
          `<button class="cat" data-cat="${c.id}" aria-pressed="${c.id === catState.cat}">${c.icon} ${c.name}</button>`).join("")}</div>
      </div>
      ${showBanner ? `<div class="banner"><p>Zacząć od ostatniego zamówienia? Wczytamy te same produkty i ilości.</p>
        <button class="btn btn-green" data-act="repeat" data-id="${orders[0].id}">↻ Wczytaj ostatnie</button></div>` : ""}
      <div class="grid" id="grid"></div>`;
    const input = $view.querySelector(".search");
    input.addEventListener("input", () => { catState.q = input.value; drawGrid(); });
    drawGrid();

    function drawGrid() {
      const q = catState.q.trim().toLowerCase();
      let list;
      if (q) list = PRODUCTS.filter(p => p.name.toLowerCase().includes(q));
      else if (catState.cat === "fav") list = mem.favourites.map(id => byId[id]);
      else list = PRODUCTS.filter(p => p.cat === catState.cat);
      const grid = document.getElementById("grid");
      grid.innerHTML = list.length ? list.map(p => {
        const inCart = cart.items[p.id];
        const last = mem.last[p.id];
        return `<button class="tile${inCart ? " in" : ""}" data-prod="${p.id}">
          ${pic(p)}
          ${inCart ? `<span class="qty-badge">${qtyText(inCart.qty, p.unit)}</span>` : ""}
          <div class="tile-body">
            <div class="tile-name">${esc(p.name)}</div>
            ${last && !inCart ? `<div class="tile-last">Ostatnio: ${qtyText(last.qty, p.unit)}</div>` : ""}
          </div></button>`;
      }).join("") : `<p class="empty" style="grid-column:1/-1">Nie znaleźliśmy „${esc(catState.q)}”.<br>Zadzwoń – sprawdzimy, czy mamy.</p>`;
    }
    renderCatalog.redraw = drawGrid;
  }

  function renderCart() {
    const lines = cartLines();
    if (!lines.length) {
      $view.innerHTML = `<a href="#/katalog" class="back">‹ Produkty</a><h1>Koszyk</h1>
        <p class="empty">Koszyk jest pusty.</p><a href="#/katalog" class="btn btn-red">Wybierz produkty</a>`;
      return;
    }
    const opts = [];
    for (let n = 1; opts.length < 5; n++) { const d = addDays(n); if (workday(d)) opts.push(d); }
    if (!cart.delivery || fromIso(cart.delivery) < addDays(1) || !workday(fromIso(cart.delivery))) cart.delivery = iso(opts[0]);
    const chosenIsPreset = opts.some(d => iso(d) === cart.delivery);
    const hours = ["6:00", "7:00", "8:00", "9:00", "10:00", "12:00", "14:00"];

    $view.innerHTML = `<a href="#/katalog" class="back">‹ Dodaj produkty</a>
      <h1>Twoje zamówienie</h1>
      <p class="muted small" style="margin-top:0">Dotknij pozycji, żeby zmienić ilość.</p>
      ${lines.map(([id, it]) => { const p = byId[id]; return `
        <div class="line" data-prod="${id}" role="button" tabindex="0" aria-label="Zmień: ${esc(p.name)}">
          ${pic(p, "sm")}
          <div class="line-main">
            <div class="line-name">${esc(p.name)}</div>
            ${it.note ? `<div class="line-note">${esc(it.note)}</div>` : ""}
          </div>
            <div class="line-row">
              <div class="stepper">
                <button class="stp" data-act="dec" data-id="${id}" aria-label="Mniej: ${esc(p.name)}" ${it.qty - 1 <= 0 ? "disabled" : ""}>−</button>
                <b class="line-qty">${qtyText(it.qty, p.unit)}</b>
                <button class="stp" data-act="inc" data-id="${id}" aria-label="Więcej: ${esc(p.name)}">+</button>
              </div>
            </div>
          <button class="line-del" data-act="del" data-id="${id}" aria-label="Usuń: ${esc(p.name)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm4 2v8h2v-8zm4 0v8h2v-8z"/></svg>
          </button>
        </div>`; }).join("")}

      <a href="#/katalog" class="btn btn-ghost add-more">+ Dodaj produkty</a>

      <label class="field"><span>Dzień dostawy</span></label>
      <div class="seg">${opts.map((d, i) => `<button data-day="${iso(d)}" aria-pressed="${iso(d) === cart.delivery}">${iso(d) === iso(addDays(1)) ? "Jutro" : dayName(d)}<small>${d.getDate()}.${String(d.getMonth() + 1).padStart(2, "0")}</small></button>`).join("")}</div>
      <label class="field"><span>…lub inny dzień</span><input type="date" id="dday" min="${iso(addDays(1))}" value="${chosenIsPreset ? "" : cart.delivery}"></label>
      <label class="field"><span>Od której godziny ktoś będzie na miejscu?</span>
        <select id="dtime">${hours.map(h => `<option ${h === cart.time ? "selected" : ""}>${h}</option>`).join("")}</select></label>
      <label class="field"><span>Uwagi do zamówienia</span><textarea id="dnote" rows="2" placeholder="np. wejście od zaplecza">${esc(cart.note)}</textarea></label>
      <label class="field"><span>Nazwa lokalu / firmy</span><input id="dcomp" autocomplete="organization" placeholder="np. Berlin Doner Kebap, Galeria Piastów" value="${esc(profile.company)}" required></label>
      <label class="field"><span>Telefon do kontaktu <small class="muted">(opcjonalnie)</small></span><input id="dphone" type="tel" autocomplete="tel" placeholder="np. 600 100 200" value="${esc(profile.phone)}"></label>

      <div class="price-note"><b>Ceny ustalamy indywidualnie</b> – każdy klient ma swój cennik.</div>
      <button class="btn btn-red" data-act="submit" style="margin-top:12px">Wyślij zamówienie ✓</button>
      <button class="btn btn-light" data-act="clear" style="margin-top:10px">Wyczyść koszyk</button>`;

    // Typing a date fires "change" for every digit (year 0002, 0020…) – accept only a real, future date
    // and don't re-render while typing, or the field would be cleared.
    const $dday = $view.querySelector("#dday");
    const validDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= iso(addDays(1)) && v <= iso(addDays(365)) && workday(fromIso(v));
    $dday.addEventListener("change", () => {
      if (!validDay($dday.value)) return;
      cart.delivery = $dday.value; persistCart();
      $view.querySelectorAll("[data-day]").forEach(b => b.setAttribute("aria-pressed", b.dataset.day === cart.delivery));
    });
    $dday.addEventListener("blur", () => { if ($dday.value && !validDay($dday.value)) { toast("Dostawy od poniedziałku do piątku, od jutra"); renderCart(); } });
    $view.querySelector("#dtime").addEventListener("change", e => { cart.time = e.target.value; persistCart(); });
    $view.querySelector("#dnote").addEventListener("input", e => { cart.note = e.target.value; persistCart(); });
    $view.querySelector("#dcomp").addEventListener("input", e => { profile.company = e.target.value.trim(); save(KEY.profile, profile); });
    $view.querySelector("#dphone").addEventListener("input", e => { profile.phone = e.target.value.trim(); save(KEY.profile, profile); });
  }

  function renderOrder(id) {
    const o = orders.find(x => x.id === id);
    if (!o) { location.hash = "#/"; return; }
    const fresh = justSent === id;
    const d = fromIso(o.delivery);
    $view.innerHTML = `${fresh ? `<div class="done-icon" aria-hidden="true">✓</div><h1 class="center">Zamówienie wysłane!</h1>
        <p class="center muted">Dziękujemy. Dostawa: <b>${dayName(d)} ${dateShort(d)}</b>, od godz. ${o.time}.</p>`
      : `<a href="#/" class="back">‹ Start</a><h1>Zamówienie z ${dateShort(new Date(o.createdAt))}</h1>
        <p class="muted" style="margin-top:0">Dostawa: ${dayName(d)} ${dateShort(d)}, od godz. ${o.time}</p>`}
      <div class="card">${o.items.map(it => `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed var(--line)">
        <span>${esc(it.name)}${it.note ? `<br><i class="muted small">${esc(it.note)}</i>` : ""}</span><b style="white-space:nowrap">${qtyText(it.qty, it.unit)}</b></div>`).join("")}
        ${o.note ? `<p class="muted small" style="margin:10px 0 0">Uwagi: ${esc(o.note)}</p>` : ""}
        <p class="muted small" style="margin:10px 0 0">Ceny wg Twojego indywidualnego cennika – kwota na fakturze.</p>
      </div>
      <div class="stack" style="margin-top:16px">
        <button class="btn btn-green" data-act="repeat" data-id="${o.id}">↻ Zamów to samo jeszcze raz</button>
        <a href="#/" class="btn btn-ghost">Wróć na start</a>
      </div>`;
    justSent = null;
  }

  function renderBar() {
    const lines = cartLines();
    const onCart = /^#\/koszyk/.test(location.hash) || /^#\/zamowienie/.test(location.hash);
    if (!lines.length || onCart) { $bar.hidden = true; return; }
    $bar.hidden = false;
    $bar.innerHTML = `<span>Koszyk: ${lines.length} poz.</span><span class="go">Dalej ›</span>`;
  }

  // ---------- quantity sheet ----------
  function openSheet(id) {
    const p = byId[id];
    const mem = memory();
    const last = mem.last[id];
    const cur = cart.items[id];
    let val = cur ? String(cur.qty).replace(".", ",") : "";
    const steps = p.unit === "kg" ? [1, 5, 10, 25] : [1, 2, 5, 10];

    $sheet.innerHTML = `<div class="sheet-inner">
      <div class="sheet-head">${pic(p, "sm")}<div><h3>${esc(p.name)}</h3><div class="muted">w ${p.unit === "kg" ? "kilogramach" : p.unit === "l" ? "litrach" : "sztukach / opakowaniach"}</div></div>
        <button class="sheet-close" data-s="close" aria-label="Zamknij">×</button></div>
      <label class="display"><input class="num" id="snum" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0" aria-label="Ilość"><span class="unit" id="sunit"></span></label>
      ${last ? `<div class="chips"><button class="chip chip-last" data-s="set" data-v="${last.qty}">Jak ostatnio: ${qtyText(last.qty, p.unit)}</button></div>` : ""}
      <div class="steps">
        ${[...steps].reverse().map(s => `<button class="step step-minus" data-s="add" data-v="-${s}" aria-label="Odejmij ${s}">−${s}</button>`).join("")}
        ${steps.map(s => `<button class="step" data-s="add" data-v="${s}" aria-label="Dodaj ${s}">+${s}</button>`).join("")}
      </div>
      <div class="keypad">${["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "⌫"].map(k =>
        `<button class="key" data-s="key" data-v="${k}" ${k === "⌫" ? 'aria-label="Usuń cyfrę"' : ""}>${k}</button>`).join("")}</div>
      <input class="note-in" id="snote" placeholder="Uwagi, np. może być II klasa" value="${esc(cur?.note ?? (last?.note || ""))}">
      <div class="sheet-actions">
        ${cur ? `<button class="btn btn-remove" data-s="remove">Usuń</button>` : "<span></span>"}
        <button class="btn btn-green" data-s="ok" id="sok"></button>
      </div></div>`;
    if (!cur) $sheet.querySelector(".sheet-actions").style.gridTemplateColumns = "1fr";

    let fresh = !!cur;            // first key press replaces the existing amount
    const $num = $sheet.querySelector("#snum");
    const parsed = () => parseFloat(val.replace(",", ".")) || 0;
    const draw = (fromInput) => {
      if (!fromInput) $num.value = val;
      $sheet.querySelector("#sunit").textContent = unitLabel(p.unit, parsed());
      const ok = $sheet.querySelector("#sok");
      ok.textContent = parsed() > 0 ? (cur ? "Zapisz" : "Dodaj do zamówienia") : (cur ? "Usuń z zamówienia" : "Wpisz ilość");
      ok.disabled = !cur && parsed() <= 0;
      ok.style.opacity = ok.disabled ? .5 : 1;
    };
    draw();
    $num.addEventListener("focus", () => { $num.select(); fresh = false; });
    $num.addEventListener("input", () => {
      let v = $num.value.replace(".", ",").replace(/[^0-9,]/g, "");
      const i = v.indexOf(","); if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/,/g, "").slice(0, 2);
      val = v.slice(0, 7); if ($num.value !== val) $num.value = val;
      draw(true);
    });
    $num.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $sheet.querySelector("#sok").click(); } });

    $sheet.onclick = e => {
      if (e.target === $sheet) return close();
      const b = e.target.closest("[data-s]"); if (!b) return;
      const a = b.dataset.s, v = b.dataset.v;
      if (a === "close") return close();
      if (a === "key") {
        if (fresh) { val = ""; fresh = false; }
        if (v === "⌫") val = val.slice(0, -1);
        else if (v === ",") { if (!val.includes(",")) val = (val || "0") + ","; }
        else if (val.length < 6) val = val === "0" ? v : val + v;
      }
      if (a === "add" || a === "set") fresh = false;
      if (a === "add") { const n = +(parsed() + +v).toFixed(2); val = n > 0 ? String(n).replace(".", ",") : ""; }
      if (a === "set") val = String(v).replace(".", ",");
      if (a === "remove") { delete cart.items[id]; persistCart(); toast(`Usunięto: ${p.name}`); return close(true); }
      if (a === "ok") {
        const q = parsed();
        if (q > 0) { cart.items[id] = { qty: q, note: $sheet.querySelector("#snote").value.trim() }; toast(`${p.name}: ${qtyText(q, p.unit)}`); }
        else delete cart.items[id];
        persistCart(); return close(true);
      }
      draw();
    };
    function close(changed) {
      $sheet.close();
      if (changed) { if (location.hash.startsWith("#/koszyk")) renderCart(); else renderCatalog.redraw?.(); }
    }
    $sheet.showModal();
    $sheet.querySelector(".sheet-close").focus({ preventScroll: true }); // don't pop the keyboard on open
  }

  document.addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".line[data-prod]")) { e.preventDefault(); openSheet(e.target.dataset.prod); }
  });

  // ---------- global clicks ----------
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-prod],[data-cat],[data-act],[data-day]");
    if (!t || $sheet.contains(t)) return;
    if (t.dataset.prod) return openSheet(t.dataset.prod);
    if (t.dataset.cat) { catState = { cat: t.dataset.cat, q: "" }; return renderCatalog(); }
    if (t.dataset.day) { cart.delivery = t.dataset.day; persistCart(); return renderCart(); }
    const act = t.dataset.act;
    if (act === "repeat") {
      const o = orders.find(x => x.id === t.dataset.id);
      if (o) { loadOrderIntoCart(o); toast("Wczytano poprzednie zamówienie"); location.hash = "#/koszyk"; }
    }
    if (act === "inc" || act === "dec") {
      const it = cart.items[t.dataset.id]; if (!it) return;
      const n = +(it.qty + (act === "inc" ? 1 : -1)).toFixed(2);
      if (n > 0) {
        it.qty = n; persistCart();
        // update just this row (re-rendering the basket would reload the photos and make them blink)
        const p = byId[t.dataset.id], row = t.closest(".line");
        row.querySelector(".line-qty").textContent = qtyText(n, p.unit);
        row.querySelector('[data-act="dec"]').disabled = n - 1 <= 0;
      }
      return;
    }
    if (act === "del") {
      const p = byId[t.dataset.id];
      delete cart.items[t.dataset.id]; persistCart(); toast(`Usunięto: ${p.name}`);
      if (!cartLines().length) return renderCart();
      t.closest(".line").remove();   // remove in place – no re-render, no blinking photos
      return;
    }
    if (act === "clear" && confirm("Wyczyścić cały koszyk?")) { cart.items = {}; persistCart(); renderCart(); }
    if (act === "submit") submit(t);
  });

  async function submit(btn) {
    const lines = cartLines();
    if (!lines.length || btn.disabled) return;
    if (!profile.company) {
      toast("Podaj nazwę lokalu / firmy");
      const f = $view.querySelector("#dcomp"); f.scrollIntoView({ block: "center" }); f.focus();
      return;
    }
    const o = {
      createdAt: new Date().toISOString(),
      company: profile.company, phone: profile.phone,
      delivery: cart.delivery, time: cart.time, note: cart.note.trim(),
      items: lines.map(([id, it]) => ({ id, name: byId[id].name, unit: byId[id].unit, qty: it.qty, note: it.note })),
    };
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = "Wysyłanie…";
    try {
      const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(res.error || "Nie udało się wysłać zamówienia.");
      o.id = res.id;
    } catch (e) {
      btn.disabled = false; btn.textContent = label;
      alert(e instanceof TypeError ? "Brak połączenia z internetem. Koszyk jest zapisany – spróbuj za chwilę." : e.message);
      return;
    }
    o.status = "wysłane";
    orders.unshift(o);
    save(KEY.orders, orders);
    cart = { items: {}, delivery: null, time: cart.time, note: "" };
    persistCart();
    justSent = o.id;
    location.hash = `#/zamowienie/${o.id}`;
  }

  // ---------- PWA ----------
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

  // Install: no custom UI – Chrome on Android shows its own install bar (we don't intercept beforeinstallprompt).

  route();
})();

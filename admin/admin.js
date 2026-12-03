/* Admin: edit departments and products (photo, name, unit, department, order).
   Changes save automatically to products.json. */
(() => {
  "use strict";
  const $list = document.getElementById("list");
  const $cats = document.getElementById("cats");
  const $catTools = document.getElementById("cattools");
  const $file = document.getElementById("file");
  const $toast = document.getElementById("toast");
  const $status = document.getElementById("status");
  const UNIT_LABEL = { kg: "kilogramy (kg)", karton: "kartony", szt: "sztuki", "opak.": "opakowania", "pęczek": "pęczki", doniczka: "doniczki", l: "litry (l)" };

  let units = [];
  let cats = [];          // working copy of departments
  let products = [];      // working copy of products
  let cat = null;         // department being shown
  let photoFor = null;    // product key waiting for a file
  let seq = 0;            // local keys for rows (new products have no id yet)
  let timer = null, saving = false, again = false;
  let saved = "";         // JSON of what was last saved successfully

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const slug = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 34) || "dzial";
  const toast = msg => {
    $toast.textContent = msg; $toast.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("show"), 5000);
  };
  const status = (text, kind = "") => { $status.textContent = text; $status.className = `status ${kind}`; };
  const api = async (url, opts = {}) => {
    const r = await fetch(url, { ...opts, headers: { "x-admin": "1", ...(opts.headers || {}) } });
    if (r.status === 401) { location.href = "/admin/login"; throw new Error("Zaloguj się ponownie."); }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `Błąd ${r.status}`);
    return body;
  };
  const withKeys = list => list.map(p => ({ ...p, _k: ++seq }));
  const strip = list => list.map(({ _k, ...p }) => p);
  const payload = () => ({ categories: cats, products: strip(products) });
  const dirty = () => JSON.stringify(payload()) !== saved;
  const byKey = k => products.find(p => p._k === +k);
  const catName = id => cats.find(c => c.id === id)?.name || "";
  const inCat = id => products.filter(p => p.cat === id);

  // ---- autosave ----
  function changed(delay = 800) {
    clearTimeout(timer);
    if (!dirty()) return status("Zapisano ✓", "ok");
    status("Zapisuję…");
    timer = setTimeout(save, delay);
  }
  async function save() {
    if (saving) { again = true; return; }
    if (products.some(p => !p.name.trim())) return status("Wpisz nazwę produktu", "warn");
    saving = true;
    const sent = payload();
    try {
      const res = await api("/api/admin/products", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent) });
      saved = JSON.stringify(sent);
      // Keep what the user typed meanwhile; only take server-given ids for new products.
      res.products.forEach((p, i) => { if (products[i] && !products[i].id) products[i].id = p.id; });
      if (dirty()) again = true; else status("Zapisano ✓", "ok");
    } catch (err) {
      status("Nie zapisano!", "warn");
      toast(`Nie udało się zapisać: ${err.message}. Spróbujemy ponownie.`);
      clearTimeout(timer); timer = setTimeout(save, 5000);
    } finally {
      saving = false;
      if (again) { again = false; save(); }
    }
  }

  async function load() {
    const data = await api("/api/admin/products", { cache: "no-store" });
    units = data.units;
    cats = data.categories;
    products = withKeys(data.products);
    saved = JSON.stringify(payload());
    cat = cats[0]?.id;
    render();
    status("Zapisano ✓", "ok");
  }

  // ---- rendering ----
  function render() {
    $cats.innerHTML = cats.map(c =>
      `<button type="button" data-cat="${c.id}" aria-pressed="${c.id === cat}">${esc(c.name)} <span>${inCat(c.id).filter(p => !p.hidden).length}</span></button>`).join("")
      + `<button type="button" class="newcat" data-act="newcat">+ Nowy dział</button>`;
    const empty = !inCat(cat).length;
    $catTools.innerHTML = `<button type="button" data-act="renamecat">✏️ Zmień nazwę działu</button>
      <button type="button" data-act="delcat" ${empty ? "" : 'disabled title="Najpierw przenieś lub usuń produkty z tego działu"'}>Usuń dział</button>
      ${empty ? "" : `<span class="tip">Kolejność zmienisz strzałkami albo przeciągając za <b>⠿</b>. Żeby przenieść produkt do innego działu, upuść go na nazwie działu u góry.</span>`}`;
    const items = inCat(cat);
    $list.innerHTML = `${items.length ? items.map((p, i) => card(p, i === 0, i === items.length - 1)).join("") : `<p class="emptycat">Ten dział jest pusty.</p>`}
      <button type="button" class="add" data-act="add">+ Dodaj nowy produkt do działu „${esc(catName(cat))}”</button>`;
  }

  function card(p, first, last) {
    return `<article class="card${p.hidden && !p.featured ? " is-hidden" : ""}" data-k="${p._k}">
      <button type="button" class="grip" data-grip aria-label="Przeciągnij, aby przesunąć" title="Przeciągnij, aby przesunąć">⠿</button>
      <button type="button" class="pic" data-act="photo">
        ${p.img ? `<img src="${esc(p.img)}" alt="" draggable="false">` : `<span class="nopic">Brak zdjęcia</span>`}
        <span class="hint">📷 ${p.img ? "Zmień zdjęcie" : "Dodaj zdjęcie"}</span></button>
      <div class="fields">
        <label>Nazwa produktu<input type="text" data-f="name" value="${esc(p.name)}" maxlength="80" placeholder="np. Pomidor malinowy"></label>
        <label>Sprzedajemy na<select data-f="unit">${units.map(u => `<option value="${u}" ${u === p.unit ? "selected" : ""}>${UNIT_LABEL[u] || u}</option>`).join("")}</select></label>
        <label>Dział<select data-f="cat">${cats.map(c => `<option value="${c.id}" ${c.id === p.cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <label class="check"><input type="checkbox" data-f="peeled" ${p.peeled ? "checked" : ""}> Produkt obrany (pokaż znaczek „obrane”)</label>
      </div>
      <div class="vis">
        <button type="button" role="switch" data-act="hide" aria-checked="${!p.hidden}">
          <span class="sw" aria-hidden="true"></span>
          <span class="vtxt"><b>Dostępny do zamówienia</b><small>${p.hidden ? "Nie ma go w aplikacji do zamówień" : "Klienci mogą go zamówić w aplikacji"}</small></span></button>
        <button type="button" role="switch" data-act="star" aria-checked="${!!p.featured}">
          <span class="sw" aria-hidden="true"></span>
          <span class="vtxt"><b>Widoczny na stronie</b><small>${p.featured ? "Pokazany w asortymencie na stronie" : "Nie ma go w asortymencie na stronie"}</small></span></button>
      </div>
      <div class="tools">
        <button type="button" data-act="up" ${first ? "disabled" : ""}>↑ Wyżej</button>
        <button type="button" data-act="down" ${last ? "disabled" : ""}>↓ Niżej</button>
        ${p.img ? `<button type="button" data-act="nophoto">Usuń zdjęcie</button>` : ""}
        <button type="button" class="del" data-act="del">Usuń produkt</button>
      </div></article>`;
  }

  // ---- product order / department ----
  // Put p right before `before` (a product), or at the end of department `toCat`.
  function place(p, before, toCat) {
    products.splice(products.indexOf(p), 1);
    p.cat = toCat;
    let at = before ? products.indexOf(before) : products.map(x => x.cat).lastIndexOf(toCat) + 1;
    if (at <= 0 && !before) at = products.length;
    products.splice(at, 0, p);
  }
  function moveToCat(p, toCat) {
    if (p.cat === toCat) return;
    place(p, null, toCat);
    render();
    toast(`„${p.name || "Produkt"}” przeniesiono do działu „${catName(toCat)}”.`);
    changed(300);
  }
  function move(p, dir) {
    const same = inCat(p.cat);
    const other = same[same.indexOf(p) + dir];
    if (!other) return;
    const a = products.indexOf(p), b = products.indexOf(other);
    [products[a], products[b]] = [products[b], products[a]];
    render();
    document.querySelector(`.card[data-k="${p._k}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    changed(300);
  }

  // ---- drag & drop (pointer events: works with mouse and touch) ----
  let drag = null;
  $list.addEventListener("pointerdown", e => {
    const grip = e.target.closest("[data-grip]");
    if (!grip || e.button > 0) return;
    e.preventDefault();
    const el = grip.closest(".card"), p = byKey(el.dataset.k);
    const ph = document.createElement("div");
    ph.className = "placeholder";
    el.after(ph);
    el.hidden = true;
    // A small chip follows the finger, so the department bar stays visible.
    const ghost = document.createElement("div");
    ghost.className = "ghost";
    ghost.innerHTML = `${p.img ? `<img src="${esc(p.img)}" alt="">` : ""}<span>${esc(p.name || "Nowy produkt")}</span>`;
    document.body.append(ghost);
    document.body.classList.add("is-dragging");
    drag = { el, ph, ghost, p, y: e.clientY, x: e.clientX, overCat: null };
    position();
    grip.setPointerCapture(e.pointerId);
    drag.scroll = setInterval(autoScroll, 16);
  });
  $list.addEventListener("pointermove", e => {
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY;
    position();
  });
  function position() {
    const { ph, ghost, x, y } = drag;
    ghost.style.transform = `translate(${Math.max(8, Math.min(x + 14, innerWidth - ghost.offsetWidth - 8))}px, ${y + 14}px)`;
    // Over a department button?
    const under = document.elementFromPoint(x, y)?.closest("[data-cat]");
    const over = under && under.dataset.cat !== drag.p.cat ? under.dataset.cat : null;
    if (over !== drag.overCat) {
      $cats.querySelectorAll(".drop").forEach(b => b.classList.remove("drop"));
      if (over) under.classList.add("drop");
      drag.overCat = over;
    }
    if (over) return;
    // Otherwise move the placeholder among the other cards.
    const cards = [...$list.querySelectorAll(".card:not([hidden])")];
    const next = cards.find(c => { const b = c.getBoundingClientRect(); return y < b.top + b.height / 2; });
    if (next) { if (ph.nextElementSibling !== next) next.before(ph); }
    else if (cards.length && ph.previousElementSibling !== cards.at(-1)) cards.at(-1).after(ph);
  }
  function autoScroll() {
    // Scroll up only in the band just below the sticky department bar, so hovering the bar itself is stable.
    const edge = 80, h = window.innerHeight, top = $cats.getBoundingClientRect().bottom;
    const v = drag.y > top && drag.y < top + edge ? -(top + edge - drag.y) / 4 : drag.y > h - edge ? (drag.y - (h - edge)) / 4 : 0;
    if (v) { window.scrollBy(0, v); position(); }
  }
  function endDrag(cancel) {
    if (!drag) return;
    const { ph, ghost, p, overCat } = drag;
    clearInterval(drag.scroll);
    ghost.remove();
    drag = null;
    document.body.classList.remove("is-dragging");
    if (cancel) return render();
    if (overCat) return moveToCat(p, overCat);
    const nextEl = ph.nextElementSibling?.classList.contains("card") ? ph.nextElementSibling : null;
    const before = nextEl ? byKey(nextEl.dataset.k) : null;
    const old = JSON.stringify(products.map(x => x._k));
    place(p, before, p.cat);
    render();
    if (JSON.stringify(products.map(x => x._k)) !== old) changed(300);
    document.querySelector(`.card[data-k="${p._k}"]`)?.scrollIntoView({ block: "nearest" });
  }
  $list.addEventListener("pointerup", () => endDrag(false));
  $list.addEventListener("pointercancel", () => endDrag(true));
  document.addEventListener("keydown", e => { if (e.key === "Escape") endDrag(true); });

  // ---- departments ----
  function askName(title, value = "") {
    const name = (prompt(title, value) || "").trim().slice(0, 40);
    if (name && cats.some(c => c.name.toLowerCase() === name.toLowerCase() && c.id !== cat)) { toast("Taki dział już istnieje."); return ""; }
    return name;
  }
  function onCatAction(act) {
    if (act === "newcat") {
      const name = askName("Nazwa nowego działu (np. Grzyby):");
      if (!name) return;
      let id = slug(name);
      if (id === "fav") id = "fav-1";
      if (cats.some(c => c.id === id)) { let n = 2; while (cats.some(c => c.id === `${id}-${n}`)) n++; id = `${id}-${n}`; }
      cats.push({ id, name, icon: "🛒" });
      cat = id; render(); changed(0);
      toast(`Dodano dział „${name}”. Dodaj do niego produkty albo przeciągnij je tutaj.`);
    }
    if (act === "renamecat") {
      const c = cats.find(x => x.id === cat);
      const name = askName("Nowa nazwa działu:", c.name);
      if (!name || name === c.name) return;
      c.name = name; render(); changed(0);
    }
    if (act === "delcat") {
      if (inCat(cat).length) return toast("Najpierw przenieś lub usuń produkty z tego działu.");
      if (cats.length < 2) return toast("Musi zostać przynajmniej jeden dział.");
      if (!confirm(`Usunąć dział „${catName(cat)}”?`)) return;
      cats = cats.filter(c => c.id !== cat);
      cat = cats[0].id; render(); changed(0);
    }
  }

  // ---- events ----
  $cats.addEventListener("click", e => {
    const a = e.target.closest("[data-act]"); if (a) return onCatAction(a.dataset.act);
    const b = e.target.closest("[data-cat]"); if (!b) return;
    cat = b.dataset.cat; render();
  });
  $catTools.addEventListener("click", e => {
    const a = e.target.closest("[data-act]"); if (a && !a.disabled) onCatAction(a.dataset.act);
  });

  $list.addEventListener("input", e => {
    const f = e.target.dataset.f; if (!f) return;
    const p = byKey(e.target.closest(".card").dataset.k);
    if (f === "cat") { const to = e.target.value; e.target.value = p.cat; return moveToCat(p, to); }
    if (f === "peeled") { if (e.target.checked) p.peeled = true; else delete p.peeled; }
    else p[f] = e.target.value;
    changed(f === "name" ? 1200 : 300);
  });

  $list.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "add") {
      const p = { _k: ++seq, cat, name: "", emoji: "🥬", img: "", unit: "kg" };
      place(p, null, cat);
      render();
      document.querySelector(`.card[data-k="${p._k}"] [data-f=name]`).focus();
      status("Wpisz nazwę produktu", "warn");
      return;
    }
    const p = byKey(b.closest(".card").dataset.k);
    if (act === "hide") {
      if (p.hidden) delete p.hidden; else p.hidden = true;
      render(); changed(0);
      toast(p.hidden ? `„${p.name}” nie jest już dostępny do zamówienia.` : `„${p.name}” znowu można zamówić w aplikacji.`);
    }
    if (act === "star") {
      if (p.featured) delete p.featured; else p.featured = true;
      render(); changed(0);
      toast(p.featured ? `„${p.name}” będzie widoczny na stronie (asortyment).` : `„${p.name}” zniknie ze strony.`);
    }
    if (act === "up") move(p, -1);
    if (act === "down") move(p, 1);
    if (act === "del" && confirm(`Na pewno usunąć „${p.name || "nowy produkt"}”?`)) { products.splice(products.indexOf(p), 1); render(); changed(0); }
    if (act === "nophoto" && confirm("Usunąć zdjęcie tego produktu?")) { p.img = ""; render(); changed(0); }
    if (act === "photo") { photoFor = p._k; $file.value = ""; $file.click(); }
  });

  $file.addEventListener("change", async () => {
    const file = $file.files[0], p = byKey(photoFor);
    if (!file || !p) return;
    const pic = document.querySelector(`.card[data-k="${p._k}"] .pic`);
    pic?.classList.add("busy");
    status("Wgrywam zdjęcie…");
    try {
      const fd = new FormData();
      fd.append("name", p.name || "produkt");
      fd.append("photo", file);
      const { url } = await api("/api/admin/upload", { method: "POST", body: fd });
      p.img = url;
      render();
      changed(0);
    } catch (err) {
      pic?.classList.remove("busy");
      status("");
      toast(err.message);
    }
  });

  window.addEventListener("beforeunload", e => { if (cats.length && (dirty() || saving)) { e.preventDefault(); e.returnValue = ""; } });

  load().catch(() => { $list.innerHTML = `<p>Nie udało się wczytać produktów. Odśwież stronę.</p>`; });
})();

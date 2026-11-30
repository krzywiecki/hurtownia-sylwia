/* Admin: edit products (photo, name, unit, category). Changes save automatically to products.json. */
(() => {
  "use strict";
  const $list = document.getElementById("list");
  const $cats = document.getElementById("cats");
  const $file = document.getElementById("file");
  const $toast = document.getElementById("toast");
  const $status = document.getElementById("status");
  const UNIT_LABEL = { kg: "kilogramy (kg)", karton: "kartony", szt: "sztuki", "pęczek": "pęczki", doniczka: "doniczki" };

  let data = null;        // { categories, units, products } as last saved
  let products = [];      // working copy
  let cat = null;         // category being shown
  let photoFor = null;    // product key waiting for a file
  let seq = 0;            // local keys for rows (new products have no id yet)
  let timer = null, saving = false, again = false;
  let saved = "";         // JSON of the list as last saved successfully

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = msg => {
    $toast.textContent = msg; $toast.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("show"), 6000);
  };
  const status = (text, kind = "") => { $status.textContent = text; $status.className = `status ${kind}`; };
  const api = async (url, opts = {}) => {
    const r = await fetch(url, { ...opts, headers: { "x-admin": "1", ...(opts.headers || {}) } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `Błąd ${r.status}`);
    return body;
  };
  const withKeys = list => list.map(p => ({ ...p, _k: ++seq }));
  const strip = list => list.map(({ _k, ...p }) => p);
  const dirty = () => JSON.stringify(strip(products)) !== saved;
  const byKey = k => products.find(p => p._k === +k);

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
    const sent = strip(products);
    try {
      const res = await api("/api/admin/products", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ products: sent }) });
      // Keep what the user typed meanwhile; only take server-given ids for new products.
      data = res;
      saved = JSON.stringify(sent);
      res.products.forEach((p, i) => { if (products[i] && !products[i].id) products[i].id = p.id; });
      status(dirty() ? "Zapisuję…" : "Zapisano ✓", dirty() ? "" : "ok");
      if (dirty()) again = true;
    } catch (err) {
      status("Nie zapisano!", "warn");
      toast(`Nie udało się zapisać: ${err.message}. Sprawdź internet – spróbujemy ponownie.`);
      clearTimeout(timer); timer = setTimeout(save, 5000);
    } finally {
      saving = false;
      if (again) { again = false; save(); }
    }
  }

  async function load() {
    const r = await fetch("/api/products", { cache: "no-store" });
    data = await r.json();
    products = withKeys(data.products);
    saved = JSON.stringify(strip(products));
    cat = data.categories[0]?.id;
    render();
    status("Zapisano ✓", "ok");
  }

  function render() {
    $cats.innerHTML = data.categories.map(c =>
      `<button type="button" data-cat="${c.id}" aria-pressed="${c.id === cat}">${esc(c.name)} <span>${products.filter(p => p.cat === c.id).length}</span></button>`).join("");
    const c = data.categories.find(x => x.id === cat);
    const items = products.filter(p => p.cat === cat);
    $list.innerHTML = `${items.map((p, i) => card(p, i === 0, i === items.length - 1)).join("")}
      <button type="button" class="add" data-act="add">+ Dodaj nowy produkt do działu „${esc(c?.name)}”</button>`;
  }

  function card(p, first, last) {
    return `<article class="card" data-k="${p._k}">
      <button type="button" class="pic" data-act="photo">
        ${p.img ? `<img src="${esc(p.img)}" alt="">` : `<span class="nopic">Brak zdjęcia</span>`}
        <span class="hint">📷 ${p.img ? "Zmień zdjęcie" : "Dodaj zdjęcie"}</span></button>
      <div class="fields">
        <label>Nazwa produktu<input type="text" data-f="name" value="${esc(p.name)}" maxlength="80" placeholder="np. Pomidor malinowy"></label>
        <label>Sprzedajemy na<select data-f="unit">${data.units.map(u => `<option value="${u}" ${u === p.unit ? "selected" : ""}>${UNIT_LABEL[u] || u}</option>`).join("")}</select></label>
        <label>Dział<select data-f="cat">${data.categories.map(c => `<option value="${c.id}" ${c.id === p.cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <label class="check"><input type="checkbox" data-f="peeled" ${p.peeled ? "checked" : ""}> Produkt obrany (pokaż znaczek „obrane”)</label>
      </div>
      <div class="tools">
        <button type="button" data-act="up" ${first ? "disabled" : ""}>↑ Wyżej</button>
        <button type="button" data-act="down" ${last ? "disabled" : ""}>↓ Niżej</button>
        ${p.img ? `<button type="button" data-act="nophoto">Usuń zdjęcie</button>` : ""}
        <button type="button" class="del" data-act="del">Usuń produkt</button>
      </div></article>`;
  }

  // Move within the product's category, keeping the global order of everything else.
  function move(p, dir) {
    const same = products.filter(x => x.cat === p.cat);
    const other = same[same.indexOf(p) + dir];
    if (!other) return;
    const a = products.indexOf(p), b = products.indexOf(other);
    [products[a], products[b]] = [products[b], products[a]];
    render();
    document.querySelector(`.card[data-k="${p._k}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    changed(300);
  }

  $cats.addEventListener("click", e => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    cat = b.dataset.cat; render(); window.scrollTo({ top: 0 });
  });

  $list.addEventListener("input", e => {
    const f = e.target.dataset.f; if (!f) return;
    const p = byKey(e.target.closest(".card").dataset.k);
    if (f === "peeled") { if (e.target.checked) p.peeled = true; else delete p.peeled; }
    else p[f] = e.target.value;
    if (f === "cat") { render(); toast(`Przeniesiono „${p.name}” do innego działu.`); }
    changed(f === "name" ? 1200 : 300);
  });

  $list.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "add") {
      const p = { _k: ++seq, cat, name: "", emoji: "🥬", img: "", unit: "kg" };
      const lastInCat = products.map(x => x.cat).lastIndexOf(cat);
      products.splice(lastInCat + 1 || products.length, 0, p);
      render();
      document.querySelector(`.card[data-k="${p._k}"] [data-f=name]`).focus();
      status("Wpisz nazwę produktu", "warn");
      return;
    }
    const p = byKey(b.closest(".card").dataset.k);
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
    pic.classList.add("busy");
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
      pic.classList.remove("busy");
      status("");
      toast(err.message);
    }
  });

  window.addEventListener("beforeunload", e => { if (data && (dirty() || saving)) { e.preventDefault(); e.returnValue = ""; } });

  load().catch(() => { $list.innerHTML = `<p>Nie udało się wczytać produktów. Odśwież stronę.</p>`; });
})();

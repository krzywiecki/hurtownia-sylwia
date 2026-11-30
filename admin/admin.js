/* Admin: edit products (photo, name, unit, category). Whole list is saved at once to products.json. */
(() => {
  "use strict";
  const $list = document.getElementById("list");
  const $bar = document.getElementById("savebar");
  const $file = document.getElementById("file");
  const $toast = document.getElementById("toast");
  const UNIT_LABEL = { kg: "kg", karton: "karton", szt: "sztuki", "pęczek": "pęczek", doniczka: "doniczka" };

  let data = null;        // { categories, units, products } as last saved
  let products = [];      // working copy
  let photoFor = null;    // product key waiting for a file
  let seq = 0;            // local keys for rows (new products have no id yet)

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = (msg, err) => {
    $toast.textContent = msg; $toast.classList.toggle("err", !!err); $toast.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("show"), err ? 5000 : 2200);
  };
  const api = async (url, opts = {}) => {
    const r = await fetch(url, { ...opts, headers: { "x-admin": "1", ...(opts.headers || {}) } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `Błąd ${r.status}`);
    return body;
  };
  const withKeys = list => list.map(p => ({ ...p, _k: ++seq }));
  const strip = list => list.map(({ _k, _new, ...p }) => p);
  const dirty = () => JSON.stringify(strip(products)) !== JSON.stringify(data.products);
  const byKey = k => products.find(p => p._k === +k);
  const updateBar = () => { $bar.hidden = !dirty(); };

  async function load() {
    const r = await fetch("/api/products", { cache: "no-store" });
    data = await r.json();
    products = withKeys(data.products);
    render();
  }

  function render() {
    $list.innerHTML = data.categories.map(c => {
      const items = products.filter(p => p.cat === c.id);
      return `<section><h2>${esc(c.icon)} ${esc(c.name)} <span class="count">${items.length}</span></h2>
        ${items.map((p, i) => row(p, i === 0, i === items.length - 1)).join("")}
        <button type="button" class="btn add" data-act="add" data-cat="${c.id}">+ Dodaj produkt do „${esc(c.name)}”</button></section>`;
    }).join("");
    updateBar();
  }

  function row(p, first, last) {
    return `<div class="row${p._new ? " new" : ""}" data-k="${p._k}">
      <button type="button" class="pic" data-act="photo" title="Zmień zdjęcie">
        ${p.img ? `<img src="${esc(p.img)}" alt="">` : `<span>${esc(p.emoji)}</span>`}<span class="hint">${p.img ? "Zmień" : "Dodaj"} zdjęcie</span></button>
      <div class="fields">
        <label class="name">Nazwa<input type="text" data-f="name" value="${esc(p.name)}" maxlength="80" placeholder="np. Pomidor malinowy"></label>
        <label>Jednostka<select data-f="unit">${data.units.map(u => `<option value="${u}" ${u === p.unit ? "selected" : ""}>${UNIT_LABEL[u] || u}</option>`).join("")}</select></label>
        <label>Kategoria<select data-f="cat">${data.categories.map(c => `<option value="${c.id}" ${c.id === p.cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <label title="Pokazywana, gdy brak zdjęcia">Ikona<input type="text" data-f="emoji" value="${esc(p.emoji)}" maxlength="8"></label>
        <label class="check"><input type="checkbox" data-f="peeled" ${p.peeled ? "checked" : ""}> Znaczek „obrane”</label>
        ${p.img ? `<div class="photo-actions"><button type="button" data-act="nophoto">Usuń zdjęcie</button></div>` : ""}
      </div>
      <div class="tools">
        <button type="button" class="icon" data-act="up" ${first ? "disabled" : ""} aria-label="Wyżej">↑</button>
        <button type="button" class="icon" data-act="down" ${last ? "disabled" : ""} aria-label="Niżej">↓</button>
        <button type="button" class="icon del" data-act="del" aria-label="Usuń produkt">✕</button>
      </div></div>`;
  }

  // Move within the product's category, keeping the global order of everything else.
  function move(p, dir) {
    const same = products.filter(x => x.cat === p.cat);
    const other = same[same.indexOf(p) + dir];
    if (!other) return;
    const a = products.indexOf(p), b = products.indexOf(other);
    [products[a], products[b]] = [products[b], products[a]];
    render();
  }

  $list.addEventListener("input", e => {
    const f = e.target.dataset.f; if (!f) return;
    const p = byKey(e.target.closest(".row").dataset.k);
    if (f === "peeled") { if (e.target.checked) p.peeled = true; else delete p.peeled; }
    else p[f] = e.target.value;
    if (f === "cat") render(); else updateBar();
    if (f === "emoji" && !p.img) e.target.closest(".row").querySelector(".pic span").textContent = p.emoji;
  });

  $list.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "add") {
      const p = { _k: ++seq, _new: true, cat: b.dataset.cat, name: "", emoji: "🥬", img: "", unit: "kg" };
      const lastInCat = products.map(x => x.cat).lastIndexOf(p.cat);
      products.splice(lastInCat + 1 || products.length, 0, p);
      render();
      document.querySelector(`.row[data-k="${p._k}"] [data-f=name]`).focus();
      return;
    }
    const p = byKey(b.closest(".row").dataset.k);
    if (act === "up") move(p, -1);
    if (act === "down") move(p, 1);
    if (act === "del" && confirm(`Usunąć „${p.name || "nowy produkt"}”? Zmiana zacznie działać po zapisaniu.`)) { products.splice(products.indexOf(p), 1); render(); }
    if (act === "nophoto") { p.img = ""; render(); }
    if (act === "photo") { photoFor = p._k; $file.value = ""; $file.click(); }
  });

  $file.addEventListener("change", async () => {
    const file = $file.files[0], p = byKey(photoFor);
    if (!file || !p) return;
    const pic = document.querySelector(`.row[data-k="${p._k}"] .pic`);
    pic.classList.add("busy");
    try {
      const fd = new FormData();
      fd.append("name", p.name || "produkt");
      fd.append("photo", file);
      const { url } = await api("/api/admin/upload", { method: "POST", body: fd });
      p.img = url;
      render();
      toast("Zdjęcie wgrane – zapisz zmiany");
    } catch (err) {
      pic.classList.remove("busy");
      toast(err.message, true);
    }
  });

  document.getElementById("undo").addEventListener("click", () => {
    if (confirm("Cofnąć wszystkie niezapisane zmiany?")) { products = withKeys(data.products); render(); }
  });

  document.getElementById("save").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const empty = products.find(p => !p.name.trim());
    if (empty) { toast("Uzupełnij nazwę produktu", true); document.querySelector(`.row[data-k="${empty._k}"] [data-f=name]`).focus(); return; }
    btn.disabled = true; btn.textContent = "Zapisywanie…";
    try {
      data = await api("/api/admin/products", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ products: strip(products) }) });
      products = withKeys(data.products);
      render();
      toast("Zapisano ✓");
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false; btn.textContent = "Zapisz zmiany";
    }
  });

  window.addEventListener("beforeunload", e => { if (data && dirty()) { e.preventDefault(); e.returnValue = ""; } });

  load().catch(() => { $list.innerHTML = `<p>Nie udało się wczytać produktów. Odśwież stronę.</p>`; });
})();

/* Theme switch. Preference in localStorage "theme" = "light" (default) | "dark" | "system".
   An inline snippet in <head> sets <html data-theme> before paint; this file keeps it in sync
   and wires up buttons: <button data-theme-set="light|dark|system">. */
(function () {
  var KEY = 'theme', mq = window.matchMedia && matchMedia('(prefers-color-scheme: dark)');
  function get() { var v; try { v = localStorage.getItem(KEY); } catch (e) {} return v === 'dark' || v === 'system' ? v : 'light'; }
  function apply() {
    var p = get(), dark = p === 'dark' || (p === 'system' && mq && mq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    sync();
  }
  function sync() {
    var p = get();
    document.querySelectorAll('[data-theme-set]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-theme-set') === p ? 'true' : 'false');
    });
  }
  function set(v) { try { localStorage.setItem(KEY, v); } catch (e) {} apply(); }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-set]');
    if (b) set(b.getAttribute('data-theme-set'));
  });
  if (mq) (mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply));
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });
  window.siteTheme = { get: get, set: set, sync: sync };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();

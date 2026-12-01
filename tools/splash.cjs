// Generates the iOS launch images ("Wczytywanie…" screen) for the Home Screen apps.
// Usage (repo root): node tools/splash.cjs   – needs Playwright (npm i -g playwright).
// iOS shows a white screen while a Home Screen app loads unless there is an
// apple-touch-startup-image for the exact screen size; the <link> tags are in
// admin/index.html, admin/login.html and zamow/index.html.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
// CSS width, height and pixel ratio of each iPhone (same list as the <link> tags).
const SCREENS = [
  [440, 956, 3], [420, 912, 3], [402, 874, 3], [430, 932, 3], [393, 852, 3], [428, 926, 3],
  [390, 844, 3], [375, 812, 3], [414, 896, 3], [414, 896, 2], [414, 736, 3], [375, 667, 2], [320, 568, 2],
];
const APPS = [
  { dir: "admin", bg: "#221f1a", text: "#fbf7ef", logo: "img/logo-white.svg" },
  { dir: "zamow", bg: "#fbf7ef", text: "#221f1a", logo: "img/logo.svg" },
];
const b64 = (f) => fs.readFileSync(path.join(ROOT, f)).toString("base64");

(async () => {
  const browser = await chromium.launch();
  const font = b64("fonts/jost-latin.woff2");
  const fontExt = b64("fonts/jost-latin-ext.woff2");
  for (const app of APPS) {
    const out = path.join(ROOT, app.dir, "splash");
    fs.mkdirSync(out, { recursive: true });
    const html = `<!doctype html><style>
      @font-face { font-family: Jost; font-weight: 400 700; src: url(data:font/woff2;base64,${fontExt}); unicode-range: U+0100-024F; }
      @font-face { font-family: Jost; font-weight: 400 700; src: url(data:font/woff2;base64,${font}); }
      html, body { margin: 0; height: 100%; background: ${app.bg}; }
      body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px;
        font: 500 20px Jost, sans-serif; color: ${app.text}; letter-spacing: .02em; }
      img { width: 200px; height: auto; }
    </style><img src="data:image/svg+xml;base64,${b64(app.logo)}"><div>Wczytywanie…</div>`;
    for (const [w, h, r] of SCREENS) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: r });
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(out, `splash-${w * r}x${h * r}.png`) });
      await page.close();
    }
  }
  await browser.close();
})();

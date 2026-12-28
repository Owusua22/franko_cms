import { chromium } from "playwright";
const APP = "http://localhost:5198";
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
await c.addInitScript(() => {
  /* Simulate the state the user is left in after fighting the redirect
     loop: 3 auto-redirect timestamps inside the last 20 seconds. */
  sessionStorage.setItem("franko_login_redirects", JSON.stringify([Date.now() - 3000, Date.now() - 2000, Date.now() - 1000]));
});
const p = await c.newPage();
p.on("console", (m) => { const t = m.text(); if (!t.startsWith("[vite]")) console.log("  CONSOLE:", t.slice(0, 110)); });
await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
await p.waitForSelector("input", { timeout: 10000 });
/* Type and submit the form like a real user */
const inputs = await p.$$("input");
await inputs[0].click(); await inputs[0].fill("0240000000");
const pw = p.locator('input[type="password"]');
await pw.click(); await pw.fill("anything-works-on-mock");
await p.locator('button:has-text("Sign In")').click();
const t0 = Date.now();
for (let i = 0; i < 24; i++) {
  await p.waitForTimeout(500);
  const url = p.url();
  if (!url.includes("/admin/login")) { console.log(`[${Date.now() - t0}ms] navigated ->`, url); break; }
  if (i === 23) console.log(`[${Date.now() - t0}ms] STUCK on`, p.url());
}
const stored = await p.evaluate(() => {
  try { return localStorage.getItem("user") ? "session stored" : "session CLEARED"; } catch { return "storage err"; }
});
console.log("localStorage user:", stored);
await browser.close();

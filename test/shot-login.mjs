import { chromium } from "playwright";
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const p = await c.newPage();
await p.goto("http://localhost:5198/admin/login", { waitUntil: "domcontentloaded" });
await p.waitForSelector("input", { timeout: 10000 });
await p.waitForTimeout(800);
await p.screenshot({ path: "test/screenshots/14-login-stable.png" });
await browser.close();

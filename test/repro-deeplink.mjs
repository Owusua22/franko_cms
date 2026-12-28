// test/repro-deeplink.mjs — reproduces the reported production behaviour:
// real UI login (encrypted storage) → hard reload on a deep-linked page.
import { chromium } from "playwright";

const APP = "http://localhost:5198";
const API = "http://localhost:5199";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = async () => (await fetch(`${API}/__test/stats`)).json();
const reset = () => fetch(`${API}/__test/reset`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const page = await ctx.newPage();

const endpointsOf = (s) => Object.keys(s.byEndpoint).sort();

/* ---------- 1. real UI login (stores user ENCRYPTED, like production) ---------- */
await page.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForSelector("input", { timeout: 15000 });
const inputs = page.locator("input");
await inputs.nth(0).fill("0240000000");
await inputs.nth(1).fill("Password1!");
await page.click("button[type='submit']");
await wait(2500);
console.log("after login url:", page.url());
const stored = await page.evaluate(() => {
  const raw = window.localStorage.getItem("user");
  return { rawType: typeof raw, looksEncrypted: typeof raw === "string" && raw.startsWith("U2FsdGVkX1") };
});
console.log("storage after login:", JSON.stringify(stored));

/* ---------- 2. hard reload on a deep link: /admin/products ---------- */
await reset();
await page.goto(`${APP}/admin/products`, { waitUntil: "domcontentloaded", timeout: 30000 });
await wait(3500);
console.log("deep link /admin/products -> final url:", page.url());
let s = await stats();
console.log("endpoints called on deep-link load:", JSON.stringify(endpointsOf(s)));

/* ---------- 3. deep link to fulfillment orders ---------- */
await reset();
await page.goto(`${APP}/fulfillment/orders`, { waitUntil: "domcontentloaded", timeout: 30000 });
await wait(3000);
console.log("deep link /fulfillment/orders -> final url:", page.url());

/* ---------- 4. fresh (logged-out) deep link: does login remember the page? ---------- */
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const p2 = await ctx2.newPage();
await p2.goto(`${APP}/admin/products`, { waitUntil: "domcontentloaded", timeout: 30000 });
await wait(2000);
console.log("logged-out deep link -> url:", p2.url());
// now log in on the login page and see where we land
const in2 = p2.locator("input");
await in2.nth(0).fill("0240000000");
await in2.nth(1).fill("Password1!");
await p2.click("button[type='submit']");
await wait(2500);
console.log("after login, landed on:", p2.url(), "(expected /admin/products if return-to-page works)");

/* ---------- 5. sidebar logo present in production build ---------- */
const logoOk = await page.evaluate(() => {
  const img = document.querySelector("aside img[alt='Franko Trading logo']");
  return img ? { found: true, complete: img.complete, w: img.naturalWidth, h: img.naturalHeight, src: img.src.slice(0, 60) } : { found: false };
});
console.log("sidebar logo:", JSON.stringify(logoOk));
await page.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
await wait(2500);
await page.screenshot({ path: "test/screenshots/11-sidebar-logo-prod.png", clip: { x: 0, y: 0, width: 300, height: 500 } });

await browser.close();
console.log("REPRO_DONE");

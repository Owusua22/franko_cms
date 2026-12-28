// test/debug-hydration.mjs — pinpoint why deep-link hydration fails in the prod build
import { chromium } from "playwright";
const APP = "http://localhost:5198";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const page = await ctx.newPage();
page.on("console", (m) => console.log("[console]", m.text().slice(0, 120)));

await page.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForSelector("input", { timeout: 15000 });
const inputs = page.locator("input");
await inputs.nth(0).fill("0240000000");
await inputs.nth(1).fill("Password1!");
await page.click("button[type='submit']");
await wait(2500);
console.log("url after login:", page.url());

// Probe storage from inside the page, both raw and patched
const probe = await page.evaluate(() => {
  const out = {};
  out.patchedGetItemReturns = typeof window.localStorage.getItem("user");
  out.keys = Object.keys(window.localStorage);
  // read the RAW stored string, bypassing the monkey patch
  const rawGet = Storage.prototype.getItem; // patched
  out.patchedSource = String(rawGet).slice(0, 80);
  try {
    const rawStored = window.localStorage.__proto__.constructor === Storage
      ? null : null;
    void rawStored;
  } catch {}
  // get raw via a fresh iframe-free trick: use the original via call on prototype chain is gone;
  // instead inspect via JSON of patched value
  const v = window.localStorage.getItem("user");
  out.userValue = typeof v === "object" ? { keys: Object.keys(v), hasToken: !!v.accessToken, tokenSample: String(v.accessToken).slice(0, 20), position: v.position || null, contact: v.contactNumber || null } : String(v).slice(0, 60);
  out.loginTime = window.localStorage.getItem("loginTime");
  out.lastActivity = window.localStorage.getItem("lastActivity");
  return out;
});
console.log("probe:", JSON.stringify(probe, null, 1));

// Now hard-reload /admin/products and watch the FIRST-render state
await page.goto(`${APP}/admin/products`, { waitUntil: "domcontentloaded", timeout: 30000 });
await wait(3000);
console.log("deep link final url:", page.url());
const probe2 = await page.evaluate(() => {
  const v = window.localStorage.getItem("user");
  return {
    stillObject: typeof v === "object" && v !== null,
    hasToken: !!(v && v.accessToken),
    url: location.pathname,
  };
});
console.log("post-reload probe:", JSON.stringify(probe2));
await browser.close();

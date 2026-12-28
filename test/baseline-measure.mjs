// test/baseline-measure.mjs — measures API request behaviour of the ORIGINAL
// (baseline commit b62f65e) CMS against the same mock API, for before/after
// numbers in the delivery report. Not part of the app; test-only.
import { chromium } from "playwright";

const APP = "http://localhost:5197"; // baseline dev server
const API = "http://localhost:5199";

const fakeJwt = (() => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 86400 * 365 })}.sig`;
})();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
await ctx.addInitScript((user) => {
  localStorage.setItem("user", JSON.stringify(user));
  localStorage.setItem("loginTime", String(Date.now()));
  localStorage.setItem("lastActivity", String(Date.now()));
}, { fullName: "Adwoa Admin", position: "Admin", accessToken: fakeJwt, contactNumber: "0240000000" });
const page = await ctx.newPage();

const reset = () => fetch(`${API}/__test/reset`);
const stats = async () => (await fetch(`${API}/__test/stats`)).json();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ordersCalls = (s) =>
  Object.entries(s.byEndpoint).filter(([k]) => k.includes("GetOrdersByDate")).reduce((a, [, v]) => a + v, 0);

const report = {};

/* ---- OLD DASHBOARD: load + 35s idle (covers one 30s polling cycle) ---- */
await reset();
await page.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
await wait(8000);
let s = await stats();
report.dashboard_initial_8s = { total: s.total, getOrdersByDate: ordersCalls(s) };
await wait(35000);
s = await stats();
report.dashboard_after_43s_idle = { total: s.total, getOrdersByDate: ordersCalls(s) };
console.log("OLD dashboard:", JSON.stringify(report.dashboard_initial_8s), "-> after 43s:", JSON.stringify(report.dashboard_after_43s_idle));

/* ---- OLD ORDERS PAGE: load + 35s idle ---- */
await reset();
await page.goto(`${APP}/admin/orders`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
await wait(8000);
s = await stats();
report.orders_initial_8s = { total: s.total, getOrdersByDate: ordersCalls(s) };
await wait(35000);
s = await stats();
report.orders_after_43s_idle = { total: s.total, getOrdersByDate: ordersCalls(s) };
console.log("OLD orders:", JSON.stringify(report.orders_initial_8s), "-> after 43s:", JSON.stringify(report.orders_after_43s_idle));

console.log("DETAIL:", JSON.stringify((await stats()).byEndpoint, null, 1).slice(0, 1500));
await browser.close();
console.log("BASELINE_DONE " + JSON.stringify(report));

// test/e2e.test.mjs
/* ==========================================================================
   Franko CMS — automated UI + network validation (Playwright + mock API).
   Run: node test/e2e.test.mjs   (expects: mock API on :5199, vite dev on :5198)
   ========================================================================== */
import { chromium } from "playwright";
import fs from "fs";

const APP = process.env.APP_URL || "http://localhost:5198";
const API = process.env.API_URL || "http://localhost:5199";
const SHOTS = "test/screenshots";
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
let failures = 0;

const check = (name, cond, extra = "") => {
  results.push({ name, pass: Boolean(cond), extra });
  if (!cond) failures += 1;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? `  [${extra}]` : ""}`);
};

const apiStats = async () => (await fetch(`${API}/__test/stats`)).json();
const apiReset = async () => fetch(`${API}/__test/reset`);
const setSlow = async (from, to, ms) =>
  fetch(`${API}/__test/slow?from=${from}&to=${to}&ms=${ms}`);

const countOrdersCalls = (statsObj) =>
  Object.entries(statsObj.byEndpoint)
    .filter(([k]) => k.includes("GetOrdersByDate"))
    .reduce((a, [, v]) => a + v, 0);

/* A fake-but-valid JWT (far-future exp) so tokenMonitor stays quiet. */
const fakeJwt = (() => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 86400 * 365 })}.sig`;
})();

const ADMIN_USER = {
  fullName: "Adwoa Admin",
  position: "Admin",
  accessToken: fakeJwt,
  contactNumber: "0240000000",
  userAccountNumber: "admin",
};

const injectAuth = async (context) => {
  await context.addInitScript((user) => {
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("loginTime", String(Date.now()));
    localStorage.setItem("lastActivity", String(Date.now()));
  }, ADMIN_USER);
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const run = async () => {
  const browser = await chromium.launch();
  const consoleErrors = [];
  const hookConsole = (page) =>
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

  /* =====================================================================
     1. AUTH GUARD — unauthenticated users are redirected to login
     ===================================================================== */
  {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await wait(1200);
    check(
      "AuthGuard: unauthenticated visit to /admin/dashboard redirects to login",
      p.url().includes("/admin/login"),
      p.url()
    );
    await ctx.close();
  }

  /* =====================================================================
     2. DASHBOARD — loads, sidebar works, stats display, request counts
     ===================================================================== */
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await injectAuth(context);
  const page = await context.newPage();
  hookConsole(page);

  await apiReset();
  await page.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("text=Business overview", { timeout: 20000 });
  await wait(2500); // let data settle

  let stats = await apiStats();
  const ordersCallsDash = countOrdersCalls(stats);
  check("Dashboard: renders with header + summary cards", await page.isVisible("text=Total Products"));
  check(
    "Dashboard: GetOrdersByDate calls on load ≤ 3 (current + comparison month)",
    ordersCallsDash >= 1 && ordersCallsDash <= 3,
    `calls=${ordersCallsDash}`
  );
  check("Dashboard: sidebar shows Franko Trading brand", await page.isVisible("text=Franko Trading"));
  check("Dashboard: Branch Products NOT in sidebar", !(await page.isVisible("aside >> text=Branch Products")));
  const bodyText = await page.textContent("body");
  check("Dashboard: shows Total Customers card with real data", /Total Customers/.test(bodyText) && /400/.test(bodyText));
  await page.screenshot({ path: `${SHOTS}/01-dashboard-desktop.png`, fullPage: true });

  const before = (await apiStats()).total;
  await wait(5000);
  const after5 = (await apiStats()).total;
  check("Dashboard: no duplicate requests while idle (5s)", after5 === before, `${before} -> ${after5}`);

  /* =====================================================================
     3. SIDEBAR NAVIGATION — routes preserved
     ===================================================================== */
  for (const [label, urlPart, expectText] of [
    ["Orders", "/admin/orders", "Manage customer orders"],
    ["Products", "/admin/products", "Manage your product inventory"],
    ["Categories", "/admin/categories", "Organize and manage"],
    ["Brands", "/admin/brands", "Brands"],
    ["Showroom", "/admin/showroom", "Showroom"],
    ["Banner", "/admin/banner", "Banners"],
    ["Users", "/admin/users", "Manage CMS staff accounts"],
  ]) {
    await page.click(`aside >> text=${label}`);
    await wait(900);
    const ok = page.url().includes(urlPart) && (await page.isVisible(`text=${expectText}`));
    check(`Sidebar navigation: ${label} → ${urlPart}`, ok, page.url());
  }

  /* =====================================================================
     4. BRANCH PRODUCTS REMOVAL — old route redirects, no menu items
     ===================================================================== */
  await page.goto(`${APP}/admin/branch-products`, { waitUntil: "domcontentloaded" });
  await wait(1200);
  check(
    "Branch Products: /admin/branch-products redirects to dashboard",
    page.url().endsWith("/admin/dashboard"),
    page.url()
  );
  const sidebarHtml = await page.innerHTML("aside");
  check("Branch Products: no sidebar link anywhere in admin", !sidebarHtml.toLowerCase().includes("branch"));

  /* =====================================================================
     5. ORDERS PAGE + GET ORDERS BY DATE request behaviour (fresh context)
     ===================================================================== */
  const ordersCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await injectAuth(ordersCtx);
  const opage = await ordersCtx.newPage();
  hookConsole(opage);

  await apiReset();
  await opage.goto(`${APP}/admin/orders`, { waitUntil: "domcontentloaded" });
  await opage.waitForSelector("text=Manage customer orders", { timeout: 20000 });
  await wait(2000);
  stats = await apiStats();
  const initialOrdersCalls = countOrdersCalls(stats);
  check(
    "Orders: initial load fetches current month exactly once",
    initialOrdersCalls === 1,
    `calls=${initialOrdersCalls}`
  );
  const rowCount = await opage.locator("table tbody tr").count();
  check("Orders: table shows order rows", rowCount > 0, `rows on page=${rowCount}`);
  await opage.screenshot({ path: `${SHOTS}/02-orders-desktop.png`, fullPage: true });

  // Same range applied 3× → cache, no new requests beyond the first
  const startInput = opage.locator("#orders-start-date");
  const endInput = opage.locator("#orders-end-date");
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  await startInput.fill(`${y}-${m}-01`);
  await endInput.fill(`${y}-${m}-28`);
  await apiReset();
  await opage.click("button:has-text('Apply')");
  await wait(1200);
  const applySame1 = countOrdersCalls(await apiStats());
  await opage.click("button:has-text('Apply')");
  await wait(1000);
  await opage.click("button:has-text('Apply')");
  await wait(1000);
  const applySame3 = countOrdersCalls(await apiStats());
  check(
    "Orders: applying the SAME range 3× → at most 1 API call (cache + dedupe)",
    applySame1 <= 1 && applySame3 <= 1,
    `first=${applySame1} total-after-3-applies=${applySame3}`
  );

  // Typing in search / changing filters → zero API calls
  await apiReset();
  await opage.fill("#orders-search", "k");
  await opage.fill("#orders-search", "kw");
  await opage.fill("#orders-search", "kwame");
  await opage.selectOption("select[aria-label='Filter by source']", "website");
  await wait(800);
  let s1 = await apiStats();
  check("Orders: search + filters trigger ZERO API calls", s1.total === 0, `calls=${s1.total}`);
  await opage.fill("#orders-search", "");
  await opage.selectOption("select[aria-label='Filter by source']", "all");

  // Changing the date range → exactly one new request (single-month range)
  await apiReset();
  await startInput.fill(`${y}-${m}-01`);
  await endInput.fill(`${y}-${m}-15`);
  await opage.click("button:has-text('Apply')");
  await wait(1200);
  s1 = await apiStats();
  const rangeChangeCalls = countOrdersCalls(s1);
  check("Orders: changing range to a new valid range → exactly 1 API call", rangeChangeCalls === 1, `calls=${rangeChangeCalls}`);

  // Invalid range → error message, zero API calls
  await apiReset();
  await startInput.fill(`${y}-${m}-20`);
  await endInput.fill(`${y}-${m}-05`);
  await opage.click("button:has-text('Apply')");
  await wait(600);
  s1 = await apiStats();
  check(
    "Orders: invalid range (end before start) → validation error, ZERO API calls",
    s1.total === 0 && (await opage.isVisible("text=End date cannot be before the start date.")),
    `calls=${s1.total}`
  );

  /* ---------- stale response must not overwrite newer range ---------- */
  await apiReset();
  const slowFrom = `${y}-${m}-01`;
  const slowEnd = `${y}-${m}-10`;
  const slowToExclusive = `${y}-${m}-11`;
  await setSlow(slowFrom, slowToExclusive, 3000);
  await startInput.fill(slowFrom);
  await endInput.fill(slowEnd);
  await opage.click("button:has-text('Apply')");
  await wait(150);
  await startInput.fill(`${y}-${m}-01`);
  await endInput.fill(`${y}-${m}-03`);
  await opage.click("button:has-text('Apply')"); // supersedes the slow request
  await wait(4500); // slow response would have landed by now if not aborted
  const bodyNow = await opage.textContent("body");
  check(
    "Orders: slow (superseded) request does not overwrite newer range",
    bodyNow.includes(`${y}-${m}-01`) && bodyNow.includes(`${y}-${m}-04`) && !bodyNow.includes(`${y}-${m}-11`),
    "displayed range is the LAST applied one"
  );
  const errVisible = await opage.isVisible("text=Aborted");
  check("Orders: cancelled request shows NO error message", !errVisible);
  await setSlow(slowFrom, slowToExclusive, 0);

  /* ---------- refresh button forces exactly one request ---------- */
  await apiReset();
  await opage.click("button:has-text('Refresh')");
  await wait(1200);
  s1 = await apiStats();
  const refreshCalls = countOrdersCalls(s1);
  check("Orders: explicit Refresh → exactly 1 fresh API call", refreshCalls === 1, `calls=${refreshCalls}`);

  /* ---------- navigating away and back reuses the cache ---------- */
  await opage.click("aside >> text=Dashboard");
  await wait(1000);
  await apiReset();
  await opage.click("aside >> text=Orders");
  await wait(1500);
  s1 = await apiStats();
  const returnCalls = countOrdersCalls(s1);
  check(
    "Orders: navigating away and back within TTL → ZERO GetOrdersByDate calls",
    returnCalls === 0,
    `calls=${returnCalls}`
  );

  /* =====================================================================
     6. ORDER DETAILS MODAL — instant shell, cached, no duplicates
     ===================================================================== */
  await apiReset();
  await opage.click("button[aria-label^='View details'] >> nth=0");
  const modalHandle = await opage.waitForSelector("text=Order Details", { timeout: 1500 });
  check("Order modal: shell appears immediately (<1.5s)", Boolean(modalHandle));
  check(
    "Order modal: shows structured sections",
    (await opage.isVisible("text=Order Information")) &&
      (await opage.isVisible("text=Customer Information")) &&
      (await opage.isVisible("text=Order Summary")) &&
      (await opage.isVisible("text=Delivery Details"))
  );
  await opage.screenshot({ path: `${SHOTS}/03-order-modal-loading.png` });
  await wait(1500);
  check("Order modal: order items rendered", await opage.isVisible("text=Order Items"));
  const modalText = await opage.textContent(".ant-modal");
  const totalMatches = (modalText.match(/Total Amount/g) || []).length;
  check(
    "Order modal: total amount displayed (header + summary + footer)",
    totalMatches >= 3 && /₵[\d,]+\.\d{2}/.test(modalText),
    `Total Amount labels=${totalMatches}, amount formatted ₵X,XXX.XX`
  );
  const boxes = await opage.evaluate(() => {
    const findHeader = (t) =>
      [...document.querySelectorAll(".ant-modal h3")].find((h) => h.textContent.trim() === t);
    const a = findHeader("Customer Information")?.closest("section")?.getBoundingClientRect();
    const b = findHeader("Delivery Details")?.closest("section")?.getBoundingClientRect();
    return a && b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  });
  check(
    "Order modal: delivery details sits BESIDE customer information (same row)",
    boxes && Math.abs(boxes.a.y - boxes.b.y) < 5 && boxes.b.x > boxes.a.x,
    boxes ? `customer.x=${Math.round(boxes.a.x)} delivery.x=${Math.round(boxes.b.x)} Δy=${Math.round(Math.abs(boxes.a.y - boxes.b.y))}` : "sections not found"
  );
  check("Order modal: shows order actions", (await opage.isVisible("button:has-text('Print Invoice')")) && (await opage.isVisible("button:has-text('Export Excel')")));
  await opage.screenshot({ path: `${SHOTS}/04-order-modal-loaded.png` });
  s1 = await apiStats();
  const salesCalls = Object.entries(s1.byEndpoint).filter(([k]) => k.includes("SalesOrderGet")).reduce((a, [, v]) => a + v, 0);
  const addrCalls = Object.entries(s1.byEndpoint).filter(([k]) => k.includes("GetOrderDeliveryAddress")).reduce((a, [, v]) => a + v, 0);
  check(
    "Order modal: exactly 1 SalesOrderGet + 1 GetOrderDeliveryAddress on first open",
    salesCalls === 1 && addrCalls === 1,
    `sales=${salesCalls} addr=${addrCalls}`
  );
  await opage.click("button:has-text('Close')");
  await wait(400);
  await apiReset();
  await opage.click("button[aria-label^='View details'] >> nth=0");
  await opage.waitForSelector("text=Order Details");
  await wait(900);
  s1 = await apiStats();
  check("Order modal: reopening the same order → ZERO API calls (cache)", s1.total === 0, `calls=${s1.total}`);
  await opage.click("button:has-text('Close')");
  await wait(400);

  // Rapid repeated clicks on "view details" → still one request set
  await apiReset();
  await opage.evaluate(() => {
    const b = document.querySelectorAll("button[aria-label^='View details']")[1];
    b.click();
    b.click();
    b.click(); // three synchronous clicks, as in an accidental triple-click
  });
  await opage.waitForSelector("text=Order Details", { timeout: 4000 });
  await wait(1200);
  s1 = await apiStats();
  const salesCalls2 = Object.entries(s1.byEndpoint).filter(([k]) => k.includes("SalesOrderGet")).reduce((a, [, v]) => a + v, 0);
  const addrCalls2 = Object.entries(s1.byEndpoint).filter(([k]) => k.includes("GetOrderDeliveryAddress")).reduce((a, [, v]) => a + v, 0);
  check(
    "Order modal: rapid repeated clicks → no duplicate detail requests",
    salesCalls2 <= 1 && addrCalls2 <= 1,
    `sales=${salesCalls2} addr=${addrCalls2}`
  );
  await opage.click("button:has-text('Close')");
  await wait(300);

  // Status update flow preserved (opens CycleUpdateModal from the table action)
  await opage.click("button[aria-label^='Update status'] >> nth=0");
  await wait(900);
  check("Orders: cycle update dialog opens from row action", await opage.isVisible("text=Update Order Status"));
  await wait(700);
  await opage.click(".MuiDialog-root button:has-text('Cancel')");
  await wait(400);
  check("Orders: cycle update dialog closes via Cancel", !(await opage.isVisible("text=Update Order Status")));
  await wait(300);
  await ordersCtx.close();

  /* =====================================================================
     7. PRODUCTS PAGE — fast initial structure, cached fetches, CRUD preserved
     ===================================================================== */
  const prodCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await injectAuth(prodCtx);
  const ppage = await prodCtx.newPage();
  hookConsole(ppage);
  await apiReset();
  await ppage.goto(`${APP}/admin/products`, { waitUntil: "domcontentloaded" });
  const t0 = Date.now();
  await ppage.waitForSelector("text=Total Products", { timeout: 8000 });
  const structureMs = Date.now() - t0;
  check("Products: page structure (header + cards) visible quickly", structureMs < 2500, `${structureMs}ms`);
  await wait(1800);
  s1 = await apiStats();
  const productCalls1 = s1.total;
  check("Products: initial load issues a bounded set of catalog calls (≤5)", productCalls1 <= 5, `calls=${productCalls1}`);
  check("Products: table renders with pagination info", await ppage.isVisible("text=/Showing/i"));
  const imgCount = await ppage.locator("img[loading='lazy']").count();
  check("Products: product images use native lazy loading", imgCount > 0, `lazy imgs=${imgCount}`);
  await ppage.screenshot({ path: `${SHOTS}/05-products-desktop.png`, fullPage: false });

  // Search works client-side, no API calls
  await apiReset();
  await ppage.fill("input[aria-label='Search products']", "Samsung");
  await wait(700);
  s1 = await apiStats();
  check("Products: search filters with ZERO API calls", s1.total === 0, `calls=${s1.total}`);
  await ppage.fill("input[aria-label='Search products']", "");
  await wait(400);

  // Pagination works
  const pagVisible = await ppage.isVisible(".ant-pagination");
  check("Products: pagination controls present", pagVisible);
  if (pagVisible) {
    const page2 = ppage.locator(".ant-pagination-item-2");
    if (await page2.count()) {
      await page2.click();
      await wait(500);
      check("Products: pagination page 2 works", (await page2.getAttribute("class")).includes("active"));
    }
  }

  // Revisit products page within TTL → zero catalog calls
  await ppage.click("aside >> text=Dashboard");
  await wait(1200);
  await apiReset();
  await ppage.click("aside >> text=Products");
  await wait(1500);
  s1 = await apiStats();
  const catalogCalls = Object.entries(s1.byEndpoint)
    .filter(([k]) => k.includes("Product") || k.includes("Brand") || k.includes("ShowRoom") || k.includes("Category") || k.includes("Customer"))
    .reduce((a, [, v]) => a + v, 0);
  check("Products: returning to the page within TTL → ZERO catalog API calls (cache)", catalogCalls === 0, `calls=${catalogCalls}`);

  // Add-product modal opens (CRUD preserved)
  await ppage.click("button:has-text('Add Product')");
  await wait(700);
  check("Products: Add Product dialog opens (CRUD preserved)", (await ppage.locator(".ant-modal").count()) > 0);
  await ppage.keyboard.press("Escape");
  await wait(400);
  await prodCtx.close();

  /* =====================================================================
     8. RESPONSIVE LAYOUTS — tablet + mobile, drawer, modal fits
     ===================================================================== */
  await page.setViewportSize({ width: 820, height: 1000 });
  await page.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
  await wait(1800);
  check("Responsive (tablet 820px): dashboard renders", await page.isVisible("text=Total Products"));
  await page.screenshot({ path: `${SHOTS}/06-dashboard-tablet.png`, fullPage: false });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
  await wait(1800);
  check("Responsive (mobile 390px): dashboard renders, sidebar hidden", (await page.isVisible("text=Total Products")) && !(await page.isVisible("aside")));
  await page.screenshot({ path: `${SHOTS}/07-dashboard-mobile.png`, fullPage: false });
  await page.click("button[aria-label='Open menu']");
  await wait(500);
  check("Responsive (mobile): drawer opens with navigation", await page.isVisible("nav >> text=Orders"));
  await page.screenshot({ path: `${SHOTS}/08-mobile-drawer.png` });
  await page.click("nav >> text=Orders");
  await wait(1500);
  check("Responsive (mobile): drawer navigation works", page.url().includes("/admin/orders"));
  await page.screenshot({ path: `${SHOTS}/09-orders-mobile.png`, fullPage: false });

  await page.click("button[aria-label^='View details'] >> nth=0");
  await page.waitForSelector("text=Order Details", { timeout: 4000 });
  await wait(900); // let the zoom-in animation finish before measuring
  const modalBox = await page.locator(".ant-modal").boundingBox();
  check(
    "Responsive (mobile): order modal fits the viewport",
    modalBox && modalBox.width >= 300 && modalBox.width <= 390,
    `width=${modalBox && Math.round(modalBox.width)}`
  );
  await page.screenshot({ path: `${SHOTS}/10-order-modal-mobile.png` });

  /* =====================================================================
     9. SECURITY — no secrets leaked into the page, auth intact
     ===================================================================== */
  const html = await page.content();
  check("Security: no API secret key embedded in served HTML", !html.includes("VITE_SECRET_KEY") && !html.includes("462a06ad-6bcd"));
  check(
    "Console: no fatal React errors during the session",
    // Ignored test-environment artifacts, not app-code errors:
    // - "Failed to load resource" 401s → live production image host (cms.frankotrading.com/Media/...) requested by mock banner/showroom records
    // - Salesmate CTP001 CORS error → preserved branch-lookup in AddProduct calls the external Salesmate API, which only whitelists the real production origin
    consoleErrors.filter(
      (e) =>
        !e.includes("net::") &&
        !e.includes("favicon") &&
        !e.includes("Download the React DevTools") &&
        !e.includes("Failed to load resource") &&
        !e.includes("ftetpsapi.salesmate.app") &&
        !e.includes("CORS policy")
    ).length === 0,
    consoleErrors.filter((e) => !e.includes("Failed to load resource") && !e.includes("salesmate") && !e.includes("CORS")).join(" | ").slice(0, 200)
  );

  await context.close();

  /* =====================================================================
     10. PRODUCTION FLOWS — deep-link return-to-page, role sidebars,
         auto-load of new orders (reported production issues)
     ===================================================================== */
  {
    /* --- logged-out deep link must return to the REQUESTED page after login --- */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const p = await c.newPage();
    await p.goto(`${APP}/admin/products`, { waitUntil: "domcontentloaded" });
    await wait(1500);
    check("Deep link (logged out): /admin/products redirects to login", p.url().includes("/admin/login"), p.url());
    const ins = p.locator("input");
    await ins.nth(0).fill("0240000000");
    await ins.nth(1).fill("Password1!");
    await p.click("button[type='submit']");
    await wait(3000);
    check("Deep link: after login the user returns to /admin/products (not the dashboard)", p.url().endsWith("/admin/products"), p.url());
    await c.close();
  }
  {
    /* --- every role layout shows the branded Franko sidebar (logo) --- */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await injectAuth(c);
    const p = await c.newPage();
    hookConsole(p);
    for (const [urlPart, name] of [
      ["/fulfillment/orders", "Fulfillment"],
      ["/digi/orders", "Sales/Digital Marketer"],
      ["/content/dashboard", "Content Manager"],
      ["/dev/dashboard", "Developer"],
    ]) {
      await p.goto(`${APP}${urlPart}`, { waitUntil: "domcontentloaded" });
      await wait(1800);
      const logo = await p.evaluate(() => {
        const img = document.querySelector("aside img[alt='Franko Trading logo']");
        return img ? img.complete && img.naturalWidth > 0 : false;
      });
      check(`Role sidebar (${name}): Franko logo + branded sidebar render on ${urlPart}`, logo, p.url());
    }
    await p.screenshot({ path: `${SHOTS}/12-fulfillment-sidebar.png` });
    await c.close();
  }
  {
    /* --- a newly added order auto-loads and appears on the Orders page --- */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await injectAuth(c);
    const p = await c.newPage();
    hookConsole(p);
    await p.goto(`${APP}/admin/orders`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("text=Manage customer orders", { timeout: 20000 });
    await wait(2500);
    const beforeText = await p.textContent("table");
    const added = await (await fetch(`${API}/__test/add-order`)).json();
    check("Auto-load: a new order was created via the API", added.ok === true, added.orderCode);
    // auto-refresh runs every 60s — allow up to 75s for it to appear
    let appeared = false;
    for (let i = 0; i < 15; i++) {
      await wait(5000);
      const t = await p.textContent("table");
      if (t.includes(added.orderCode)) { appeared = true; break; }
    }
    check("Auto-load: the new order appears in the Orders table without manual refresh", appeared, added.orderCode);
    const notice = await p.isVisible("text=new order");
    check("Auto-load: 'new order received' notice is shown", notice);
    await p.screenshot({ path: `${SHOTS}/13-new-order-autoloaded.png` });
    await c.close();
  }

  /* =====================================================================
     11. LOGIN STABILITY — the reported "login / access code keeps flashing"
     ===================================================================== */
  {
    /* (a) login page renders instantly, no "Checking access..." flash, no reload loop */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const p = await c.newPage();
    /* Note: react-router replaceState-upgrades the initial history entry on
       mount (adds a history key), which Playwright reports as a second
       same-URL navigation. Only navigations AWAY from /admin/login count. */
    let offLoginNavs = 0;
    p.on("framenavigated", (f) => {
      if (f === p.mainFrame() && !f.url().startsWith(`${APP}/admin/login`)) offLoginNavs++;
    });
    await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("input", { timeout: 10000 });
    let spinnerSeen = false;
    for (let i = 0; i < 6; i++) {
      const vis = await p.isVisible("text=Checking access").catch(() => false);
      if (vis) spinnerSeen = true;
      await wait(500);
    }
    check("Login stability: login form renders without any 'Checking access...' flash", !spinnerSeen);
    check("Login stability: page stays on /admin/login with no reload loop (5s)", offLoginNavs === 0 && p.url().includes("/admin/login"), `offLoginNavs=${offLoginNavs} url=${p.url()}`);
    await c.close();
  }
  {
    /* (b) a VALID JWT whose base64url payload contains '-'/'_' must NOT be
           treated as expired (this was the production logout-loop bug) */
    const b64urlJwt = (() => {
      const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      // payload chosen so its base64url encoding contains a "-" character
      return `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: "user?name>?", name: "Adwoa Admin", exp: Math.floor(Date.now() / 1000) + 365 * 86400 })}.c2ln`;
    })();
    if (!/[-_]/.test(b64urlJwt.split(".")[1])) console.log("NOTE: crafted payload lacks base64url char");
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript((u) => {
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("loginTime", String(Date.now()));
      localStorage.setItem("lastActivity", String(Date.now()));
    }, { ...ADMIN_USER, accessToken: b64urlJwt });
    const p = await c.newPage();
    await p.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("text=Business overview", { timeout: 20000 });
    /* the token monitor checks every 30s — wait a full cycle to prove the
       user is NOT kicked out to the login page */
    await wait(35000);
    check("Login stability: valid base64url JWT is NOT logged out by the token monitor (35s)", p.url().includes("/admin/dashboard"), p.url());
    await c.close();
  }
  {
    /* (c) an EXPIRED stored session on the login page: cleared quietly, no
           auto-redirect bounce, no flashing */
    const expiredJwt = (() => {
      const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      return `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: "u", exp: Math.floor(Date.now() / 1000) - 3600 })}.c2ln`;
    })();
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript((u) => {
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("loginTime", String(Date.now()));
      localStorage.setItem("lastActivity", String(Date.now()));
    }, { ...ADMIN_USER, accessToken: expiredJwt });
    const p = await c.newPage();
    await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("input", { timeout: 10000 });
    await wait(4000);
    const stored = await p.evaluate(() => {
      const raw = window.localStorage.getItem("user");
      return raw ? (typeof raw === "object" ? "still-stored" : "still-stored") : "cleared";
    });
    check("Login stability: expired stored session stays on login (no redirect bounce)", p.url().includes("/admin/login"), p.url());
    check("Login stability: expired stored session is cleared quietly", stored === "cleared", stored);
    await c.close();
  }
  {
    /* (d) redirect-loop circuit breaker: 3 recent auto-redirects => session
           cleared and the login page stays put instead of flashing */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript((u) => {
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("loginTime", String(Date.now()));
      localStorage.setItem("lastActivity", String(Date.now()));
      sessionStorage.setItem("franko_login_redirects", JSON.stringify([Date.now() - 3000, Date.now() - 2000, Date.now() - 1000]));
    }, ADMIN_USER);
    const p = await c.newPage();
    await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("input", { timeout: 10000 });
    await wait(3000);
    check("Login stability: redirect-loop circuit breaker keeps the user on the login page", p.url().includes("/admin/login"), p.url());
    await c.close();
  }
  {
    /* (e) opaque (non-JWT) token: treated as valid, user stays signed in */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript((u) => {
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("loginTime", String(Date.now()));
      localStorage.setItem("lastActivity", String(Date.now()));
    }, { ...ADMIN_USER, accessToken: "opaque-token-without-dots-123" });
    const p = await c.newPage();
    await p.goto(`${APP}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("text=Business overview", { timeout: 20000 });
    await wait(2000);
    check("Login stability: opaque (non-JWT) token keeps the user signed in", p.url().includes("/admin/dashboard"), p.url());
    await c.close();
  }

  /* =====================================================================
     12. POST-LOGIN NAVIGATION (reported: after sign-in the login page
         still displays instead of navigating to the role's page)
     ===================================================================== */
  {
    /* (a) manual sign-in with a poisoned auto-redirect streak: the fresh
           session must survive and the app must navigate away (to the
           role route) — never back to a wiped /admin/login. */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript(() => {
      sessionStorage.setItem("franko_login_redirects", JSON.stringify([Date.now() - 3000, Date.now() - 2000, Date.now() - 1000]));
    });
    const p = await c.newPage();
    await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("input", { timeout: 10000 });
    const inputs = await p.$$("input");
    await inputs[0].click();
    await inputs[0].fill("0240000000");
    const pw = p.locator('input[type="password"]');
    await pw.click();
    await pw.fill("signin-password-any");
    await p.locator('button:has-text("Sign In")').click();
    await p.waitForURL(/\/admin\/dashboard/, { timeout: 15000 }).catch(() => {});
    const sessionAlive = await p.evaluate(() => !!localStorage.getItem("user"));
    check("Post-login: sign-in with an old redirect streak navigates to the role page (not stranded on login)", p.url().includes("/admin/dashboard"), p.url());
    check("Post-login: the freshly stored session survives sign-in", sessionAlive === true, sessionAlive ? "session stored" : "session CLEARED");
    await c.close();
  }
  {
    /* (c) poisoned return-to ("/junk") must NOT loop login <-> catch-all:
           the login page must fall back to the role route instead */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript((u) => {
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("loginTime", String(Date.now()));
      localStorage.setItem("lastActivity", String(Date.now()));
      sessionStorage.setItem("franko_return_to", "/junk-return-path");
    }, ADMIN_USER);
    const p = await c.newPage();
    let navs = 0;
    p.on("framenavigated", (f) => { if (f === p.mainFrame()) navs++; });
    await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
    await wait(5000);
    check(
      "Post-login: poisoned return-to target does not loop the login page (lands on role route, few navs)",
      p.url().includes("/admin/dashboard") && navs <= 3,
      `url=${p.url()} navs=${navs}`
    );
    await c.close();
  }
  {
    /* (d) signed-in user opens a dead link: must end on the role route,
           never blink between the catch-all and the login page */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await c.addInitScript((u) => {
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("loginTime", String(Date.now()));
      localStorage.setItem("lastActivity", String(Date.now()));
    }, ADMIN_USER);
    const p = await c.newPage();
    await p.goto(`${APP}/definitely-not-a-page`, { waitUntil: "domcontentloaded" });
    await wait(5000);
    check(
      "Post-login: signed-in user on an unmatched URL lands on the role route (no catch-all loop)",
      p.url().includes("/admin/dashboard"),
      p.url()
    );
    await c.close();
  }
  {
    /* (b) control: clean manual sign-in (no seeded streak) also navigates */
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const p = await c.newPage();
    await p.goto(`${APP}/admin/login`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("input", { timeout: 10000 });
    const inputs = await p.$$("input");
    await inputs[0].click();
    await inputs[0].fill("0240000000");
    const pw = p.locator('input[type="password"]');
    await pw.click();
    await pw.fill("signin-password-any");
    await p.locator('button:has-text("Sign In")').click();
    await p.waitForURL(/\/admin\/dashboard/, { timeout: 15000 }).catch(() => {});
    check("Post-login: clean sign-in navigates to the dashboard", p.url().includes("/admin/dashboard"), p.url());
    await c.close();
  }

  await browser.close();

  console.log("\n================ SUMMARY ================");
  console.log(`${results.filter((r) => r.pass).length}/${results.length} checks passed, ${failures} failed`);
  fs.writeFileSync("test/results.json", JSON.stringify(results, null, 2));
  process.exit(failures ? 1 : 0);
};

run().catch((e) => {
  console.error("TEST RUNNER CRASHED:", e);
  process.exit(2);
});

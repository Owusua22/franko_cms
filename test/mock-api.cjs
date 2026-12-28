// test/mock-api.js
/* ==========================================================================
   TEST-ONLY mock of the Franko CMS Lambda API.

   • Emulates the real API contract: GET /?endpoint=<path>&...params
   • Generates deterministic fake data (orders across 2024-01 → today,
     products, brands, customers, users, showrooms, categories).
   • Logs every request and exposes counters at /__test/stats so the e2e
     tests can assert exact API-call counts (before/after comparison).
   • Supports artificial per-range latency (?__slowFrom=YYYY-MM-DD) to test
     abort/stale-response behaviour.

   This file is a development/test harness only — the application source
   always talks to the real API (VITE_LAMBDA_BASE_URL). Nothing here is
   imported by src/.
   ========================================================================== */
const http = require("http");

const PORT = process.env.MOCK_PORT ? Number(process.env.MOCK_PORT) : 5199;

/* --------------------------- request statistics --------------------------- */
const stats = {
  total: 0,
  byEndpoint: {},
  log: [], // { t, endpoint, params }
};

const record = (endpoint, params) => {
  stats.total += 1;
  const key = endpoint.replace(/\/[0-9a-fA-F-]{6,}.*/, "/{id}") || endpoint;
  stats.byEndpoint[key] = (stats.byEndpoint[key] || 0) + 1;
  stats.log.push({ t: Date.now(), endpoint, params });
  if (stats.log.length > 5000) stats.log.shift();
};

/* ------------------------------ fake data -------------------------------- */
// Deterministic PRNG so data is stable across reloads.
let seed = 42;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const CYCLES = [
  "Completed", "Pending", "Processing", "Cancelled", "Delivery",
  "Confirmed", "Order Placement", "Not Answered", "Wrong Number", "Out of Stock",
];
const PAYMENT_MODES = ["Cash on Delivery", "Mobile Money", "Bank Transfer", "Card"];
const FIRST = ["Kwame", "Ama", "Kofi", "Akosua", "Yaw", "Abena", "Kojo", "Efua", "Nana", "Adwoa", "Kwesi", "Esi"];
const LAST = ["Mensah", "Owusu", "Boateng", "Asante", "Darko", "Agyeman", "Osei", "Amponsah", "Appiah", "Sarpong"];
const AGENTS = ["Peggy Andoh", "sarah koffie", "Florence Gbeve", "Regina Baah", "Hannah Jethro"];

const pad = (n) => String(n).padStart(2, "0");
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* Orders from 2024-01-01 to today (relative to server start). */
const TODAY = new Date();
const orders = [];
{
  let id = 1;
  const start = new Date(2024, 0, 1);
  for (let d = new Date(start); d <= TODAY; d.setDate(d.getDate() + 1)) {
    const perDay = Math.floor(rand() * 14); // 0–13 orders/day
    for (let i = 0; i < perDay; i++) {
      const isAgent = rand() < 0.25;
      const name = isAgent ? pick(AGENTS) : `${pick(FIRST)} ${pick(LAST)}`;
      const code = (rand() < 0.5 ? "ORD" : "APP") + String(100000 + id);
      orders.push({
        _id: `oid-${id}`,
        orderCode: code,
        orderDate: `${dateStr(d)}T${pad(Math.floor(rand() * 23))}:${pad(Math.floor(rand() * 59))}:00`,
        fullName: name,
        contactNumber: `024${String(1000000 + Math.floor(rand() * 8999999))}`,
        paymentMode: pick(PAYMENT_MODES),
        orderCycle: pick(CYCLES),
        customerId: `cust-${1 + Math.floor(rand() * 400)}`,
        quantity: 1 + Math.floor(rand() * 3),
      });
      id++;
    }
  }
}

/* Products */
const BRANDS = ["Samsung", "Apple", "Tecno", "Itel", "Nokia", "LG", "Sony", "Hisense"];
const CATEGORIES = ["Phones", "TVs", "Fridges", "Laptops", "Air Conditioners", "Washing Machines"];
const SHOWROOMS = ["Accra Central", "Kumasi Adum", "Takoradi Market Circle", "Products out of stock"];
const products = Array.from({ length: 240 }, (_, i) => {
  const brand = BRANDS[i % BRANDS.length];
  const category = CATEGORIES[i % CATEGORIES.length];
  const price = Math.round((300 + rand() * 12000) * 100) / 100;
  return {
    productID: `prod-${i + 1}`,
    productId2: `CTP2-${1000 + i}`,
    productName: `${brand} ${category.slice(0, -1)} Model ${100 + i}`,
    description: `Quality ${category.toLowerCase()} from ${brand}. Genuine Franko warranty.`,
    price,
    oldPrice: rand() < 0.3 ? Math.round(price * 1.15) : 0,
    brandName: brand,
    categoryName: category,
    showRoomName: SHOWROOMS[i % SHOWROOMS.length],
    status: rand() < 0.8 ? 1 : 0,
    dateCreated: new Date(2024, 5, 1 + (i % 300)).toISOString(),
    productImage: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", // inline data-URI image (lazy <img> path; no external requests)
  };
});

const brands = BRANDS.map((b, i) => ({ brandId: `b-${i}`, brandName: b }));
const categories = CATEGORIES.map((c, i) => ({ categoryId: `c-${i}`, categoryName: c }));
const showrooms = SHOWROOMS.map((s, i) => ({ showRoomId: `s-${i}`, showRoomName: s, showRoomCode: `SR-${i}` }));
const customers = Array.from({ length: 400 }, (_, i) => ({
  customerId: `cust-${i + 1}`,
  fullName: `${pick(FIRST)} ${pick(LAST)}`,
  contactNumber: `024${String(1000000 + i)}`,
  email: rand() < 0.5 ? `customer${i + 1}@example.com` : "",
}));
const users = [
  { uuserid: "u-1", fullName: "Admin User", email: "admin@frankotrading.com", contact: "0240000001", address: "Accra", position: "Admin" },
  { uuserid: "u-2", fullName: "Esi Mensah", email: "esi@frankotrading.com", contact: "0240000002", address: "Kumasi", position: "Supervisor" },
  { uuserid: "u-3", fullName: "Kojo Asante", email: "kojo@frankotrading.com", contact: "0240000003", address: "Accra", position: "Fulfillment" },
];

/* Sales-order items per order code/id */
const itemsByOrder = new Map();
orders.forEach((o) => {
  if (!itemsByOrder.has(o._id)) {
    const n = 1 + Math.floor(rand() * 3);
    const items = Array.from({ length: n }, (_, i) => {
      const p = products[Math.floor(rand() * products.length)];
      const qty = 1 + Math.floor(rand() * 2);
      return {
        id: `${o._id}-item-${i}`,
        productName: p.productName,
        imagePath: "",
        quantity: qty,
        price: p.price,
        total: Math.round(p.price * qty * 100) / 100,
        fullName: o.fullName,
        contactNumber: o.contactNumber,
        orderDate: o.orderDate,
        discount: 0,
        deliveryFee: 25,
      };
    });
    itemsByOrder.set(o._id, items);
    itemsByOrder.set(o.orderCode, items);
  }
});

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/* Range whose responses are artificially slow (for stale/abort tests) */
let slowRange = null; // { from, to, ms }

const parseDate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

/* ------------------------------ the server -------------------------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const endpoint = url.searchParams.get("endpoint") || "";

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Content-Type", "application/json");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  /* -------- test control endpoints (not part of the real API) -------- */
  if (url.pathname === "/__test/stats") {
    res.writeHead(200);
    res.end(JSON.stringify({ total: stats.total, byEndpoint: stats.byEndpoint }));
    return;
  }
  if (url.pathname === "/__test/log") {
    res.writeHead(200);
    res.end(JSON.stringify(stats.log));
    return;
  }
  if (url.pathname === "/__test/reset") {
    stats.total = 0;
    stats.byEndpoint = {};
    stats.log = [];
    res.writeHead(200);
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url.pathname === "/__test/add-order") {
    // Simulates a NEW order arriving (placed on the website / agent app)
    const code = `NEW${Date.now().toString().slice(-6)}`;
    const now = new Date();
    const order = {
      _id: `new-${Date.now()}`,
      orderCode: code,
      fullName: "New Customer",
      contactNumber: "0249999999",
      orderDate: now.toISOString(),
      orderCycle: "Order Placement",
      paymentMode: "Cash on Delivery",
    };
    orders.push(order);
    itemsByOrder.set(order._id, [
      { id: `${order._id}-i1`, productName: "Samsung TV New", imagePath: "", quantity: 1, price: 1500, total: 1500, fullName: order.fullName, contactNumber: order.contactNumber },
    ]);
    res.writeHead(200);
    res.end(JSON.stringify({ ok: true, orderCode: code }));
    return;
  }
  if (url.pathname === "/__test/slow") {
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const ms = Number(url.searchParams.get("ms") || 0);
    slowRange = from && to && ms > 0 ? { from, to, ms } : null;
    res.writeHead(200);
    res.end(JSON.stringify({ ok: true, slowRange }));
    return;
  }

  record(endpoint, Object.fromEntries(url.searchParams.entries()));

  const send = (data, ms = 40) => {
    setTimeout(() => {
      res.writeHead(200);
      res.end(JSON.stringify(data));
    }, ms);
  };

  /* ------------------------------ API routes ------------------------------ */
  if (endpoint.startsWith("/Order/GetOrdersByDate/")) {
    const parts = endpoint.split("/");
    const from = parts[3];
    const to = parts[4];
    let ms = 120; // simulate a real-ish API latency
    if (slowRange && slowRange.from === from && slowRange.to === to) {
      ms = slowRange.ms;
    }
    const fromD = parseDate(from);
    const toD = parseDate(to);
    const list = orders.filter((o) => {
      const d = parseDate(o.orderDate.slice(0, 10));
      return d >= fromD && d < toD;
    });
    send(list, ms);
    return;
  }

  if (endpoint.startsWith("/Order/SalesOrderGet/")) {
    const id = decodeURIComponent(endpoint.split("/")[3] || "");
    send(itemsByOrder.get(id) || [], 180);
    return;
  }

  if (endpoint.startsWith("/Order/GetOrderDeliveryAddress/")) {
    const code = decodeURIComponent(endpoint.split("/")[3] || "");
    const order = orders.find((o) => o.orderCode === code);
    send(
      order
        ? [
            {
              recipientName: order.fullName,
              recipientContactNumber: order.contactNumber,
              address: `${Math.floor(rand() * 200) + 1} Independence Avenue, Accra`,
              orderNote: rand() < 0.3 ? "Call before delivery" : "",
            },
          ]
        : [],
      400 // deliberately slower than SalesOrderGet — proves optional data never blocks
    );
    return;
  }

  if (endpoint.startsWith("/Order/UpdateOrderTransition/")) {
    const parts = endpoint.split("/");
    const cycle = decodeURIComponent(parts[3] || "");
    const orderId = decodeURIComponent(parts[4] || "");
    const order = orders.find((o) => o._id === orderId || o.orderCode === orderId);
    if (order) order.orderCycle = cycle;
    send(order || { responseCode: "1", responseMessage: "Updated" }, 150);
    return;
  }

  if (endpoint === "/Order/OrderLifeCycle-Get") {
    send(CYCLES, 30);
    return;
  }

  if (endpoint === "/Product/Product-Get") {
    send(products, 300); // heavy catalogue — realistic
    return;
  }
  if (endpoint === "/Product/GetAllCTP002ProductVariants") {
    send([], 250);
    return;
  }
  if (endpoint === "/Product/GetProductsWithoutVariants") {
    send(products.slice(0, 20), 200);
    return;
  }
  if (endpoint.startsWith("/Product/Product-Get-by-Product_ID/")) {
    const code = decodeURIComponent(endpoint.split("/")[3] || "");
    send(products.find((p) => p.productID === code) || {}, 150);
    return;
  }
  if (endpoint.startsWith("/Product/GetProductImages/")) {
    send([], 100);
    return;
  }

  if (endpoint === "/Brand/Get-Brand") return send(brands, 100);
  if (endpoint === "/Category/Category-Get") return send(categories, 100);
  if (endpoint === "/ShowRoom/Get-ShowRoom") return send(showrooms, 100);
  if (endpoint === "/Users/Customer-Get") return send(customers, 250);
  if (endpoint === "/Users/Access") return send(users, 150);

  /* -------- real login flow (used by the deep-link production repro) ------- */
  if (endpoint === "/Users/LogIn") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      stats.total += 1;
      stats.byEndpoint["/Users/LogIn"] = (stats.byEndpoint["/Users/LogIn"] || 0) + 1;
      let contact = "";
      try { contact = JSON.parse(body).contactNumber || ""; } catch {}
      const jwt = require("crypto").createHmac; // (jwt built below, deterministic)
      const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 86400 * 30, contact })}.sig`;
      res.writeHead(200);
      res.end(JSON.stringify({
        response: { responseCode: "1", responseMessage: "Login successful" },
        status: true,
        accessToken: token,
        refreshToken: "refresh-token-1",
      }));
    });
    return;
  }
  if (endpoint === "/Users/GetUserById") {
    return send({
      uuserid: "u-admin",
      fullName: "Adwoa Admin",
      position: "Admin",
      contactNumber: "0240000000",
      contact: "0240000000",
      email: "admin@frankotrading.com",
    }, 120);
  }

  // Auth-ish fallbacks (not exercised — tests inject a session)
  send({ responseCode: "0", responseMessage: `Unhandled endpoint: ${endpoint}` }, 30);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Mock Franko API listening on http://localhost:${PORT}`);
  console.log(`Orders generated: ${orders.length} (2024-01-01 → ${dateStr(TODAY)})`);
});

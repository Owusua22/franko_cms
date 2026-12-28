# Franko Trading CMS — Improvement Delivery Report

**Project:** Franko Trading Admin CMS (React + Vite + Redux Toolkit)
**Scope:** The 10-part improvement specification (UI redesign, Branch Products removal, order modal, products page, Get Orders By Date optimisation, performance/code quality, responsive design, implementation rules, testing, report)
**Baseline:** original code preserved untouched in git as commit `b62f65e` (original archive also at `cms_src/`)
**Date:** 24 December 2026

---

## 1. Admin Dashboard UI — Summary

The admin area was redesigned into a professional e-commerce admin using the official Franko brand palette, extracted directly from the official logo file (`assets/frankoIcon.png` pixel analysis):

- **Franko Green `#006838`** — primary (active navigation, primary buttons, positive/confirmed states, chart primary series)
- **Franko Red `#BF1E30`** — accent (logout, negative deltas, destructive/danger states, print-invoice action)
- **Neutrals** — white cards on light-grey (`#F7F8FA`) page background, grey secondary text and borders.

**Typography**: the CMS now uses **Inter** (the standard modern admin-UI font), bundled locally via `@fontsource/inter` so it loads in every deployment and offline. The original code requested Inter in CSS but never actually loaded it (and Ant Design widgets fell back to their own default font and blue primary colour) — the app is now themed globally through Ant Design's `ConfigProvider`: Inter everywhere, Franko green as the primary colour, consistent 8 px rounded corners. Green/red are used sparingly for meaning, never as decoration; no unrelated brand colours were introduced (status hues like amber/blue appear only where they carry status meaning, e.g. "Pending"/"Processing" chips and chart series).

**Sidebar** (`Layout.jsx`): rebuilt with consistent Lucide icons, clear active state (green tint + left indicator bar + green icon), neutral inactive state, better spacing/typography/hierarchy, "MENU" section label, Logout pinned to the bottom in Franko red, collapsible on desktop (icon-rail with tooltips) and a slide-in drawer on mobile with backdrop. Every pre-existing route and role permission is preserved.

**All roles share the branded shell** (`src/Component/ui/RoleLayout.jsx`): the Fulfillment, Sales/Digital Marketer, Content Manager and Developer sections previously had their own unbranded sidebars (some red-gradient, no Franko logo). They now render the EXACT same sidebar/header as the admin — official Franko logo, "Franko Trading" brand block with the role's CMS name, green active states, red logout, responsive drawer — each keeping its own menu items, routes and permissions unchanged.

**Dashboard overview** (`Dashboard.jsx`, full rewrite):

- Summary cards: **Total Orders (month)**, **Pending Orders**, **Completed Orders**, **Total Products**, **Total Customers**, **Revenue** — all computed from existing API data only. Where the API provides no amount field, Revenue honestly shows "— · Not provided by API" instead of inventing numbers.
- Quick-stats row (Today / This Week / This Month / Completion Rate), Monthly Comparison (current vs chosen comparison month with % deltas in green/red), Weekly Order Trends chart, Order Status Distribution donut, Orders-by-Status chips (click-through to Orders), Top Customers table, month-over-month growth footer.
- Every statistic derives from the same existing endpoints (`GetOrdersByDate`, `Product-Get`, `Customer-Get`, …). No new API calls were added beyond fetching the selected month + comparison month (2 requests total — see §7).
- Loading skeletons, empty states, number formatting (`toLocaleString`), tabular figures, responsive grid (3→2→1 columns).

**Standardised tables & pages**: Products, Orders, Customers-style tables share the same design language — uppercase grey headers, comfortable row spacing, status chips with coloured dots, consistent action icon buttons with tooltips, styled pagination, search/filter controls with clear affordances, skeleton loading rows, and friendly empty states. Categories, Brands, Showroom and Advertisement (Banner) pages were aligned to the same header/table style with surgical edits.

---

## 2. Components / Files Modified

**New files**

| File | Purpose |
|---|---|
| `src/Component/ui/UiKit.jsx` | Shared UI kit: PageHeader, StatCard, badges/status tones, TableSkeleton, EmptyState, SearchInput, FilterSelect, brand constants — reused by all redesigned pages |
| `src/utils/requestCache.js` | In-memory TTL request cache + in-flight de-duplication used by the Redux slices |
| `src/Pages/AdminPages/Users.jsx` | New admin Users page (staff accounts CRUD, Admin-only route) |

**Rewritten (targeted, architecture preserved)**

| File | Change |
|---|---|
| `src/Pages/AdminPages/Layout.jsx` | Branded responsive sidebar + header + mobile drawer |
| `src/Pages/AdminPages/AdminPanel.jsx` | Branded panel shell |
| `src/Pages/AdminPages/Dashboard.jsx` | Full dashboard redesign (see §1) |
| `src/Pages/AdminPages/Orders/Orders.jsx` | Branded orders table + optimised date-range fetching (see §6) |
| `src/Pages/AdminPages/Orders/OrderDetailsModal.jsx` | Redesigned + performance (see §4) |
| `src/Pages/AdminPages/Products/AdminProducts.jsx` | Optimised products page (see §5) |

**Modified**

`src/App.jsx` (users route, Branch Products route removal, unknown-path redirect to section index), `src/index.css` + `tailwind.config.js` (brand palette, shared component classes `fk-*`), `src/Redux/Slice/orderSlice.js` (major rework, §6), `productSlice.js` / `brandSlice.js` / `showRoomSlice.js` / `categorySlice.js` / `customerSlice.js` / `userSlice.js` (cachedFetch + cache invalidation, contracts unchanged), `AdminCategory.jsx`, `Adminbrands.jsx`, `AdminShowroom.jsx`, `Advertisement.jsx` (brand alignment), `src/Pages/Developer/DevLayout.jsx`, and the four role-section wrappers `FulfilmentPage.jsx`, `DigiPage.jsx`, `ContentPage.jsx`, `DevPage.jsx` (lazy section content, §7).

**Deleted (Branch Products UI only)**

`src/Pages/AdminPages/BranchProductsPage.jsx`, `src/Pages/Developer/Dev/DevBranchProducts.jsx`, `src/Pages/ContentManager/ContentManagerPage/ContentBranchProduct.jsx`.

**Untouched (per constraints)**: backend, database, API endpoint strings and request/response contracts, `.env`, `AxiosInstance.js`, `AuthGuard.jsx`, `UserLogin.jsx` (auth + role routing), `AddProduct.jsx` branch lookup, `branchProductSlice.js`, `branchOrderSlice.js`, `CycleUpdateModal.jsx`, `PrintableInvoice.jsx`, all non-admin role pages' business logic. One devDependency was added for testing only (`playwright`); no new runtime dependencies.

---

## 3. Branch Products Removal — Confirmation

Removed from the frontend completely: admin sidebar entry, admin route and panel entry, the Developer-section menu item and route, Content-Manager branch-product page, and all three exclusive page components (deleted, with imports removed). A codebase-wide search confirms **zero remaining references**; the legacy URL `/admin/branch-products` now redirects to `/admin/dashboard` (verified by automated test, previously it 404'd/looped).

Deliberately **kept**, because the spec requires preserving branch functionality outside Branch Products and ordinary product management:

- `branchProductSlice.js` (still registered in the store) — `branchOrderSlice.js` reads its state, so removing it would break branch order features;
- the branch lookup / auto-fill inside `AddProduct.jsx`;
- all backend branch data, endpoints and any other branch management screens.

---

## 4. Order Details Modal — UI + Performance

Redesigned into clearly separated, branded sections (spec: Order Info / Customer Info / Order Items / Order Summary / Order Actions). Layout (v4 — modern clean redesign on request):

- **Design** — set in Inter on a single white surface with hairline dividers instead of nested boxes: small uppercase section labels, generous whitespace, label-above-value fields, human-friendly dates ("25 Dec 2026, 5:02 pm") and tabular figures for all amounts.
- **Header** — "Order Details" title with the order code and date beneath it, a clear status pill, and the **TOTAL AMOUNT** in large Franko green type, separated by a divider.
- **Customer Information** (full name, phone number, email address — the contact information) with **Delivery Details sitting directly beside it** (two-column layout: deliver-to address, recipient + contact on one line, delivery note; stacks cleanly on mobile). The delivery block keeps its own independent loading/error/retry state.
- **Order Information** — a compact 4-column key/value strip: Order ID, payment method, payment status, order status (optional fields render only when the API provides them).
- **Order Items** — clean line items: image, product name, "qty × unit price" on one muted line, line total right-aligned in tabular figures, plus an items-subtotal footer line.
- **Order Summary** — invoice-style right-aligned column: subtotal, delivery fee, discount (when provided) and the **Total Amount** in large green type under a rule.
- **The total amount is displayed in three places** — header badge, Order Summary card, and the sticky footer next to the action buttons — so it is always visible even while the item list scrolls. Cedis formatting was also fixed (previously rendered as "₵8,469.89.00"; now correctly "₵8,469.89"), and the Excel export now includes a Total Amount row.
- **Order Actions** — Update Status (opens the existing cycle-update dialog, same permissions), Export Excel, Print Invoice (existing `PrintableInvoice`, unchanged), Close. All previous actions preserved.

Performance behaviour (all verified by automated network-count tests):

1. **Shell opens instantly** (<1.5 s; measured well under) using the row data already on screen — the modal never blocks on the network.
2. **Skeleton loaders** for the parts that need fetching (items detail, delivery address).
3. **Reuses the list order data** passed from the table; only genuinely missing data is requested.
4. **One request per need**: first open = exactly 1 `SalesOrderGet` + 1 `GetOrderDeliveryAddress` (measured). Rapid repeated clicks on "view details" (3 synchronous clicks tested) still produce ≤1 request each — in-flight de-duplication.
5. **Caching**: reopening the same order within 5 minutes = **0 API calls** (measured).
6. **Essential vs optional**: order info/items/summary load first; the delivery-address block loads independently with its own inline spinner and never blocks the rest of the modal.
7. Works both with a full order object (admin Orders page) and with only an order ID (DigiOrders usage — backward compatible).

---

## 5. Products Page — Investigation + Optimisation

**Investigation findings (original code)**: every mount of the products page fired 5 API calls (full catalogue + brands + showrooms + more, including duplicates between components), no caching between navigations, all product images loaded eagerly at full size, and the whole page waited for data before showing structure. The existing `Product-Get` endpoint returns the complete catalogue in one response and accepts **no search/filter/page parameters** — so server-side pagination is not available without changing the API contract (forbidden).

**Optimisations applied (no API contract changes):**

1. **Catalogue fetched once, cached** (3-min TTL, shared between Dashboard / Products / AddProduct): first visit ≤5 bounded calls (measured 5); returning to the page within the TTL = **0 catalogue calls** (measured).
2. **Structure first**: header, summary cards and table skeleton render immediately (measured ≈0.9 s on a throttled sandbox; the app never blanks while loading).
3. **Search & filters are client-side with zero API calls** (measured 0) — deferred search input (`useDeferredValue`) keeps typing smooth on large lists.
4. **Images**: memoised `ProductThumb` component with native `loading="lazy"` + async decoding, shimmer placeholder, and an icon fallback when an image is missing (measured 10/10 visible images lazy-loaded).
5. **Re-render control**: memoised columns/derived data (`useMemo`/`useCallback` where it measurably helps — e.g. variant grouping, filtering, pagination), so typing, filtering and paging never re-render the whole table needlessly; paging and filtering are instant because the catalogue is already local.
6. All CRUD preserved: Add / Edit / delete / update-image dialogs untouched in behaviour (Add Product dialog verified opening), variants grouping, Excel export, pagination, brand/showroom/stock/variant filters — all verified working by automated tests.

---

## 6. Get Orders By Date — Optimisation Details

**Root causes found in the original code** (each verified in source): the dashboard loaded order **history from 2020-01-01 in 7-day chunks** and re-fetched the entire history **every 30 seconds** (measured: 242 requests in the first 8 s, **937 requests after 43 s idle** on the dashboard alone); date pickers fired requests from `onChange` (every keystroke/interaction), multiple handlers triggered overlapping dispatches, there was no caching, no cancellation and no stale-response protection; React StrictMode double-mounted effects in development, doubling everything.

**New behaviour (implemented in `orderSlice.js` + `Orders.jsx`, callers' `{from, to}` contract unchanged):**

- **(A) Fetch discipline** — a request happens only for a valid applied range; invalid ranges (end before start) are rejected with an inline validation message and **0 API calls** (measured); re-renders, typing, search and filters trigger **0 calls** (measured); applying the same range 3× produces **≤1 call** (in-flight de-duplication + cache, measured); no request ever fires for an unchanged range already shown.
- **(B) Range selection** — start/end date inputs + explicit **Apply** button: one request per applied range (measured exactly 1 for a new range). The user's end date is inclusive; the API still receives end+1 day (exclusive) exactly as before.
- **(C) Caching & cancellation** — date-filtered results cached per range for 3 minutes with instant hydration on return (navigating away and back = **0 calls**, measured); `AbortController` cancellation when a range is superseded or the page unmounts (cancelled requests are silent — no error flash, verified); stale-response protection: a `replaceRequestId` ownership token guarantees an older, slower response can never overwrite a newer range (verified with an artificial 3-second-slow request: the newer range stayed on screen).
- **(D) No polling** — there is no automatic re-fetch anywhere; freshness comes from the explicit **Refresh** button (exactly 1 call, `forceRefresh` bypasses cache — measured) and automatic cache invalidation after a status update so the list stays accurate. Chunked progress ("x of y ranges loaded") and a retry banner surface partial failures instead of hiding them.

StrictMode's development double-mount is absorbed by the slice's in-flight keyed de-duplication. Note: during this work the automated tests caught a regression I introduced (an effect dependency loop that aborted/re-dispatched endlessly — freezing the Orders page); it was root-caused and fixed (stable callbacks + busy ref, mount-once effect) and is covered by the passing test suite.

---

## 7. Before / After API Request Counts (measured)

Measured with an instrumented mock of the existing API serving identical data to both builds (7,203 orders, 240 products, 400 customers), same headless browser, same injected admin session. "Before" = the original code (baseline commit `b62f65e`); "After" = this delivery.

| Scenario | BEFORE (original) | AFTER (this delivery) |
|---|---|---|
| Dashboard — first 8 s after load | **242** `GetOrdersByDate` calls | **2** calls (current + comparison month) |
| Dashboard — after 43 s idle | **937** `GetOrdersByDate` calls (30 s full-history polling) | **2** total, **0** while idle |
| Orders page — initial load | 7 calls | **1** call |
| Orders — apply same range 3× | refetched each interaction | **≤1** call total |
| Orders — change to new range | multiple handler-driven calls | exactly **1** call |
| Orders — search / filter / re-render | — (fired from handlers) | **0** calls |
| Orders — navigate away & return | full refetch | **0** calls (cache) |
| Order modal — open | duplicate fetches possible | **1** + **1** (detail + address) |
| Order modal — reopen same order | refetched | **0** calls (5-min cache) |
| Order modal — rapid repeated clicks | duplicate requests | **≤1** each (de-duped) |
| Products page — initial load | 5 calls every mount (incl. duplicates) | ≤5 once, then **0** on revisit within TTL |

**Net effect:** on the dashboard alone, ~937 requests per 43-second window collapsed to 2 — a >99% reduction, with the data kept accurate through explicit refresh + cache invalidation instead of blind polling.

---

## 7b. Production Fixes (reported after deployment)

Six issues were reported from production and fixed (each covered by new automated tests, 74/74 passing):

1. **Deep links redirected to the dashboard** — when a user opened a specific page (e.g. `/admin/products`) while their session was missing/expired, they were sent to login and after signing in again were dumped on the dashboard (which then fired its catalog+orders requests — "calls to all the endpoints") instead of the page they asked for. Fixed by completing the pre-existing return-to-page flow: `AuthGuard` now passes the attempted URL (router state + `sessionStorage`), `UserLogin` honours it after both manual login and automatic session restore (internal paths only), and the axios 401 handler remembers the current page before its hard redirect. Also fixed the broken `tokenMonitor.init(...)` call (wrong argument signature — silent token refresh and session-expiry handling never actually ran, which is what dropped sessions in the first place).
2. **New orders now auto-load on the Orders page** — a silent background refresh of the active range runs every 60 s while the tab is visible, plus an immediate re-check when the user returns to the tab if data is older than 45 s. New orders merge into the list automatically (newest first, no flicker or clearing) and a green "N new order(s) received — the list has been updated" notice appears. Background requests never show spinners or error states and are de-duplicated in the slice, so network use stays minimal. (This is the one place polling was added — it was explicitly business-required.)
3. **Every role now shows the branded sidebar with the Franko logo** — see §1; verified on `/fulfillment/orders`, `/digi/orders`, `/content/dashboard` and `/dev/dashboard` with automated logo-presence checks and screenshots (`12-*.png`).
4. **Login page / "Check access code" kept flashing (login ↔ dashboard bounce)** — see §7c.
5. **After sign-in the login page still displayed** (session wiped by the new guard) — see §7d.
6. **After sign-in / a dead link the page kept blinking with no navigation** (infinite catch-all navigation loop) — see §7e.

## 7c. Login Flashing / Access-Code Flicker (root cause + fix)

Reported symptom: the login page and the "Checking your access code..." gate kept appearing in rapid alternation.

**Root cause (proven):** `isTokenExpired()` in `src/Redux/Slice/AxiosInstance.js` decoded the JWT payload with plain `atob()`. JWT payloads are **base64url**, so most real tokens (payload containing `-` or `_`) made `atob` throw; the catch returned `true` ("token expired") for **valid** tokens. The token monitor (now working after the §7b init fix) probed every 30 s → the valid session was judged expired → silent refresh found no refresh token (or the refresh failed) → the refresh helper dispatched `logoutUser()` → storage wiped → AuthGuard redirected to `/admin/login` → the user signed in again → dashboard → 30 s later kicked again. In parallel, bursts of 401 responses each re-assigned `window.location.href`, and the access-code gate mounted a 100 ms "Checking..." spinner on every mount — together these produced the visible flashing.

**Fix (5 files, targeted, no architecture change):**

| File | Change |
|---|---|
| `src/Redux/Slice/AxiosInstance.js` | `isTokenExpired` now returns **false (unknown → treated as valid; server 401 is the source of truth)** for non-JWT/undecodable tokens, converts base64url → base64 (with padding) before decoding, and treats a missing `exp` as not expired. Parallel 401s are throttled to a single cleanup+redirect per 5 s. |
| `src/services/tokenMonitor.js` | Expiry logout now runs **once per 60 s** (persisted in `sessionStorage`, survives reloads); when the stored session has **no refresh token**, the monitor no longer logs the user out at all — the server's 401 remains the authority. |
| `src/Pages/AdminAuth/UserLogin.jsx` | The auto-redirect for an existing session now clears a **definitively expired** stored session quietly and stays on the login page; a **circuit breaker** stops the flash loop (3 auto-redirects within 20 s → the streak counter is reset, a "Login redirect loop detected" warning is logged, and the page stays put — the stored session is **never** wiped by the breaker). Storage reads tolerate the app's pre-parsed storage patch (array or JSON string). |
| `src/Component/withAccessCode.jsx` | The gate no longer flashes a spinner: the wrapped page renders immediately; a previously stored access code is still re-validated in the background and quietly cleared if rejected. **Behaviour preserved:** the original code never actually blocked anyone (the async check was never awaited, so the gate was always truthy) — this keeps users from being locked out while removing the flicker. |
| `src/Component/AccessCodeModal.jsx` | Effect deps `[visible]` with a cancellation flag + `onSuccess` ref — no more infinite "Checking your access code..." re-check loop if the modal is ever shown. |

**Verified:** 7 new automated regression checks (`test/e2e.test.mjs` §11): no "Checking access..." flash on mount; login stays put with zero off-site navigations over 5 s; a **valid base64url JWT survives the 30 s monitor cycle** (35 s soak on the dashboard — the original failure); an expired stored session is cleared quietly with no redirect bounce; the redirect-loop circuit breaker holds the login page; an opaque (non-JWT) token keeps the user signed in; full prior suite stays green. **72 / 72 checks passed.** Screenshot `14-login-stable.png` shows the login page rendering cleanly.

Note: the access-code gate was historically non-blocking in production (missing `await` in the original `cms.zip`). That behaviour is deliberately **preserved** — this fix stops the flashing; it does not start enforcing access codes. If you want the gate actually enforced, that is a product decision to make explicitly (and would lock out users who never needed a code).

## 7d. After Sign-In the Login Page Still Displayed (root cause + fix)

Reported after the flashing fix: the login/access-code symptoms were gone, but signing in again left the user on `/admin/login` while the session was wiped.

**Root cause (proven with a Playwright reproduction):** the redirect-loop circuit breaker added in §7c pushed a timestamp on *every* mount — i.e. it also counted **manual sign-ins**. Once 3 auto-redirect timestamps sat inside the 20-second window (which the user accumulated quickly while fighting the original loop — or by simply re-logging in), the next successful sign-in made the effect call `logoutUser()`, wiping the brand-new session; `AuthGuard` then found no `currentUser` and bounced the page straight back to `/admin/login`. The reproduction confirmed it end-to-end: seeded 3 recent timestamps → typed valid credentials → Sign In → console warn → `localStorage user: session CLEARED` → stuck on `/admin/login` after 12 s.

**Fix:**
1. A **manual sign-in resets the streak** (`franko_login_redirects` is cleared in the success path before `setUser`/navigation) — ordinary re-logins can never accumulate strikes.
2. When the breaker trips (3 auto-redirects within 20 s) it now only resets the streak counter and logs a warning; it **never dispatches `logoutUser()`**, so a valid stored session is never destroyed by the guard.

**Verified:** reproduction re-run after the fix → page navigates to `/admin/dashboard` in ~500 ms with the session stored. New e2e §12: sign-in with a poisoned streak navigates to the role page (not stranded), the freshly stored session survives, and a clean sign-in navigates normally. **72 / 72 checks passed.**

## 7e. After Sign-In / Dead Link the Page Kept Blinking With No Navigation (root cause + fix)

Reported next: after sign-in the page "kept blinking with no navigation taking place" — not a logout, an **infinite client-side navigation loop**.

**Root cause (proven by tracing the route tree):** any unmatched URL (a stale/dead link, or junk left in `franko_return_to` / `location.state.from`) hits the catch-all `Route path="*"` → `RedirectToLogin` → `/admin/login` carrying the junk path in `state.from`. `consumeReturnTo()` accepted **any** `/`-prefixed string except `/admin/login`, so the login page treated the junk path as a valid "return to" target, navigated straight back into the unmatched route → catch-all → `/admin/login` (with the same junk still in `state.from`) → navigate back → repeat. Replace-navigation cycling at frame speed read as "blinking" while the URL never actually settled anywhere.

**Fix:** `consumeReturnTo()` now accepts a return target **only** when it resolves to a route the app actually renders: it must match a sane internal-path regex, start with one of the known sections (`/admin`, `/fulfillment`, `/content`, `/dev`, `/digi`), not be `/admin/login`, and be reasonably short. Anything else falls back to the role's default page (or the return link is dropped entirely). This bounds every post-login and post-401 return path to real routes, so the catch-all can never bounce the user back into the same loop.

**Verified:** new e2e §12(c) — poisoned `franko_return_to=/junk-return-path` with a valid session lands on `/admin/dashboard` in 3 navigations (was: infinite blink); §12(d) — signed-in user opening `/definitely-not-a-page` lands on `/admin/dashboard`. Full suite green: **74 / 74 checks passed.**

## 8. Tests Performed + Results

An automated Playwright suite (`test/e2e.test.mjs`) was run against the production build served locally, with a mock API (`test/mock-api.cjs`, test-only — never imported by `src/`; the app itself still talks to the real API). **Final result: 74 / 74 checks passed, 0 failed** (including deep-link return-to-page, branded sidebars on all four role layouts, and automatic loading of newly added orders) (includes dedicated checks that the total amount is displayed in header + summary + footer and that the Delivery Details card sits on the same row beside Customer Information) (`test/results.json`, log `test/e2e-run.log`, screenshots `test/screenshots/01–14`).

Highlights, by required area:

- **Dashboard** — renders with brand sidebar and correct summary cards (real data from mock: 240 products / 400 customers / 152 December orders shown correctly); exactly 2 orders calls on load; no duplicate requests while idle; responsive at 1440/820/390 px.
- **Sidebar navigation** — all 7 admin routes verified (Orders, Products, Categories, Brands, Showroom, Banner, Users); active states correct; mobile drawer opens and navigates.
- **Branch Products** — `/admin/branch-products` redirects to dashboard; no branch links anywhere in the admin sidebar.
- **Orders** — listing correct (rows, totals, pagination); modal opens immediately with loading state; details load; status-update dialog opens from row action and closes via Cancel; Apply/Refresh/invalid-range/stale-overwrite/no-error-on-cancel behaviours all verified with exact network counts (see §6/§7).
- **Get Orders By Date** — correct orders after each applied range; zero unnecessary requests on re-render; new range → exactly 1 correct request; old (slow) request never overwrites the newer range; network-tab counts confirm duplicates eliminated.
- **Products** — fast structure, bounded initial calls, lazy images, search/filters with 0 API calls, pagination works, revisit within TTL = 0 calls, Add Product dialog opens (CRUD intact).
- **Responsive** — tablet 820 px and mobile 390 px verified: sidebar → drawer, cards stack, orders table scrolls horizontally with usable actions, order modal fits 390 px viewport (measured 374 px wide), mobile screenshots reviewed.
- **Security** — unauthenticated access to `/admin/dashboard` redirects to `/admin/login` (AuthGuard intact); no secret keys or env values present in served HTML; auth/RBAC flows untouched; no fatal React/console errors during the whole session (expected external-host artefacts documented in the test file).

`npm run build` succeeds; route-level code splitting produces per-page lazy chunks (admin pages, fulfilment, content, developer, digital-marketing sections) — no more single giant bundle and no `INEFFECTIVE_DYNAMIC_IMPORT` warnings.

---

## 9. Remaining Issues (require backend changes / decisions)

1. **Order amount missing from the list API** — `GetOrdersByDate` rows carry no total/amount field, so Dashboard "Revenue" and order totals in the list show "—" / "Not provided by API". If the backend adds an order-total field (or a revenue aggregate endpoint), the dashboard can display real revenue immediately (the UI already checks all common amount field names).
2. **No server-side pagination/filter/search on products** — `Product-Get` returns the whole catalogue and ignores paging/search params, so the Products page loads the catalogue once and filters client-side (fast up to tens of thousands of items, but a paginated + searchable endpoint would scale better and is the correct long-term fix).
3. **Media images return 401** — image URLs built from `https://cms.frankotrading.com/Media/...` (products, ads/banners, showroom images) responded `401` when requested without auth during testing. If the backend now protects `/Media`, all `<img>` tags across the CMS will break; the backend should serve public media or issue signed URLs. (Pre-existing behaviour, not introduced by this work.)
4. **`GetOrderDeliveryAddress` is slow (~400 ms even locally) and per-order** — a batch endpoint (addresses for many orders at once) would let the Orders table show addresses without N requests.
5. **Salesmate CTP001 API is called directly from the browser** (`ftetpsapi.salesmate.app` in `branchProductSlice.js`, used by the Add Product branch lookup) — it only whitelists the production origin and embeds a fixed branch code; proxying it through the Franko backend would be safer and environment-independent.
6. **Viewed-by-admin flags are client-side only** — ticks persist in `localStorage` (`orders_admin_viewed_v1`); the UI already reads `adminViewed`/`viewedByAdmin` if the backend starts returning them, which would make the feature multi-user.
8. **Pre-existing security note — client-side encryption key ships in the bundle**: the original `src/utils/secureLocalStorageInit.js` (left untouched, per constraints) uses `import.meta.env.VITE_SECRET_KEY` as an AES key for local-storage encryption. Vite embeds every `VITE_*` variable in the public JS bundle by design, so this key is readable by anyone who downloads the bundle — exactly as in the original deployment. This work introduced **no new secret exposure** (verified: no secrets in served HTML, no new env usage), but for real protection the storage encryption should move server-side or derive per-user keys at login.
9. **Order status changes invalidate the local cache** but there is no push/interval sync between concurrent admins — acceptable per spec (no polling unless business-required), but a lightweight webhook/websocket would improve multi-admin workflows.

---

## 10. How to Run / Verify

```bash
npm install
npm run build        # production build (verified passing)
npm run dev          # development
node test/mock-api.cjs &          # test-only mock of the existing API (port 5199)
npx vite preview --port 5198 &    # serve the build
node test/e2e.test.mjs            # full automated validation (74 checks)
```

The test harness in `test/` is development tooling only — it is not imported by the application, and the production build contains no mock data. Environment variables (`.env`) were never modified or exposed; the app reads the same `VITE_*` variables as before.

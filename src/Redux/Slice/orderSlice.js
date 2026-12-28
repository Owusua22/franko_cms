// src/Redux/Slice/orderSlice.js
import { createSlice, createAsyncThunk, createSelector } from "@reduxjs/toolkit";
import dayjs from "dayjs";
import axiosInstance from "./AxiosInstance";
import {
  cachedFetch,
  getCached,
  setCached,
  invalidateCache,
  cacheKeys,
} from "../../utils/requestCache";

/* --------------------------------------------------------------------------
   ✅ ROOT-CAUSE FIX for "timeout of 30000ms exceeded" while Network shows 200:

   The shared axios instance aborts at 30s. GetOrdersByDate for a whole month
   can take longer than that to stream its body, so axios rejects BEFORE the
   200 response finishes downloading.

   Fix strategy (list endpoint only):
     • Override `timeout` per request (request config wins over instance config).
     • Split very large ranges into chunks so each response is fast.
     • Retry a failed chunk once (GET is idempotent).
     • Push each chunk into the store as it arrives → the table fills
       progressively instead of waiting for the slowest window.

   REQUEST-EFFICIENCY REWORK (Get Orders By Date generated far too many calls):
     • Ranges up to CHUNK_DAYS are fetched with ONE request (was: one call per
       7-day window → a month cost 5 calls, a year 53 calls).
     • Identical concurrent requests are de-duplicated (double clicks, React
       StrictMode double-mount, several components asking for the same range).
     • Results per (from,to) are cached in memory for a short TTL, so
       navigating away and back — or re-selecting the same range — reuses the
       cached data instead of re-fetching. Pass forceRefresh:true to bypass.
     • Invalid ranges are rejected before any network activity.
   API contract unchanged: still GET /?endpoint=/Order/GetOrdersByDate/{from}/{to}.
   -------------------------------------------------------------------------- */
const LIST_TIMEOUT_MS = 90000; // was effectively 30000 via the instance
const LIST_RETRIES = 1;        // one extra attempt per chunk
const CHUNK_DAYS = 31;         // monthly windows — one request per month
const MAX_PARALLEL = 3;        // don't hammer the API
const ORDERS_CACHE_TTL_MS = 3 * 60 * 1000;   // 3 min for date-filtered lists
const DETAILS_CACHE_TTL_MS = 5 * 60 * 1000;  // 5 min for order detail records

const toErrorPayload = (error, fallback) => {
  const server =
    error?.response?.data?.message ??
    (typeof error?.response?.data === "string" ? error.response.data : null);
  return server || error?.message || fallback;
};

// Normalize any API payload into a plain array of orders.
export const toOrderArray = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  const candidates = [
    payload.data, payload.orders, payload.result,
    payload.Data, payload.Orders, payload.Result,
    payload.data?.orders, payload.data?.data, payload.result?.orders,
  ];
  for (const c of candidates) if (Array.isArray(c)) return c;
  if (payload.orderCode || payload.OrderCode || payload._id) return [payload];
  return [];
};

const unwrap = (payload) => payload?.data ?? payload?.result ?? payload;

// Stable identity for dedupe across chunks (never depend on orderCode existing).
const orderKey = (o) =>
  o?.orderCode ?? o?.OrderCode ?? o?._id ?? o?.id ??
  `${o?.fullName ?? ""}|${o?.orderDate ?? ""}|${o?.contactNumber ?? ""}`;

const isCanceled = (e) =>
  e?.code === "ERR_CANCELED" ||
  e?.name === "CanceledError" ||
  e?.name === "AbortError";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// `to` is exclusive (callers pass end + 1 day) — keep that semantics.
const buildChunks = (from, to) => {
  const start = dayjs(from);
  const end = dayjs(to);
  if (!start.isValid() || !end.isValid() || !end.isAfter(start)) {
    return [[from, to]];
  }
  const chunks = [];
  let cur = start;
  while (cur.isBefore(end)) {
    const next = cur.add(CHUNK_DAYS, "day");
    const chunkEnd = next.isAfter(end) ? end : next;
    chunks.push([cur.format("YYYY-MM-DD"), chunkEnd.format("YYYY-MM-DD")]);
    cur = chunkEnd;
  }
  return chunks;
};

const fetchChunk = async (from, to, signal) => {
  let lastErr;
  for (let attempt = 0; attempt <= LIST_RETRIES; attempt++) {
    try {
      const { data } = await axiosInstance.get("/", {
        params: { endpoint: `/Order/GetOrdersByDate/${from}/${to}` },
        timeout: LIST_TIMEOUT_MS, // ✅ overrides the instance's 30000
        signal,
      });
      return data;
    } catch (e) {
      if (isCanceled(e) || signal?.aborted) throw e;
      lastErr = e;
      if (attempt < LIST_RETRIES) await sleep(700 * (attempt + 1));
    }
  }
  throw lastErr;
};

/* ---------------- Range validation & in-flight de-duplication -------------- */
const isValidRange = (from, to) => {
  const start = dayjs(from);
  const end = dayjs(to);
  return (
    Boolean(from) && Boolean(to) && start.isValid() && end.isValid() && end.isAfter(start)
  );
};

// requestKey -> in-flight thunk promise. Prevents two identical queries from
// ever hitting the network at the same time (repeated clicks, StrictMode
// double-effects, multiple mounted consumers…).
const inflightRangeRequests = new Map();

const rangeKey = (from, to) => `${from}|${to}`;

/* --------------------------------------------------------------------------
   Loading / error COMPATIBILITY LAYER (unchanged contract):
   idle → loading === false, error === null; active → keyed objects.
   Always mutate through these helpers so immer never sees `false.orders = true`.
   -------------------------------------------------------------------------- */
const initialLoading = {
  orders: false, salesOrder: false, checkout: false, transition: false,
  lifeCycle: false, deliveryAddress: false, deliveryAddressFetch: false,
  deliveryUpdate: false,
};

const initialError = {
  orders: null, salesOrder: null, checkout: null, transition: null,
  lifeCycle: null, deliveryAddress: null, deliveryAddressFetch: null,
  deliveryUpdate: null,
};

const setLoadingFlag = (state, key, value) => {
  const current =
    state.loading && typeof state.loading === "object"
      ? state.loading
      : { ...initialLoading };
  const next = { ...current, [key]: value };
  state.loading = Object.values(next).some(Boolean) ? next : false;
};

const setErrorFlag = (state, key, value) => {
  const current =
    state.error && typeof state.error === "object"
      ? state.error
      : { ...initialError };
  const next = { ...current, [key]: value };
  state.error = Object.values(next).some((v) => v != null) ? next : null;
};

/* --------------------------------------------------------------------------
   Thunks
   -------------------------------------------------------------------------- */
export const fetchOrdersByDate = createAsyncThunk(
  "orders/fetchOrdersByDate",
  async ({ from, to, forceRefresh = false, merge = false, background = false }, { dispatch, signal, requestId, rejectWithValue }) => {
    const key = rangeKey(from, to);
    inflightRangeRequests.set(key, requestId);
    // Release the in-flight slot the moment the request is aborted (e.g. the
    // component unmounts or a newer range supersedes this one) so an
    // immediate re-dispatch for the same range is never mistaken for a
    // duplicate (React StrictMode aborts the first mount's request).
    const release = () => inflightRangeRequests.delete(key);
    if (signal) {
      if (signal.aborted) release();
      else signal.addEventListener?.("abort", release, { once: true });
    }
    try {
      return await fetchOrdersByDateBody(
        { from, to, forceRefresh, merge: merge || background },
        { dispatch, signal, requestId, rejectWithValue }
      );
    } finally {
      release();
    }
  },
  {
    // Runs BEFORE the pending action: stops invalid ranges and identical
    // concurrent requests from producing any network activity at all.
    condition: ({ from, to } = {}) => {
      if (!isValidRange(from, to)) return false; // never call the API for an invalid range
      const key = rangeKey(from, to);
      if (inflightRangeRequests.has(key)) return false; // identical request already running
      return true;
    },
  }
);

const fetchOrdersByDateBody = async (
  { from, to, forceRefresh, merge },
  { dispatch, signal, requestId, rejectWithValue }
) => {
    // Serve fresh cached results without touching the network. The store is
    // hydrated synchronously so the UI updates instantly (no loading flash).
    if (!forceRefresh) {
      const cached = getCached(cacheKeys.ordersByDate(from, to));
      if (cached) {
        dispatch(
          orderSlice.actions.ordersHydrate({
            requestId,
            from,
            to,
            orders: cached.orders,
            cachedAt: cached.cachedAt,
            merge,
          })
        );
        return {
          from,
          to,
          failedChunks: 0,
          totalChunks: 0,
          fromCache: true,
        };
      }
    }

    const chunks = buildChunks(from, to);
    let cursor = 0;
    let done = 0;
    let okChunks = 0;
    const failures = [];
    const collected = [];

    const worker = async () => {
      while (cursor < chunks.length) {
        const [cFrom, cTo] = chunks[cursor++];
        let incoming = [];
        try {
          const data = await fetchChunk(cFrom, cTo, signal);
          incoming = toOrderArray(data);
          okChunks++;
          collected.push(...incoming);
        } catch (e) {
          if (isCanceled(e) || signal.aborted) throw e; // superseded / unmounted
          failures.push(e);
        }
        done++;
        // ✅ Progressive update: rows show up as each window resolves.
        dispatch(
          orderSlice.actions.ordersChunkResult({
            requestId, orders: incoming, done, total: chunks.length, merge,
          })
        );
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(MAX_PARALLEL, chunks.length) }, worker)
      );
    } catch {
      return rejectWithValue({ aborted: true, message: "Request cancelled" });
    }

    if (okChunks === 0 && failures.length) {
      return rejectWithValue(
        toErrorPayload(failures[0], "Failed to fetch orders by date")
      );
    }

    // Cache the merged, de-duplicated result for this exact range — but only
    // when every chunk succeeded (never cache partial data as complete).
    if (failures.length === 0) {
      const map = new Map();
      collected.forEach((o) => {
        const k = orderKey(o);
        if (!map.has(k)) map.set(k, o);
      });
      setCached(
        cacheKeys.ordersByDate(from, to),
        { orders: Array.from(map.values()), cachedAt: Date.now() },
        ORDERS_CACHE_TTL_MS
      );
    }

    return { from, to, failedChunks: failures.length, totalChunks: chunks.length, fromCache: false };
};

export const checkOutOrder = createAsyncThunk(
  "orders/checkOutOrder",
  async (payload, { rejectWithValue }) => {
    try {
      const { data } = await axiosInstance.post("/", payload, {
        params: { endpoint: "/Order/CheckOutDbCart" },
      });
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to checkout order"));
    }
  }
);

export const fetchOrdersByCustomer = createAsyncThunk(
  "orders/fetchOrdersByCustomerOrAgent",
  async ({ from, to, customerId }, { rejectWithValue }) => {
    try {
      const { data } = await axiosInstance.get("/", {
        params: { endpoint: "/Order/GetOrderByCustomer", from, to, customerId },
        timeout: LIST_TIMEOUT_MS,
      });
      return data || [];
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to fetch orders"));
    }
  }
);

export const fetchOrdersByThirdParty = createAsyncThunk(
  "orders/fetchOrdersByThirdParty",
  async ({ from, to, ThirdPartyAccountNumber }, { rejectWithValue }) => {
    try {
      const { data } = await axiosInstance.get("/", {
        params: { endpoint: "/Order/GetOrderByThirdParty", from, to, ThirdPartyAccountNumber },
        timeout: LIST_TIMEOUT_MS,
      });
      return data || [];
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to fetch orders"));
    }
  }
);

export const updateOrderTransition = createAsyncThunk(
  "orders/updateOrderTransition",
  async ({ CycleName, OrderId }, { rejectWithValue }) => {
    try {
      const { data } = await axiosInstance.post("/", null, {
        params: { endpoint: `/Order/UpdateOrderTransition/${CycleName}/${OrderId}` },
      });
      // A status change makes previously cached date-filtered lists stale —
      // drop them so the next list fetch (or refetch) returns fresh data.
      invalidateCache("ordersByDate:");
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to update order transition"));
    }
  }
);

export const fetchOrderLifeCycle = createAsyncThunk(
  "orders/fetchOrderLifeCycle",
  async (_, { rejectWithValue }) => {
    try {
      const { data } = await axiosInstance.get("/", {
        params: { endpoint: "/Order/OrderLifeCycle-Get" },
      });
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to fetch order lifecycle"));
    }
  }
);

export const fetchSalesOrderById = createAsyncThunk(
  "orders/fetchSalesOrderById",
  async (orderId, { rejectWithValue }) => {
    try {
      // ✅ Cache + in-flight de-duplication: re-opening the same order's
      // modal (or double-clicking) reuses the already-fetched record
      // instead of firing a duplicate SalesOrderGet request.
      const data = await cachedFetch(
        cacheKeys.salesOrder(orderId),
        async () => {
          const response = await axiosInstance.get("/", {
            params: { endpoint: `/Order/SalesOrderGet/${orderId}` },
          });
          return response.data;
        },
        { ttlMs: DETAILS_CACHE_TTL_MS }
      );
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to fetch sales order"));
    }
  }
);

export const updateOrderDelivery = createAsyncThunk(
  "orders/updateOrderDelivery",
  async ({ orderCode, ...payload }, { rejectWithValue }) => {
    try {
      const OrderCode = payload?.OrderCode ?? orderCode;
      if (!OrderCode) throw new Error("OrderCode is required.");
      const body = { ...payload, OrderCode };
      const { data } = await axiosInstance.post("/", body, {
        params: { endpoint: `/Order/OrderDeliveryUpdate/${OrderCode}` },
      });
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to update order delivery"));
    }
  }
);

export const orderAddress = createAsyncThunk(
  "orders/orderAddress",
  async (payload, { rejectWithValue }) => {
    try {
      const { data } = await axiosInstance.post("/", payload, {
        params: { endpoint: "/Order/OrderAddress" },
      });
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to update order address"));
    }
  }
);

export const fetchOrderDeliveryAddress = createAsyncThunk(
  "orders/fetchOrderDeliveryAddress",
  async (OrderCode, { rejectWithValue }) => {
    try {
      if (!OrderCode) throw new Error("OrderCode is required.");
      // ✅ Cached + de-duplicated — same policy as the order details above.
      const data = await cachedFetch(
        cacheKeys.deliveryAddress(OrderCode),
        async () => {
          const response = await axiosInstance.get("/", {
            params: { endpoint: `/Order/GetOrderDeliveryAddress/${OrderCode}` },
          });
          return response.data;
        },
        { ttlMs: DETAILS_CACHE_TTL_MS }
      );
      return data;
    } catch (error) {
      return rejectWithValue(toErrorPayload(error, "Failed to fetch delivery address"));
    }
  }
);

/* --------------------------------------------------------------------------
   Slice
   -------------------------------------------------------------------------- */
const orderSlice = createSlice({
  name: "order",
  initialState: {
    orders: [],
    salesOrder: [],
    deliveryAddress: [],
    deliveryUpdate: null,
    lifeCycle: null,
    checkoutResult: null,
    checkoutDetails: localStorage.getItem("checkoutDetails") || {},
    orderAddressDetails: localStorage.getItem("orderAddressDetails") || {},
    lastFetchMeta: null,

    // ✅ NEW: chunked-fetch bookkeeping
    activeRequestId: null,   // stale chunks/rejections are ignored
    replaceRequestId: null,  // in-flight REPLACE-mode request (owns the list)
    ordersProgress: null,    // { done, total } while loading
    ordersWarning: null,     // partial-failure message (non-blocking)
    loadedRanges: [],        // [{ from, to, loadedAt }] — ranges already in the store

    loading: false,
    error: null,
  },
  reducers: {
    // Internal: merge one chunk into the list (deduped), update progress.
    // Staleness rules:
    //   • replace-mode chunks only apply to the request that currently owns
    //     the list (prevents an old range overwriting a newer one);
    //   • merge-mode chunks (dashboard month loads) apply whenever no
    //     replace-mode fetch is in flight — merging is safe because rows are
    //     de-duplicated by a stable key.
    ordersChunkResult: (state, action) => {
      const { requestId, orders: incoming, done, total, merge } = action.payload;
      const ownsList = requestId === state.activeRequestId;
      const mergeAllowed = merge && !state.replaceRequestId;
      if (!ownsList && !mergeAllowed) return; // stale response
      if (ownsList) state.ordersProgress = { done, total };
      if (incoming?.length) {
        const map = new Map();
        state.orders.forEach((o) => map.set(orderKey(o), o));
        incoming.forEach((o) => {
          const k = orderKey(o);
          if (!map.has(k)) map.set(k, o);
        });
        state.orders = Array.from(map.values());
      }
    },

    // Internal: hydrate the list from the in-memory cache — instant, no
    // loading state. `merge:true` keeps already-loaded rows (dashboard
    // loads several months into the same list).
    ordersHydrate: (state, action) => {
      const { requestId, from, to, orders = [], cachedAt, merge } = action.payload;
      if (merge) {
        // Never interfere with a replace-mode fetch that is currently running.
        if (state.replaceRequestId) return;
        const map = new Map();
        state.orders.forEach((o) => map.set(orderKey(o), o));
        orders.forEach((o) => {
          const k = orderKey(o);
          if (!map.has(k)) map.set(k, o);
        });
        state.orders = Array.from(map.values());
      } else {
        state.activeRequestId = requestId; // supersede any in-flight chunks
        state.orders = orders;
      }
      setLoadingFlag(state, "orders", false);
      setErrorFlag(state, "orders", null);
      state.ordersProgress = null;
      state.ordersWarning = null;
      state.lastFetchMeta = { from, to, fromCache: true, cachedAt };
      const rest = (state.loadedRanges || []).filter(
        (r) => !(r.from === from && r.to === to)
      );
      state.loadedRanges = [...rest, { from, to, loadedAt: cachedAt || Date.now() }].slice(-10);
    },

    clearLocalStorage: (state) => {
      localStorage.removeItem("checkoutDetails");
      localStorage.removeItem("orderAddressDetails");
      localStorage.removeItem("userOrders");
      state.checkoutDetails = null;
      state.orderAddressDetails = null;
      state.orders = [];
    },

    saveCheckoutDetails: (state, action) => {
      state.checkoutDetails = action.payload;
      localStorage.setItem("checkoutDetails", action.payload);
    },

    saveAddressDetails: (state, action) => {
      state.orderAddressDetails = action.payload;
      localStorage.setItem("orderAddressDetails", action.payload);
    },

    updateOrder: (state, action) => {
      const updated = action.payload;
      const index = state.orders.findIndex((o) => o._id === updated._id);
      if (index !== -1) {
        state.orders[index] = { ...state.orders[index], ...updated };
      }
    },

    // WARNING: overwrites the API-backed list with localStorage data.
    storeLocalOrder: (state, action) => {
      const { userId, orderId } = action.payload;
      const storedOrders = JSON.parse(localStorage.getItem("userOrders")) || [];
      const idx = storedOrders.findIndex(
        (o) => o.userId === userId && o.orderId === orderId
      );
      if (idx !== -1) storedOrders[idx] = action.payload;
      else storedOrders.push(action.payload);
      state.orders = storedOrders;
      localStorage.setItem("userOrders", JSON.stringify(storedOrders));
    },

    fetchOrdersByUser: (state, action) => {
      const userId = action.payload;
      const storedOrders = JSON.parse(localStorage.getItem("userOrders")) || [];
      state.orders = storedOrders.filter((o) => o.userId === userId);
    },

    clearOrders: (state) => {
      state.orders = [];
      state.salesOrder = [];
      state.deliveryAddress = [];
      state.checkoutResult = null;
      state.lastFetchMeta = null;
      state.activeRequestId = null;
      state.replaceRequestId = null;
      state.loadedRanges = [];
      state.ordersProgress = null;
      state.ordersWarning = null;
      state.loading = false;
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // ---------------- Orders list (chunked) ----------------
      .addCase(fetchOrdersByDate.pending, (state, action) => {
        const { merge, background } = action.meta.arg || {};
        if (background) {
          // Silent background refresh (new-order auto-load): keep the current
          // rows and loading state exactly as they are.
          return;
        }
        if (merge) {
          // Merge-mode loads (dashboard months) never steal list ownership.
          setLoadingFlag(state, "orders", true);
          setErrorFlag(state, "orders", null);
          return;
        }
        state.activeRequestId = action.meta.requestId;
        state.replaceRequestId = action.meta.requestId;
        setLoadingFlag(state, "orders", true);
        setErrorFlag(state, "orders", null);
        state.ordersWarning = null;
        state.ordersProgress = null;
        state.orders = []; // fresh range → don't mix old windows in
        state.lastFetchMeta = action.meta.arg ?? null;
      })
      .addCase(fetchOrdersByDate.fulfilled, (state, action) => {
        const { merge, background } = action.meta.arg || {};
        if (merge || background) {
          if (!state.replaceRequestId) setLoadingFlag(state, "orders", false);
          const { from, to, fromCache } = action.payload || {};
          if (from && to && !fromCache) {
            const rest = (state.loadedRanges || []).filter(
              (r) => !(r.from === from && r.to === to)
            );
            state.loadedRanges = [...rest, { from, to, loadedAt: Date.now() }].slice(-10);
          }
          return;
        }
        if (action.meta.requestId !== state.activeRequestId) return;
        state.replaceRequestId = null;
        setLoadingFlag(state, "orders", false);
        setErrorFlag(state, "orders", null);
        state.ordersProgress = null;
        const { failedChunks = 0, totalChunks = 0, from, to, fromCache } = action.payload || {};
        state.ordersWarning =
          failedChunks > 0
            ? `${failedChunks} of ${totalChunks} date ranges failed to load. Some orders may be missing — press Retry.`
            : null;
        if (from && to && !fromCache) {
          const rest = (state.loadedRanges || []).filter(
            (r) => !(r.from === from && r.to === to)
          );
          state.loadedRanges = [...rest, { from, to, loadedAt: Date.now() }].slice(-10);
        }
      })
      .addCase(fetchOrdersByDate.rejected, (state, action) => {
        const { merge, background } = action.meta.arg || {};
        if (background) return; // silent refresh — keep the current rows
        // A cancelled request (component unmounted, superseded by a newer
        // range, or de-duplicated by the condition) is NOT an error — it must
        // never surface a message or clear already-loaded rows.
        const wasCancelled =
          action.meta.aborted || action.meta.condition || action.payload?.aborted;
        if (merge) {
          if (!state.replaceRequestId) setLoadingFlag(state, "orders", false);
          if (!wasCancelled) {
            setErrorFlag(
              state,
              "orders",
              (typeof action.payload === "string" ? action.payload : action.payload?.message) ||
                action.error?.message ||
                "Failed to fetch orders by date"
            );
          }
          return;
        }
        if (action.meta.requestId !== state.activeRequestId) return;
        state.replaceRequestId = null;
        setLoadingFlag(state, "orders", false);
        state.ordersProgress = null;
        if (wasCancelled) return; // superseded/unmounted → silent
        setErrorFlag(
          state,
          "orders",
          (typeof action.payload === "string" ? action.payload : action.payload?.message) ||
            action.error?.message ||
            "Failed to fetch orders by date"
        );
        // Keep whatever chunks already arrived.
      })

      // ---------------- Cycle transition ----------------
      .addCase(updateOrderTransition.pending, (state) => {
        setLoadingFlag(state, "transition", true);
        setErrorFlag(state, "transition", null);
      })
      .addCase(updateOrderTransition.fulfilled, (state, action) => {
        setLoadingFlag(state, "transition", false);
        const updatedOrder = unwrap(action.payload) || {};
        const updatedCode =
          updatedOrder.orderCode ?? updatedOrder.OrderCode ?? updatedOrder._id;
        const index = state.orders.findIndex(
          (o) => (o.orderCode ?? o.OrderCode ?? o._id) === updatedCode
        );
        if (index !== -1) {
          state.orders[index] = { ...state.orders[index], ...updatedOrder };
        }
      })
      .addCase(updateOrderTransition.rejected, (state, action) => {
        setLoadingFlag(state, "transition", false);
        setErrorFlag(state, "transition",
          action.payload || action.error?.message || "Error updating order lifecycle");
      })

      // ---------------- Lifecycle catalog ----------------
      .addCase(fetchOrderLifeCycle.pending, (state) => {
        setLoadingFlag(state, "lifeCycle", true);
        setErrorFlag(state, "lifeCycle", null);
      })
      .addCase(fetchOrderLifeCycle.fulfilled, (state, action) => {
        setLoadingFlag(state, "lifeCycle", false);
        state.lifeCycle = action.payload;
      })
      .addCase(fetchOrderLifeCycle.rejected, (state, action) => {
        setLoadingFlag(state, "lifeCycle", false);
        setErrorFlag(state, "lifeCycle", action.payload);
      })

      // ---------------- Checkout ----------------
      .addCase(checkOutOrder.pending, (state) => {
        setLoadingFlag(state, "checkout", true);
        setErrorFlag(state, "checkout", null);
      })
      .addCase(checkOutOrder.fulfilled, (state, action) => {
        setLoadingFlag(state, "checkout", false);
        state.checkoutResult = action.payload; // never overwrite state.orders
      })
      .addCase(checkOutOrder.rejected, (state, action) => {
        setLoadingFlag(state, "checkout", false);
        setErrorFlag(state, "checkout",
          action.payload || action.error?.message || "Failed to checkout order");
      })

      // ---------------- Address / delivery ----------------
      .addCase(orderAddress.pending, (state) => {
        setLoadingFlag(state, "deliveryAddress", true);
        setErrorFlag(state, "deliveryAddress", null);
      })
      .addCase(orderAddress.fulfilled, (state, action) => {
        setLoadingFlag(state, "deliveryAddress", false);
        state.deliveryAddress = action.payload;
      })
      .addCase(orderAddress.rejected, (state, action) => {
        setLoadingFlag(state, "deliveryAddress", false);
        setErrorFlag(state, "deliveryAddress", action.payload);
      })

      .addCase(fetchOrderDeliveryAddress.pending, (state) => {
        setLoadingFlag(state, "deliveryAddressFetch", true);
        setErrorFlag(state, "deliveryAddressFetch", null);
      })
      .addCase(fetchOrderDeliveryAddress.fulfilled, (state, action) => {
        setLoadingFlag(state, "deliveryAddressFetch", false);
        setErrorFlag(state, "deliveryAddressFetch", null);
        state.deliveryAddress = action.payload ?? null;
      })
      .addCase(fetchOrderDeliveryAddress.rejected, (state, action) => {
        setLoadingFlag(state, "deliveryAddressFetch", false);
        setErrorFlag(state, "deliveryAddressFetch",
          action.payload || action.error?.message || "Failed to fetch delivery address");
      })

      .addCase(updateOrderDelivery.pending, (state) => {
        setLoadingFlag(state, "deliveryUpdate", true);
        setErrorFlag(state, "deliveryUpdate", null);
      })
      .addCase(updateOrderDelivery.fulfilled, (state, action) => {
        setLoadingFlag(state, "deliveryUpdate", false);
        state.deliveryUpdate = action.payload;
      })
      .addCase(updateOrderDelivery.rejected, (state, action) => {
        setLoadingFlag(state, "deliveryUpdate", false);
        setErrorFlag(state, "deliveryUpdate",
          action.payload || action.error?.message || "Failed to update order delivery");
      })

      // ---------------- Sales order details ----------------
      .addCase(fetchSalesOrderById.pending, (state) => {
        setLoadingFlag(state, "salesOrder", true);
        setErrorFlag(state, "salesOrder", null);
      })
      .addCase(fetchSalesOrderById.fulfilled, (state, action) => {
        setLoadingFlag(state, "salesOrder", false);
        state.salesOrder = action.payload;
      })
      .addCase(fetchSalesOrderById.rejected, (state, action) => {
        setLoadingFlag(state, "salesOrder", false);
        setErrorFlag(state, "salesOrder", action.payload || "Failed to fetch sales order");
      })

      // ---------------- Customer / third-party lists ----------------
      .addCase(fetchOrdersByCustomer.pending, (state, action) => {
        state.activeRequestId = action.meta.requestId; // invalidate stale chunks
        setLoadingFlag(state, "orders", true);
        setErrorFlag(state, "orders", null);
      })
      .addCase(fetchOrdersByCustomer.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.activeRequestId) return;
        setLoadingFlag(state, "orders", false);
        state.orders = toOrderArray(action.payload);
      })
      .addCase(fetchOrdersByCustomer.rejected, (state, action) => {
        if (action.meta.requestId !== state.activeRequestId) return;
        setLoadingFlag(state, "orders", false);
        setErrorFlag(state, "orders",
          action.payload || action.error?.message || "Failed to fetch orders");
      })
      .addCase(fetchOrdersByThirdParty.pending, (state, action) => {
        state.activeRequestId = action.meta.requestId;
        setLoadingFlag(state, "orders", true);
        setErrorFlag(state, "orders", null);
      })
      .addCase(fetchOrdersByThirdParty.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.activeRequestId) return;
        setLoadingFlag(state, "orders", false);
        state.orders = toOrderArray(action.payload);
      })
      .addCase(fetchOrdersByThirdParty.rejected, (state, action) => {
        if (action.meta.requestId !== state.activeRequestId) return;
        setLoadingFlag(state, "orders", false);
        setErrorFlag(state, "orders",
          action.payload || action.error?.message || "Failed to fetch orders");
      });
  },
});

export const {
  storeLocalOrder,
  fetchOrdersByUser,
  clearOrders,
  saveCheckoutDetails,
  updateOrder,
  saveAddressDetails,
  clearLocalStorage,
} = orderSlice.actions;

/* --------------------------------------------------------------------------
   Memoized selectors — shared, stable references so list components only
   re-render when the exact slice of order state they use actually changes.
   (Existing components keep working with inline selectors; new/updated
   pages use these.)
   -------------------------------------------------------------------------- */
const selectOrdersSlice = (state) => state.orders;

export const selectOrdersList = createSelector(
  [selectOrdersSlice],
  (ordersState) => (Array.isArray(ordersState?.orders) ? ordersState.orders : [])
);

export const selectOrdersLoading = createSelector(
  [selectOrdersSlice],
  (ordersState) => {
    const loading = ordersState?.loading;
    return typeof loading === "boolean" ? loading : Boolean(loading?.orders);
  }
);

export const selectOrdersError = createSelector(
  [selectOrdersSlice],
  (ordersState) => ordersState?.error?.orders ?? null
);

export const selectOrdersWarning = createSelector(
  [selectOrdersSlice],
  (ordersState) => ordersState?.ordersWarning ?? null
);

export const selectOrdersProgress = createSelector(
  [selectOrdersSlice],
  (ordersState) => ordersState?.ordersProgress ?? null
);

export const selectLastFetchMeta = createSelector(
  [selectOrdersSlice],
  (ordersState) => ordersState?.lastFetchMeta ?? null
);

export default orderSlice.reducer;
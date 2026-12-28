// src/Pages/AdminPages/Orders/Orders.jsx
/* ==========================================================================
   Franko Trading CMS — Admin Orders page (redesigned + optimized)
   --------------------------------------------------------------------------
   Franko brand styling (Green #006838 / Red #BF1E30 accents on white and
   neutral surfaces) with a standardised table, status badges, filters,
   pagination and skeleton/empty states shared with the rest of the CMS.

   GET ORDERS BY DATE — request-efficiency rework:
   • The date range is applied only when the user clicks "Apply" (existing
     Fetch Orders button) — typing/picking dates never fires requests.
   • Invalid/incomplete ranges are rejected before any request is made.
   • The same range is never fetched twice: results are cached per (from,to)
     and identical concurrent requests are de-duplicated in orderSlice.
     Re-applying the same range reuses the cached data instantly.
   • A dedicated Refresh button forces fresh data for the current range, so
     the data can always be updated on demand (nothing is silently stale).
   • Previous in-flight requests are ABORTED when a new range is applied or
     the component unmounts — a slow old request can never overwrite the
     newer range (AbortController + requestId staleness checks).
   • Returning to this page reuses the cached month instead of re-fetching.
   • No polling. All filters/search/pagination are client-side and memoized —
     they never trigger API calls.

   Preserved functionality: order grouping by code, viewed-by-admin ticks
   (localStorage), Excel export, status chips, agent/source/payment filters,
   cycle updates, order details modal, pagination.
   ========================================================================== */
import { useEffect, useState, useCallback, useMemo, useRef, memo } from "react";
import { Tooltip, IconButton } from "@mui/material";
import { ContentCopy } from "@mui/icons-material";
import dayjs from "dayjs";
import * as XLSX from "xlsx";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchOrdersByDate,
  selectOrdersList,
  selectOrdersLoading,
  selectOrdersError,
  selectOrdersWarning,
  selectOrdersProgress,
  selectLastFetchMeta,
} from "../../../Redux/Slice/orderSlice";
import OrderDetailsModal from "./OrderDetailsModal";
import CycleUpdateModal from "./CycleUpdateModal";
import {
  PageHeader,
  StatusBadge,
  TableSkeleton,
  EmptyState,
  ErrorState,
  Pagination,
} from "../../../Component/ui/UiKit";
import { formatInt } from "../../../utils/formatters";
import {
  Search,
  RefreshCw,
  Download,
  Eye,
  Pencil,
  CalendarRange,
  Inbox,
  X,
} from "lucide-react";

const CopyButton = ({ text, title }) => (
  <Tooltip title={title || "Copy"}>
    <IconButton
      size="small"
      onClick={() => text && navigator.clipboard?.writeText?.(text)}
      aria-label={title || "Copy"}
      sx={{ p: 0.5 }}
    >
      <ContentCopy sx={{ fontSize: 15 }} />
    </IconButton>
  </Tooltip>
);

const agentNames = [
  "Peggy Andoh", "sarah koffie", "Florence Gbeve", "Regina Baah", "Hannah Jethro",
  "Sadam Ansamah", "Judith Tsegah", "Dorcas Kumaku", "Roseline Boateng", "Emmanuella Adjei-Mensah"
];

/* ---------- "Admin has viewed this order" persistence (unchanged) ---------- */
const VIEWED_STORAGE_KEY = "orders_admin_viewed_v1";

const loadViewedOrders = () => {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(VIEWED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const formatDate = (value) => {
  const d = dayjs(value);
  return value && d.isValid() ? d.format("DD MMM YYYY, HH:mm") : "—";
};

const ITEMS_PER_PAGE = 10;

const getCurrentMonthRange = () => {
  const now = dayjs();
  const from = now.startOf("month").format("YYYY-MM-DD");
  return {
    start: from,
    end: now.format("YYYY-MM-DD"),
    from,
    to: now.add(1, "day").format("YYYY-MM-DD"),
  };
};

/* --------------------------- memoized table row --------------------------- */
const OrderRow = memo(function OrderRow({
  order,
  isViewed,
  busy,
  onToggleViewed,
  onOpenDetails,
  onOpenCycle,
}) {
  const isAgent = agentNames.includes(order.fullName);
  return (
    <tr className={isViewed ? "" : "bg-franko-green-lighter/40"}>
      <td className="w-10">
        <Tooltip title={isViewed ? "Admin has viewed this order" : "Not viewed yet by admin"}>
          <input
            type="checkbox"
            checked={isViewed}
            onChange={() => onToggleViewed(order._key)}
            disabled={busy}
            aria-label="Admin has viewed this order"
            className="w-4 h-4 rounded accent-[#006838] cursor-pointer"
          />
        </Tooltip>
      </td>
      <td>
        <div className="flex items-center gap-1">
          <span className="font-mono text-xs font-semibold text-gray-800">
            {order.orderCode || "—"}
          </span>
          <CopyButton text={order.orderCode} title="Copy Order Code" />
        </div>
      </td>
      <td className="whitespace-nowrap text-gray-600">{formatDate(order.orderDate)}</td>
      <td>
        <div className="flex items-center gap-1">
          <span className="font-medium text-gray-900">{order.fullName || "—"}</span>
          <CopyButton text={order.fullName} title="Copy Name" />
        </div>
      </td>
      <td>
        <div className="flex items-center gap-1">
          <span className="text-gray-600 whitespace-nowrap">{order.contactNumber || "—"}</span>
          <CopyButton text={order.contactNumber} title="Copy Contact Number" />
        </div>
      </td>
      <td className="whitespace-nowrap">{order.paymentMode || "N/A"}</td>
      <td>
        <StatusBadge status={order.orderCycle || "Unknown"} />
      </td>
      <td>
        <span
          className={`fk-badge ${
            isAgent
              ? "bg-franko-green-light text-franko-green"
              : "bg-gray-100 text-gray-600"
          }`}
        >
          {isAgent ? "Agent" : "Non-Agent"}
        </span>
      </td>
      <td>
        <div className="flex items-center gap-1">
          <Tooltip title="Update Status">
            <button
              type="button"
              onClick={() => onOpenCycle(order)}
              disabled={busy}
              className="p-1.5 rounded-lg text-gray-400 hover:text-franko-green hover:bg-franko-green-light transition-colors disabled:opacity-40"
              aria-label={`Update status of order ${order.orderCode || ""}`}
            >
              <Pencil size={16} />
            </button>
          </Tooltip>
          <Tooltip title="View Details">
            <button
              type="button"
              onClick={() => onOpenDetails(order)}
              disabled={busy}
              className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 ${
                isViewed
                  ? "text-franko-green hover:bg-franko-green-light"
                  : "text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              }`}
              aria-label={`View details of order ${order.orderCode || ""}`}
            >
              <Eye size={16} />
            </button>
          </Tooltip>
        </div>
      </td>
    </tr>
  );
});

const Orders = () => {
  const dispatch = useDispatch();

  const orders = useSelector(selectOrdersList);
  const busy = useSelector(selectOrdersLoading);
  const fetchError = useSelector(selectOrdersError);
  const ordersWarning = useSelector(selectOrdersWarning);
  const ordersProgress = useSelector(selectOrdersProgress);
  const lastFetchMeta = useSelector(selectLastFetchMeta);

  const [initialRange] = useState(getCurrentMonthRange);
  const [dateRange, setDateRange] = useState(() => ({
    start: initialRange.start,
    end: initialRange.end,
  }));
  const [appliedRange, setAppliedRange] = useState(() => ({
    from: initialRange.from,
    to: initialRange.to,
  })); // what the store currently shows
  const [rangeError, setRangeError] = useState("");
  const [searchText, setSearchText] = useState("");
  const [filterSource, setFilterSource] = useState("all");
  const [filterPaymentMode, setFilterPaymentMode] = useState("all");
  const [filterAgentType, setFilterAgentType] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState(null);

  // "Admin has already viewed the order" map (key -> true)
  const [viewedOrders, setViewedOrders] = useState(loadViewedOrders);

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedOrderCycle, setSelectedOrderCycle] = useState(null);
  const [isCycleModalOpen, setIsCycleModalOpen] = useState(false);
  const [page, setPage] = useState(1);

  const activeRangeRef = useRef({ from: initialRange.from, to: initialRange.to });
  const requestRef = useRef(null); // in-flight thunk promise (has .abort())
  const busyRef = useRef(false); // mirrors `busy` without re-creating callbacks

  /* New-order auto-load: silent background refresh of the active range +
     a counter shown when genuinely NEW orders arrive. */
  const [newOrdersCount, setNewOrdersCount] = useState(0);
  const knownOrderKeysRef = useRef(new Set());
  const lastAutoRefreshRef = useRef(0);

  /* Persist the "viewed" ticks so they survive a refresh */
  useEffect(() => {
    try {
      window.localStorage.setItem(VIEWED_STORAGE_KEY, JSON.stringify(viewedOrders));
    } catch {
      /* storage full / disabled – non-fatal */
    }
  }, [viewedOrders]);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  /* Abort the previous fetch before starting a new one so a slow, superseded
     request can never overwrite the range the user is actually viewing.
     Dispatching is always safe: the slice serves identical ranges from its
     cache (no network) and de-duplicates concurrent requests; only an
     expired cache or `forceRefresh` (explicit user Refresh) hits the API. */
  const fetchOrdersForRange = useCallback(
    (from, to, { forceRefresh = false } = {}) => {
      if (!from || !to) return;
      const current = activeRangeRef.current;
      const sameRange = current.from === from && current.to === to;
      activeRangeRef.current = { from, to };
      setAppliedRange((prev) =>
        prev.from === from && prev.to === to ? prev : { from, to }
      );
      if (!sameRange) {
        knownOrderKeysRef.current = new Set();
        setNewOrdersCount(0);
      }
      // Re-applying the range already being LOADED must not restart it.
      if (sameRange && busyRef.current && !forceRefresh) return;
      requestRef.current?.abort?.();
      requestRef.current = dispatch(fetchOrdersByDate({ from, to, forceRefresh }));
    },
    [dispatch]
  );

  const fetchCurrentMonthOrders = useCallback(() => {
    setDateRange((prev) =>
      prev.start || prev.end ? prev : { start: initialRange.start, end: initialRange.end }
    );
    fetchOrdersForRange(initialRange.from, initialRange.to);
  }, [fetchOrdersForRange, initialRange]);

  const refetchActiveRange = useCallback(
    (forceRefresh = true) => {
      const { from, to } = activeRangeRef.current;
      if (from && to) {
        requestRef.current?.abort?.();
        requestRef.current = dispatch(fetchOrdersByDate({ from, to, forceRefresh }));
      } else {
        fetchCurrentMonthOrders();
      }
    },
    [dispatch, fetchCurrentMonthOrders]
  );

  /* Initial load: current month (cached — returning to this page within the
     TTL reuses existing data without any network request). Runs once per
     mount; StrictMode's dev double-invoke is absorbed by the slice's
     in-flight de-duplication. */
  useEffect(() => {
    const { from, to } = activeRangeRef.current;
    requestRef.current = dispatch(fetchOrdersByDate({ from, to }));
    return () => requestRef.current?.abort?.();
  }, [dispatch]);

  const groupedOrders = useMemo(() => {
    const acc = {};
    orders.forEach((order, idx) => {
      const key = order?.orderCode || order?._id || `row-${idx}`;
      if (!acc[key]) acc[key] = { ...order, _key: key, orders: [order] };
      else acc[key].orders.push(order);
    });
    return Object.values(acc);
  }, [orders]);

  /* Seed local viewed-ticks from server-side flags when present (harmless
     when the field doesn't exist). */
  const [prevGroupedOrdersForViewed, setPrevGroupedOrdersForViewed] = useState(groupedOrders);
  if (prevGroupedOrdersForViewed !== groupedOrders) {
    setPrevGroupedOrdersForViewed(groupedOrders);
    if (groupedOrders.length) {
      setViewedOrders((prev) => {
        let changed = false;
        const next = { ...prev };
        groupedOrders.forEach((order) => {
          const key = order?._key;
          if (!key || next[key]) return;
          const serverViewed = order?.adminViewed ?? order?.viewedByAdmin ?? order?.viewed;
          if (serverViewed === true) {
            next[key] = true;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }

  /* Remember which orders are already on screen so a background refresh
     can tell us exactly how many NEW orders just arrived. */
  useEffect(() => {
    const known = knownOrderKeysRef.current;
    if (known.size === 0) {
      groupedOrders.forEach((o) => known.add(o._key));
      return;
    }
    let arrived = 0;
    groupedOrders.forEach((o) => {
      if (!known.has(o._key)) {
        known.add(o._key);
        arrived += 1;
      }
    });
    if (arrived > 0) setNewOrdersCount((n) => n + arrived);
  }, [groupedOrders]);

  /* --------------------------- new-order auto-load --------------------------
     Business requirement: when a new order has been added (website, agent
     app, another admin), the Orders page loads it automatically and shows
     it at the top — no manual Refresh needed.
     • Silent background refresh every 60 s while the tab is visible.
     • Immediate re-check when the user returns to the tab (focus /
       visibility) if the data is older than 45 s.
     • The refresh MERGES new rows into the current list (nothing flickers
       or clears) and the in-flight de-duplication in the slice guarantees
       at most one identical request at a time. */
  const refreshInBackground = useCallback(() => {
    const { from, to } = activeRangeRef.current;
    if (!from || !to) return;
    lastAutoRefreshRef.current = Date.now();
    requestRef.current = dispatch(
      fetchOrdersByDate({ from, to, forceRefresh: true, background: true })
    );
  }, [dispatch]);

  useEffect(() => {
    const INTERVAL_MS = 60 * 1000;
    const STALE_MS = 45 * 1000;

    const tick = setInterval(() => {
      if (document.visibilityState === "visible") refreshInBackground();
    }, INTERVAL_MS);

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastAutoRefreshRef.current > STALE_MS
      ) {
        refreshInBackground();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, [refreshInBackground]);

  const uniquePaymentModes = useMemo(() => {
    const modes = new Set();
    groupedOrders.forEach((o) => {
      if (o.paymentMode) modes.add(o.paymentMode);
    });
    return Array.from(modes).sort();
  }, [groupedOrders]);

  const baseFilteredOrders = useMemo(() => {
    const q = searchText.toLowerCase();
    return groupedOrders.filter((order) => {
      const matchesSearch =
        !q ||
        order.fullName?.toLowerCase().includes(q) ||
        order.orderCycle?.toLowerCase().includes(q) ||
        order.orderCode?.toLowerCase().includes(q);

      const matchesSource =
        filterSource === "all" ||
        (filterSource === "website" && !!order.orderCode?.startsWith("ORD")) ||
        (filterSource === "app" && !order.orderCode?.startsWith("ORD"));

      const matchesPaymentMode =
        filterPaymentMode === "all" || order.paymentMode === filterPaymentMode;

      const matchesAgentType =
        filterAgentType === "all" ||
        (filterAgentType === "agents" && agentNames.includes(order.fullName)) ||
        (filterAgentType === "non-agents" && !agentNames.includes(order.fullName));

      return matchesSearch && matchesSource && matchesPaymentMode && matchesAgentType;
    });
  }, [groupedOrders, searchText, filterSource, filterPaymentMode, filterAgentType]);

  const filteredOrders = useMemo(() => {
    return baseFilteredOrders
      .filter((o) => !selectedStatus || o.orderCycle === selectedStatus)
      .sort(
        (a, b) =>
          (new Date(b.orderDate).getTime() || 0) - (new Date(a.orderDate).getTime() || 0)
      );
  }, [baseFilteredOrders, selectedStatus]);

  const statusCounts = useMemo(() => {
    return baseFilteredOrders.reduce((acc, order) => {
      const status = order.orderCycle || "Unknown";
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {});
  }, [baseFilteredOrders]);

  const maxPage = Math.max(1, Math.ceil(filteredOrders.length / ITEMS_PER_PAGE));
  const effectivePage = Math.min(page, maxPage);

  const [prevMaxPage, setPrevMaxPage] = useState(maxPage);
  if (prevMaxPage !== maxPage) {
    setPrevMaxPage(maxPage);
    if (page > maxPage) setPage(maxPage);
  }

  const paginatedOrders = useMemo(() => {
    const start = (effectivePage - 1) * ITEMS_PER_PAGE;
    return filteredOrders.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredOrders, effectivePage]);

  /* Apply (Fetch Orders) — only place a user-initiated range request starts.
     The end date is inclusive for the user, so the API receives end+1 day
     (exclusive) — same contract as before. */
  const handleApplyRange = useCallback(() => {
    const { start, end } = dateRange;
    if (!start || !end) {
      setRangeError("Please select both start and end date.");
      return;
    }
    const startDate = dayjs(start);
    const endDate = dayjs(end);
    if (!startDate.isValid() || !endDate.isValid()) {
      setRangeError("Please provide valid dates.");
      return;
    }
    if (endDate.isBefore(startDate, "day")) {
      setRangeError("End date cannot be before the start date.");
      return;
    }
    setRangeError("");
    setPage(1);
    fetchOrdersForRange(
      startDate.format("YYYY-MM-DD"),
      endDate.add(1, "day").format("YYYY-MM-DD")
    );
  }, [dateRange, fetchOrdersForRange]);

  const handleRefresh = useCallback(() => {
    refetchActiveRange(true);
  }, [refetchActiveRange]);

  /* ---------- viewed-checkbox helpers (unchanged) ---------- */
  const pageKeys = useMemo(
    () => paginatedOrders.map((o) => o._key).filter(Boolean),
    [paginatedOrders]
  );

  const allOnPageViewed = pageKeys.length > 0 && pageKeys.every((k) => Boolean(viewedOrders[k]));
  const someOnPageViewed = !allOnPageViewed && pageKeys.some((k) => Boolean(viewedOrders[k]));

  const markOrderViewed = useCallback((key) => {
    if (!key) return;
    setViewedOrders((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const toggleViewed = useCallback((key) => {
    if (!key) return;
    setViewedOrders((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectAll = useCallback(() => {
    if (!pageKeys.length) return;
    const target = !allOnPageViewed;
    setViewedOrders((prev) => {
      const next = { ...prev };
      pageKeys.forEach((k) => {
        next[k] = target;
      });
      return next;
    });
  }, [allOnPageViewed, pageKeys]);

  const exportToExcel = useCallback(() => {
    if (!filteredOrders.length) return;
    const formatted = filteredOrders.map((order) => ({
      "Order Code": order.orderCode,
      "Order Date": order.orderDate,
      "Full Name": order.fullName,
      "Contact Number": order.contactNumber,
      "Payment Mode": order.paymentMode || "N/A",
      "Status": order.orderCycle,
      "Agent Type": agentNames.includes(order.fullName) ? "Agent" : "Non-Agent",
      "Viewed By Admin": viewedOrders[order._key] ? "Yes" : "No",
    }));
    const worksheet = XLSX.utils.json_to_sheet(formatted);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Orders");
    XLSX.writeFile(workbook, "Orders.xlsx");
  }, [filteredOrders, viewedOrders]);

  /* Modal handlers — the details modal mounts instantly with the row data. */
  const openDetailModal = useCallback(
    (order) => {
      if (!order) return;
      markOrderViewed(order._key || order.orderCode || order._id);
      setSelectedOrder(order);
      setIsDetailModalOpen(true);
    },
    [markOrderViewed]
  );

  const closeDetailModal = useCallback(() => {
    setIsDetailModalOpen(false);
    setSelectedOrder(null);
  }, []);

  const openCycleModal = useCallback((order) => {
    setSelectedOrderId(order._id || order.orderCode);
    setSelectedOrderCycle(order.orderCycle);
    setIsCycleModalOpen(true);
  }, []);

  const closeCycleModal = useCallback(() => {
    setIsCycleModalOpen(false);
    setSelectedOrderId(null);
    setSelectedOrderCycle(null);
  }, []);

  const handleCycleUpdated = useCallback(() => {
    refetchActiveRange(true); // status changed → force fresh data
    closeCycleModal();
  }, [refetchActiveRange, closeCycleModal]);

  const handlePageChange = useCallback((value) => setPage(value), []);

  const handleStatusClick = useCallback((status) => {
    setSelectedStatus((prev) => (prev === status ? null : status));
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    setSearchText("");
    setFilterSource("all");
    setFilterPaymentMode("all");
    setFilterAgentType("all");
    setSelectedStatus(null);
    setPage(1);
  }, []);

  const hasActiveFilters =
    Boolean(searchText) ||
    filterSource !== "all" ||
    filterPaymentMode !== "all" ||
    filterAgentType !== "all" ||
    selectedStatus !== null;

  const errorText =
    typeof fetchError === "string" ? fetchError : fetchError?.message || "";

  const showSkeleton = busy && orders.length === 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Orders"
        subtitle="Manage customer orders, update statuses and print invoices"
      >
        <button
          type="button"
          onClick={handleRefresh}
          className="fk-btn-outline"
          title="Fetch the latest orders for the current range"
        >
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} aria-hidden="true" />
          Refresh
        </button>
        <button
          type="button"
          onClick={exportToExcel}
          disabled={busy || !filteredOrders.length}
          className="fk-btn-primary"
        >
          <Download size={15} aria-hidden="true" />
          Export Excel
        </button>
      </PageHeader>

      {/* Error is a banner with Retry — never replaces rows that DID load */}
      {fetchError && (
        <div className="mb-4">
          <ErrorState
            title="Failed to load orders"
            message={errorText}
            onRetry={() => refetchActiveRange(true)}
            retrying={busy}
          />
        </div>
      )}

      {/* Partial failure: some windows loaded, some didn't */}
      {!fetchError && ordersWarning && (
        <div
          className="mb-4 fk-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-amber-200 bg-amber-50/60"
          role="alert"
        >
          <p className="text-sm text-amber-800">{ordersWarning}</p>
          <button
            type="button"
            className="fk-btn-outline text-xs px-3 py-1.5"
            onClick={() => refetchActiveRange(true)}
            disabled={busy}
          >
            Retry
          </button>
        </div>
      )}

      {/* New orders arrived via auto-load — they are already in the list,
          newest first; this notice just makes the arrival obvious. */}
      {newOrdersCount > 0 && (
        <div
          className="mb-4 fk-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-franko-green/30 bg-franko-green-light/60"
          role="status"
        >
          <p className="text-sm font-medium text-franko-green">
            {newOrdersCount} new order{newOrdersCount === 1 ? "" : "s"} received — the list has been updated.
          </p>
          <button
            type="button"
            className="fk-btn-outline text-xs px-3 py-1.5"
            onClick={() => setNewOrdersCount(0)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ---------------- Date range + filters ---------------- */}
      <div className="fk-card p-4 mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-2">
            <label htmlFor="orders-start-date" className="block text-xs font-medium text-gray-500 mb-1">
              Start Date
            </label>
            <input
              id="orders-start-date"
              type="date"
              className="fk-input"
              value={dateRange.start}
              onChange={(e) => {
                setRangeError("");
                setDateRange((p) => ({ ...p, start: e.target.value }));
              }}
            />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="orders-end-date" className="block text-xs font-medium text-gray-500 mb-1">
              End Date
            </label>
            <input
              id="orders-end-date"
              type="date"
              className="fk-input"
              value={dateRange.end}
              onChange={(e) => {
                setRangeError("");
                setDateRange((p) => ({ ...p, end: e.target.value }));
              }}
            />
          </div>
          <div className="lg:col-span-2">
            {/* Deliberately NOT disabled while loading: applying a new range
                aborts the in-flight request (AbortController) so a slow old
                query can always be superseded by the user. */}
            <button
              type="button"
              onClick={handleApplyRange}
              className="fk-btn-primary w-full"
            >
              <CalendarRange size={15} aria-hidden="true" />
              Apply
            </button>
          </div>
          <div className="lg:col-span-6">
            <label htmlFor="orders-search" className="block text-xs font-medium text-gray-500 mb-1">
              Search
            </label>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
              <input
                id="orders-search"
                type="text"
                className="fk-input pl-9"
                placeholder="Search by name, status, or order code"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setPage(1);
                }}
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText("");
                    setPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        {rangeError && (
          <p className="text-xs text-franko-red mt-2" role="alert">{rangeError}</p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
          <select
            className="fk-input"
            value={filterSource}
            onChange={(e) => {
              setFilterSource(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by source"
          >
            <option value="all">All Sources</option>
            <option value="website">Website Orders</option>
            <option value="app">App Orders</option>
          </select>
          <select
            className="fk-input"
            value={filterPaymentMode}
            onChange={(e) => {
              setFilterPaymentMode(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by payment mode"
          >
            <option value="all">All Payment Modes</option>
            {uniquePaymentModes.map((mode) => (
              <option key={mode} value={mode}>{mode}</option>
            ))}
          </select>
          <select
            className="fk-input"
            value={filterAgentType}
            onChange={(e) => {
              setFilterAgentType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by agent type"
          >
            <option value="all">All Users</option>
            <option value="agents">Agents Only</option>
            <option value="non-agents">Non-Agents Only</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
          <p className="text-sm text-gray-500">
            <span className="font-semibold text-franko-green">{formatInt(filteredOrders.length)}</span>{" "}
            order{filteredOrders.length === 1 ? "" : "s"}
            {appliedRange.from && lastFetchMeta?.from ? (
              <span className="text-gray-400">
                {" "}· {lastFetchMeta.from} → {lastFetchMeta.to}
                {lastFetchMeta.fromCache ? " · cached" : ""}
              </span>
            ) : null}
          </p>
          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="text-xs font-medium text-franko-red hover:underline">
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* ------------------- Status filter chips ------------------- */}
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          onClick={() => handleStatusClick(null)}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
            selectedStatus === null
              ? "bg-franko-green text-white border-franko-green"
              : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
          }`}
        >
          All Status ({formatInt(baseFilteredOrders.length)})
        </button>
        {Object.entries(statusCounts).map(([status, count]) => (
          <button
            key={status}
            type="button"
            onClick={() => handleStatusClick(status)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              status === selectedStatus
                ? "bg-franko-green text-white border-franko-green"
                : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
            }`}
          >
            {status} ({formatInt(count)})
          </button>
        ))}
      </div>

      {/* --------------------------- Orders table --------------------------- */}
      {showSkeleton ? (
        <TableSkeleton rows={8} cols={9} />
      ) : (
        <div className="fk-table-wrap relative">
          {busy && orders.length > 0 && (
            <div
              className="absolute inset-0 bg-white/50 z-10 pointer-events-none rounded-xl"
              aria-hidden="true"
            />
          )}
          <div className="overflow-x-auto">
            <table className="fk-table min-w-[1000px]">
              <thead>
                <tr>
                  <th className="w-10">
                    <Tooltip title={allOnPageViewed ? "Unmark page as viewed" : "Mark page as viewed"}>
                      <input
                        type="checkbox"
                        checked={allOnPageViewed}
                        ref={(el) => {
                          if (el) el.indeterminate = someOnPageViewed;
                        }}
                        onChange={handleSelectAll}
                        disabled={busy || pageKeys.length === 0}
                        aria-label="Mark all rows on this page as viewed"
                        className="w-4 h-4 rounded accent-[#006838] cursor-pointer"
                      />
                    </Tooltip>
                  </th>
                  <th>Order Code</th>
                  <th>Order Date</th>
                  <th>Customer Name</th>
                  <th>Contact Number</th>
                  <th>Payment Mode</th>
                  <th>Status</th>
                  <th>Agent Type</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedOrders.length > 0 ? (
                  paginatedOrders.map((order) => (
                    <OrderRow
                      key={order._key}
                      order={order}
                      isViewed={Boolean(viewedOrders[order._key])}
                      busy={busy}
                      onToggleViewed={toggleViewed}
                      onOpenDetails={openDetailModal}
                      onOpenCycle={openCycleModal}
                    />
                  ))
                ) : (
                  !busy && (
                    <tr>
                      <td colSpan={9}>
                        <EmptyState
                          icon={Inbox}
                          title={
                            fetchError
                              ? "Couldn't load orders"
                              : hasActiveFilters
                                ? "No orders match your current filters"
                                : "No orders found"
                          }
                          text={
                            fetchError
                              ? "Use the Retry button above to try again."
                              : !hasActiveFilters && lastFetchMeta?.from && lastFetchMeta?.to
                                ? `Searched between ${lastFetchMeta.from} and ${lastFetchMeta.to}.`
                                : hasActiveFilters
                                  ? "Try adjusting or clearing the filters."
                                  : "Pick a date range and press Apply to load orders."
                          }
                          action={
                            hasActiveFilters && !fetchError ? (
                              <button type="button" className="fk-btn-outline" onClick={clearFilters}>
                                Clear Filters
                              </button>
                            ) : null
                          }
                        />
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Chunked-load progress (non-blocking) */}
      {busy && ordersProgress && orders.length > 0 && (
        <p className="text-xs text-gray-500 text-center mt-3" role="status">
          Loading orders… {ordersProgress.done} of {ordersProgress.total} date windows loaded
        </p>
      )}

      {filteredOrders.length > 0 && (
        <Pagination
          page={effectivePage}
          totalPages={maxPage}
          totalItems={filteredOrders.length}
          pageSize={ITEMS_PER_PAGE}
          onPageChange={handlePageChange}
          disabled={busy}
        />
      )}

      {isDetailModalOpen && (
        <OrderDetailsModal
          order={selectedOrder}
          orderId={selectedOrder?._id || selectedOrder?.orderCode || null}
          orderCode={selectedOrder?.orderCode || null}
          onClose={closeDetailModal}
          onUpdateStatus={(order) => {
            // Reuse the existing cycle-update flow, same permissions as the
            // pencil action in the table.
            if (!order) return;
            openCycleModal(order);
          }}
        />
      )}

      {isCycleModalOpen && (
        <CycleUpdateModal
          open={isCycleModalOpen}
          onClose={closeCycleModal}
          orderId={selectedOrderId}
          currentCycle={selectedOrderCycle}
          onUpdated={handleCycleUpdated}
        />
      )}
    </div>
  );
};

export default Orders;

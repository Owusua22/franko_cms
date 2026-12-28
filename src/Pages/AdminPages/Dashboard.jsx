// src/Pages/AdminPages/Dashboard.jsx
/* ==========================================================================
   Franko Trading CMS — Admin Dashboard (redesigned)
   --------------------------------------------------------------------------
   Professional e-commerce admin overview using the official Franko brand
   colours (Green #006838 / Red #BF1E30) on white, neutral surfaces.

   DATA LOADING REWORK (performance):
   • BEFORE: fetched EVERY order since 2020-01-01 on mount AND re-fetched the
     same full history every 30 seconds via setInterval → hundreds of API
     calls per hour (the "Get Orders By Date" flood).
   • NOW: loads only the months the dashboard actually shows (selected month +
     comparison month) — one request per month, cached and de-duplicated by
     the orderSlice. Changing a month picker fetches just that month; going
     back to an already-viewed month is served from cache instantly.
   • Auto-polling removed — data refreshes on demand via the Refresh button
     (forceRefresh) and after order mutations. Last-updated time is shown.
   • Products / brands / customers reuse the cached catalog thunks, so
     navigating back to the dashboard within the TTL triggers no requests.
   • All statistics are derived with useMemo (previously 5 setState chains
     in an effect re-rendered the whole page repeatedly per change).
   • Every number comes from existing API data (orders list, Product-Get,
     Customer-Get). Revenue is shown only when the order records actually
     carry an amount field — it is never invented.
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import {
  Row,
  Col,
  Typography,
  Table,
  Avatar,
  Progress,
  DatePicker,
  Tooltip as AntTooltip,
} from "antd";
import {
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  fetchOrdersByDate,
  selectOrdersList,
  selectOrdersLoading,
  selectOrdersError,
} from "../../Redux/Slice/orderSlice";
import { fetchAllProducts } from "../../Redux/Slice/productSlice";
import { fetchBrands } from "../../Redux/Slice/brandSlice";
import { fetchCustomers } from "../../Redux/Slice/customerSlice";
import dayjs from "dayjs";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore";
import isBetween from "dayjs/plugin/isBetween";
import {
  ShoppingCart,
  Clock,
  CheckCircle2,
  Package,
  Users,
  Banknote,
  CalendarDays,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  ArrowRight,
  Crown,
  Phone,
} from "lucide-react";
import {
  PageHeader,
  SummaryCard,
  CardGridSkeleton,
  ErrorState,
  EmptyState,
  StatusBadge,
  SkeletonBlock,
} from "../../Component/ui/UiKit";
import { formatInt, formatCedis } from "../../utils/formatters";

dayjs.extend(isSameOrBefore);
dayjs.extend(isBetween);

const { Text } = Typography;
const { MonthPicker } = DatePicker;

/* Franko brand colours (from the official logo) */
const FRANKO_GREEN = "#006838";
const FRANKO_RED = "#BF1E30";

/* Order-cycle colours — semantic first, brand colours where they fit
   (Completed/Delivery = Franko green, Cancelled = Franko red). */
const CYCLE_COLORS = {
  Completed: FRANKO_GREEN,
  Delivery: "#0e9f6e",
  Pending: "#d97706",
  Processing: "#2563eb",
  Shipped: "#0284c7",
  Confirmed: "#ca8a04",
  Cancelled: FRANKO_RED,
  "Wrong Number": "#7c3aed",
  "Not Answered": "#6b7280",
  "Out of Stock": "#b45309",
  "Multiple Orders": "#9333ea",
  "Order Placement": "#e11d48",
};

/* Possible amount fields an order record may carry (checked, never faked). */
const AMOUNT_FIELDS = [
  "totalAmount", "TotalAmount", "orderTotal", "OrderTotal",
  "grandTotal", "GrandTotal", "total", "Total", "amount", "Amount",
];

const readOrderAmount = (order) => {
  for (const f of AMOUNT_FIELDS) {
    const v = order?.[f];
    if (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v))) {
      return Number(v);
    }
  }
  return null;
};

/* --------------------------- small components ---------------------------- */

const GrowthIndicator = memo(function GrowthIndicator({ value, suffix = "%" }) {
  const growth = Number.parseFloat(value);
  const isPositive = growth >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold ${
        isPositive ? "text-franko-green" : "text-franko-red"
      }`}
    >
      {isPositive ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
      {Math.abs(growth)}
      {suffix}
    </span>
  );
});

const CustomChartTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg">
      <p className="font-semibold text-gray-800 text-sm mb-1">{label}</p>
      {payload.map((entry, index) => (
        <p key={index} style={{ color: entry.color }} className="text-xs">
          {entry.name}: {entry.value}
        </p>
      ))}
    </div>
  );
};

const SectionTitle = ({ icon: Icon, children, extra = null }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
    <div className="flex items-center gap-2">
      {Icon ? (
        <span className="w-8 h-8 rounded-lg bg-franko-green-light text-franko-green flex items-center justify-center">
          <Icon size={16} aria-hidden="true" />
        </span>
      ) : null}
      <h2 className="text-base font-semibold text-gray-900">{children}</h2>
    </div>
    {extra}
  </div>
);

/* ------------------------------- Dashboard ------------------------------- */

const Dashboard = () => {
  const dispatch = useDispatch();

  const orders = useSelector(selectOrdersList);
  const ordersLoading = useSelector(selectOrdersLoading);
  const ordersError = useSelector(selectOrdersError);
  const { products } = useSelector((state) => state.products);
  const { customerList } = useSelector((state) => state.customer);

  const [selectedMonth, setSelectedMonth] = useState(() => dayjs());
  const [selectedComparisonMonth, setSelectedComparisonMonth] = useState(() =>
    dayjs().subtract(1, "month")
  );
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(() => dayjs());

  /* ------------------------- data fetching ------------------------- */
  /* Load exactly the month ranges the dashboard shows. The slice caches
     per-range results and de-duplicates identical in-flight requests, so
     re-renders / StrictMode double-mounts / back-navigation never trigger
     duplicate API calls. */
  const monthRange = useCallback((month) => {
    const start = month.startOf("month");
    // `to` is exclusive (existing convention) → first day of next month.
    const end = month.endOf("month").add(1, "day");
    return { from: start.format("YYYY-MM-DD"), to: end.format("YYYY-MM-DD") };
  }, []);

  const ordersRequestsRef = useRef([]);

  const loadMonth = useCallback(
    (month, { forceRefresh = false } = {}) => {
      const { from, to } = monthRange(month);
      const promise = dispatch(fetchOrdersByDate({ from, to, forceRefresh, merge: true }));
      ordersRequestsRef.current.push(promise);
      // Keep the list bounded.
      ordersRequestsRef.current = ordersRequestsRef.current.slice(-4);
      return promise;
    },
    [dispatch, monthRange]
  );

  /* Abort our in-flight month loads when leaving the dashboard so late
     responses can't interfere with the Orders page (which owns the list). */
  useEffect(() => {
    return () => {
      ordersRequestsRef.current.forEach((p) => p?.abort?.());
      ordersRequestsRef.current = [];
    };
  }, []);

  /* Catalog data — cached thunks; no-ops when data is fresh. */
  useEffect(() => {
    dispatch(fetchAllProducts());
    dispatch(fetchBrands());
    dispatch(fetchCustomers());
  }, [dispatch]);

  /* Orders for the two visible months — runs on mount and ONLY when a month
     picker actually changes (never on unrelated re-renders). */
  useEffect(() => {
    loadMonth(selectedMonth);
  }, [loadMonth, selectedMonth]);

  useEffect(() => {
    const sameMonth =
      selectedComparisonMonth.isSame(selectedMonth, "month") &&
      selectedComparisonMonth.isSame(selectedMonth, "year");
    if (!sameMonth) loadMonth(selectedComparisonMonth);
  }, [loadMonth, selectedComparisonMonth, selectedMonth]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const jobs = [loadMonth(selectedMonth, { forceRefresh: true })];
      const sameMonth =
        selectedComparisonMonth.isSame(selectedMonth, "month") &&
        selectedComparisonMonth.isSame(selectedMonth, "year");
      if (!sameMonth) jobs.push(loadMonth(selectedComparisonMonth, { forceRefresh: true }));
      jobs.push(dispatch(fetchAllProducts({ forceRefresh: true })));
      await Promise.allSettled(jobs);
      setLastUpdated(dayjs());
    } finally {
      setRefreshing(false);
    }
  }, [dispatch, loadMonth, selectedMonth, selectedComparisonMonth]);

  /* --------------------------- derived data --------------------------- */
  const productsCount = Array.isArray(products) ? products.length : 0;
  const customersCount = Array.isArray(customerList) ? customerList.length : 0;

  const selectedMonthOrders = useMemo(
    () =>
      orders.filter((order) => {
        const d = dayjs(order.orderDate);
        return (
          d.isValid() &&
          d.isSame(selectedMonth, "month") &&
          d.isSame(selectedMonth, "year")
        );
      }),
    [orders, selectedMonth]
  );

  const comparisonMonthOrders = useMemo(
    () =>
      orders.filter((order) => {
        const d = dayjs(order.orderDate);
        return (
          d.isValid() &&
          d.isSame(selectedComparisonMonth, "month") &&
          d.isSame(selectedComparisonMonth, "year")
        );
      }),
    [orders, selectedComparisonMonth]
  );

  const analyze = useCallback((list) => {
    const statusCounts = {};
    list.forEach((o) => {
      const s = o.orderCycle || "Unknown";
      statusCounts[s] = (statusCounts[s] || 0) + 1;
    });
    return {
      totalOrders: list.length,
      uniqueCustomers: new Set(list.map((o) => o.customerId || o.contactNumber)).size,
      pending: statusCounts.Pending || 0,
      completed: statusCounts.Completed || 0,
      cancelled: statusCounts.Cancelled || 0,
      statusCounts,
    };
  }, []);

  const currentStats = useMemo(() => analyze(selectedMonthOrders), [analyze, selectedMonthOrders]);
  const comparisonStats = useMemo(() => analyze(comparisonMonthOrders), [analyze, comparisonMonthOrders]);

  /* Revenue — only when the API actually provides amounts. */
  const revenue = useMemo(() => {
    let sum = 0;
    let withAmount = 0;
    selectedMonthOrders.forEach((o) => {
      const amount = readOrderAmount(o);
      if (amount !== null) {
        sum += amount;
        withAmount += 1;
      }
    });
    return { hasData: withAmount > 0, total: sum, withAmount };
  }, [selectedMonthOrders]);

  const growth = useCallback((current, previous) => {
    if (!previous) return current > 0 ? 100 : 0;
    return Number.parseFloat((((current - previous) / previous) * 100).toFixed(1));
  }, []);

  /* Today / this week / this month — derived from loaded orders. */
  const realTimeStats = useMemo(() => {
    const today = dayjs();
    let todayCount = 0;
    let weekCount = 0;
    let monthCount = 0;
    let todayCustomers = new Set();
    orders.forEach((order) => {
      const d = dayjs(order.orderDate);
      if (!d.isValid()) return;
      if (d.isSame(today, "day")) {
        todayCount += 1;
        todayCustomers.add(order.customerId || order.contactNumber);
      }
      if (d.isSame(today, "week")) weekCount += 1;
      if (d.isSame(today, "month") && d.isSame(today, "year")) monthCount += 1;
    });
    return {
      today: todayCount,
      todayCustomers: todayCustomers.size,
      week: weekCount,
      month: monthCount,
    };
  }, [orders]);

  const weeklyData = useMemo(() => {
    const startOfMonth = selectedMonth.startOf("month");
    const endOfMonth = selectedMonth.endOf("month");
    const weeks = [];
    let currentWeek = startOfMonth.startOf("week");
    let weekNumber = 1;
    while (currentWeek.isSameOrBefore(endOfMonth, "day")) {
      const weekEnd = currentWeek.endOf("week");
      const weekOrders = selectedMonthOrders.filter((order) => {
        const d = dayjs(order.orderDate);
        return d.isValid() && d.isBetween(currentWeek, weekEnd, null, "[]");
      });
      const stats = analyze(weekOrders);
      weeks.push({
        week: `Week ${weekNumber}`,
        weekRange: `${currentWeek.format("MMM DD")} - ${weekEnd.format("MMM DD")}`,
        totalOrders: stats.totalOrders,
        uniqueCustomers: stats.uniqueCustomers,
        completionRate: stats.totalOrders
          ? Number(((stats.completed / stats.totalOrders) * 100).toFixed(1))
          : 0,
      });
      currentWeek = currentWeek.add(1, "week");
      weekNumber += 1;
    }
    return weeks;
  }, [selectedMonth, selectedMonthOrders, analyze]);

  const orderCycleStats = useMemo(() => {
    const total = selectedMonthOrders.length;
    return Object.entries(currentStats.statusCounts)
      .map(([status, count]) => ({
        status,
        name: status,
        count,
        percentage: total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0,
        color: CYCLE_COLORS[status] || "#6b7280",
      }))
      .sort((a, b) => b.count - a.count);
  }, [currentStats, selectedMonthOrders]);

  const topCustomers = useMemo(() => {
    const stats = {};
    selectedMonthOrders.forEach((order) => {
      const key = order.customerId || order.contactNumber || order.fullName;
      if (!key) return;
      if (!stats[key]) {
        stats[key] = {
          id: key,
          name: order.fullName || "Unknown Customer",
          phone: order.contactNumber || "N/A",
          totalOrders: 0,
          completed: 0,
          lastOrder: null,
        };
      }
      stats[key].totalOrders += 1;
      if (order.orderCycle === "Completed") stats[key].completed += 1;
      const d = dayjs(order.orderDate);
      if (d.isValid() && (!stats[key].lastOrder || d.isAfter(stats[key].lastOrder))) {
        stats[key].lastOrder = d;
      }
    });
    return Object.values(stats)
      .sort((a, b) => b.totalOrders - a.totalOrders)
      .slice(0, 10)
      .map((customer, index) => ({
        ...customer,
        rank: index + 1,
        avatar: String(customer.name).charAt(0).toUpperCase(),
        lastOrderFormatted: customer.lastOrder ? customer.lastOrder.format("MMM DD, YYYY") : "N/A",
        completionRate: customer.totalOrders > 0
          ? Number(((customer.completed / customer.totalOrders) * 100).toFixed(1))
          : 0,
      }));
  }, [selectedMonthOrders]);

  const completionRate = currentStats.totalOrders
    ? Number(((currentStats.completed / currentStats.totalOrders) * 100).toFixed(1))
    : 0;
  const comparisonCompletionRate = comparisonStats.totalOrders
    ? Number(((comparisonStats.completed / comparisonStats.totalOrders) * 100).toFixed(1))
    : 0;

  const monthLabel = selectedMonth.format("MMMM YYYY");
  const comparisonLabel = selectedComparisonMonth.format("MMMM YYYY");

  const initialOrdersLoading = ordersLoading && orders.length === 0;
  const hasAnyData = orders.length > 0 || productsCount > 0 || customersCount > 0;

  /* ---------------------------- table columns ---------------------------- */
  const topCustomersColumns = useMemo(
    () => [
      {
        title: "Rank",
        dataIndex: "rank",
        key: "rank",
        width: 64,
        render: (rank) =>
          rank <= 3 ? (
            <Crown
              size={18}
              style={{ color: rank === 1 ? "#d97706" : rank === 2 ? "#9ca3af" : "#b45309" }}
              aria-label={`Rank ${rank}`}
            />
          ) : (
            <span className="text-sm font-semibold text-gray-400">#{rank}</span>
          ),
      },
      {
        title: "Customer",
        dataIndex: "name",
        key: "name",
        render: (name, record) => (
          <div className="flex items-center gap-3">
            <Avatar size={36} style={{ backgroundColor: "#e6f2ec", color: FRANKO_GREEN, fontWeight: 700 }}>
              {record.avatar}
            </Avatar>
            <div className="min-w-0">
              <div className="font-medium text-gray-900 truncate">{name}</div>
              <div className="text-xs text-gray-500 flex items-center gap-1">
                <Phone size={11} aria-hidden="true" />
                {record.phone}
              </div>
            </div>
          </div>
        ),
      },
      {
        title: "Orders",
        dataIndex: "totalOrders",
        key: "totalOrders",
        align: "center",
        render: (value) => <span className="font-semibold text-gray-900 tabular-nums">{formatInt(value)}</span>,
      },
      {
        title: "Completion",
        dataIndex: "completionRate",
        key: "completionRate",
        align: "center",
        render: (rate) => (
          <div className="max-w-[140px] mx-auto">
            <Progress
              percent={rate}
              size="small"
              strokeColor={rate >= 80 ? FRANKO_GREEN : rate >= 60 ? "#d97706" : FRANKO_RED}
              trailColor="#f3f4f6"
            />
          </div>
        ),
      },
      {
        title: "Last Order",
        dataIndex: "lastOrderFormatted",
        key: "lastOrder",
        align: "center",
        render: (date) => <span className="text-sm text-gray-600">{date}</span>,
      },
    ],
    []
  );

  /* ------------------------------- render ------------------------------- */
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Dashboard"
        subtitle={`Business overview for ${monthLabel}`}
      >
        <span className="hidden sm:flex items-center gap-1.5 text-xs text-gray-400">
          <CalendarDays size={13} aria-hidden="true" />
          Updated {lastUpdated.format("HH:mm:ss")}
        </span>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="fk-btn-outline"
        >
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </PageHeader>

      {ordersError && !initialOrdersLoading && (
        <div className="mb-5">
          <ErrorState
            title="Couldn't load orders"
            message={typeof ordersError === "string" ? ordersError : ordersError?.message}
            onRetry={handleRefresh}
            retrying={refreshing}
          />
        </div>
      )}

      {/* ------------------- Primary summary cards ------------------- */}
      {initialOrdersLoading ? (
        <CardGridSkeleton count={4} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-4 mb-6">
          <SummaryCard
            label={`Total Orders · ${monthLabel}`}
            value={formatInt(currentStats.totalOrders)}
            icon={ShoppingCart}
            tone="brand"
            loading={initialOrdersLoading}
            hint={`${formatInt(currentStats.uniqueCustomers)} unique customers`}
          />
          <SummaryCard
            label="Pending Orders"
            value={formatInt(currentStats.pending)}
            icon={Clock}
            tone="warning"
            loading={initialOrdersLoading}
            hint={monthLabel}
          />
          <SummaryCard
            label="Completed Orders"
            value={formatInt(currentStats.completed)}
            icon={CheckCircle2}
            tone="brand"
            loading={initialOrdersLoading}
            hint={`${completionRate}% completion rate`}
          />
          <SummaryCard
            label="Total Products"
            value={formatInt(productsCount)}
            icon={Package}
            tone="neutral"
            hint="In catalogue"
          />
          <SummaryCard
            label="Total Customers"
            value={formatInt(customersCount)}
            icon={Users}
            tone="neutral"
            hint="Registered"
          />
          <SummaryCard
            label={`Revenue · ${monthLabel}`}
            value={revenue.hasData ? formatCedis(revenue.total) : "—"}
            icon={Banknote}
            tone={revenue.hasData ? "brand" : "neutral"}
            loading={initialOrdersLoading}
            hint={
              revenue.hasData
                ? `From ${formatInt(revenue.withAmount)} orders`
                : "Not provided by API"
            }
          />
        </div>
      )}

      {/* ---------------- Real-time strip (existing metrics) ---------------- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          {
            label: "Today's Orders",
            value: formatInt(realTimeStats.today),
            sub: `${formatInt(realTimeStats.todayCustomers)} customers`,
          },
          { label: "This Week", value: formatInt(realTimeStats.week), sub: "Orders placed" },
          { label: "This Month", value: formatInt(realTimeStats.month), sub: "Orders placed" },
          { label: "Completion Rate", value: `${completionRate}%`, sub: monthLabel },
        ].map((stat) => (
          <div key={stat.label} className="fk-card px-4 py-3.5">
            <p className="text-xs font-medium text-gray-500">{stat.label}</p>
            {initialOrdersLoading ? (
              <SkeletonBlock className="h-6 w-16 mt-1.5" />
            ) : (
              <p className="text-xl font-bold text-gray-900 tabular-nums mt-0.5">{stat.value}</p>
            )}
            <p className="text-[11px] text-gray-400 mt-0.5">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* ---------------------- Monthly comparison ---------------------- */}
      <div className="fk-card p-5 mb-6">
        <SectionTitle
          icon={CalendarDays}
          extra={
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <Text className="text-xs text-gray-500 block mb-1">Current Month</Text>
                <MonthPicker
                  value={selectedMonth}
                  onChange={(m) => m && setSelectedMonth(m)}
                  format="MMMM YYYY"
                  allowClear={false}
                  className="w-36"
                />
              </div>
              <div>
                <Text className="text-xs text-gray-500 block mb-1">Compare With</Text>
                <MonthPicker
                  value={selectedComparisonMonth}
                  onChange={(m) => m && setSelectedComparisonMonth(m)}
                  format="MMMM YYYY"
                  allowClear={false}
                  className="w-36"
                />
              </div>
            </div>
          }
        >
          Monthly Comparison
        </SectionTitle>

        <Row gutter={[16, 16]}>
          {[
            {
              label: `Total Orders (${monthLabel})`,
              value: formatInt(currentStats.totalOrders),
              growth: growth(currentStats.totalOrders, comparisonStats.totalOrders),
              vs: `vs ${formatInt(comparisonStats.totalOrders)} in ${comparisonLabel}`,
              accent: "text-gray-900",
            },
            {
              label: `Unique Customers`,
              value: formatInt(currentStats.uniqueCustomers),
              growth: growth(currentStats.uniqueCustomers, comparisonStats.uniqueCustomers),
              vs: `vs ${formatInt(comparisonStats.uniqueCustomers)} in ${comparisonLabel}`,
              accent: "text-gray-900",
            },
            {
              label: "Pending Orders",
              value: formatInt(currentStats.pending),
              growth: growth(currentStats.pending, comparisonStats.pending),
              vs: `vs ${formatInt(comparisonStats.pending)} in ${comparisonLabel}`,
              accent: "text-amber-600",
              invert: true,
            },
            {
              label: "Completed Orders",
              value: formatInt(currentStats.completed),
              growth: growth(currentStats.completed, comparisonStats.completed),
              vs: `vs ${formatInt(comparisonStats.completed)} in ${comparisonLabel}`,
              accent: "text-franko-green",
            },
          ].map((metric) => (
            <Col xs={24} sm={12} lg={6} key={metric.label}>
              <div className="border border-gray-200 rounded-xl p-4 h-full">
                {initialOrdersLoading ? (
                  <div className="space-y-2">
                    <SkeletonBlock className="h-3 w-28" />
                    <SkeletonBlock className="h-7 w-16" />
                    <SkeletonBlock className="h-3 w-24" />
                  </div>
                ) : (
                  <>
                    <p className="text-xs font-medium text-gray-500 mb-1">{metric.label}</p>
                    <p className={`text-2xl font-bold tabular-nums ${metric.accent}`}>{metric.value}</p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <AntTooltip title={metric.vs}>
                        <span>
                          <GrowthIndicator value={metric.growth} />
                        </span>
                      </AntTooltip>
                      <span className="text-[11px] text-gray-400 truncate">{metric.vs}</span>
                    </div>
                  </>
                )}
              </div>
            </Col>
          ))}
        </Row>
      </div>

      {/* --------------------------- Charts row --------------------------- */}
      <Row gutter={[16, 16]} className="mb-6">
        <Col xs={24} lg={15}>
          <div className="fk-card p-5 h-full">
            <SectionTitle icon={TrendingUp}>Weekly Order Trends — {monthLabel}</SectionTitle>
            {initialOrdersLoading ? (
              <SkeletonBlock className="h-[320px] w-full" />
            ) : selectedMonthOrders.length === 0 ? (
              <EmptyState
                title="No orders this month"
                text={`There are no recorded orders for ${monthLabel}.`}
              />
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <ComposedChart data={weeklyData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="week" tick={{ fontSize: 12 }} axisLine={{ stroke: "#d1d5db" }} />
                  <YAxis tick={{ fontSize: 12 }} axisLine={{ stroke: "#d1d5db" }} allowDecimals={false} />
                  <Tooltip content={<CustomChartTooltip />} />
                  <Bar dataKey="totalOrders" fill={FRANKO_GREEN} name="Total Orders" radius={[4, 4, 0, 0]} barSize={36} />
                  <Line
                    type="monotone"
                    dataKey="uniqueCustomers"
                    stroke="#9ca3af"
                    strokeWidth={2}
                    dot={{ fill: "#9ca3af", strokeWidth: 1, r: 3 }}
                    name="Unique Customers"
                  />
                  <Line
                    type="monotone"
                    dataKey="completionRate"
                    stroke={FRANKO_RED}
                    strokeWidth={2}
                    dot={{ fill: FRANKO_RED, strokeWidth: 1, r: 3 }}
                    name="Completion Rate (%)"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </Col>

        <Col xs={24} lg={9}>
          <div className="fk-card p-5 h-full">
            <SectionTitle icon={CheckCircle2}>Order Status Distribution</SectionTitle>
            {initialOrdersLoading ? (
              <SkeletonBlock className="h-[320px] w-full" />
            ) : orderCycleStats.length === 0 ? (
              <EmptyState title="No status data" text={`No orders recorded for ${monthLabel}.`} />
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <PieChart>
                  <Pie
                    data={orderCycleStats}
                    cx="50%"
                    cy="50%"
                    innerRadius={70}
                    outerRadius={110}
                    paddingAngle={2}
                    labelLine={false}
                    dataKey="count"
                  >
                    {orderCycleStats.map((entry) => (
                      <Cell key={entry.status} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            )}
            {orderCycleStats.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2 justify-center">
                {orderCycleStats.slice(0, 6).map((entry) => (
                  <span key={entry.status} className="inline-flex items-center gap-1.5 text-xs text-gray-600">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: entry.color }} aria-hidden="true" />
                    {entry.status} ({entry.percentage}%)
                  </span>
                ))}
              </div>
            )}
          </div>
        </Col>
      </Row>

      {/* ------------------- Order cycle breakdown cards ------------------- */}
      {orderCycleStats.length > 0 && (
        <div className="fk-card p-5 mb-6">
          <SectionTitle
            icon={ShoppingCart}
            extra={
              <Link to="/admin/orders" className="inline-flex items-center gap-1 text-sm font-medium text-franko-green hover:underline">
                View all orders <ArrowRight size={14} aria-hidden="true" />
              </Link>
            }
          >
            Orders by Status — {monthLabel}
          </SectionTitle>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {orderCycleStats.map((stat) => (
              <div key={stat.status} className="border border-gray-200 rounded-xl p-3.5">
                <StatusBadge status={stat.status} />
                <p className="text-xl font-bold text-gray-900 tabular-nums mt-2">{formatInt(stat.count)}</p>
                <p className="text-[11px] text-gray-400">{stat.percentage}% of orders</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ------------------------- Top customers ------------------------- */}
      <div className="fk-card p-5 mb-6">
        <SectionTitle icon={Crown}>Top Customers — {monthLabel}</SectionTitle>
        {initialOrdersLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <SkeletonBlock className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <SkeletonBlock className="h-3.5 w-40" />
                  <SkeletonBlock className="h-3 w-24" />
                </div>
                <SkeletonBlock className="h-3.5 w-14" />
              </div>
            ))}
          </div>
        ) : topCustomers.length === 0 ? (
          <EmptyState title="No customers yet" text={`No customer activity recorded for ${monthLabel}.`} />
        ) : (
          <Table
            columns={topCustomersColumns}
            dataSource={topCustomers}
            rowKey="id"
            pagination={false}
            size="middle"
            scroll={{ x: 640 }}
          />
        )}
      </div>

      {/* ---------------------- Monthly growth summary ---------------------- */}
      <div className="fk-card p-5">
        <SectionTitle icon={TrendingUp}>
          {monthLabel} vs {comparisonLabel}
        </SectionTitle>
        {!hasAnyData && !ordersLoading ? (
          <EmptyState
            title="No data to compare"
            text="Once orders are recorded you'll see month-over-month growth here."
          />
        ) : (
          <Row gutter={[16, 16]}>
            {[
              { label: "Orders Growth", value: growth(currentStats.totalOrders, comparisonStats.totalOrders) },
              { label: "Customer Growth", value: growth(currentStats.uniqueCustomers, comparisonStats.uniqueCustomers) },
              { label: "Completion Rate Change", value: growth(completionRate, comparisonCompletionRate) },
            ].map((item) => {
              const positive = Number.parseFloat(item.value) >= 0;
              return (
                <Col xs={24} md={8} key={item.label}>
                  <div className="border border-gray-200 rounded-xl p-4 text-center">
                    <p className="text-xs font-medium text-gray-500 mb-1">{item.label}</p>
                    <p className={`text-2xl font-bold tabular-nums ${positive ? "text-franko-green" : "text-franko-red"}`}>
                      {positive ? "+" : ""}
                      {item.value}%
                    </p>
                    <p className="text-[11px] text-gray-400 mt-1">
                      {monthLabel} vs {comparisonLabel}
                    </p>
                  </div>
                </Col>
              );
            })}
          </Row>
        )}
      </div>
    </div>
  );
};

export default Dashboard;

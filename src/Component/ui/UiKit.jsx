// src/Component/ui/UiKit.jsx
/* ==========================================================================
   Franko CMS shared UI kit — small, dependency-free building blocks used by
   the Dashboard, Products, Orders and Customers pages so headers, cards,
   badges, skeletons, empty states and pagination look consistent everywhere.
   Styling lives in src/index.css (fk-* classes) + Tailwind utilities.
   Brand: Franko Green #006838 / Franko Red #BF1E30 (used as accents only).
   ========================================================================== */
import { memo } from "react";
import { Inbox, AlertTriangle, RefreshCw } from "lucide-react";
import { statusTone } from "../../utils/formatters";

/* ------------------------------- Page header ------------------------------ */
export const PageHeader = memo(function PageHeader({ title, subtitle, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div className="min-w-0">
        <h1 className="fk-page-title">{title}</h1>
        {subtitle ? <p className="fk-page-subtitle">{subtitle}</p> : null}
      </div>
      {children ? <div className="flex items-center gap-2 flex-wrap">{children}</div> : null}
    </div>
  );
});

/* ------------------------------- Summary card ----------------------------- */
export const SummaryCard = memo(function SummaryCard({
  label,
  value,
  icon: Icon,
  hint,
  tone = "neutral", // 'brand' | 'danger' | 'warning' | 'neutral'
  loading = false,
}) {
  const tones = {
    brand: { chip: "bg-franko-green-light text-franko-green", value: "text-gray-900" },
    danger: { chip: "bg-franko-red-light text-franko-red", value: "text-gray-900" },
    warning: { chip: "bg-amber-50 text-amber-600", value: "text-gray-900" },
    neutral: { chip: "bg-gray-100 text-gray-500", value: "text-gray-900" },
  };
  const t = tones[tone] || tones.neutral;

  return (
    <div className="fk-card p-4 sm:p-5 flex items-start justify-between gap-3 h-full">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500 truncate">
          {label}
        </p>
        {loading ? (
          <div className="fk-skeleton h-7 w-20 mt-2" aria-hidden="true" />
        ) : (
          <p className={`text-2xl font-bold mt-1 tabular-nums ${t.value}`}>{value}</p>
        )}
        {hint && !loading ? (
          <p className="text-xs text-gray-400 mt-1 truncate">{hint}</p>
        ) : null}
      </div>
      {Icon ? (
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${t.chip}`}>
          <Icon size={20} aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
});

/* ------------------------------- Status badge ----------------------------- */
export const StatusBadge = memo(function StatusBadge({ status, tone, className = "" }) {
  const t = tone || statusTone(status);
  const cls =
    t === "green"
      ? "fk-badge-green"
      : t === "red"
        ? "fk-badge-red"
        : t === "amber"
          ? "fk-badge-amber"
          : t === "blue"
            ? "fk-badge-blue"
            : "fk-badge-gray";
  return (
    <span className={`${cls} ${className}`}>
      <span className="fk-badge-dot" aria-hidden="true" />
      {status || "Unknown"}
    </span>
  );
});

/* ------------------------------- Skeletons --------------------------------- */
export const SkeletonBlock = memo(function SkeletonBlock({ className = "" }) {
  return <div className={`fk-skeleton ${className}`} aria-hidden="true" />;
});

export const TableSkeleton = memo(function TableSkeleton({ rows = 6, cols = 5 }) {
  return (
    <div className="fk-table-wrap" role="status" aria-label="Loading data">
      <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex gap-4">
        {Array.from({ length: cols }).map((_, i) => (
          <div key={i} className="fk-skeleton h-3 flex-1 max-w-[120px]" aria-hidden="true" />
        ))}
      </div>
      <div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="px-4 py-3.5 border-b border-gray-100 flex gap-4 items-center">
            {Array.from({ length: cols }).map((_, c) => (
              <div
                key={c}
                className={`fk-skeleton h-3.5 flex-1 ${c === 0 ? "max-w-[90px]" : "max-w-[150px]"}`}
                aria-hidden="true"
              />
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
});

export const CardGridSkeleton = memo(function CardGridSkeleton({ count = 4 }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="fk-card p-5">
          <div className="flex justify-between items-start">
            <div className="space-y-2 flex-1">
              <div className="fk-skeleton h-3 w-24" aria-hidden="true" />
              <div className="fk-skeleton h-7 w-16" aria-hidden="true" />
              <div className="fk-skeleton h-3 w-28" aria-hidden="true" />
            </div>
            <div className="fk-skeleton h-10 w-10 rounded-lg" aria-hidden="true" />
          </div>
        </div>
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
});

/* ------------------------------- Empty state ------------------------------ */
export const EmptyState = memo(function EmptyState({
  icon: Icon = Inbox,
  title = "Nothing here yet",
  text = "",
  action = null,
}) {
  return (
    <div className="fk-empty">
      <div className="fk-empty-icon">
        <Icon size={22} aria-hidden="true" />
      </div>
      <p className="fk-empty-title">{title}</p>
      {text ? <p className="fk-empty-text">{text}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
});

/* ------------------------------- Error state ------------------------------ */
export const ErrorState = memo(function ErrorState({
  title = "Something went wrong",
  message = "",
  onRetry = null,
  retrying = false,
}) {
  return (
    <div className="fk-empty" role="alert">
      <div className="w-12 h-12 rounded-full bg-franko-red-light text-franko-red flex items-center justify-center mb-3">
        <AlertTriangle size={22} aria-hidden="true" />
      </div>
      <p className="fk-empty-title">{title}</p>
      {message ? <p className="fk-empty-text">{String(message)}</p> : null}
      {onRetry ? (
        <button type="button" className="fk-btn-outline mt-4" onClick={onRetry} disabled={retrying}>
          <RefreshCw size={15} className={retrying ? "animate-spin" : ""} aria-hidden="true" />
          {retrying ? "Retrying…" : "Try again"}
        </button>
      ) : null}
    </div>
  );
});

/* ------------------------------- Pagination ------------------------------- */
export const Pagination = memo(function Pagination({ page, totalPages, totalItems, pageSize, onPageChange, disabled }) {
  if (totalPages <= 1) {
    return totalItems > 0 ? (
      <p className="text-xs text-gray-500 text-center mt-4">
        Showing {totalItems.toLocaleString()} result{totalItems === 1 ? "" : "s"}
      </p>
    ) : null;
  }

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalItems);

  // Compact page list: first, last, current ±1, with ellipses.
  const pages = [];
  const add = (p) => pages.push(p);
  for (let p = 1; p <= totalPages; p += 1) {
    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) add(p);
    else if (pages[pages.length - 1] !== "…") add("…");
  }

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4">
      <p className="text-xs text-gray-500">
        Showing <span className="font-medium text-gray-700">{from.toLocaleString()}</span>–
        <span className="font-medium text-gray-700">{to.toLocaleString()}</span> of{" "}
        <span className="font-medium text-gray-700">{totalItems.toLocaleString()}</span>
      </p>
      <nav className="flex items-center gap-1" aria-label="Pagination">
        <button
          type="button"
          className="fk-btn-outline px-2.5 py-1.5 text-xs"
          onClick={() => onPageChange(page - 1)}
          disabled={disabled || page <= 1}
        >
          Previous
        </button>
        {pages.map((p, i) =>
          p === "…" ? (
            <span key={`e${i}`} className="px-1.5 text-gray-400 text-xs">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              aria-current={p === page ? "page" : undefined}
              className={`min-w-[32px] h-8 rounded-lg text-xs font-medium transition-colors ${
                p === page
                  ? "bg-franko-green text-white"
                  : "text-gray-600 hover:bg-gray-100 border border-transparent"
              }`}
              onClick={() => onPageChange(p)}
              disabled={disabled}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          className="fk-btn-outline px-2.5 py-1.5 text-xs"
          onClick={() => onPageChange(page + 1)}
          disabled={disabled || page >= totalPages}
        >
          Next
        </button>
      </nav>
    </div>
  );
});


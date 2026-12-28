const GREEN_STATUSES = ["completed", "delivery", "delivered", "confirmed", "in stock", "instock", "paid", "success"];
const RED_STATUSES = ["cancelled", "canceled", "wrong number", "out of stock", "outofstock", "unreachable", "failed"];
const AMBER_STATUSES = ["pending", "processing", "order placement", "not answered", "out for delivery"];
const BLUE_STATUSES = ["shipped", "multiple orders"];

export const statusTone = (status) => {
  const s = String(status ?? "").trim().toLowerCase();
  if (!s) return "gray";
  if (GREEN_STATUSES.includes(s)) return "green";
  if (RED_STATUSES.includes(s)) return "red";
  if (AMBER_STATUSES.includes(s)) return "amber";
  if (BLUE_STATUSES.includes(s)) return "blue";
  return "gray";
};

const cediFormatter = new Intl.NumberFormat("en-GH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const intFormatter = new Intl.NumberFormat("en-GH");

export const formatCedis = (value) => {
  const n = Number(value);
  return `₵${cediFormatter.format(Number.isFinite(n) ? n : 0)}`;
};

export const formatInt = (value) => {
  const n = Number(value);
  return intFormatter.format(Number.isFinite(n) ? n : 0);
};

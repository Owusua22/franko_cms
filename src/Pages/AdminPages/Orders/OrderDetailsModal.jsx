
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDispatch } from 'react-redux';
import {
  fetchSalesOrderById,
  fetchOrderDeliveryAddress,
} from '../../../Redux/Slice/orderSlice';
import {
  Modal,
  Image,
  Tooltip,
} from 'antd';
import {
  User,
  Phone,
  MapPin,
  Mail,
  FileText,
  Clock,
  Printer,
  Download,
  X,
  Package,
  Truck,
  ShoppingCart,
  RotateCcw,
  RefreshCw,
  Banknote,
  PencilLine,
  StickyNote,
} from 'lucide-react';
import PrintableInvoice from './PrintableInvoice';
import { saveAs } from 'file-saver';
import * as XLSX from 'xlsx';

/* ---------------------------------------------------------------- *
 * Identifiers (unchanged logic — see history):
 *
 * /Order/SalesOrderGet/{Orderid}  — the row's `_id` or its `orderCode`
 * /Order/GetOrderDeliveryAddress/{OrderCode} — the BUSINESS ORDER CODE
 * ---------------------------------------------------------------- */
let resolvedIdKind = null; // 'id' | 'code' | null

const buildCandidates = ({
  order,
  orderId,
  orderCode,
  fallbackOrderId,
} = {}) => {
  const id =
    order?._id ||
    order?.orderID ||
    order?.OrderId ||
    order?.id ||
    orderId ||
    fallbackOrderId ||
    null;

  const code = order?.orderCode || order?.OrderCode || orderCode || null;

  const pairs = [];

  if (resolvedIdKind === 'code') {
    if (code) pairs.push({ value: code, kind: 'code' });
    if (id) pairs.push({ value: id, kind: 'id' });
  } else {
    if (id) pairs.push({ value: id, kind: 'id' });
    if (code) pairs.push({ value: code, kind: 'code' });
  }

  // Dedupe (orderId often equals orderCode) while keeping priority order.
  const seen = new Set();

  return pairs.filter(({ value }) => {
    const key = String(value);

    if (seen.has(key) || !key.trim()) return false;

    seen.add(key);
    return true;
  });
};

/* Never assume the payload is an array. */
const toItems = (value) => {
  if (Array.isArray(value)) return value;
  if (value == null || value === '') return [];

  const inner = value.data ?? value.result ?? value.items ?? value;

  if (Array.isArray(inner)) return inner;
  if (!inner || typeof inner !== 'object') return [];

  const isStatusWrapper =
    inner.responseCode !== undefined || inner.ResponseCode !== undefined;

  const looksLikeItem =
    inner.productName !== undefined ||
    inner.ProductName !== undefined ||
    inner.id !== undefined ||
    inner.Id !== undefined;

  if (isStatusWrapper && !looksLikeItem) return [];

  return Object.keys(inner).length > 0 ? [inner] : [];
};

const pickText = (source, ...keys) => {
  for (const key of keys) {
    const value = source?.[key];

    if (value != null && value !== '') return value;
  }

  return '';
};

/* GetOrderDeliveryAddress can answer with [], [addr], {data:[addr]}, a bare
 * object, or a status wrapper. Normalize to an object or null. */
const toAddress = (payload) => {
  if (!payload) return null;

  let candidate = null;

  if (Array.isArray(payload)) {
    candidate = payload[0] || null;
  } else if (typeof payload === 'object') {
    if (Array.isArray(payload.data)) {
      candidate = payload.data[0] || null;
    } else if (Array.isArray(payload.result)) {
      candidate = payload.result[0] || null;
    } else if (payload.data && typeof payload.data === 'object') {
      candidate = payload.data;
    } else {
      candidate = payload;
    }
  }

  if (!candidate || typeof candidate !== 'object') return null;

  const normalized = {
    recipientName: pickText(
      candidate,
      'recipientName',
      'RecipientName',
      'fullName',
      'FullName'
    ),
    recipientContactNumber: pickText(
      candidate,
      'recipientContactNumber',
      'RecipientContactNumber',
      'contactNumber',
      'ContactNumber',
      'phone'
    ),
    address: pickText(
      candidate,
      'address',
      'Address',
      'deliveryAddress',
      'DeliveryAddress'
    ),
    orderNote: pickText(
      candidate,
      'orderNote',
      'OrderNote',
      'note',
      'Note'
    ),
  };

  const hasContent = Object.values(normalized).some((value) => value !== '');

  return hasContent ? normalized : null;
};

const readErrorText = (error, fallback = '') => {
  if (!error) return fallback;
  if (typeof error === 'string') return error;

  return error.message || error.responseMessage || fallback;
};

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

/* Proper cedis formatting — thousands separators + exactly two decimals. */
const formatCedis = (amount) =>
  `₵${toNumber(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/* Human-friendly date: "24 Dec 2026, 9:04 pm" instead of 12/24/2026, 9:04:00 PM */
const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

/** Returns a tag only when it contains meaningful, non-numeric text. */
const getDisplayTag = (item) => {
  const value = item?.tag ?? item?.Tag;

  if (value == null) return '';

  const tag = String(value).trim();

  if (!tag || Number.isFinite(Number(tag))) return '';

  return tag;
};

const backendBaseURL = 'https://cms.frankotrading.com';

/* Status badge tone — brand colours where semantically right. */
const statusToneClass = (status) => {
  const s = String(status || '').toLowerCase();
  if (['completed', 'delivery', 'delivered', 'confirmed'].includes(s))
    return 'bg-franko-green-light text-franko-green';
  if (['cancelled', 'canceled', 'wrong number', 'out of stock', 'unreachable'].includes(s))
    return 'bg-franko-red-light text-franko-red';
  if (['pending', 'processing', 'order placement', 'not answered'].includes(s))
    return 'bg-amber-50 text-amber-700';
  if (['shipped', 'multiple orders'].includes(s)) return 'bg-blue-50 text-blue-700';
  return 'bg-gray-100 text-gray-600';
};

/* ------------------------- small presentational bits ------------------------ */

/* Small uppercase section label — the modern, calm alternative to a box. */
const SectionLabel = ({ icon: Icon, children, extra = null }) => (
  <div className="flex items-center justify-between gap-2 mb-3.5">
    <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
      {Icon ? <Icon size={13} className="text-gray-400" aria-hidden="true" /> : null}
      {children}
    </h3>
    {extra}
  </div>
);

/* Label-above-value pair — the friendliest way to scan details. */
const Field = ({ icon: Icon, label, children }) => (
  <div className="flex items-start gap-2.5 min-w-0">
    <Icon size={15} className="text-gray-400 mt-1 flex-shrink-0" aria-hidden="true" />
    <div className="min-w-0">
      <p className="text-xs text-gray-500 leading-none mb-1">{label}</p>
      <div className="text-[15px] font-medium text-gray-900 break-words leading-snug">
        {children || <span className="text-gray-400 font-normal">—</span>}
      </div>
    </div>
  </div>
);

const LineSkeleton = ({ w = 'w-32' }) => (
  <div className={`fk-skeleton h-3.5 ${w}`} aria-hidden="true" />
);

const Divider = () => <hr className="border-gray-100" />;

/* ------------------------------ the modal ---------------------------------- */

const OrderDetailsModal = ({
  order,
  orderId,
  orderCode,
  fallbackOrderId,
  onClose,
  onUpdateStatus = null, // optional: (order) => void — opens existing cycle update
}) => {
  const dispatch = useDispatch();
  const printRef = useRef();

  const candidates = useMemo(
    () =>
      buildCandidates({
        order,
        orderId,
        orderCode,
        fallbackOrderId,
      }),
    [order, orderId, orderCode, fallbackOrderId]
  );

  /* ------------------------- order details ------------------------- */
  const [items, setItems] = useState([]);
  const [detailsLoading, setDetailsLoading] = useState(() => candidates.length > 0);
  const [detailsError, setDetailsError] = useState(() =>
    candidates.length ? null : 'This order has no id to look up.'
  );
  const [resolvedId, setResolvedId] = useState(null);
  const [detailsRetry, setDetailsRetry] = useState(0);

  /* ------------------------ delivery address ----------------------- */
  const [address, setAddress] = useState(null);
  const [addressLoading, setAddressLoading] = useState(() =>
    Boolean(order?.orderCode || order?.OrderCode || orderCode || candidates[0]?.value)
  );
  const [addressError, setAddressError] = useState(null);
  const [addressRetry, setAddressRetry] = useState(0);

  // Stable primitive for the effect deps.
  const candidatesKey = candidates
    .map((candidate) => `${candidate.kind}:${candidate.value}`)
    .join('|');

  // {OrderCode} for the address endpoint — the business code, never the _id
  // unless no code exists at all.
  const deliveryCode = useMemo(() => {
    const code = order?.orderCode || order?.OrderCode || orderCode;

    if (code) return code;

    const anyId = candidates[0]?.value;
    return anyId || null;
  }, [order, orderCode, candidates]);

  const rowOrderDate = order?.orderDate || order?.OrderDate || null;

  const detailsKey = `${candidatesKey}::${detailsRetry}`;
  const [prevDetailsKey, setPrevDetailsKey] = useState(detailsKey);
  if (prevDetailsKey !== detailsKey) {
    setPrevDetailsKey(detailsKey);
    setDetailsLoading(Boolean(candidatesKey));
    setDetailsError(candidatesKey ? null : 'This order has no id to look up.');
  }

  const addressKey = `${deliveryCode || ''}::${addressRetry}`;
  const [prevAddressKey, setPrevAddressKey] = useState(addressKey);
  if (prevAddressKey !== addressKey) {
    setPrevAddressKey(addressKey);
    setAddressLoading(Boolean(deliveryCode));
    setAddressError(null);
    if (!deliveryCode) setAddress(null);
  }

  const headerCode =
    order?.orderCode ||
    orderCode ||
    resolvedId ||
    orderId ||
    fallbackOrderId ||
    'N/A';

  /* ------------------------------------------------------------------
     /Order/SalesOrderGet/{Orderid}
     Runs by itself. Tries each candidate until one returns actual items.
     Cached + de-duplicated inside the thunk, so reopening this order
     does not produce duplicate requests.
     ------------------------------------------------------------------ */
  useEffect(() => {
    let alive = true;

    const list = candidatesKey
      ? candidatesKey.split('|').map((pair) => {
          const separatorIndex = pair.indexOf(':');

          return {
            kind: pair.slice(0, separatorIndex),
            value: pair.slice(separatorIndex + 1),
          };
        })
      : [];

    if (!list.length) return undefined;

    (async () => {
      let lastError = null;
      let found = null;

      for (const candidate of list) {
        const result = await dispatch(
          fetchSalesOrderById(candidate.value)
        );

        if (!alive) return;

        if (result?.error) {
          lastError = readErrorText(
            result.payload,
            'Failed to fetch sales order'
          );
          continue;
        }

        const nextItems = toItems(result?.payload);

        if (nextItems.length) {
          found = {
            ...candidate,
            items: nextItems,
          };
          break;
        }

        // Empty but successful: try the next identifier.
      }

      if (!alive) return;

      if (found) {
        resolvedIdKind = found.kind;
        setItems(found.items);
        setResolvedId(found.value);
        setDetailsError(null);
      } else {
        setItems([]);
        setDetailsError(lastError || null);
      }

      setDetailsLoading(false);
    })();

    return () => {
      alive = false;
    };
  }, [dispatch, candidatesKey, detailsRetry]);

  /* ------------------------------------------------------------------
     /Order/GetOrderDeliveryAddress/{OrderCode}
     Optional supplementary information: independent effect, independent
     loading/error, never blocks the order lines or the totals.
     ------------------------------------------------------------------ */
  useEffect(() => {
    if (!deliveryCode) return undefined;

    let alive = true;

    dispatch(fetchOrderDeliveryAddress(deliveryCode))
      .then((result) => {
        if (!alive) return;

        if (result?.error) {
          setAddress(null);
          setAddressError(
            readErrorText(
              result.payload,
              'Could not load the delivery address.'
            )
          );
          return;
        }

        setAddress(toAddress(result?.payload));
      })
      .finally(() => {
        if (alive) setAddressLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [dispatch, deliveryCode, addressRetry]);

  /* --------------------- derived order information --------------------- */
  /* Everything the list row already knows is available IMMEDIATELY; item
     data enriches it once it arrives. */
  const customerSource = items[0] || {};

  const customerName =
    pickText(order, 'fullName', 'FullName') ||
    customerSource.fullName ||
    customerSource.FullName ||
    '';

  const customerContact =
    pickText(order, 'contactNumber', 'ContactNumber') ||
    customerSource.contactNumber ||
    customerSource.ContactNumber ||
    '';

  const customerEmail =
    pickText(order, 'email', 'Email', 'customerEmail', 'CustomerEmail') ||
    pickText(customerSource, 'email', 'Email', 'customerEmail', 'CustomerEmail') ||
    '';

  const customerAddressFromItems =
    customerSource.address ?? customerSource.Address ?? '';

  const orderDate =
    customerSource.orderDate ??
    customerSource.OrderDate ??
    rowOrderDate;

  const orderStatus =
    pickText(order, 'orderCycle', 'OrderCycle') ||
    pickText(customerSource, 'orderCycle', 'OrderCycle', 'cycleName', 'CycleName') ||
    '';

  const paymentMethod =
    pickText(order, 'paymentMode', 'PaymentMode', 'paymentMethod', 'PaymentMethod') ||
    pickText(customerSource, 'paymentMode', 'PaymentMode', 'paymentMethod', 'PaymentMethod') ||
    '';

  const totals = useMemo(() => {
    const subtotal = items.reduce(
      (accumulator, item) => accumulator + toNumber(item?.total ?? item?.Total),
      0
    );

    // Optional fields — displayed only when the API actually provides them.
    let discount = 0;
    let hasDiscount = false;
    let deliveryFee = 0;
    let hasDeliveryFee = false;

    items.forEach((item) => {
      const d = item?.discount ?? item?.Discount ?? item?.productDiscount ?? item?.ProductDiscount;
      if (d !== undefined && d !== null && d !== '' && Number.isFinite(Number(d))) {
        discount += Number(d);
        hasDiscount = true;
      }
      const f = item?.deliveryFee ?? item?.DeliveryFee ?? item?.shippingFee ?? item?.ShippingFee;
      if (f !== undefined && f !== null && f !== '' && Number.isFinite(Number(f))) {
        deliveryFee += Number(f);
        hasDeliveryFee = true;
      }
    });

    const rowFee = order?.deliveryFee ?? order?.DeliveryFee;
    if (!hasDeliveryFee && rowFee !== undefined && rowFee !== null && rowFee !== '' && Number.isFinite(Number(rowFee))) {
      deliveryFee = Number(rowFee);
      hasDeliveryFee = true;
    }

    const total = subtotal - (hasDiscount ? discount : 0) + (hasDeliveryFee ? deliveryFee : 0);

    return { subtotal, discount, hasDiscount, deliveryFee, hasDeliveryFee, total };
  }, [items, order]);

  const hasData = !detailsLoading && !detailsError && items.length > 0;

  /* ------------------------------ actions ------------------------------ */
  const handlePrint = () => {
    const printContent = printRef.current;

    if (!printContent) return;

    const newWindow = window.open('', '_blank');

    if (!newWindow) return;

    newWindow.document.write(printContent.innerHTML);
    newWindow.document.close();
    newWindow.print();
    onClose();
  };

  const exportToExcel = () => {
    if (!items.length) return;

    const invoiceData = [
      ['Invoice Details'],
      ['Order No', String(headerCode).slice(-7) || 'N/A'],
      ['Order Date', new Date().toLocaleDateString('en-GB')],
      [],
      [
        'S.NO',
        'Product Name',
        'Quantity',
        'Unit Price (₵)',
        'Total Price (₵)',
      ],
      ...items.map((item, index) => [
        index + 1,
        item.productName ?? item.ProductName,
        item.quantity ?? item.Quantity,
        item.price ?? item.Price,
        item.total ?? item.Total,
      ]),
      [],
      ['Total Amount (₵)', totals.total],
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(invoiceData);
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(workbook, worksheet, 'Invoice');

    const excelBuffer = XLSX.write(workbook, {
      bookType: 'xlsx',
      type: 'array',
    });

    const data = new Blob([excelBuffer], {
      type:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    saveAs(
      data,
      `Invoice_${String(headerCode).slice(-7) || 'Unknown'}.xlsx`
    );
  };

  const retryDetails = useCallback(() => {
    setDetailsRetry((retry) => retry + 1);
  }, []);

  const retryAddress = useCallback(() => {
    setAddressRetry((retry) => retry + 1);
  }, []);

  /* --------------------------- section bodies --------------------------- */
  const deliveryAddressText = address?.address || customerAddressFromItems || '';

  const deliveryBody = addressLoading ? (
    <div className="space-y-3" role="status" aria-label="Loading delivery address">
      <LineSkeleton w="w-40" />
      <LineSkeleton w="w-32" />
      <LineSkeleton w="w-48" />
    </div>
  ) : addressError ? (
    <div className="text-sm text-gray-600">
      <div className="text-franko-red mb-2">{addressError}</div>
      <button type="button" className="fk-btn-outline text-xs px-3 py-1.5" onClick={retryAddress}>
        <RotateCcw size={13} aria-hidden="true" />
        Retry
      </button>
    </div>
  ) : address || deliveryAddressText ? (
    <div className="space-y-4">
      <Field icon={MapPin} label="Deliver to">
        {deliveryAddressText}
      </Field>
      <Field icon={User} label="Recipient">
        {address?.recipientName || customerName || ''}
        {(address?.recipientContactNumber || customerContact) ? (
          <span className="text-gray-500 font-normal">
            {' · '}
            {address?.recipientContactNumber || customerContact}
          </span>
        ) : null}
      </Field>
      {address?.orderNote ? (
        <Field icon={StickyNote} label="Delivery note">
          {address.orderNote}
        </Field>
      ) : null}
    </div>
  ) : (
    <p className="text-sm text-gray-400 italic">No delivery address available.</p>
  );

  const itemsSection = detailsLoading ? (
    <div className="space-y-4" role="status" aria-label="Loading order items">
      {[0, 1].map((i) => (
        <div key={i} className="flex gap-4 items-center">
          <div className="fk-skeleton w-14 h-14 rounded-lg flex-shrink-0" aria-hidden="true" />
          <div className="flex-1 space-y-2">
            <LineSkeleton w="w-1/2" />
            <LineSkeleton w="w-1/3" />
          </div>
          <LineSkeleton w="w-16" />
        </div>
      ))}
      <p className="flex items-center gap-2 text-xs text-gray-400">
        <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
        Loading order items…
      </p>
    </div>
  ) : detailsError ? (
    <div className="rounded-lg bg-franko-red-lighter border border-franko-red-muted p-4" role="alert">
      <p className="text-sm font-semibold text-franko-red">Could not load order details</p>
      <p className="text-xs text-gray-600 mt-1">{String(detailsError)}</p>
      <button type="button" className="fk-btn-outline text-xs px-3 py-1.5 mt-3" onClick={retryDetails}>
        <RotateCcw size={13} aria-hidden="true" />
        Retry
      </button>
    </div>
  ) : items.length === 0 ? (
    <div className="fk-empty py-8">
      <div className="fk-empty-icon">
        <Package size={20} aria-hidden="true" />
      </div>
      <p className="fk-empty-title">No order details found</p>
      <p className="fk-empty-text">Nothing was returned for order {headerCode}.</p>
    </div>
  ) : (
    <>
      <ul className="divide-y divide-gray-100">
        {items.map((item, index) => {
          const imagePath = item?.imagePath || item?.ImagePath;

          const imageUrl = imagePath
            ? `${backendBaseURL}/Media/Products_Images/${String(imagePath)
                .split('\\')
                .pop()}`
            : null;

          const displayTag = getDisplayTag(item);
          const qty = item.quantity ?? item.Quantity;
          const unitPrice = item.price ?? item.Price;
          const lineTotal = item.total ?? item.Total;

          return (
            <li
              key={item?.id || item?.Id || index}
              className="flex gap-4 py-3.5 items-center"
            >
              {imageUrl ? (
                <div className="w-14 h-14 bg-white rounded-lg overflow-hidden border border-gray-200 flex-shrink-0">
                  <Image
                    src={imageUrl}
                    alt={item.productName ?? item.ProductName ?? 'Product'}
                    className="w-full h-full object-cover"
                    preview={false}
                    placeholder={
                      <div className="w-14 h-14 fk-skeleton" aria-hidden="true" />
                    }
                  />
                </div>
              ) : (
                <div className="w-14 h-14 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Package size={20} className="text-gray-400" aria-hidden="true" />
                </div>
              )}

              <div className="flex-1 min-w-0">
                <h4 className="text-[15px] font-semibold text-gray-900 truncate">
                  {item.productName ?? item.ProductName}
                </h4>
                <p className="text-xs text-gray-500 mt-0.5">
                  {qty} × {formatCedis(unitPrice)}
                  {displayTag && (
                    <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-700 ml-2">
                      {displayTag}
                    </span>
                  )}
                </p>
              </div>

              <p className="text-[15px] font-semibold text-gray-900 whitespace-nowrap tabular-nums">
                {formatCedis(lineTotal)}
              </p>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-between border-t border-gray-100 mt-1 pt-3.5 text-sm">
        <span className="text-gray-500">
          Items subtotal · {items.length} item{items.length === 1 ? '' : 's'}
        </span>
        <span className="font-semibold text-gray-900 tabular-nums">
          {formatCedis(totals.subtotal)}
        </span>
      </div>
    </>
  );

  /* The hero amount — shown in the header, the Order Summary and the footer */
  const totalAmountNode = detailsLoading ? (
    <div className="fk-skeleton h-6 w-24" aria-hidden="true" />
  ) : (
    <span className={`tabular-nums ${hasData ? '' : 'text-gray-400'}`}>
      {hasData ? formatCedis(totals.total) : '—'}
    </span>
  );

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      width={860}
      className="modern-order-modal"
      style={{ top: 24 }}
      destroyOnClose
      maskClosable
      closeIcon={
        <X className="w-5 h-5 text-gray-400 hover:text-franko-red transition-colors cursor-pointer" />
      }
    >
      <div className="bg-white">
        {/* Header — rendered immediately from the row we already have */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 px-7 pt-6 pb-5 border-b border-gray-100">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-franko-green text-white flex items-center justify-center flex-shrink-0">
              <FileText size={21} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-gray-900 leading-tight tracking-tight">
                Order Details
              </h2>
              <div className="flex items-center gap-1.5 text-gray-500 text-[13px] mt-1 flex-wrap">
                <span className="font-mono font-semibold text-gray-700">#{headerCode}</span>
                <span aria-hidden="true">·</span>
                <Clock size={13} aria-hidden="true" />
                <span>{formatDateTime(orderDate)}</span>
              </div>
            </div>
          </div>

<div className="flex items-center gap-5">
  {orderStatus ? (
    <div className="flex flex-col items-start gap-1.5">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold ${statusToneClass(orderStatus)}`}
      >
        <span
          className="w-1.5 h-1.5 rounded-full bg-current"
          aria-hidden="true"
        />
        {orderStatus}
      </span>

      {paymentMethod ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          {paymentMethod}
        </span>
      ) : detailsLoading ? (
        <LineSkeleton w="w-20" />
      ) : null}
    </div>
  ) : null}

  <div className="pl-5 border-l border-gray-200 text-right">
    <p className="text-[11px] uppercase tracking-[0.08em] text-gray-400 font-semibold">
      Total Amount
    </p>
    <p className="text-2xl font-bold text-franko-green leading-tight mt-0.5">
      {totalAmountNode}
    </p>
  </div>
</div>
        </div>

        {/* Content — one clean surface, sections divided by hairlines */}
        <div
          className="max-h-[68vh] overflow-y-auto px-7 py-6 space-y-6"
          style={{ scrollbarWidth: 'thin' }}
        >
          {/* Contact + delivery — side by side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-6">
            <section>
              <SectionLabel icon={User}>Customer Information</SectionLabel>
              <div className="space-y-4">
                <Field icon={User} label="Full name">
                  {customerName || (detailsLoading ? <LineSkeleton w="w-28" /> : '')}
                </Field>
                <Field icon={Phone} label="Phone number">
                  {customerContact || (detailsLoading ? <LineSkeleton w="w-24" /> : '')}
                </Field>
                <Field icon={Mail} label="Email address">
                  {customerEmail || (detailsLoading ? <LineSkeleton w="w-32" /> : '')}
                </Field>
              </div>
            </section>

            <section>
              <SectionLabel
                icon={Truck}
                extra={
                  !addressLoading && !addressError && address ? (
                    <Tooltip title="Reload address">
                      <button
                        type="button"
                        onClick={retryAddress}
                        className="text-gray-400 hover:text-franko-red transition-colors"
                        aria-label="Reload address"
                      >
                        <RotateCcw size={14} />
                      </button>
                    </Tooltip>
                  ) : null
                }
              >
                Delivery Details
              </SectionLabel>
              {deliveryBody}
            </section>
          </div>

          <Divider />



          {/* Order items */}
          <section>
            <SectionLabel
              icon={ShoppingCart}
              extra={
                !detailsLoading && !detailsError ? (
                  <span className="text-xs font-medium text-gray-500 bg-gray-100 rounded-full px-2.5 py-0.5">
                    {items.length} item{items.length === 1 ? '' : 's'}
                  </span>
                ) : null
              }
            >
              Order Items
            </SectionLabel>
            {itemsSection}
          </section>

          <Divider />

          {/* Order summary — invoice style */}
          <section>
            <SectionLabel icon={Banknote}>Order Summary</SectionLabel>
            {detailsLoading ? (
              <div className="space-y-2.5 max-w-xs ml-auto" role="status" aria-label="Loading order summary">
                <LineSkeleton w="w-full" />
                <LineSkeleton w="w-full" />
                <LineSkeleton w="w-2/3" />
              </div>
            ) : (
              <dl className="text-[15px] space-y-2.5 max-w-xs ml-auto">
                <div className="flex items-center justify-between gap-8">
                  <dt className="text-gray-500">Subtotal</dt>
                  <dd className="font-medium text-gray-900 tabular-nums">
                    {hasData ? formatCedis(totals.subtotal) : '—'}
                  </dd>
                </div>
                {totals.hasDeliveryFee && (
                  <div className="flex items-center justify-between gap-8">
                    <dt className="text-gray-500">Delivery fee</dt>
                    <dd className="font-medium text-gray-900 tabular-nums">
                      {formatCedis(totals.deliveryFee)}
                    </dd>
                  </div>
                )}
                {totals.hasDiscount && totals.discount > 0 && (
                  <div className="flex items-center justify-between gap-8">
                    <dt className="text-gray-500">Discount</dt>
                    <dd className="font-medium text-franko-red tabular-nums">
                      −{formatCedis(totals.discount)}
                    </dd>
                  </div>
                )}
                <div className="border-t border-gray-200 pt-3 mt-1 flex items-center justify-between gap-8">
                  <dt className="font-semibold text-gray-900">Total Amount</dt>
                  <dd className={`text-2xl font-bold tabular-nums ${hasData ? 'text-franko-green' : 'text-gray-400'}`}>
                    {hasData ? formatCedis(totals.total) : '—'}
                  </dd>
                </div>
              </dl>
            )}
          </section>
        </div>

        {/* Order actions — total stays visible next to the buttons */}
        <div className="border-t border-gray-100 px-7 py-4 bg-white rounded-b-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[11px] uppercase tracking-[0.08em] text-gray-400 font-semibold">
                Total Amount
              </span>
              <span className="text-xl font-bold text-franko-green">
                {totalAmountNode}
              </span>
            </div>

            <div className="flex flex-wrap gap-2.5 justify-end">
              {typeof onUpdateStatus === 'function' && (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(order)}
                  disabled={!order}
                  className="fk-btn-outline"
                >
                  <PencilLine size={15} aria-hidden="true" />
                  Update Status
                </button>
              )}
              <button
                type="button"
                onClick={exportToExcel}
                disabled={!hasData}
                className="fk-btn-primary"
              >
                <Download size={15} aria-hidden="true" />
                Export Excel
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={!hasData}
                className="fk-btn-danger"
              >
                <Printer size={15} aria-hidden="true" />
                Print Invoice
              </button>
              <button type="button" onClick={onClose} className="fk-btn-outline">
                <X size={15} aria-hidden="true" />
                Close
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Hidden Printable Invoice (unchanged) */}
      {hasData && (
        <div ref={printRef} style={{ display: 'none' }}>
          <PrintableInvoice
            orderId={headerCode}
            salesOrder={items}
            deliveryAddress={address}
          />
        </div>
      )}

      <style>{`
        .modern-order-modal .ant-modal-content {
          border-radius: 16px;
          overflow: hidden;
          box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
          padding: 0;
        }

        .modern-order-modal .ant-modal-header {
          border: none;
          padding: 0;
        }

        .modern-order-modal .ant-modal-body {
          padding: 0;
        }

        .modern-order-modal ::-webkit-scrollbar {
          width: 6px;
        }

        .modern-order-modal ::-webkit-scrollbar-track {
          background: transparent;
        }

        .modern-order-modal ::-webkit-scrollbar-thumb {
          background: #d1d5db;
          border-radius: 3px;
        }

        .modern-order-modal ::-webkit-scrollbar-thumb:hover {
          background: #9ca3af;
        }
      `}</style>
    </Modal>
  );
};

export default OrderDetailsModal;

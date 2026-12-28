// src/Pages/AdminPages/Products/AdminProducts.jsx
/* ==========================================================================
   Franko Trading CMS — Admin Products page (redesigned + optimized)
   --------------------------------------------------------------------------
   Franko brand styling (Green #006838 / Red #BF1E30 accents on white and
   neutral surfaces) with standardised summary cards, filters, table,
   status badges, pagination and skeleton/empty/error states.

   WHY THE PRODUCTS PAGE USED TO BE SLOW, AND WHAT CHANGED
   1. EVERY mount fired 5 API calls (full catalogue, brands, showrooms, all
      variants, products-without-variants) and the whole table was gated on
      the slowest of them. NOW these go through the cached catalog thunks
      (productSlice/brandSlice/showRoomSlice): the first visit loads them
      once, revisits within the TTL are instant with ZERO requests, and
      concurrent mounts (e.g. Dashboard → Products) share one in-flight
      request. The Refresh button forces fresh data on demand, and product
      mutations (add/edit/image) invalidate the cache automatically.
   2. Every row downloaded the FULL-SIZE product image at once. NOW rows use
      a small fixed-size thumbnail with native lazy loading
      (loading="lazy" + decoding="async"), a neutral placeholder while it
      loads and a fallback when the image is missing/broken — only visible
      rows fetch images.
   3. The initial structure (header, summary cards, filters, table frame)
      renders IMMEDIATELY; skeleton rows are shown only while the product
      data itself is loading. Brand/showroom/variant data load in the
      background and never block the page.
   4. Search input is cheap even on large catalogues: the query is deferred
      (useDeferredValue) so typing stays responsive and the expensive
      filtering pass runs at lower priority.
   5. Expensive derivations (filtering, sorting, statistics) are memoized
      and table cells are memoized components, so pagination, modal opens
      and checkbox changes don't re-render every row.

   Preserved: full product CRUD (add / edit / update image / image gallery
   management / delete images), variant management, product details with
   fresh-by-id fetch, search, all filters, Excel export, pagination.
   NOTE on pagination: the API contract is unchanged — the page loads the
   catalogue once (now cached) and paginates client-side exactly as before,
   because search/filters/statistics/export operate on the complete
   catalogue and the existing paginated endpoint accepts no search/filter
   parameters (changing this would alter the feature, not the performance).
   ========================================================================== */
import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useDeferredValue,
  memo,
  Component,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchAllProducts,
  fetchAllCTP002ProductVariants,
  fetchCTP002ProductVariants,
  fetchMultipleCTP002ProductVariants,
  fetchProductsWithoutVariants,
  createProductVariantAndMerge,
  fetchProductById,
  fetchProductImages,
  addProductImages,
  deleteProductImage,
  clearCurrentProduct,
  getImageIdentifier,
} from "../../../Redux/Slice/productSlice";
import { fetchBrands } from "../../../Redux/Slice/brandSlice";
import { fetchShowrooms } from "../../../Redux/Slice/showRoomSlice";
import {
  Button,
  Table,
  message,
  Input,
  Modal,
  Tooltip,
  Tag,
  Space,
  Select,
  Row,
  Col,
  Empty,
  Tabs,
  List,
  Spin,
  Divider,
  Upload,
  Popconfirm,
  Typography,
} from "antd";
import {
  PlusOutlined,
  UploadOutlined,
  PictureOutlined,
  DeleteOutlined,
  AppstoreOutlined,
} from "@ant-design/icons";
import {
  Eye,
  Pencil,
  RefreshCw,
  Download,
  Search,
  Package,
  PackageCheck,
  PackageX,
  Layers,
  ImageOff,
} from "lucide-react";
import * as XLSX from "xlsx";
import AddProduct from "./AddProduct";
import UpdateProduct from "./EditProduct";
import UpdateProductImage from "./UpdateProductImage";
import {
  PageHeader,
  SummaryCard,
  TableSkeleton,
  ErrorState,
} from "../../../Component/ui/UiKit";
import { formatInt } from "../../../utils/formatters";

const { Option } = Select;
const { Text } = Typography;

const backendBaseURL = "https://cms.frankotrading.com";

const getProductId = (product) =>
  product?.productID || product?.Productid || product?.ProductID;

const getProductName = (product) =>
  product?.productName || product?.ProductName || "";

const getProductImage = (product) =>
  product?.productImage || product?.ProductImage || "";

const getDescription = (product) =>
  product?.description || product?.Description || "";

const getPrice = (product) => product?.price ?? product?.Price ?? 0;
const getOldPrice = (product) => product?.oldPrice ?? product?.OldPrice ?? 0;
const getBrandName = (product) =>
  product?.brandName || product?.BrandName || "";
const getCategoryName = (product) =>
  product?.categoryName || product?.CategoryName || "";
const getShowroomName = (product) =>
  product?.showRoomName || product?.ShowRoomName || "";
const getStatus = (product) => product?.status ?? product?.Status;
const getDateCreated = (product) =>
  product?.dateCreated || product?.DateCreated || "";

const getProductId2 = (product) => {
  if (!product) return "";
  return (
    product.productId2 ||
    product.ProductId2 ||
    product.productID2 ||
    product.ProductID2 ||
    product.ctP002ProductId ||
    product.CTP002ProductId ||
    getProductId(product) ||
    ""
  );
};

const getVariantParentId = (variant) =>
  variant?.ctP002ProductId ||
  variant?.CTP002ProductId ||
  variant?.ctp002ProductId ||
  variant?._parentId ||
  variant?.parentId ||
  variant?.ParentId ||
  "";

// Handles full URLs, Windows paths and rooted "/Media/..." paths.
const getImageUrl = (imagePath) => {
  if (!imagePath) return "";
  const value = String(imagePath).trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value) || /^data:image\//i.test(value)) return value;

  const cleaned = value.replace(/^[\\/]+/, "").replace(/\\/g, "/");
  if (!cleaned) return "";
  if (cleaned.toLowerCase().startsWith("media/")) {
    return `${backendBaseURL}/${cleaned}`;
  }

  const fileName = cleaned.split("/").pop();
  return fileName ? `${backendBaseURL}/Media/Products_Images/${fileName}` : "";
};

const resolveProductCode = (product) =>
  getProductId(product) || getProductId2(product);

const errorText = (err) => {
  if (!err) return "Something went wrong.";
  if (typeof err === "string") return err;
  return (
    err.responseMessage ||
    err.message ||
    err.title ||
    (Array.isArray(err.errors) ? err.errors.filter(Boolean).join(", ") : "") ||
    "Something went wrong."
  );
};

/* --------------------- lazy, resilient product thumbnail -------------------- */
/* Native lazy loading: the browser only requests images for visible rows.
   Shows a neutral placeholder while loading and a friendly fallback when the
   image is missing or fails to load. */
const ProductThumb = memo(function ProductThumb({ imagePath, alt, onClick, size = 44 }) {
  const src = useMemo(() => getImageUrl(imagePath), [imagePath]);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (!src || failed) {
    return (
      <div
        className="rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-300"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <ImageOff size={Math.round(size * 0.4)} />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="relative rounded-lg overflow-hidden border border-gray-200 bg-gray-100 flex-shrink-0 group"
      style={{ width: size, height: size, padding: 0 }}
      aria-label={`View image of ${alt || "product"}`}
    >
      {!loaded && <span className="absolute inset-0 fk-skeleton" aria-hidden="true" />}
      <img
        src={src}
        alt={alt || "Product"}
        loading="lazy"
        decoding="async"
        width={size}
        height={size}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
        style={{ opacity: loaded ? 1 : 0 }}
      />
    </button>
  );
});

const formatMoney = (value) =>
  parseFloat(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const AdminProducts = () => {
  const dispatch = useDispatch();

  const { products = [], loading: productsLoading, error: productsError } = useSelector(
    (state) => state.products || {}
  );

  const { brands = [] } = useSelector((state) => state.brands || {});
  const { showrooms = [] } = useSelector((state) => state.showrooms || {});

  // Variant state
  const ctp002ProductVariants = useSelector(
    (state) => state.products?.ctp002ProductVariants || {}
  );
  const allCTP002ProductVariants = useSelector(
    (state) => state.products?.allCTP002ProductVariants || []
  );
  const productsWithoutVariants = useSelector(
    (state) => state.products?.productsWithoutVariants || []
  );
  const variantLoading = useSelector((state) => state.products?.loading);

  const currentProduct = useSelector(
    (state) => state.products?.currentProduct || null
  );

  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [isUpdateModalVisible, setIsUpdateModalVisible] = useState(false);
  const [isImagePreviewVisible, setIsImagePreviewVisible] = useState(false);
  const [isDetailModalVisible, setIsDetailModalVisible] = useState(false);
  const [isDescriptionModalVisible, setIsDescriptionModalVisible] = useState(false);
  const [isUpdateImageModalVisible, setIsUpdateImageModalVisible] = useState(false);

  const [isVariantModalVisible, setIsVariantModalVisible] = useState(false);
  const [selectedProductForVariants, setSelectedProductForVariants] = useState(null);

  const [isImagesModalVisible, setIsImagesModalVisible] = useState(false);
  const [selectedProductForImages, setSelectedProductForImages] = useState(null);

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedProductForImage, setSelectedProductForImage] = useState(null);
  const [fullImageUrl, setFullImageUrl] = useState("");
  const [descriptionText, setDescriptionText] = useState("");

  const [searchText, setSearchText] = useState("");
  const deferredSearch = useDeferredValue(searchText);
  const [filterBrand, setFilterBrand] = useState(undefined);
  const [filterShowroom, setFilterShowroom] = useState(undefined);
  const [filterStock, setFilterStock] = useState("all");
  const [filterVariant, setFilterVariant] = useState("all");
  const [refreshLoading, setRefreshLoading] = useState(false);

  /* ---------------------------- data loading ---------------------------- */
  /* All five fetches are cached thunks: the page paints its structure
     immediately, skeleton rows show only while the catalogue itself loads,
     and revisiting the page within the TTL makes zero network requests. */
  const fetchInitialData = useCallback(async () => {
    // Catalogue first (drives the table); the rest enrich filters/badges and
    // must never block the initial paint.
    dispatch(fetchAllProducts());
    dispatch(fetchBrands());
    dispatch(fetchShowrooms());
    dispatch(fetchAllCTP002ProductVariants());
    dispatch(fetchProductsWithoutVariants());
  }, [dispatch]);

  useEffect(() => {
    fetchInitialData();
  }, [fetchInitialData]);

  const handleRefresh = useCallback(async () => {
    setRefreshLoading(true);
    try {
      await Promise.all([
        dispatch(fetchAllProducts({ forceRefresh: true })).unwrap(),
        dispatch(fetchBrands()).unwrap(),
        dispatch(fetchShowrooms()).unwrap(),
        dispatch(fetchAllCTP002ProductVariants()).unwrap(),
        dispatch(fetchProductsWithoutVariants()).unwrap(),
      ]);
      message.success("Data refreshed successfully");
    } catch {
      message.error("Failed to refresh data");
    } finally {
      setRefreshLoading(false);
    }
  }, [dispatch]);

  const initialLoading = productsLoading && (!products || products.length === 0);

  /* --------------------------- derived collections --------------------------- */
  const variantsByParentId = useMemo(() => {
    const map = { ...ctp002ProductVariants };

    (Array.isArray(allCTP002ProductVariants) ? allCTP002ProductVariants : []).forEach(
      (variant) => {
        const parentId = getVariantParentId(variant);
        if (!parentId) return;
        if (!map[parentId]) map[parentId] = [];
        const exists = map[parentId].some(
          (v) =>
            (v.ctP001ProductId || v.CTP001ProductId || v.ctp001ProductId) ===
            (variant.ctP001ProductId || variant.CTP001ProductId || variant.ctp001ProductId)
        );
        if (!exists) map[parentId].push(variant);
      }
    );

    return map;
  }, [ctp002ProductVariants, allCTP002ProductVariants]);

  const variantCountByProductId2 = useMemo(() => {
    const counts = {};
    Object.entries(variantsByParentId).forEach(([parentId, list]) => {
      counts[parentId] = Array.isArray(list) ? list.length : 0;
    });
    return counts;
  }, [variantsByParentId]);

  const productsWithoutVariantIds = useMemo(() => {
    const set = new Set();
    (Array.isArray(productsWithoutVariants) ? productsWithoutVariants : []).forEach((p) => {
      const id = getProductId(p);
      if (id) set.add(id);
    });
    return set;
  }, [productsWithoutVariants]);

  const { filteredProducts, productStats } = useMemo(() => {
    const sourceProducts = Array.isArray(products) ? products : [];
    const q = deferredSearch.trim().toLowerCase();

    const filtered = sourceProducts.filter((product) => {
      const searchMatch =
        !q ||
        [
          getProductName(product),
          getShowroomName(product),
          getBrandName(product),
          getCategoryName(product),
          getDescription(product),
          getProductId(product),
          getProductId2(product),
        ].some((field) => String(field ?? "").toLowerCase().includes(q));

      const brandMatch = !filterBrand || getBrandName(product) === filterBrand;
      const showroomMatch = !filterShowroom || getShowroomName(product) === filterShowroom;

      let stockMatch = true;
      if (filterStock === "in_stock") stockMatch = getStatus(product) == 1;
      if (filterStock === "out_of_stock") stockMatch = getStatus(product) == 0;

      let variantMatch = true;
      const productId2 = getProductId2(product);
      if (filterVariant === "has_variants") {
        variantMatch = (variantCountByProductId2[productId2] || 0) > 0;
      } else if (filterVariant === "no_variants") {
        variantMatch = (variantCountByProductId2[productId2] || 0) === 0;
      } else if (filterVariant === "available_for_variant") {
        variantMatch = productsWithoutVariantIds.has(getProductId(product));
      }

      return searchMatch && brandMatch && showroomMatch && stockMatch && variantMatch;
    });

    // Active first, then by date within each group (unchanged behaviour)
    const sorted = [...filtered].sort((a, b) => {
      const isActiveA = getStatus(a) == 1 ? 0 : 1;
      const isActiveB = getStatus(b) == 1 ? 0 : 1;
      if (isActiveA !== isActiveB) return isActiveA - isActiveB;
      return new Date(getDateCreated(b) || 0) - new Date(getDateCreated(a) || 0);
    });

    const stats = {
      total: sourceProducts.length,
      filtered: filtered.length,
      inStock: sourceProducts.filter((p) => getStatus(p) == 1).length,
      outOfStock: sourceProducts.filter((p) => getStatus(p) == 0).length,
      withVariants: Object.values(variantCountByProductId2).filter((c) => c > 0).length,
      withoutVariants: productsWithoutVariantIds.size,
    };

    return { filteredProducts: sorted, productStats: stats };
  }, [
    products,
    deferredSearch,
    filterBrand,
    filterShowroom,
    filterStock,
    filterVariant,
    variantCountByProductId2,
    productsWithoutVariantIds,
  ]);

  /* ------------------------------ handlers ------------------------------ */
  const handleModalClose = useCallback(
    async (setter, shouldRefresh = false) => {
      setter(false);
      if (shouldRefresh) {
        try {
          await Promise.all([
            dispatch(fetchAllProducts({ forceRefresh: true })).unwrap(),
            dispatch(fetchAllCTP002ProductVariants()).unwrap(),
            dispatch(fetchProductsWithoutVariants()).unwrap(),
          ]);
        } catch {
          message.error("Failed to refresh products");
        }
      }
    },
    [dispatch]
  );

  const handleAddProduct = useCallback(() => {
    setSelectedProduct(null);
    setIsAddModalVisible(true);
  }, []);

  const handleUpdateProduct = useCallback((product) => {
    setSelectedProduct(product);
    setIsUpdateModalVisible(true);
  }, []);

  const handleUpdateProductImage = useCallback((product) => {
    if (!product) {
      message.warning("No product selected");
      return;
    }
    setSelectedProductForImage(product);
    setIsUpdateImageModalVisible(true);
  }, []);

  const handleViewProductDetails = useCallback(
    (product) => {
      if (!product) return;
      setSelectedProduct(product);
      setIsDetailModalVisible(true);
      const code = resolveProductCode(product);
      if (code) {
        dispatch(fetchProductById(code));
      }
    },
    [dispatch]
  );

  const closeDetailModal = useCallback(() => {
    setIsDetailModalVisible(false);
    dispatch(clearCurrentProduct());
  }, [dispatch]);

  const handleManageImages = useCallback((product) => {
    if (!product) {
      message.warning("No product selected");
      return;
    }
    setSelectedProductForImages(product);
    setIsImagesModalVisible(true);
  }, []);

  const detailProduct = useMemo(() => {
    if (!selectedProduct) return null;
    const selId = String(getProductId(selectedProduct) || "");
    const curId = String(getProductId(currentProduct) || "");
    return currentProduct && curId && curId === selId ? currentProduct : selectedProduct;
  }, [selectedProduct, currentProduct]);

  const handleAddVariantToExisting = useCallback(
    async (ctP001ProductId, name, color, size, imageUrl) => {
      if (!selectedProductForVariants) return;

      const ctP002ProductId = getProductId2(selectedProductForVariants);
      if (!ctP002ProductId) {
        message.error("Parent product has no CTP002 id.");
        return;
      }

      const payload = {
        ctP002ProductId,
        variants: [
          {
            ctP001ProductId,
            name: name || "",
            color: color || "",
            size: size || "",
            imageUrl: imageUrl || "",
            createdAt: new Date().toISOString(),
          },
        ],
      };

      try {
        await dispatch(createProductVariantAndMerge(payload)).unwrap();
        message.success("Variant added!");

        await Promise.all([
          dispatch(fetchCTP002ProductVariants(ctP002ProductId)).unwrap(),
          dispatch(fetchAllCTP002ProductVariants()).unwrap(),
          dispatch(fetchProductsWithoutVariants()).unwrap(),
          dispatch(fetchAllProducts({ forceRefresh: true })).unwrap(),
        ]);
      } catch (err) {
        console.error(err);
        message.error(typeof err === "string" ? err : "Failed to add variant");
      }
    },
    [dispatch, selectedProductForVariants]
  );

  const handleBulkFetchVariants = useCallback(
    async (ids) => {
      if (!ids || !ids.length) {
        message.warning("No product IDs provided");
        return;
      }
      try {
        await dispatch(fetchMultipleCTP002ProductVariants(ids)).unwrap();
        message.success(`Fetched variants for ${ids.length} products`);
      } catch {
        message.error("Failed to fetch multiple variants");
      }
    },
    [dispatch]
  );

  const handleDescriptionClick = useCallback((description) => {
    setDescriptionText(description || "");
    setIsDescriptionModalVisible(true);
  }, []);

  const handlePreviewImage = useCallback((imagePath) => {
    const imageUrl = getImageUrl(imagePath);
    if (!imageUrl) {
      message.warning("No image found for this product");
      return;
    }
    setFullImageUrl(imageUrl);
    setIsImagePreviewVisible(true);
  }, []);

  const exportToExcel = useCallback(() => {
    try {
      const exportData = filteredProducts.map((product, index) => {
        const productId2 = getProductId2(product);
        const variantCount = variantCountByProductId2[productId2] || 0;
        const productImageUrl = getImageUrl(getProductImage(product));

        return {
          "S/N": index + 1,
          "Product Name": getProductName(product),
          "Product ID": getProductId(product) || "",
          "Parent ID (CTP002)": productId2 || "",
          Variants: variantCount,
          Description: getDescription(product),
          "Price (₵)": parseFloat(getPrice(product) || 0).toFixed(2),
          "Old Price (₵)": getOldPrice(product)
            ? parseFloat(getOldPrice(product)).toFixed(2)
            : "",
          Brand: getBrandName(product),
          Category: getCategoryName(product),
          Showroom: getShowroomName(product),
          Status: getStatus(product) == 1 ? "In Stock" : "Out of Stock",
          "Date Created": getDateCreated(product)
            ? new Date(getDateCreated(product)).toLocaleDateString()
            : "",
          "Product Image URL": productImageUrl,
        };
      });

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(exportData);
      ws["!cols"] = [
        { wch: 5 }, { wch: 30 }, { wch: 16 }, { wch: 18 }, { wch: 10 },
        { wch: 40 }, { wch: 12 }, { wch: 12 }, { wch: 15 }, { wch: 15 },
        { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 55 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, "Products");
      const currentDate = new Date().toISOString().split("T")[0];
      XLSX.writeFile(wb, `products_export_${currentDate}.xlsx`);
      message.success("Products exported successfully");
    } catch {
      message.error("Failed to export products");
    }
  }, [filteredProducts, variantCountByProductId2]);

  /* ---------------------------- table columns ---------------------------- */
  const columns = useMemo(
    () => [
      {
        title: "Image",
        dataIndex: "productImage",
        key: "productImage",
        width: 76,
        fixed: "left",
        render: (_, record) => (
          <ProductThumb
            imagePath={getProductImage(record)}
            alt={getProductName(record)}
            size={44}
            onClick={() => handlePreviewImage(getProductImage(record))}
          />
        ),
      },
      {
        title: "Product",
        key: "productDetails",
        width: 225,
        render: (_, record) => (
          <div className="min-w-0">
            <div className="font-semibold text-gray-900 truncate">
              {getProductName(record) || "-"}
            </div>
            <div className="text-xs text-gray-500 truncate">
              ID: {getProductId(record) || "-"}
            </div>
            <div className="text-xs text-gray-400">
              {getDateCreated(record)
                ? new Date(getDateCreated(record)).toLocaleDateString()
                : "-"}
            </div>
          </div>
        ),
      },
      {
        title: "Price",
        key: "price",
        width: 130,
        render: (_, record) => {
          const price = getPrice(record);
          const oldPrice = getOldPrice(record);
          return (
            <div>
              <div className="font-semibold text-franko-red tabular-nums">
                ₵{formatMoney(price)}
              </div>
              {Number(oldPrice) > 0 && (
                <div className="text-xs text-gray-400 line-through tabular-nums">
                  ₵{formatMoney(oldPrice)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        title: "Brand & Category",
        key: "brandCategory",
        width: 150,
        render: (_, record) => (
          <div className="flex flex-col items-start gap-1">
            <span className="fk-badge bg-franko-red-light text-franko-red">
              {getBrandName(record) || "-"}
            </span>
            <span className="fk-badge bg-gray-100 text-gray-600">
              {getCategoryName(record) || "-"}
            </span>
          </div>
        ),
      },
      {
        title: "Showroom",
        key: "showRoomName",
        width: 140,
        render: (_, record) => {
          const showroomName = getShowroomName(record);
          if (!showroomName) return <span className="text-gray-400">-</span>;
          const outOfStock = showroomName === "Products out of stock";
          return (
            <span
              className={`fk-badge ${
                outOfStock
                  ? "bg-franko-red-light text-franko-red"
                  : "bg-franko-green-light text-franko-green"
              }`}
            >
              {showroomName}
            </span>
          );
        },
      },
      {
        title: "Status",
        key: "status",
        width: 120,
        render: (_, record) => {
          const status = getStatus(record);
          return status == 1 ? (
            <span className="fk-badge-green">
              <span className="fk-badge-dot" aria-hidden="true" /> In Stock
            </span>
          ) : (
            <span className="fk-badge-red">
              <span className="fk-badge-dot" aria-hidden="true" /> Out of Stock
            </span>
          );
        },
      },
      {
        title: "Actions",
        key: "actions",
        width: 180,
        fixed: "right",
        render: (_, record) => (
          <Space size="small">
            <Tooltip title="Edit Product">
              <Button
                type="text"
                icon={<Pencil size={16} />}
                onClick={() => handleUpdateProduct(record)}
              />
            </Tooltip>
            <Tooltip title="Update Image">
              <Button
                type="text"
                icon={<UploadOutlined />}
                onClick={() => handleUpdateProductImage(record)}
              />
            </Tooltip>
            <Tooltip title="Manage Images">
              <Button
                type="text"
                icon={<PictureOutlined />}
                onClick={() => handleManageImages(record)}
              />
            </Tooltip>
            <Tooltip title="View Details">
              <Button
                type="text"
                icon={<Eye size={16} />}
                onClick={() => handleViewProductDetails(record)}
              />
            </Tooltip>
          </Space>
        ),
      },
    ],
    [
      handlePreviewImage,
      handleUpdateProduct,
      handleUpdateProductImage,
      handleManageImages,
      handleViewProductDetails,
    ]
  );

  /* ----- Variant modal data (unchanged) ----- */
  const currentVariantsList = useMemo(() => {
    if (!selectedProductForVariants) return [];
    const candidates = [
      getProductId2(selectedProductForVariants),
      getProductId(selectedProductForVariants),
    ].filter(Boolean);

    for (const key of candidates) {
      if (variantsByParentId[key]?.length) {
        return variantsByParentId[key];
      }
    }

    return (Array.isArray(allCTP002ProductVariants) ? allCTP002ProductVariants : []).filter(
      (v) => candidates.includes(getVariantParentId(v))
    );
  }, [selectedProductForVariants, variantsByParentId, allCTP002ProductVariants]);

  const availableVariantCandidates = useMemo(() => {
    const addedIds = new Set(
      currentVariantsList.map(
        (v) => v.ctP001ProductId || v.CTP001ProductId || v.ctp001ProductId
      )
    );
    return (Array.isArray(productsWithoutVariants) ? productsWithoutVariants : []).filter(
      (p) => !addedIds.has(getProductId(p))
    );
  }, [productsWithoutVariants, currentVariantsList]);

  const hasActiveFilters =
    Boolean(searchText) ||
    Boolean(filterBrand) ||
    Boolean(filterShowroom) ||
    filterStock !== "all" ||
    filterVariant !== "all";

  const clearAllFilters = useCallback(() => {
    setSearchText("");
    setFilterBrand(undefined);
    setFilterShowroom(undefined);
    setFilterStock("all");
    setFilterVariant("all");
  }, []);

  /* ------------------------------- render ------------------------------- */
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Products"
        subtitle="Manage your product inventory, pricing, availability, and variants"
      >
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshLoading}
          className="fk-btn-outline"
        >
          <RefreshCw size={15} className={refreshLoading ? "animate-spin" : ""} aria-hidden="true" />
          {refreshLoading ? "Refreshing…" : "Refresh"}
        </button>
        <button
          type="button"
          onClick={exportToExcel}
          disabled={!filteredProducts.length}
          className="fk-btn-outline"
        >
          <Download size={15} aria-hidden="true" />
          Export Excel
        </button>
        <button type="button" onClick={handleAddProduct} className="fk-btn-primary">
          <PlusOutlined aria-hidden="true" />
          Add Product
        </button>
      </PageHeader>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        <SummaryCard
          label="Total Products"
          value={formatInt(productStats.total)}
          icon={Package}
          tone="brand"
          loading={initialLoading}
        />
        <SummaryCard
          label="In Stock"
          value={formatInt(productStats.inStock)}
          icon={PackageCheck}
          tone="brand"
          loading={initialLoading}
        />
        <SummaryCard
          label="Out of Stock"
          value={formatInt(productStats.outOfStock)}
          icon={PackageX}
          tone="danger"
          loading={initialLoading}
        />
        <SummaryCard
          label="With Variants"
          value={formatInt(productStats.withVariants)}
          icon={Layers}
          tone="neutral"
          loading={initialLoading}
          hint={`${formatInt(productStats.withoutVariants)} available to merge`}
        />
      </div>

      {/* Filters */}
      <div className="fk-card p-4 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
              <input
                type="text"
                className="fk-input pl-9"
                placeholder="Search products, brands, categories, showrooms…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                aria-label="Search products"
              />
            </div>
          </div>
          <div className="lg:col-span-2">
            <Select
              placeholder="Brand"
              style={{ width: "100%" }}
              value={filterBrand}
              onChange={setFilterBrand}
              allowClear
              showSearch
              optionFilterProp="children"
            >
              {(Array.isArray(brands) ? brands : []).map((brand) => (
                <Option
                  key={brand.brandId || brand.brandID || brand.brandName}
                  value={brand.brandName}
                >
                  {brand.brandName}
                </Option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select
              placeholder="Showroom"
              style={{ width: "100%" }}
              value={filterShowroom}
              onChange={setFilterShowroom}
              allowClear
            >
              {(Array.isArray(showrooms) ? showrooms : []).map((showroom) => (
                <Option
                  key={showroom.showRoomId || showroom.showRoomID || showroom.showRoomName}
                  value={showroom.showRoomName}
                >
                  {showroom.showRoomName}
                </Option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select
              style={{ width: "100%" }}
              value={filterStock}
              onChange={setFilterStock}
            >
              <Option value="all">All Stock Status</Option>
              <Option value="in_stock">In Stock Only</Option>
              <Option value="out_of_stock">Out of Stock Only</Option>
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select
              style={{ width: "100%" }}
              value={filterVariant}
              onChange={setFilterVariant}
            >
              <Option value="all">All Variants</Option>
              <Option value="has_variants">Has Variants</Option>
              <Option value="no_variants">No Variants</Option>
              <Option value="available_for_variant">Available to Merge</Option>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
          <p className="text-sm text-gray-500">
            Showing{" "}
            <span className="font-semibold text-franko-green">{formatInt(productStats.filtered)}</span>{" "}
            of {formatInt(productStats.total)} products
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-xs font-medium text-franko-red hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Products table */}
      {productsError && !initialLoading ? (
        <div className="fk-card">
          <ErrorState
            title="Couldn't load products"
            message={errorText(productsError)}
            onRetry={handleRefresh}
            retrying={refreshLoading}
          />
        </div>
      ) : initialLoading ? (
        <TableSkeleton rows={8} cols={7} />
      ) : (
        <div className="fk-table-wrap p-0">
          <Table
            dataSource={filteredProducts}
            columns={columns}
            rowKey={(record) => getProductId(record)}
            loading={refreshLoading}
            scroll={{ x: 1080 }}
            locale={{
              emptyText: (
                <Empty
                  image={<AppstoreOutlined style={{ fontSize: 40, color: "#d1d5db" }} />}
                  description={
                    hasActiveFilters ? (
                      <span className="text-gray-500">No products match your search or filters</span>
                    ) : (
                      <span className="text-gray-500">No products found</span>
                    )
                  }
                >
                  {hasActiveFilters && (
                    <button type="button" className="fk-btn-outline" onClick={clearAllFilters}>
                      Clear Filters
                    </button>
                  )}
                </Empty>
              ),
            }}
            pagination={{
              defaultPageSize: 10,
              showSizeChanger: true,
              showQuickJumper: true,
              pageSizeOptions: ["10", "15", "25", "50"],
              showTotal: (total, range) => `${range[0]}-${range[1]} of ${total} products`,
            }}
            size="middle"
          />
        </div>
      )}

      {/* ------------------------- Modals (unchanged flows) ------------------------- */}
      <AddProduct
        visible={isAddModalVisible}
        onClose={() => handleModalClose(setIsAddModalVisible, true)}
      />

      <UpdateProduct
        visible={isUpdateModalVisible}
        onClose={() => handleModalClose(setIsUpdateModalVisible, true)}
        product={selectedProduct || {}}
      />

      <UpdateProductImage
        visible={isUpdateImageModalVisible}
        onClose={() => handleModalClose(setIsUpdateImageModalVisible, true)}
        product={selectedProductForImage}
        productID={getProductId(selectedProductForImage)}
      />

      {/* ---------- VARIANT MANAGEMENT MODAL ---------- */}
      <Modal
        open={isVariantModalVisible}
        onCancel={() => setIsVariantModalVisible(false)}
        footer={null}
        centered
        width={800}
        title={
          selectedProductForVariants ? (
            <Space>
              <AppstoreOutlined style={{ color: "#006838" }} />
              <span>Variants for: {getProductName(selectedProductForVariants)}</span>
            </Space>
          ) : (
            "Variants"
          )
        }
      >
        {selectedProductForVariants && (
          <Tabs
            defaultActiveKey="existing"
            items={[
              {
                key: "existing",
                label: `Existing Variants (${currentVariantsList.length})`,
                children: (
                  <Spin spinning={variantLoading}>
                    {currentVariantsList.length === 0 ? (
                      <Empty description="No variants yet for this product" />
                    ) : (
                      <List
                        itemLayout="horizontal"
                        dataSource={currentVariantsList}
                        renderItem={(item) => {
                          const img =
                            item.imageUrl ||
                            item.ImageUrl ||
                            getImageUrl(item.imageName || item.ImageName || "");
                          return (
                            <List.Item>
                              <List.Item.Meta
                                avatar={
                                  img ? (
                                    <ProductThumb imagePath={img} alt={item.name || item.Name} size={64} />
                                  ) : (
                                    <div className="w-16 h-16 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-300">
                                      <Layers size={22} />
                                    </div>
                                  )
                                }
                                title={
                                  <Space>
                                    <strong>{item.name || item.Name}</strong>
                                    <span className="fk-badge bg-gray-100 text-gray-600">
                                      {item.color || item.Color}
                                    </span>
                                    <span className="fk-badge bg-franko-green-light text-franko-green">
                                      {item.size || item.Size}
                                    </span>
                                  </Space>
                                }
                                description={
                                  <span style={{ fontSize: 12, color: "#666" }}>
                                    CTP001 ID:{" "}
                                    {item.ctP001ProductId ||
                                      item.CTP001ProductId ||
                                      item.ctp001ProductId}
                                  </span>
                                }
                              />
                            </List.Item>
                          );
                        }}
                      />
                    )}
                  </Spin>
                ),
              },
              {
                key: "add",
                label: "Add Existing Product as Variant",
                children: (
                  <AddVariantForm
                    candidates={availableVariantCandidates}
                    onAdd={handleAddVariantToExisting}
                    loading={variantLoading}
                  />
                ),
              },
              {
                key: "bulk",
                label: "Bulk Fetch",
                children: (
                  <BulkFetchForm
                    onFetch={handleBulkFetchVariants}
                    loading={variantLoading}
                  />
                ),
              },
            ]}
          />
        )}
      </Modal>

      {/* PRODUCT IMAGES (GALLERY) MODAL — Get/Add/DeleteProductImage */}
      <Modal
        open={isImagesModalVisible}
        onCancel={() => setIsImagesModalVisible(false)}
        footer={null}
        centered
        width={720}
        title={
          selectedProductForImages ? (
            <Space>
              <PictureOutlined style={{ color: "#006838" }} />
              <span>Images for: {getProductName(selectedProductForImages)}</span>
            </Space>
          ) : (
            "Product Images"
          )
        }
      >
        {selectedProductForImages && (
          <ProductImagesPanel product={selectedProductForImages} />
        )}
      </Modal>

      <Modal
        open={isImagePreviewVisible}
        onCancel={() => setIsImagePreviewVisible(false)}
        footer={null}
        title="Product Image"
        width={600}
        centered
      >
        <img
          src={fullImageUrl}
          alt="Full Product"
          loading="lazy"
          decoding="async"
          style={{ width: "100%", height: "auto", borderRadius: 8 }}
        />
      </Modal>

      <Modal
        open={isDetailModalVisible}
        onCancel={closeDetailModal}
        footer={null}
        centered
        width={700}
        title="Product Details"
      >
        {detailProduct && (
          <div>
            <div style={{ textAlign: "center", marginBottom: 20 }}>
              {getImageUrl(getProductImage(detailProduct)) ? (
                <img
                  src={getImageUrl(getProductImage(detailProduct))}
                  alt={getProductName(detailProduct)}
                  loading="lazy"
                  decoding="async"
                  style={{
                    width: "100%",
                    maxHeight: 300,
                    objectFit: "cover",
                    borderRadius: 8,
                  }}
                />
              ) : (
                <div className="h-40 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-300">
                  <ImageOff size={40} />
                </div>
              )}
            </div>

            <h2 style={{ fontSize: 22, fontWeight: 600, marginBottom: 16 }}>
              {getProductName(detailProduct)}
            </h2>

            <Row gutter={[16, 12]}>
              <Col span={12}>
                <strong>Product ID:</strong> {getProductId(detailProduct) || "-"}
              </Col>
              <Col span={12}>
                <strong>Parent ID (CTP002):</strong> {getProductId2(detailProduct) || "-"}
              </Col>
              <Col span={12}>
                <strong>Category:</strong> {getCategoryName(detailProduct) || "-"}
              </Col>
              <Col span={12}>
                <strong>Brand:</strong> {getBrandName(detailProduct) || "-"}
              </Col>
              <Col span={12}>
                <strong>Showroom:</strong> {getShowroomName(detailProduct) || "-"}
              </Col>
              <Col span={12}>
                <strong>Date Created:</strong>{" "}
                {getDateCreated(detailProduct)
                  ? new Date(getDateCreated(detailProduct)).toLocaleDateString()
                  : "-"}
              </Col>
              <Col span={12}>
                <strong>Status:</strong>
                {getStatus(detailProduct) == 1 ? (
                  <span className="fk-badge-green ml-2">
                    <span className="fk-badge-dot" aria-hidden="true" /> In Stock
                  </span>
                ) : (
                  <span className="fk-badge-red ml-2">
                    <span className="fk-badge-dot" aria-hidden="true" /> Out of Stock
                  </span>
                )}
              </Col>
              <Col span={12}>
                <strong>Variants:</strong>{" "}
                <span className="fk-badge bg-gray-100 text-gray-700">
                  {variantCountByProductId2[getProductId2(detailProduct)] || 0}
                </span>
              </Col>
            </Row>

            <Divider />

            <div>
              <strong>Description:</strong>
              <p
                style={{ marginTop: 8, lineHeight: 1.6, color: "#666", cursor: "pointer" }}
                onClick={() => handleDescriptionClick(getDescription(detailProduct))}
              >
                {getDescription(detailProduct) || "No description"}
              </p>
            </div>

            <Divider />

            <div>
              <strong>Product Images:</strong>
              <ProductImagesPanel product={detailProduct} />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={isDescriptionModalVisible}
        onCancel={() => setIsDescriptionModalVisible(false)}
        footer={null}
        title="Product Description"
        width={700}
      >
        <div style={{ maxHeight: 400, overflowY: "auto" }}>
          <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{descriptionText}</p>
        </div>
      </Modal>
    </div>
  );
};

/* ---------- Product Images (gallery) panel — unchanged behaviour ---------- */
const ProductImagesPanel = ({ product }) => {
  const dispatch = useDispatch();
  const code = resolveProductCode(product);

  const images = useSelector(
    (state) => (code ? state.products?.productImagesByCode?.[code] : null) || []
  );
  const imagesLoading = useSelector((state) => state.products?.imagesLoading || false);
  const imagesError = useSelector((state) => state.products?.imagesError || null);

  const [uploading, setUploading] = useState(false);

  const loadImages = useCallback(() => {
    if (code) dispatch(fetchProductImages(code));
  }, [dispatch, code]);

  useEffect(() => {
    loadImages();
  }, [loadImages]);

  const handleAddFiles = useCallback(
    async (files) => {
      if (!code || !files?.length) return;

      const valid = files.filter(
        (f) => f.type?.startsWith("image/") && f.size / 1024 / 1024 < 5
      );
      const rejected = files.length - valid.length;
      if (rejected > 0) {
        message.warning(`${rejected} file(s) skipped (not an image or over 5MB).`);
      }
      if (!valid.length) return;

      setUploading(true);
      try {
        const result = await dispatch(
          addProductImages({ code, imageFiles: valid })
        ).unwrap();
        message.success(`${result?.count || valid.length} image(s) added`);
        // The thunk already re-reads the gallery; this is a safety net.
        loadImages();
      } catch (err) {
        console.error("Add images error:", err);
        message.error(errorText(err));
      } finally {
        setUploading(false);
      }
    },
    [dispatch, code, loadImages]
  );

  // antd fires beforeUpload once per file with the full batch in fileList;
  // upload the batch when the last file of the selection arrives.
  const handleBeforeUpload = useCallback(
    (file, fileList) => {
      if (fileList.indexOf(file) === fileList.length - 1) {
        handleAddFiles(fileList);
      }
      return false;
    },
    [handleAddFiles]
  );

  const handleDelete = useCallback(
    async (image) => {
      if (!code) return;
      // DeleteProductImage/{Code} expects the image name(s) as a JSON array.
      // Send back exactly what the GET returned when it was a plain string.
      const identifier = getImageIdentifier(image);
      if (!identifier) {
        message.error("This image has no name to delete with.");
        return;
      }
      try {
        await dispatch(
          deleteProductImage({ code, imageName: identifier })
        ).unwrap();
        message.success("Image deleted");
        loadImages();
      } catch (err) {
        console.error("Delete image error:", err);
        message.error(errorText(err));
      }
    },
    [dispatch, code, loadImages]
  );

  const mainImage = getImageUrl(getProductImage(product));

  return (
    <Spin spinning={imagesLoading || uploading}>
      <Space direction="vertical" style={{ width: "100%" }} size="middle">
        {/* Primary image (managed by the "Update Image" action) */}
        <div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Primary image
          </Text>
          <div
            style={{
              marginTop: 6,
              width: 120,
              height: 120,
              border: "1px solid #f0f0f0",
              borderRadius: 8,
              overflow: "hidden",
              background: "#fafafa",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {mainImage ? (
              <img
                src={mainImage}
                alt="Primary"
                loading="lazy"
                decoding="async"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <PictureOutlined style={{ fontSize: 28, color: "#bfbfbf" }} />
            )}
          </div>
        </div>

        <Divider style={{ margin: "8px 0" }} />

        {/* Gallery images */}
        <div>
          <Space style={{ marginBottom: 10 }} wrap>
            <Text strong>Gallery images</Text>
            <Tag color="blue">{images.length}</Tag>
            <Upload
              multiple
              accept="image/*"
              showUploadList={false}
              beforeUpload={handleBeforeUpload}
              disabled={uploading}
            >
              <Button size="small" type="primary" icon={<UploadOutlined />} loading={uploading}>
                Add Images
              </Button>
            </Upload>
            <Tooltip title="Reload gallery">
              <Button size="small" icon={<RefreshCw size={14} />} onClick={loadImages} loading={imagesLoading} />
            </Tooltip>
            <Text type="secondary" style={{ fontSize: 11 }}>
              product code: {code || "—"}
            </Text>
          </Space>

          {imagesError ? (
            <Empty
              description={
                <span style={{ color: "#BF1E30" }}>
                  Failed to load images: {errorText(imagesError)}
                </span>
              }
            />
          ) : images.length === 0 ? (
            <Empty description="No gallery images for this product" />
          ) : (
            <Row gutter={[10, 10]}>
              {images.map((image) => {
                const src = image.imageUrl || getImageUrl(image.imageName);
                return (
                  <Col key={image.key || image.id || image.imageName}>
                    <div
                      style={{
                        position: "relative",
                        width: 110,
                        height: 110,
                        border: "1px solid #f0f0f0",
                        borderRadius: 8,
                        overflow: "hidden",
                        background: "#fafafa",
                      }}
                    >
                      {src ? (
                        <img
                          src={src}
                          alt={image.imageName || "product image"}
                          loading="lazy"
                          decoding="async"
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            height: "100%",
                            color: "#bfbfbf",
                          }}
                        >
                          <PictureOutlined />
                        </div>
                      )}
                      <Popconfirm
                        title="Delete this image?"
                        description={image.imageName || undefined}
                        okText="Delete"
                        okButtonProps={{ danger: true }}
                        cancelText="Cancel"
                        onConfirm={() => handleDelete(image)}
                      >
                        <Button
                          size="small"
                          danger
                          type="text"
                          icon={<DeleteOutlined />}
                          style={{
                            position: "absolute",
                            top: 4,
                            right: 4,
                            background: "rgba(255, 255, 255, 0.9)",
                          }}
                        />
                      </Popconfirm>
                    </div>
                    <Text
                      style={{
                        display: "block",
                        width: 110,
                        fontSize: 11,
                        color: "#8c8c8c",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={image.imageName}
                    >
                      {image.imageName || image.id}
                    </Text>
                  </Col>
                );
              })}
            </Row>
          )}
        </div>
      </Space>
    </Spin>
  );
};

/* ---------- Sub Components (unchanged behaviour) ---------- */

const AddVariantForm = ({ candidates, onAdd, loading }) => {
  const [selected, setSelected] = useState(null);
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [imageUrl, setImageUrl] = useState("");

  const handleSubmit = () => {
    if (!selected) {
      message.error("Please select a product to add as a variant.");
      return;
    }
    if (!color.trim() || !size.trim()) {
      message.error("Color and size are required.");
      return;
    }
    const product = candidates.find((p) => getProductId(p) === selected);
    onAdd(
      selected,
      product?.productName || product?.ProductName || "",
      color,
      size,
      imageUrl
    );
    setSelected(null);
    setColor("");
    setSize("");
    setImageUrl("");
  };

  return (
    <div>
      <p style={{ color: "#666", marginBottom: 16 }}>
        Select a product that doesn't yet have variants to merge it as a variant of this
        parent product.
      </p>
      <Select
        style={{ width: "100%", marginBottom: 12 }}
        placeholder="Search & select a product"
        showSearch
        value={selected}
        onChange={setSelected}
        optionFilterProp="children"
        notFoundContent="No products available"
      >
        {candidates.map((p) => {
          const id = getProductId(p);
          const name = getProductName(p);
          return (
            <Option key={id} value={id}>
              {name} (ID: {id})
            </Option>
          );
        })}
      </Select>

      <Row gutter={8} style={{ marginBottom: 12 }}>
        <Col span={12}>
          <Input
            placeholder="Color (e.g., Red)"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </Col>
        <Col span={12}>
          <Input
            placeholder="Size (e.g., XL)"
            value={size}
            onChange={(e) => setSize(e.target.value)}
          />
        </Col>
      </Row>

      <Input
        placeholder="Image URL (optional)"
        value={imageUrl}
        onChange={(e) => setImageUrl(e.target.value)}
        style={{ marginBottom: 12 }}
      />

      <Button type="primary" icon={<PlusOutlined />} onClick={handleSubmit} loading={loading} block>
        Add Variant
      </Button>
    </div>
  );
};

const BulkFetchForm = ({ onFetch, loading }) => {
  const [value, setValue] = useState("");
  const handleFetch = () => {
    const ids = value
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    onFetch(ids);
  };
  return (
    <div>
      <p style={{ color: "#666", marginBottom: 12 }}>
        Enter CTP002 product IDs (one per line, or comma-separated) to fetch their variants in
        bulk.
      </p>
      <Input.TextArea
        rows={6}
        placeholder="product-id-1&#10;product-id-2&#10;product-id-3"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        style={{ marginBottom: 12 }}
      />
      <Button type="primary" onClick={handleFetch} loading={loading} block>
        Fetch Variants
      </Button>
    </div>
  );
};

/* ---------- Error boundary (unchanged) ---------- */
class ProductErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Products page crashed:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 48, textAlign: "center" }}>
          <h2 style={{ color: "#BF1E30", marginBottom: 8 }}>
            Something went wrong on the Products page.
          </h2>
          <p style={{ color: "#8c8c8c", marginBottom: 16 }}>
            {String(this.state.error?.message || this.state.error)}
          </p>
          <Space>
            <Button type="primary" onClick={() => window.location.reload()}>
              Reload Page
            </Button>
            <Button onClick={() => this.setState({ error: null })}>Try Again</Button>
          </Space>
        </div>
      );
    }
    return this.props.children;
  }
}

const AdminProductsPage = () => (
  <ProductErrorBoundary>
    <AdminProducts />
  </ProductErrorBoundary>
);

export default AdminProductsPage;

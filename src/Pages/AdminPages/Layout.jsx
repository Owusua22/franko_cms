// src/Pages/AdminPages/Layout.jsx
/* ==========================================================================
   Franko Trading CMS — Admin shell (sidebar + header)
   --------------------------------------------------------------------------
   Redesigned for a professional e-commerce administration look:
   • Official Franko brand colours — Green #006838, Red #BF1E30 — used as
     accents on a white/neutral sidebar and header (no unrelated colours).
   • Consistent Lucide icons, clear active/inactive states, improved
     typography and spacing.
   • Responsive: fixed sidebar on desktop with a polished collapsed mode
     (icon rail + tooltips), slide-in drawer with overlay on mobile.
   • All existing navigation routes are preserved. "Branch Products" was
     intentionally removed from navigation (frontend-only removal).
   • Auth/RBAC behaviour unchanged — this component does not alter
     AuthGuard or login redirects.
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  ShoppingCart,
  Tags,
  Package,
  Award,
  Store,
  Image as ImageIcon,
  Users,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { useLocation, Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { logoutUser } from "../../Redux/Slice/userSlice";
import frankoLogo from "../../assets/frankoIcon.png";

const SIDEBAR_EXPANDED = 256; // px
const SIDEBAR_COLLAPSED = 76; // px

const readStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}") || {};
  } catch {
    return {};
  }
};

/* ------------------------------ menu item ------------------------------ */
const NavItem = ({ item, showLabel, onNavigate, isActivePath }) => {
  const Icon = item.icon;
  const active = isActivePath(item.key);
  return (
    <Link
      to={item.link}
      onClick={onNavigate}
      title={!showLabel ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={`group relative flex items-center gap-3 mx-3 my-0.5 rounded-lg px-3 py-2.5 text-sm transition-colors ${
        active
          ? "bg-franko-green-light text-franko-green font-semibold"
          : "text-gray-600 hover:bg-gray-100 hover:text-gray-900 font-medium"
      } ${!showLabel ? "justify-center px-0" : ""}`}
    >
      {active && (
        <span
          className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r bg-franko-green"
          aria-hidden="true"
        />
      )}
      <Icon
        size={19}
        strokeWidth={active ? 2.2 : 1.9}
        className={active ? "text-franko-green" : "text-gray-400 group-hover:text-gray-600"}
        aria-hidden="true"
      />
      {showLabel && <span className="truncate">{item.label}</span>}
    </Link>
  );
};

/* --------------------------- sidebar contents --------------------------- */
const SidebarContent = ({
  showLabel,
  onNavigate,
  onCloseDrawer = null,
  onShowLogoutModal,
  menuItems,
  isActivePath,
}) => (
  <div className="flex flex-col h-full bg-white">
    {/* Brand */}
    <div
      className={`h-16 flex items-center border-b border-gray-200 flex-shrink-0 ${
        showLabel ? "px-4 gap-3" : "px-0 justify-center"
      }`}
    >
      <img
        src={frankoLogo}
        alt="Franko Trading logo"
        className="h-9 w-auto object-contain flex-shrink-0"
      />
      {showLabel && (
        <div className="min-w-0">
          <p className="text-sm font-bold text-gray-900 leading-tight truncate">
            Franko Trading
          </p>
          <p className="text-[11px] text-gray-400 leading-tight uppercase tracking-wider">
            Admin CMS
          </p>
        </div>
      )}
      {onCloseDrawer && (
        <button
          type="button"
          onClick={onCloseDrawer}
          className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
          aria-label="Close menu"
        >
          <X size={20} />
        </button>
      )}
    </div>

    {/* Navigation */}
    <nav className="flex-1 overflow-y-auto py-4" aria-label="Main navigation">
      {showLabel && (
        <p className="px-6 pb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
          Menu
        </p>
      )}
      {menuItems.map((item) => (
        <NavItem
          key={item.key}
          item={item}
          showLabel={showLabel}
          onNavigate={onNavigate}
          isActivePath={isActivePath}
        />
      ))}
    </nav>

    {/* Logout pinned at the bottom */}
    <div className="border-t border-gray-200 py-3 flex-shrink-0">
      <button
        type="button"
        onClick={() => {
          if (onNavigate) onNavigate();
          onShowLogoutModal();
        }}
        title={!showLabel ? "Logout" : undefined}
        className={`flex items-center gap-3 mx-3 rounded-lg px-3 py-2.5 text-sm font-medium text-franko-red hover:bg-franko-red-light transition-colors w-[calc(100%-1.5rem)] ${
          !showLabel ? "justify-center px-0 w-auto mx-3" : ""
        }`}
      >
        <LogOut size={19} aria-hidden="true" />
        {showLabel && <span>Logout</span>}
      </button>
    </div>
  </div>
);

const AdminLayout = ({ children }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [isLogoutModalVisible, setIsLogoutModalVisible] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );

  const navigate = useNavigate();
  const dispatch = useDispatch();
  const location = useLocation();
  const dropdownRef = useRef(null);

  const currentPath = location.pathname;

  /* ------------------------------ user info ------------------------------ */
  const user = readStoredUser();
  const userName = user?.fullName || "Admin";
  const userPosition = user?.position || "";

  /* --------------------------- responsive flag --------------------------- */
  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (!mobile) setDrawerVisible(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  /* Close the header dropdown on outside click / Escape. */
  useEffect(() => {
    if (!userDropdownOpen) return undefined;
    const onClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setUserDropdownOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setUserDropdownOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [userDropdownOpen]);

  /* Close drawer / logout modal on Escape. */
  useEffect(() => {
    if (!drawerVisible && !isLogoutModalVisible) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setDrawerVisible(false);
      setIsLogoutModalVisible(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerVisible, isLogoutModalVisible]);

  /* Lock body scroll while the mobile drawer is open. */
  useEffect(() => {
    if (drawerVisible && isMobile) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerVisible, isMobile]);

  const handleLogout = useCallback(() => {
    try {
      localStorage.clear();
    } catch {
      void 0;
    }
    dispatch(logoutUser());
    setIsLogoutModalVisible(false);
    navigate("/admin/login");
  }, [dispatch, navigate]);

  const showLogoutModal = useCallback(() => setIsLogoutModalVisible(true), []);
  const closeDrawer = useCallback(() => setDrawerVisible(false), []);

  /* ------------------------------ navigation ----------------------------- */
  /* Same routes as before (Branch Products intentionally removed). */
  const menuItems = useMemo(
    () => [
      { key: "/admin/dashboard", icon: LayoutDashboard, label: "Dashboard", link: "/admin/dashboard" },
      { key: "/admin/orders", icon: ShoppingCart, label: "Orders", link: "/admin/orders" },
      { key: "/admin/products", icon: Package, label: "Products", link: "/admin/products" },
      { key: "/admin/categories", icon: Tags, label: "Categories", link: "/admin/categories" },
      { key: "/admin/brands", icon: Award, label: "Brands", link: "/admin/brands" },
      { key: "/admin/showroom", icon: Store, label: "Showroom", link: "/admin/showroom" },
      { key: "/admin/banner", icon: ImageIcon, label: "Banner", link: "/admin/banner" },
      { key: "/admin/users", icon: Users, label: "Users", link: "/admin/users" },
    ],
    []
  );

  const isActivePath = useCallback(
    (key) => currentPath === key || currentPath.startsWith(`${key}/`),
    [currentPath]
  );

  const currentPageLabel = useMemo(() => {
    const found = menuItems.find((item) => isActivePath(item.key));
    return found ? found.label : "Dashboard";
  }, [menuItems, isActivePath]);

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED : SIDEBAR_EXPANDED;

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      {/* ------------------------- Desktop sidebar ------------------------- */}
      {!isMobile && (
        <aside
          className="fixed inset-y-0 left-0 z-30 bg-white border-r border-gray-200 transition-[width] duration-200 ease-out hidden md:block"
          style={{ width: sidebarWidth }}
        >
          <SidebarContent
            showLabel={!collapsed}
            onShowLogoutModal={showLogoutModal}
            menuItems={menuItems}
            isActivePath={isActivePath}
          />
          {/* Collapse toggle */}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="absolute -right-3 top-[72px] w-6 h-6 rounded-full bg-white border border-gray-200 shadow-sm flex items-center justify-center text-gray-400 hover:text-franko-green hover:border-franko-green transition-colors"
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </aside>
      )}

      {/* -------------------------- Mobile drawer -------------------------- */}
      {isMobile && drawerVisible && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="absolute inset-0 bg-gray-900/50"
            onClick={closeDrawer}
            aria-hidden="true"
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl animate-fade-in">
            <SidebarContent
              showLabel
              onNavigate={closeDrawer}
              onCloseDrawer={closeDrawer}
              onShowLogoutModal={showLogoutModal}
              menuItems={menuItems}
              isActivePath={isActivePath}
            />
          </div>
        </div>
      )}

      {/* ---------------------------- Main column --------------------------- */}
      <div
        className="flex flex-col min-h-screen transition-[margin] duration-200 ease-out"
        style={{ marginLeft: isMobile ? 0 : sidebarWidth }}
      >
        {/* Header */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-gray-200 flex items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {/* Mobile: open drawer */}
            <button
              type="button"
              onClick={() => setDrawerVisible(true)}
              className="md:hidden p-2 -ml-2 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100"
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800 truncate">{currentPageLabel}</p>
              <p className="text-xs text-gray-400 hidden sm:block">Franko Trading CMS</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setUserDropdownOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={userDropdownOpen}
                className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-gray-100 transition-colors"
              >
                <div className="w-8 h-8 rounded-full bg-franko-green text-white flex items-center justify-center text-sm font-bold flex-shrink-0">
                  {String(userName).charAt(0).toUpperCase()}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-sm font-medium text-gray-800 leading-tight max-w-[140px] truncate">
                    {userName}
                  </p>
                  {userPosition ? (
                    <p className="text-[11px] text-gray-400 leading-tight truncate max-w-[140px]">
                      {userPosition}
                    </p>
                  ) : null}
                </div>
                <ChevronDown
                  size={15}
                  className={`text-gray-400 transition-transform hidden sm:block ${
                    userDropdownOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {userDropdownOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-gray-200 py-1.5 animate-fade-in"
                >
                  <div className="px-4 py-2.5 border-b border-gray-100">
                    <p className="text-sm font-semibold text-gray-900 truncate">{userName}</p>
                    <p className="text-xs text-gray-500 truncate">{userPosition || "Administrator"}</p>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserDropdownOpen(false);
                      showLogoutModal();
                    }}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-franko-red hover:bg-franko-red-light transition-colors"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page content — neutral canvas; pages render white cards on it */}
        <main className="flex-1 px-4 sm:px-6 py-5">
          <div className="max-w-[1600px] mx-auto">{children}</div>
        </main>
      </div>

      {/* --------------------------- Logout modal -------------------------- */}
      {isLogoutModalVisible && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-title"
        >
          <div className="absolute inset-0 bg-gray-900/50" onClick={() => setIsLogoutModalVisible(false)} aria-hidden="true" />
          <div className="relative bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl animate-fade-in">
            <div className="text-center">
              <div className="w-14 h-14 bg-franko-red-light rounded-full flex items-center justify-center mx-auto mb-4">
                <LogOut size={26} className="text-franko-red" aria-hidden="true" />
              </div>
              <h3 id="logout-title" className="text-lg font-semibold text-gray-900 mb-1">
                Confirm Logout
              </h3>
              <p className="text-sm text-gray-500 mb-6">Are you sure you want to log out?</p>
              <div className="flex gap-3">
                <button type="button" onClick={handleLogout} className="fk-btn-danger flex-1">
                  Yes, Logout
                </button>
                <button
                  type="button"
                  onClick={() => setIsLogoutModalVisible(false)}
                  className="fk-btn-outline flex-1"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminLayout;

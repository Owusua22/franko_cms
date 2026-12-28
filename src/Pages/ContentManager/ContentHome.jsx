// src/Pages/ContentManager/ContentHome.jsx
/* Franko Trading CMS — Content Manager role shell.
   Now uses the SAME branded sidebar/header as the Admin layout (official
   Franko logo, green active states, red logout, responsive drawer) via the
   shared RoleLayout. All existing menu items and routes are unchanged. */
import {
  LayoutDashboard,
  Package,
  Award,
  Tags,
  Store,
  Image as ImageIcon,
  Layers,
} from "lucide-react";
import RoleLayout from "../../Component/ui/RoleLayout";

const MENU_ITEMS = [
  { key: "/content/dashboard", icon: LayoutDashboard, label: "Dashboard", link: "/content/dashboard" },
  { key: "/content/products", icon: Package, label: "Products", link: "/content/products" },
  { key: "/content/brands", icon: Award, label: "Brands", link: "/content/brands" },
  { key: "/content/category", icon: Tags, label: "Category", link: "/content/category" },
  { key: "/content/showroom", icon: Store, label: "Showroom", link: "/content/showroom" },
  { key: "/content/banner", icon: ImageIcon, label: "Banners", link: "/content/banner" },
  { key: "/content/ctp001-products", icon: Layers, label: "Sales Mate Products", link: "/content/ctp001-products" },
];

const ContentHome = ({ children }) => (
  <RoleLayout menuItems={MENU_ITEMS} brandSubtitle="Content CMS">
    {children}
  </RoleLayout>
);

export default ContentHome;

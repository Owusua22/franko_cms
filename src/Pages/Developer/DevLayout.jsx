// src/Pages/Developer/DevLayout.jsx
/* Franko Trading CMS — Developer role shell.
   Now uses the SAME branded sidebar/header as the Admin layout (official
   Franko logo, green active states, red logout, responsive drawer) via the
   shared RoleLayout. All existing menu items and routes are unchanged. */
import {
  LayoutDashboard,
  ShoppingCart,
  Tag,
  Package,
  Award,
  Store,
  Image as ImageIcon,
  Users,
  Layers,
} from "lucide-react";
import RoleLayout from "../../Component/ui/RoleLayout";

const MENU_ITEMS = [
  { key: "/dev/dashboard", icon: LayoutDashboard, label: "Dashboard", link: "/dev/dashboard" },
  { key: "/dev/orders", icon: ShoppingCart, label: "Orders", link: "/dev/orders" },
  { key: "/dev/categories", icon: Tag, label: "Categories", link: "/dev/categories" },
  { key: "/dev/products", icon: Package, label: "Products", link: "/dev/products" },
  { key: "/dev/brands", icon: Award, label: "Brands", link: "/dev/brands" },
  { key: "/dev/showroom", icon: Store, label: "Showroom", link: "/dev/showroom" },
  { key: "/dev/banner", icon: ImageIcon, label: "Banner", link: "/dev/banner" },
  { key: "/dev/users", icon: Users, label: "Users", link: "/dev/users" },
  { key: "/dev/ctp001-products", icon: Layers, label: "CTP001 Products", link: "/dev/ctp001-products" },
];

const DevLayout = ({ children }) => (
  <RoleLayout menuItems={MENU_ITEMS} brandSubtitle="Developer CMS">
    {children}
  </RoleLayout>
);

export default DevLayout;

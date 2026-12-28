// src/Pages/Fulfilments/FufilmentHome.jsx
/* Franko Trading CMS — Fulfillment role shell.
   Now uses the SAME branded sidebar/header as the Admin layout (official
   Franko logo, green active states, red logout, responsive drawer) via the
   shared RoleLayout. Menu items, routes and behaviour are unchanged. */
import { LayoutDashboard, ShoppingCart } from "lucide-react";
import RoleLayout from "../../Component/ui/RoleLayout";

const MENU_ITEMS = [
  { key: "/fulfillment/dashboard", icon: LayoutDashboard, label: "Dashboard", link: "/fulfillment/dashboard" },
  { key: "/fulfillment/orders", icon: ShoppingCart, label: "Orders", link: "/fulfillment/orders" },
];

const FulfilmentHome = ({ children }) => (
  <RoleLayout menuItems={MENU_ITEMS} brandSubtitle="Fulfillment CMS">
    {children}
  </RoleLayout>
);

export default FulfilmentHome;

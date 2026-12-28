// src/Pages/DigitalMarketer/DigiLayout.jsx
/* Franko Trading CMS — Sales / Digital Marketer role shell.
   Now uses the SAME branded sidebar/header as the Admin layout (official
   Franko logo, green active states, red logout, responsive drawer) via the
   shared RoleLayout. Menu items, routes and behaviour are unchanged. */
import { ShoppingCart, Package } from "lucide-react";
import RoleLayout from "../../Component/ui/RoleLayout";

const MENU_ITEMS = [
  { key: "/digi/orders", icon: ShoppingCart, label: "Orders", link: "/digi/orders" },
  { key: "/digi/products", icon: Package, label: "Products", link: "/digi/products" },
];

const DigiLayout = ({ children }) => (
  <RoleLayout menuItems={MENU_ITEMS} brandSubtitle="Sales CMS">
    {children}
  </RoleLayout>
);

export default DigiLayout;

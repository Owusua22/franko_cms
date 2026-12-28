// src/Pages/AdminPages/AdminPanel.jsx
/* ==========================================================================
   Admin section layout wrapper.

   PERFORMANCE FIX: this file used to statically import EVERY admin page and
   render them through a location switch, which (a) defeated the lazy-loaded
   routes declared in App.jsx and (b) shipped every page in the initial admin
   bundle. App.jsx always passes the routed page as `children` (via
   <Outlet/>), so we simply render that — each page is now downloaded on
   demand. The old switch is kept as a children-less fallback but uses lazy
   imports so it no longer bloats the bundle.

   "Branch Products" was removed from the admin frontend (route, menu and
   this switch). Backend endpoints and branch management are untouched.
   ========================================================================== */
import { Suspense, lazy } from 'react';
import { useLocation, Navigate } from 'react-router-dom';
import AdminLayout from './Layout';

const Dashboard = lazy(() => import('./Dashboard'));
const Brands = lazy(() => import('./Adminbrands.jsx'));
const Categories = lazy(() => import('./AdminCategory'));
const Products = lazy(() => import('./Products/AdminProducts.jsx'));
const Orders = lazy(() => import('./Orders/Orders'));
const ShowRoom = lazy(() => import('./AdminShowroom.jsx'));
const Users = lazy(() => import('./Users'));
const AdvertisementPage = lazy(() => import('./Advertisement'));

const FallbackLoader = () => (
  <div className="flex items-center justify-center py-16">
    <div
      className="w-9 h-9 border-4 border-gray-200 border-t-franko-green rounded-full animate-spin"
      role="status"
      aria-label="Loading page"
    />
  </div>
);

const AdminPage = ({ children }) => {
  const location = useLocation();
  const currentPath = location.pathname;

  // Legacy fallback: only used if <AdminPage /> is rendered without routed
  // children. Same behaviour as before, minus the removed Branch Products page.
  const renderContent = () => {
    switch (currentPath) {
      case '/admin/dashboard':
        return <Dashboard />;
      case '/admin/brands':
        return <Brands />;
      case '/admin/categories':
        return <Categories />;
      case '/admin/products':
        return <Products />;
      case '/admin/orders':
        return <Orders />;
      case '/admin/showroom':
        return <ShowRoom />;
      case '/admin/banner':
        return <AdvertisementPage />;
      case '/admin/users':
        return <Users />;
      case '/admin':
        return <Navigate to="/admin/dashboard" />;
      default:
        return <Navigate to="/admin/dashboard" />;
    }
  };

  return (
    <AdminLayout>
      {children !== undefined && children !== null ? (
        children
      ) : (
        <Suspense fallback={<FallbackLoader />}>{renderContent()}</Suspense>
      )}
    </AdminLayout>
  );
};

export default AdminPage;

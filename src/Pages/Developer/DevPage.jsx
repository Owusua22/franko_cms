// src/Pages/Developer/DevPage.jsx
/* PERFORMANCE: pages are lazy-loaded and routed children (from App.jsx's
   <Outlet/>) are rendered directly, so each page ships in its own chunk.
   The legacy switch remains as a children-less fallback.
   NOTE: "Branch Products" was removed from the CMS frontend — route case
   and import deleted. Branch functionality elsewhere is untouched. */
import { Suspense, lazy } from 'react';
import { useLocation, Navigate } from 'react-router-dom';

import DevLayout from './DevLayout';

const DevBrands = lazy(() => import('./Dev/DevBrands'));
const DevCategory = lazy(() => import('./Dev/DevCategory'));
const DevProducts = lazy(() => import('./Dev/DevProducts'));
const DevOrders = lazy(() => import('./Dev/DevOrders'));
const DevBanners = lazy(() => import('./Dev/DevBanners'));
const DevUsers = lazy(() => import('./Dev/DevUsers'));
const DevDashboard = lazy(() => import('./Dev/DevDashboard'));
const DevShowroom = lazy(() => import('./Dev/DevShowroom'));
const DevCtp001Products = lazy(() => import('./Dev/DevCtp001Products'));

const FallbackLoader = () => (
  <div className="flex items-center justify-center py-16">
    <div
      className="w-9 h-9 border-4 border-gray-200 border-t-franko-green rounded-full animate-spin"
      role="status"
      aria-label="Loading page"
    />
  </div>
);

const DevPage = ({ children }) => {
  const location = useLocation();
  const currentPath = location.pathname;

  const renderContent = () => {
    switch (currentPath) {
      case '/dev/dashboard':
        return <DevDashboard />;
      case '/dev/brands':
        return <DevBrands />;
      case '/dev/categories':
        return <DevCategory />;
      case '/dev/products':
        return <DevProducts />;
      case '/dev/orders':
        return <DevOrders />;
      case '/dev/showroom':
        return <DevShowroom />;
      case '/dev/banner':
        return <DevBanners />;
      case '/dev/users':
        return <DevUsers />;
      case '/dev/ctp001-products':
        return <DevCtp001Products />;
      case '/dev':
        return <Navigate to="/dev/dashboard" />;
      default:
        return <Navigate to="/dev/dashboard" />;
    }
  };

  return (
    <DevLayout>
      <div style={{ padding: 16, width: '100%' }}>
        {children !== undefined && children !== null ? (
          children
        ) : (
          <Suspense fallback={<FallbackLoader />}>{renderContent()}</Suspense>
        )}
      </div>
    </DevLayout>
  );
};

export default DevPage;

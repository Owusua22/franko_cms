
import { Suspense, lazy } from 'react';
import { useLocation, Navigate } from 'react-router-dom';

import DigiLayout from './DigiLayout';

/* PERFORMANCE: pages are lazy-loaded and routed children (from App.jsx's
   <Outlet/>) are rendered directly — see AdminPanel for the same pattern. */
const DigiProducts = lazy(() => import('./Digi/DigiProducts'));
const DigiOrders = lazy(() => import('./Digi/DigiOrders'));

const FallbackLoader = () => (
  <div className="flex items-center justify-center py-16">
    <div
      className="w-9 h-9 border-4 border-gray-200 border-t-franko-green rounded-full animate-spin"
      role="status"
      aria-label="Loading page"
    />
  </div>
);

const DigiPage = ({ children }) => {
  const location = useLocation();
  const currentPath = location.pathname;

  const renderContent = () => {
    switch (currentPath) {
      case '/digi/products':
        return <DigiProducts />;
      case '/digi/orders':
        return <DigiOrders />;
      case '/digi':
        return <Navigate to="/digi/orders" />;
      default:
        return <Navigate to="/digi/orders" />;
    }
  };

  return (
    <DigiLayout>
      <div style={{ padding: 16, width: '100%' }}>
        {children !== undefined && children !== null ? (
          children
        ) : (
          <Suspense fallback={<FallbackLoader />}>{renderContent()}</Suspense>
        )}
      </div>
    </DigiLayout>
  );
};

export default DigiPage

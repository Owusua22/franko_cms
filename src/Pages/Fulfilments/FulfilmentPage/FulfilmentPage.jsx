

import { Suspense, lazy } from 'react';
import { useLocation, Navigate } from 'react-router-dom';
import FulfilmentHome from '../FufilmentHome';

/* PERFORMANCE: pages are lazy-loaded and routed children (from App.jsx's
   <Outlet/>) are rendered directly, so each page ships in its own chunk
   instead of one giant bundle. The legacy switch remains as a fallback. */
const FulfilmentsDashboard = lazy(() => import('./FulfilmentsDashboard'));
const FulfilmentsOrder = lazy(() => import('./FulfilmentsOrder'));

const FallbackLoader = () => (
  <div className="flex items-center justify-center py-16">
    <div
      className="w-9 h-9 border-4 border-gray-200 border-t-franko-green rounded-full animate-spin"
      role="status"
      aria-label="Loading page"
    />
  </div>
);

const FulfillmentPage = ({ children }) => {
  const location = useLocation();
  const currentPath = location.pathname;

  const renderContent = () => {
    switch (currentPath) {
      case '/fulfillment/dashboard':
        return <FulfilmentsDashboard />;
      case '/fulfillment/orders':
        return <FulfilmentsOrder />;
      case '/fulfillment':
        return <Navigate to="/fulfillment/dashboard" />;
      default:
        return <Navigate to="/fulfillment/dashboard" />;
    }
  };

  return (
    <FulfilmentHome>
      <div style={{ padding: 5, width: '100%' }}>
        {children !== undefined && children !== null ? (
          children
        ) : (
          <Suspense fallback={<FallbackLoader />}>{renderContent()}</Suspense>
        )}
      </div>
    </FulfilmentHome>
  );
};

export default FulfillmentPage

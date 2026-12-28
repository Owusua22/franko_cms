// src/Pages/ContentManager/ContentPage.jsx
/* PERFORMANCE: pages are lazy-loaded and routed children (from App.jsx's
   <Outlet/>) are rendered directly, so each page ships in its own chunk.
   The legacy switch remains as a children-less fallback. */
import { Suspense, lazy } from 'react';
import { useLocation, Navigate } from 'react-router-dom';

import ContentHome from './ContentHome';

const ContentDashboard = lazy(() => import('./ContentManagerPage/ContentDashboard'));
const ContentProduct = lazy(() => import('./ContentManagerPage/ContentProduct'));
const ContentShowroom = lazy(() => import('./ContentManagerPage/ContentShowroom'));
const Contentbrand = lazy(() => import('./ContentManagerPage/Contentbrand'));
const ContentCategory = lazy(() => import('./ContentManagerPage/ContentCategory'));
const ContentBanner = lazy(() => import('./ContentManagerPage/ContentBanner'));
const CTP001ProductsPage = lazy(() => import('./ContentManagerPage/CTP001ProductsPage'));

const FallbackLoader = () => (
  <div className="flex items-center justify-center py-16">
    <div
      className="w-9 h-9 border-4 border-gray-200 border-t-franko-green rounded-full animate-spin"
      role="status"
      aria-label="Loading page"
    />
  </div>
);

const ContentPage = ({ children }) => {
  const location = useLocation();
  const currentPath = location.pathname;

  const renderContent = () => {
    switch (currentPath) {
      case '/content/dashboard':
        return <ContentDashboard />;
      case '/content/products':
        return <ContentProduct />;
      case '/content/showroom':
        return <ContentShowroom />;
      case '/content/brands':
        return <Contentbrand />;
      case '/content/category':
        return <ContentCategory />;
      case '/content/banner':
        return <ContentBanner />;
      case '/content/ctp001-products':
        return <CTP001ProductsPage />;
      case '/content':
        return <Navigate to="/content/dashboard" />;
      default:
        return <Navigate to="/content/dashboard" />;
    }
  };

  return (
    <ContentHome>
      <div style={{ padding: 5, width: '100%' }}>
        {children !== undefined && children !== null ? (
          children
        ) : (
          <Suspense fallback={<FallbackLoader />}>{renderContent()}</Suspense>
        )}
      </div>
    </ContentHome>
  );
};

export default ContentPage;

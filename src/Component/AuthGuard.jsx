// src/Component/AuthGuard.jsx
import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";

const RETURN_TO_KEY = "franko_return_to";

const AuthGuard = ({ children }) => {
  const { currentUser, isAuthenticated } = useSelector((state) => state.user);
  const location = useLocation();

  // Prevent checking on login page (avoid infinite loop)
  if (location.pathname === "/admin/login") {
    return children;
  }

  // Check authentication
  if (!currentUser || !isAuthenticated || !currentUser.accessToken) {
    // Remember where the user was trying to go — via router state AND
    // sessionStorage (the storage copy survives full-page redirects such as
    // a hard 401 logout, where router state is lost). After login the user
    // is returned to THIS page instead of being dumped on the dashboard.
    try {
      const target = `${location.pathname}${location.search || ""}`;
      if (target && target !== "/admin/login") {
        window.sessionStorage.setItem(RETURN_TO_KEY, target);
      }
    } catch {
      /* storage unavailable — router state below still covers the SPA case */
    }
    return <Navigate to="/admin/login" state={{ from: location }} replace />;
  }

  return children;
};

export default AuthGuard;

import "./utils/secureLocalStorageInit.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import { ConfigProvider } from "antd";

/* Modern UI font — bundled locally so it works offline and in every
   deployment (Inter: the standard for modern admin dashboards). */
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";

import "./index.css";
import App from "./App.jsx";
import { store } from "./Redux/store.js";

const FONT_FAMILY =
  '"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter>
        {/* One theme for the whole CMS: Inter everywhere (including every
            Ant Design widget), Franko green as the primary colour and
            modern, consistent rounded corners. */}
        <ConfigProvider
          theme={{
            token: {
              fontFamily: FONT_FAMILY,
              colorPrimary: "#006838",
              colorLink: "#006838",
              borderRadius: 8,
            },
          }}
        >
          <App />
        </ConfigProvider>
      </BrowserRouter>
    </Provider>
  </StrictMode>
);

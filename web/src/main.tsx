import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import Store from "./pages/Store";
import OrderStatus from "./pages/OrderStatus";
import Admin from "./pages/Admin";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/s/:slug" element={<Store />} />
        <Route path="/o/:code" element={<OrderStatus />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/s/demo-shop" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import Store from "./pages/Store";
import OrderStatus from "./pages/OrderStatus";
import Admin from "./pages/Admin";
import Landing from "./pages/Landing";
import Signup from "./pages/Signup";
import Platform from "./pages/Platform";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/start" element={<Signup />} />
        <Route path="/s/:slug" element={<Store />} />
        <Route path="/o/:code" element={<OrderStatus />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/platform" element={<Platform />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);

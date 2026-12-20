import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import Today from "./pages/Today.jsx";
import Orders from "./pages/Orders.jsx";
import OrderPage from "./pages/OrderPage.jsx";
import Label from "./pages/Label.jsx";
import Parts from "./pages/Parts.jsx";
import PartForm from "./pages/PartForm.jsx";
import Statement from "./pages/Statement.jsx";
import Account from "./pages/Account.jsx";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* The label prints on its own page, without the menu. */}
      <Route path="/orders/:id/label" element={<Label />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to="/today" replace />} />
        <Route path="/today" element={<Today />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderPage />} />
        <Route path="/parts" element={<Parts />} />
        <Route path="/parts/new" element={<PartForm />} />
        <Route path="/parts/:id" element={<PartForm />} />
        <Route path="/statement" element={<Statement />} />
        <Route path="/account" element={<Account />} />
      </Route>
      <Route path="*" element={<Navigate to="/today" replace />} />
    </Routes>
  );
}

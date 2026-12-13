import React, { Suspense, lazy, useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useSelector } from "react-redux";
import ProtectedRoute from "./components/ProtectedRoute";
import FinanceLayout from "./components/FinanceLayout";

// Each screen is loaded when it is first opened, so signing in does not wait
// for the code of every page (the dashboard's charts alone are a large part).
const pages = {
  login: () => import("./pages/Login/Login"),
  dashboard: () => import("./pages/Dashboard/Dashboard"),
  jobs: () => import("./pages/Jobs/Jobs"),
  job: () => import("./pages/JobDetail/JobDetail"),
  vendors: () => import("./pages/Vendors/Vendors"),
  purchases: () => import("./pages/Purchases/Purchases"),
  settlements: () => import("./pages/Settlements/Settlements"),
  settlement: () => import("./pages/Settlements/SettlementDetail"),
  refunds: () => import("./pages/Refunds/Refunds"),
  moneyRequests: () => import("./pages/MoneyRequests/MoneyRequests"),
  packageSales: () => import("./pages/PackageSales/PackageSales"),
  repzo: () => import("./pages/Repzo/Repzo"),
  cashBox: () => import("./pages/Money/CashBox"),
  reports: () => import("./pages/Money/Reports"),
  payroll: () => import("./pages/Payroll/Payroll"),
  payrollMonth: () => import("./pages/Payroll/PayrollMonth"),
};
const Login = lazy(pages.login);
const Dashboard = lazy(pages.dashboard);
const Jobs = lazy(pages.jobs);
const JobDetail = lazy(pages.job);
const Vendors = lazy(pages.vendors);
const Purchases = lazy(pages.purchases);
const Settlements = lazy(pages.settlements);
const SettlementDetail = lazy(pages.settlement);
const Refunds = lazy(pages.refunds);
const MoneyRequests = lazy(pages.moneyRequests);
const PackageSales = lazy(pages.packageSales);
const Repzo = lazy(pages.repzo);
const CashBox = lazy(pages.cashBox);
const Reports = lazy(pages.reports);
const Payroll = lazy(pages.payroll);
const PayrollMonth = lazy(pages.payrollMonth);

// The screens used all day: fetched quietly once the first page is up, so
// opening them later is instant.
const WARM_UP = [pages.jobs, pages.job, pages.settlements, pages.settlement];

function App() {
  const token = useSelector((state) => state.auth.token);

  useEffect(() => {
    if (!token) return undefined;
    const warm = () => WARM_UP.forEach((load) => load().catch(() => {}));
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(timer);
  }, [token]);

  return (
    <Suspense fallback={null}>
    <Routes>
      <Route
        path="/login"
        element={token ? <Navigate to="/dashboard" replace /> : <Login />}
      />
      <Route
        element={
          <ProtectedRoute>
            <FinanceLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/jobs" element={<Jobs />} />
        <Route path="/jobs/:id" element={<JobDetail />} />
        <Route path="/vendors" element={<Vendors />} />
        <Route path="/purchases" element={<Purchases />} />
        <Route path="/money-requests" element={<MoneyRequests />} />
        <Route path="/package-sales" element={<PackageSales />} />
        <Route path="/settlements" element={<Settlements />} />
        <Route path="/settlements/:id" element={<SettlementDetail />} />
        <Route path="/refunds" element={<Refunds />} />
        <Route path="/cash-box" element={<CashBox />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/payroll" element={<Payroll />} />
        <Route path="/payroll/:id" element={<PayrollMonth />} />
        <Route path="/repzo" element={<Repzo />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </Suspense>
  );
}

export default App;

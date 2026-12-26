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
  submissions: () => import("./pages/JobSubmissions/JobSubmissions"),
  submission: () => import("./pages/JobSubmissions/JobCheck"),
  submissionsStart: () => import("./pages/JobSubmissions/StartSubmissions"),
  vanReceipts: () => import("./pages/JobSubmissions/VanReceipts"),
  vanReceipt: () => import("./pages/JobSubmissions/VanReceipt"),
  vanBatteries: () => import("./pages/JobSubmissions/VanBatteries"),
  skippedCards: () => import("./pages/JobSubmissions/SkippedCards"),
  salaryAdvances: () => import("./pages/JobSubmissions/SalaryAdvances"),
  salaryAdvance: () => import("./pages/JobSubmissions/SalaryAdvance"),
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
const JobSubmissions = lazy(pages.submissions);
const JobCheck = lazy(pages.submission);
const StartSubmissions = lazy(pages.submissionsStart);
const VanReceipts = lazy(pages.vanReceipts);
const VanReceipt = lazy(pages.vanReceipt);
const VanBatteries = lazy(pages.vanBatteries);
const SkippedCards = lazy(pages.skippedCards);
const SalaryAdvances = lazy(pages.salaryAdvances);
const SalaryAdvance = lazy(pages.salaryAdvance);
const SalaryAdvanceFormPage = lazy(() => pages.salaryAdvance().then((m) => ({ default: m.SalaryAdvanceFormPage })));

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
        <Route path="/job-submissions" element={<JobSubmissions />} />
        <Route path="/job-submissions/start" element={<StartSubmissions />} />
        <Route path="/job-submissions/van-receipts" element={<VanReceipts />} />
        <Route path="/job-submissions/van-receipts/:id" element={<VanReceipt />} />
        <Route path="/job-submissions/van-batteries" element={<VanBatteries />} />
        <Route path="/job-submissions/skipped" element={<SkippedCards />} />
        <Route path="/job-submissions/salary-advances" element={<SalaryAdvances />} />
        <Route path="/job-submissions/salary-advances/:id" element={<SalaryAdvance />} />
        <Route path="/job-submissions/salary-advances/:id/form" element={<SalaryAdvanceFormPage />} />
        <Route path="/job-submissions/:id" element={<JobCheck />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </Suspense>
  );
}

export default App;

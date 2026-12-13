import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import HrLayout from "./components/HrLayout.jsx";
import Login from "./pages/Login.jsx";
import Home from "./pages/Home.jsx";
import Staff from "./pages/Staff.jsx";
import StaffFile from "./pages/StaffFile.jsx";
import Documents from "./pages/Documents.jsx";
import Checks from "./pages/Checks.jsx";
import Hiring from "./pages/Hiring.jsx";
import Leave from "./pages/Leave.jsx";
import Attendance from "./pages/Attendance.jsx";
import Payroll from "./pages/Payroll.jsx";
import Payslip from "./pages/Payslip.jsx";
import Payslips from "./pages/Payslips.jsx";
import Letter from "./pages/Letter.jsx";
import Leaving from "./pages/Leaving.jsx";
import Settings from "./pages/Settings.jsx";

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<HrLayout />}>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="/home" element={<Home />} />
        <Route path="/staff" element={<Staff />} />
        <Route path="/staff/:id" element={<StaffFile />} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/checks" element={<Checks />} />
        <Route path="/hiring" element={<Hiring />} />
        <Route path="/leave" element={<Leave />} />
        <Route path="/attendance" element={<Attendance />} />
        <Route path="/payroll" element={<Payroll />} />
        <Route path="/payroll/:id" element={<Payroll />} />
        <Route path="/payroll/payslip/:id" element={<Payslip />} />
        <Route path="/payroll/:id/payslips" element={<Payslips />} />
        <Route path="/letters/:id" element={<Letter />} />
        <Route path="/leaving" element={<Leaving />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}

export default App;

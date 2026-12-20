import React, { Suspense, lazy } from "react";
import { Routes, Route, Navigate, useLocation, useParams } from "react-router-dom";
import { useSelector } from "react-redux";

// Auth — keep eager for fast login
import Login from "./pages/Login.jsx";

// Layout & Protection — AdminLayout is lazy so login does not download antd / socket.io
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import MarketGate from "./components/MarketGate.jsx";
import { detectShell } from "./utils/shell";

// One build, two shells: the address decides (see utils/shell.js).
const SHELL = detectShell();
const SuperLayout = lazyPage(() => import("./pages/Super/SuperLayout.jsx"));
const SuperHome = lazyPage(() => import("./pages/Super/SuperHome.jsx"));
const SuperOverview = lazyPage(() => import("./pages/Super/SuperOverview.jsx"));
const SuperMap = lazyPage(() => import("./pages/Super/SuperMap.jsx"));
const SuperOperations = lazyPage(() => import("./pages/Super/SuperOperations.jsx"));
const SuperCustomers = lazyPage(() => import("./pages/Super/SuperCustomers.jsx"));
const SuperFinancials = lazyPage(() => import("./pages/Super/SuperFinancials.jsx"));
const SuperAlerts = lazyPage(() => import("./pages/Super/SuperAlerts.jsx"));
const SuperWall = lazyPage(() => import("./pages/Super/SuperWall.jsx"));
const WallScope = lazyPage(() => import("./pages/Super/WallScope.jsx"));
const SuperCountries = lazyPage(() => import("./pages/Super/SuperCountries.jsx"));
const SuperZones = lazyPage(() => import("./pages/Super/SuperZones.jsx"));
const SuperActivity = lazyPage(() => import("./pages/Super/SuperActivity.jsx"));
const SuperHealth = lazyPage(() => import("./pages/Super/SuperWatch.jsx").then((m) => ({ default: m.SuperHealth })));
const SuperTasks = lazyPage(() => import("./pages/Super/SuperWatch.jsx").then((m) => ({ default: m.SuperTasks })));
const SuperHelp = lazyPage(() => import("./pages/Super/SuperWatch.jsx").then((m) => ({ default: m.SuperHelp })));
const SuperCountryPage = lazyPage(() => import("./pages/Super/SuperWatch.jsx").then((m) => ({ default: m.SuperCountryPage })));
const SuperAnnouncements = lazyPage(() => import("./pages/Super/SuperExtras.jsx"));
const SuperSearch = lazyPage(() => import("./pages/Super/SuperPeople.jsx").then((m) => ({ default: m.SuperSearch })));
const SuperAccess = lazyPage(() => import("./pages/Super/SuperPeople.jsx").then((m) => ({ default: m.SuperAccess })));
const AdminLayout = lazyPage(() => import("./components/AdminLayout.jsx"));

const PageFallback = () => (
  <div className="admin-page-loading" style={{ padding: 24 }}>
    Loading…
  </div>
);

function lazyPage(factory) {
  const Lazy = lazy(factory);
  return function LazyPage(props) {
    return (
      <Suspense fallback={<PageFallback />}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}

// Import each page file directly so barrel index.js files do not pull sibling
// pages (e.g. VehicleMakes + VehicleInsurance) into the same chunk.
const Dashboard = lazyPage(() => import("./pages/Dashboard/Dashboard.jsx"));
const AdminManagement = lazyPage(() => import("./pages/AdminManagement/AdminManagement.jsx"));
const AdminDetails = lazyPage(() => import("./pages/AdminManagement/AdminDetails.jsx"));
const Technicians = lazyPage(() => import("./pages/TechnicianManagement/Technicians.jsx"));
const TechnicianDetails = lazyPage(() => import("./pages/TechnicianManagement/TechnicianDetails.jsx"));
const Vehicles = lazyPage(() => import("./pages/VehicleManagement/Vehicles.jsx"));
const VehicleDetails = lazyPage(() => import("./pages/VehicleManagement/VehicleDetails.jsx"));
const VehicleMakes = lazyPage(() => import("./pages/VehicleManagement/VehicleMakes.jsx"));
const VehicleModels = lazyPage(() => import("./pages/VehicleManagement/VehicleModels.jsx"));
const Jobs = lazyPage(() => import("./pages/JobManagement/Jobs.jsx"));
const AddNewJob = lazyPage(() => import("./pages/JobManagement/AddNewJob.jsx"));
const JobDetails = lazyPage(() => import("./pages/JobDetails/JobDetails.jsx"));

// One fresh job page per job. Moving straight from one job to another (a
// notification pop-up does) used to keep the previous job's page: its open
// "Edit location" box still held the previous job's place, and saving it
// moved this job's pin there (location QA, 29 Nov 2026).
function JobDetailsForId() {
  const { id } = useParams();
  return <JobDetails key={id} />;
}
const ClientManagement = lazyPage(() => import("./pages/ClientManagement/ClientManagement.jsx"));
const ClientDetails = lazyPage(() => import("./pages/ClientManagement/ClientDetails.jsx"));
const Performance = lazyPage(() => import("./pages/Performance/Performance.jsx"));
const Calls = lazyPage(() => import("./pages/Calls/Calls.jsx"));
const LiveMap = lazyPage(() => import("./pages/LiveMap/LiveMap.jsx"));
const HeatMap = lazyPage(() => import("./pages/HeatMap/HeatMap.jsx"));
// Sanad Parts, the parts shop (19 Dec 2026).
const ShopOverview = lazyPage(() => import("./pages/Shop/ShopOverview.jsx"));
const ShopAttention = lazyPage(() => import("./pages/Shop/ShopAttention.jsx"));
const ShopOrders = lazyPage(() => import("./pages/Shop/ShopOrders.jsx"));
const ShopOrderDetails = lazyPage(() => import("./pages/Shop/ShopOrderDetails.jsx"));
const ShopNewOrder = lazyPage(() => import("./pages/Shop/ShopNewOrder.jsx"));
const ShopSellers = lazyPage(() => import("./pages/Shop/ShopSellers.jsx"));
const ShopSellerDetails = lazyPage(() => import("./pages/Shop/ShopSellerDetails.jsx"));
const ShopProducts = lazyPage(() => import("./pages/Shop/ShopProducts.jsx"));
const ShopSettingsPage = lazyPage(() => import("./pages/Shop/ShopSettings.jsx"));
const ShopCars = lazyPage(() => import("./pages/Shop/ShopCars.jsx"));
const DataAnalysis = lazyPage(() => import("./pages/DataAnalysis/DataAnalysis.jsx"));
const Sources = lazyPage(() => import("./pages/SourceConfigurator/Sources.jsx"));
const Businesses = lazyPage(() => import("./pages/BusinessManagement/Businesses.jsx"));
const AddBusiness = lazyPage(() => import("./pages/BusinessManagement/AddBusiness.jsx"));
const BusinessDetails = lazyPage(() => import("./pages/BusinessManagement/BusinessDetails.jsx"));
const Finance = lazyPage(() => import("./pages/Finance/Finance.jsx"));
const FinanceUsers = lazyPage(() => import("./pages/FinanceUsers/FinanceUsers.jsx"));
const HrUsers = lazyPage(() => import("./pages/HrUsers/HrUsers.jsx"));
const MoneyRequests = lazyPage(() => import("./pages/MoneyRequests/MoneyRequests.jsx"));
const PackageSales = lazyPage(() => import("./pages/PackageSales/PackageSales.jsx"));
const Refunds = lazyPage(() => import("./pages/Payments/Refunds.jsx"));
const MembershipPlans = lazyPage(() => import("./pages/Memberships/MembershipPlans.jsx"));
const CustomerMemberships = lazyPage(() => import("./pages/Memberships/CustomerMemberships.jsx"));
const AppSettings = lazyPage(() => import("./pages/AppSettings/AppSettings.jsx"));
const PaymentLedger = lazyPage(() => import("./pages/Payments/PaymentLedger.jsx"));
const FailedEvents = lazyPage(() => import("./pages/Payments/FailedEvents.jsx"));
const Partners = lazyPage(() => import("./pages/PartnerManagement/Partners.jsx"));
const PartnerDetails = lazyPage(() => import("./pages/PartnerManagement/PartnerDetails.jsx"));
const TechnicianLogs = lazyPage(() => import("./pages/TechnicianLogs/TechnicianLogs.jsx"));
const DispatcherLogs = lazyPage(() => import("./pages/DispatcherLogs/DispatcherLogs.jsx"));
const SupportTickets = lazyPage(() => import("./pages/SupportTickets/SupportTickets.jsx"));
const TicketDetails = lazyPage(() => import("./pages/SupportTickets/TicketDetails.jsx"));
const SOSInbox = lazyPage(() => import("./pages/SOSInbox/SOSInbox.jsx"));
const ServiceRequestsInbox = lazyPage(() => import("./pages/ServiceRequests/ServiceRequestsInbox.jsx"));
const Leads = lazyPage(() => import("./pages/LeadManagement/Leads.jsx"));
const AddNewLead = lazyPage(() => import("./pages/LeadManagement/AddNewLead.jsx"));
const LeadDetails = lazyPage(() => import("./pages/LeadManagement/LeadDetails.jsx"));
const ConvertLead = lazyPage(() => import("./pages/LeadManagement/ConvertLead.jsx"));
const Onboarding = lazyPage(() => import("./pages/Onboarding/Onboarding.jsx"));
const AddOnboardingCustomer = lazyPage(() => import("./pages/Onboarding/AddOnboardingCustomer.jsx"));
const OnboardingDetails = lazyPage(() => import("./pages/Onboarding/OnboardingDetails.jsx"));

const PrivacyPolicyPage = lazyPage(() => import("./pages/PrivacyPolicyPage.jsx"));
const TermsAndConditionsPage = lazyPage(() => import("./pages/TermsAndConditionsPage.jsx"));
const SupportPage = lazyPage(() => import("./pages/SupportPage.jsx"));
const AccountDeletionPage = lazyPage(() => import("./pages/AccountDeletionPage.jsx"));

function AdminShell() {
  return (
    <ProtectedRoute>
      {/* Inside one country before anything is shown. */}
      <MarketGate>
        <AdminLayout />
      </MarketGate>
    </ProtectedRoute>
  );
}

/** Head office: the countries compared, their settings and zones. No dispatch. */
function SuperApp({ token, location }) {
  return (
    <Routes>
      <Route
        path="/login"
        element={token ? <Navigate to="/" replace state={{ from: location }} /> : <Login />}
      />
      <Route element={token ? <SuperLayout /> : <Navigate to="/login" replace />}>
        <Route path="/" element={<SuperOverview />} />
        <Route path="/map" element={<SuperMap />} />
        <Route path="/operations" element={<SuperOperations />} />
        <Route path="/customers" element={<SuperCustomers />} />
        <Route path="/financials" element={<SuperFinancials />} />
        <Route path="/alerts" element={<SuperAlerts />} />
        <Route path="/today" element={<SuperHome />} />
        <Route path="/wall" element={<SuperWall />} />
        <Route path="/wall/scope" element={<WallScope />} />
        <Route path="/countries" element={<SuperCountries />} />
        <Route path="/zones" element={<SuperZones />} />
        <Route path="/activity" element={<SuperActivity />} />
        <Route path="/search" element={<SuperSearch />} />
        <Route path="/announcements" element={<SuperAnnouncements />} />
        <Route path="/health" element={<SuperHealth />} />
        <Route path="/tasks" element={<SuperTasks />} />
        <Route path="/help" element={<SuperHelp />} />
        <Route path="/country/:code" element={<SuperCountryPage />} />
        <Route path="/people" element={<SuperAccess />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  const token = useSelector((state) => state.auth.token);
  const location = useLocation();

  if (SHELL === "super") return <SuperApp token={token} location={location} />;

  return (
    <Routes>
      <Route
        path="/login"
        element={
          token ? (
            <Navigate to="/dashboard" replace state={{ from: location }} />
          ) : (
            <Login />
          )
        }
      />
      <Route element={<AdminShell />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/admin-management" element={<AdminManagement />} />
        <Route path="/admin-management/:id" element={<AdminDetails />} />
        <Route path="/live-map" element={<LiveMap />} />
        <Route path="/heat-map" element={<HeatMap />} />
        <Route path="/data-analysis" element={<DataAnalysis />} />
        <Route path="/clients" element={<ClientManagement />} />
        <Route path="/clients/:id" element={<ClientDetails />} />
        <Route path="/performance" element={<Performance />} />
        <Route path="/calls" element={<Calls />} />
        <Route path="/vehicle-makes" element={<VehicleMakes />} />
        <Route path="/vehicle-models" element={<VehicleModels />} />
        <Route path="/technicians" element={<Technicians />} />
        <Route path="/technicians/:id" element={<TechnicianDetails />} />
        <Route path="/vehicles" element={<Vehicles />} />
        <Route path="/vehicles/:id" element={<VehicleDetails />} />
        <Route path="/sources" element={<Sources />} />
        <Route path="/businesses" element={<Businesses />} />
        <Route path="/businesses/new" element={<AddBusiness />} />
        <Route path="/businesses/:id" element={<BusinessDetails />} />
        <Route path="/shop" element={<ShopOverview />} />
        <Route path="/shop/attention" element={<ShopAttention />} />
        <Route path="/shop/orders" element={<ShopOrders />} />
        <Route path="/shop/orders/new" element={<ShopNewOrder />} />
        <Route path="/shop/orders/:id" element={<ShopOrderDetails />} />
        <Route path="/shop/sellers" element={<ShopSellers />} />
        <Route path="/shop/sellers/:id" element={<ShopSellerDetails />} />
        <Route path="/shop/products" element={<ShopProducts />} />
        <Route path="/shop/settings" element={<ShopSettingsPage />} />
        <Route path="/shop/cars" element={<ShopCars />} />
        <Route path="/finance" element={<Finance />} />
        <Route path="/finance-users" element={<FinanceUsers />} />
        <Route path="/hr-users" element={<HrUsers />} />
        <Route path="/money-requests" element={<MoneyRequests />} />
        <Route path="/package-sales" element={<PackageSales />} />
        <Route path="/membership-plans" element={<MembershipPlans />} />
        <Route path="/customer-memberships" element={<CustomerMemberships />} />
        <Route path="/refunds" element={<Refunds />} />
        <Route path="/app-settings" element={<AppSettings />} />
        <Route path="/payment-ledger" element={<PaymentLedger />} />
        <Route path="/failed-events" element={<FailedEvents />} />
        <Route path="/partners" element={<Partners />} />
        <Route path="/partners/:id" element={<PartnerDetails />} />
        <Route path="/jobs" element={<Jobs />} />
        <Route path="/jobs/new" element={<AddNewJob />} />
        <Route path="/jobs/:id" element={<JobDetailsForId />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/leads/new" element={<AddNewLead />} />
        <Route path="/leads/:id/edit" element={<AddNewLead />} />
        <Route path="/leads/:id/convert" element={<ConvertLead />} />
        <Route path="/leads/:id" element={<LeadDetails />} />
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/onboarding/new" element={<AddOnboardingCustomer />} />
        <Route path="/onboarding/:id" element={<OnboardingDetails />} />
        <Route path="/sos" element={<SOSInbox />} />
        <Route path="/service-requests" element={<ServiceRequestsInbox />} />
        <Route path="/technician-logs" element={<TechnicianLogs />} />
        <Route path="/dispatcher-logs" element={<DispatcherLogs />} />
        <Route path="/support-tickets" element={<SupportTickets />} />
        <Route path="/support-tickets/:id" element={<TicketDetails />} />
      </Route>
      {/* Public Pages — No Auth Required */}
      <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
      <Route path="/terms-and-conditions" element={<TermsAndConditionsPage />} />
      <Route path="/support" element={<SupportPage />} />
      <Route path="/account-deletion" element={<AccountDeletionPage />} />
      <Route
        path="/account-deletion/customer"
        element={<AccountDeletionPage app="customer" />}
      />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default App;

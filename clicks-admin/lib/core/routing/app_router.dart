import 'package:flutter/material.dart';

import '../../features/admin_management/admin_detail_screen.dart';
import '../../features/admin_management/admins_screen.dart';
import '../../features/app_settings/app_settings_screen.dart';
import '../../features/businesses/add_business_screen.dart';
import '../../features/businesses/business_detail_screen.dart';
import '../../features/businesses/businesses_screen.dart';
import '../../features/clients/client_detail_screen.dart';
import '../../features/clients/clients_screen.dart';
import '../../features/country/choose_country_screen.dart';
import '../../features/dashboard/dashboard_screen.dart';
import '../../features/data_analysis/data_analysis_screen.dart';
import '../../features/finance/finance_screen.dart';
import '../../features/finance_users/finance_users_screen.dart';
import '../../features/heat_map/heat_map_screen.dart';
import '../../features/memberships/customer_memberships_screen.dart';
import '../../features/memberships/membership_plans_screen.dart';
import '../../features/money_requests/money_requests_screen.dart';
import '../../features/onboarding/add_onboarding_screen.dart';
import '../../features/onboarding/onboarding_detail_screen.dart';
import '../../features/onboarding/onboarding_screen.dart';
import '../../features/partners/partner_detail_screen.dart';
import '../../features/partners/partners_screen.dart';
import '../../features/payments/failed_events_screen.dart';
import '../../features/payments/payment_ledger_screen.dart';
import '../../features/payments/refunds_screen.dart';
import '../../features/performance/performance_screen.dart';
import '../../features/sources/sources_screen.dart';
import '../../features/support_tickets/support_tickets_screen.dart';
import '../../features/support_tickets/ticket_detail_screen.dart';
import '../../features/technician_logs/technician_logs_screen.dart';
import '../../features/technicians/technician_detail_screen.dart';
import '../../features/technicians/technicians_screen.dart';
import '../../features/vehicles/vehicle_detail_screen.dart';
import '../../features/vehicles/vehicle_makes_screen.dart';
import '../../features/vehicles/vehicle_models_screen.dart';
import '../../features/vehicles/vehicles_screen.dart';
import '../../features/auth/login_screen.dart';
import '../../features/jobs/edit_job_screen.dart';
import '../../features/jobs/job_detail_screen.dart';
import '../../features/jobs/jobs_screen.dart';
import '../../features/jobs/new_job_screen.dart';
import '../../features/leads/add_lead_screen.dart';
import '../../features/leads/convert_lead_screen.dart';
import '../../features/leads/lead_detail_screen.dart';
import '../../features/leads/leads_screen.dart';
import '../../features/live_map/live_map_screen.dart';
import '../../features/main/admin_shell.dart';
import '../../features/main/main_frame.dart';
import '../../features/main/more_screen.dart';
import '../../features/service_requests/service_requests_screen.dart';
import '../../features/sos/sos_screen.dart';
import '../../features/splash/splash_screen.dart';
import '../auth/admin_roles.dart';
import '../components/dispatch_ui.dart' show LeaveFormGuard;
import 'routes.dart';

/// Every page of the admin website, at the same paths. Anything else (old
/// links) lands on the person's home page.
class AppRouter {
  AppRouter._();

  static Route<dynamic> onGenerateRoute(RouteSettings settings) {
    final name = settings.name ?? Routes.splash;
    final args = settings.arguments;

    // Menu pages share one frame (see MainFrame).
    if (isMenuPath(name)) return MainFrameRoute(name);

    // A link with a search, as the website makes: /jobs?search=<text>.
    final uri = Uri.tryParse(name);
    if (uri != null && uri.path == Routes.jobs && uri.hasQuery) {
      return _shell(
        JobsScreen(initialSearch: uri.queryParameters['search'] ?? ''),
        name,
      );
    }
    // One technician's log: /technician-logs?technician=<id>.
    if (uri != null && uri.path == '/technician-logs' && uri.hasQuery) {
      return _shell(
        TechnicianLogsScreen(technicianId: uri.queryParameters['technician']),
        name,
      );
    }
    // Website links into the dispatch pages: /sos?status=<status>,
    // /service-requests?highlight=<booking id>, /live-map?tech=<technician id>.
    if (uri != null && uri.hasQuery) {
      final q = uri.queryParameters;
      if (uri.path == Routes.sos) {
        return _shell(SosScreen(initialStatus: q['status']), name);
      }
      if (uri.path == Routes.serviceRequests) {
        return _shell(
          ServiceRequestsScreen(initialHighlight: q['highlight']),
          name,
        );
      }
      if (uri.path == Routes.liveMap) {
        return _shell(LiveMapScreen(focusTechId: q['tech']), name);
      }
    }

    switch (name) {
      case Routes.splash:
        return _plain(const SplashScreen(), name);
      case Routes.login:
        return _plain(const LoginScreen(), name);
      case Routes.chooseCountry:
        return _plain(
          ChooseCountryScreen(
            switching: args is Map && args['switching'] == true,
          ),
          name,
        );
      case Routes.jobNew:
        // From an SOS: {'sos': <the SOS record>}.
        final sos =
            args is Map && args['sos'] is Map
                ? Map<String, dynamic>.from(args['sos'] as Map)
                : null;
        return _shell(
          NewJobScreen(sosData: sos),
          name,
          showTopBar: false,
          form: true,
        );
      case Routes.leadNew:
        // From a booking: the booking row.
        final booking = args is Map ? Map<String, dynamic>.from(args) : null;
        return _shell(
          AddLeadScreen(serviceRequestData: booking),
          name,
          showTopBar: false,
          form: true,
        );
    }
    return _fromPath(name);
  }

  static Route<dynamic> _fromPath(String path) {
    final jobEdit = RegExp(r'^/jobs/([^/]+)/edit$').firstMatch(path);
    if (jobEdit != null) {
      return _shell(
        EditJobScreen(jobId: jobEdit.group(1)!),
        path,
        showTopBar: false,
        form: true,
      );
    }
    final job = RegExp(r'^/jobs/([^/]+)$').firstMatch(path);
    if (job != null) return _shell(JobDetailScreen(jobId: job.group(1)!), path);

    final leadConvert = RegExp(r'^/leads/([^/]+)/convert$').firstMatch(path);
    if (leadConvert != null) {
      return _shell(
        ConvertLeadScreen(leadId: leadConvert.group(1)!),
        path,
        showTopBar: false,
        form: true,
      );
    }
    final leadEdit = RegExp(r'^/leads/([^/]+)/edit$').firstMatch(path);
    if (leadEdit != null) {
      return _shell(
        AddLeadScreen(leadId: leadEdit.group(1)!),
        path,
        showTopBar: false,
        form: true,
      );
    }
    final lead = RegExp(r'^/leads/([^/]+)$').firstMatch(path);
    if (lead != null) {
      return _shell(LeadDetailScreen(leadId: lead.group(1)!), path);
    }

    // Every other page of the admin website.
    // A link may carry a search part (/technician-logs?technician=<id>):
    // match the page on its path; the route keeps the full link.
    final page = _pages[path.split('?').first];
    if (page != null) return _shell(page(), path);
    if (path == '/onboarding/new') {
      return _shell(
        const AddOnboardingScreen(),
        path,
        showTopBar: false,
        form: true,
      );
    }
    if (path == '/businesses/new') {
      return _shell(
        const AddBusinessScreen(),
        path,
        showTopBar: false,
        form: true,
      );
    }
    for (final e in _detailPages.entries) {
      final m = RegExp(e.key).firstMatch(path);
      if (m != null) {
        return _shell(e.value(Uri.decodeComponent(m.group(1)!)), path);
      }
    }

    // Old links and unknown pages: the person's home page.
    final home = AdminRoles.homePathForRole(AdminRoles.currentRole());
    if (home == path) return _shell(const SosScreen(), Routes.sos);
    return onGenerateRoute(RouteSettings(name: home));
  }

  /// A menu page as the frame shows it (MainFrame).
  static Widget menuPage(String path) {
    final Widget page = switch (path) {
      Routes.sos => const SosScreen(),
      Routes.serviceRequests => const ServiceRequestsScreen(),
      Routes.jobs => const JobsScreen(),
      Routes.leads => const LeadsScreen(),
      Routes.liveMap => const LiveMapScreen(),
      Routes.more => const MoreScreen(),
      _ => _pages[path]?.call() ?? const SizedBox.shrink(),
    };
    final allowed = AdminRoles.canAccessPath(AdminRoles.currentRole(), path);
    return allowed ? page : const _NoAccess();
  }

  static final Map<String, Widget Function()> _pages = {
    '/dashboard': () => const DashboardScreen(),
    '/clients': () => const ClientsScreen(),
    '/onboarding': () => const OnboardingScreen(),
    '/support-tickets': () => const SupportTicketsScreen(),
    '/technicians': () => const TechniciansScreen(),
    '/vehicles': () => const VehiclesScreen(),
    '/vehicle-makes': () => const VehicleMakesScreen(),
    '/vehicle-models': () => const VehicleModelsScreen(),
    '/technician-logs': () => const TechnicianLogsScreen(),
    '/businesses': () => const BusinessesScreen(),
    '/partners': () => const PartnersScreen(),
    '/finance': () => const FinanceScreen(),
    '/money-requests': () => const MoneyRequestsScreen(),
    '/refunds': () => const RefundsScreen(),
    '/payment-ledger': () => const PaymentLedgerScreen(),
    '/finance-users': () => const FinanceUsersScreen(),
    '/membership-plans': () => const MembershipPlansScreen(),
    '/customer-memberships': () => const CustomerMembershipsScreen(),
    '/heat-map': () => const HeatMapScreen(),
    '/data-analysis': () => const DataAnalysisScreen(),
    '/performance': () => const PerformanceScreen(),
    '/admin-management': () => const AdminsScreen(),
    '/app-settings': () => const AppSettingsScreen(),
    '/sources': () => const SourcesScreen(),
    '/failed-events': () => const FailedEventsScreen(),
  };

  static final Map<String, Widget Function(String id)> _detailPages = {
    r'^/clients/([^/]+)$': (id) => ClientDetailScreen(clientId: id),
    r'^/onboarding/([^/]+)$': (id) => OnboardingDetailScreen(onboardingId: id),
    r'^/support-tickets/([^/]+)$': (id) => TicketDetailScreen(ticketId: id),
    r'^/technicians/([^/]+)$': (id) => TechnicianDetailScreen(technicianId: id),
    r'^/vehicles/([^/]+)$': (id) => VehicleDetailScreen(vehicleId: id),
    r'^/businesses/([^/]+)$': (id) => BusinessDetailScreen(businessId: id),
    r'^/partners/([^/]+)$': (id) => PartnerDetailScreen(partnerId: id),
    r'^/admin-management/([^/]+)$': (id) => AdminDetailScreen(adminId: id),
  };

  static MaterialPageRoute<dynamic> _plain(Widget child, String name) {
    return MaterialPageRoute(
      settings: RouteSettings(name: name),
      builder: (_) => child,
    );
  }

  /// [form]: a page with fields to fill; leaving it asks first.
  static MaterialPageRoute<dynamic> _shell(
    Widget child,
    String path, {
    bool showTopBar = true,
    bool form = false,
  }) {
    final allowed = AdminRoles.canAccessPath(AdminRoles.currentRole(), path);
    return MaterialPageRoute(
      settings: RouteSettings(name: path),
      builder:
          (_) => AdminShell(
            currentPath: path.split('?').first,
            showTopBar: showTopBar,
            showTabBar: !form,
            child:
                allowed
                    ? (form ? LeaveFormGuard(child: child) : child)
                    : const _NoAccess(),
          ),
    );
  }
}

class _NoAccess extends StatelessWidget {
  const _NoAccess();

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Padding(
        padding: EdgeInsets.all(24),
        child: Text(
          'Your role cannot open this page.',
          textAlign: TextAlign.center,
        ),
      ),
    );
  }
}

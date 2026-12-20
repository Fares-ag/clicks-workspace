import '../helper/cache_helper.dart';
import '../navigation/admin_nav_config.dart';
import 'staff_countries.dart';

/// Roles: the same rules as clicks-interface/src/utils/adminRoles.js, so a
/// person sees the same pages in the app as on the admin website.
class AdminRoles {
  AdminRoles._();

  /// Runs one country (server: rbac.js COUNTRY_GM); full access there.
  static const countryGm = 'Country GM';

  static const fullAdminRoles = ['Super Admin', 'Admin', countryGm];

  /// Dispatch / call-centre work without admin setup.
  static const opsRoles = [
    'Super Admin',
    'Admin',
    countryGm,
    'Job Dispatcher',
    'Coordinator',
    'Call Center Agent',
  ];

  /// Onboards existing customers into the app and answers support tickets.
  static const supportSpecialist = 'Mobile Support Specialist';
  static const supportSpecialistPrefixes = ['/onboarding', '/support-tickets'];

  /// Pages for full admins only.
  static const fullAdminOnlyPrefixes = [
    '/admin-management',
    '/heat-map',
    '/performance',
    '/sources',
    '/businesses',
    '/finance-users',
    '/partners',
    '/vehicle-makes',
    '/vehicle-models',
    '/technician-logs',
    '/data-analysis',
    '/app-settings',
    '/refunds',
    '/payment-ledger',
    '/money-requests',
    '/failed-events',
    '/membership-plans',
    '/customer-memberships',
  ];

  /// Pages an ops role (Job Dispatcher and the like) may open.
  static const opsAllowedPrefixes = [
    '/dashboard',
    '/technicians',
    '/vehicles',
    '/live-map',
    '/jobs',
    '/leads',
    '/sos',
    '/service-requests',
    '/clients',
    '/support-tickets',
  ];

  /// The signed-in person's role in the country the app works in (a login
  /// may be Admin in one country and Job Dispatcher in another); the
  /// profile's own role when the country list says nothing (Super Admin,
  /// an older server).
  static String? currentRole() =>
      StaffCountries.currentRole() ??
      CacheHelper.getUserProfileSync()?['role']?.toString();

  static bool get currentIsFullAdmin => isFullAdmin(currentRole());

  static bool isFullAdmin(String? role) =>
      role != null && fullAdminRoles.contains(role);

  static bool isOpsRole(String? role) =>
      role != null && opsRoles.contains(role);

  static bool isSupportSpecialist(String? role) => role == supportSpecialist;

  /// May this person sign in to the app at all?
  static bool canUseApp(String? role) =>
      isOpsRole(role) || isSupportSpecialist(role);

  /// Where a person lands after sign-in, and where a refused page sends
  /// them. Dispatch roles start on the SOS inbox, as before.
  static String homePathForRole(String? role) {
    if (isSupportSpecialist(role)) return '/onboarding';
    if (isFullAdmin(role)) return '/dashboard';
    return '/sos';
  }

  static bool canAccessPath(String? role, String pathname) {
    if (role == null || role.isEmpty) return false;
    if (isFullAdmin(role)) return true;
    final path = pathname.split('?').first;
    // The app's own More page (profile, Logout, the pages that are not tabs).
    if (path == '/more') return canUseApp(role);
    if (isSupportSpecialist(role)) {
      return supportSpecialistPrefixes.any(path.startsWith);
    }
    if (!isOpsRole(role)) return false;
    if (fullAdminOnlyPrefixes.any(path.startsWith)) return false;
    return opsAllowedPrefixes.any(path.startsWith);
  }

  static List<AdminNavItem> filterNavItems(
    List<AdminNavItem> items,
    String? role,
  ) {
    return items.where((item) => canAccessPath(role, item.path)).toList();
  }

  /// Menu groups that still hold a page this role can open.
  static List<AdminNavSection> filterNavSections(
    List<AdminNavSection> sections,
    String? role,
  ) {
    return [
      for (final s in sections)
        if (filterNavItems(s.items, role).isNotEmpty)
          AdminNavSection(
            id: s.id,
            label: s.label,
            items: filterNavItems(s.items, role),
          ),
    ];
  }

  static String displayName(String? role) => role ?? 'Unknown';
}

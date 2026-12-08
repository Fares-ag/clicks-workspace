/// The app's menu: the admin website's sidebar (AdminSidebar.jsx), with the
/// same groups, names, icons and order. Each person sees only the pages
/// their role may open (AdminRoles.filterNavSections).
class AdminNavItem {
  const AdminNavItem({
    required this.label,
    required this.iconAsset,
    required this.path,
    this.badge,
    this.moduleId,
  });

  final String label;
  final String iconAsset;
  final String path;
  final String? badge;
  final String? moduleId;
}

class AdminNavSection {
  const AdminNavSection({required this.id, this.label, required this.items});

  final String id;

  /// Null for a group shown without a heading (Dashboard).
  final String? label;
  final List<AdminNavItem> items;
}

const _icons = 'assets/icons/nav';

const kAdminNavSections = <AdminNavSection>[
  AdminNavSection(
    id: 'home',
    items: [
      AdminNavItem(
        label: 'Dashboard',
        iconAsset: '$_icons/layout-dashboard.svg',
        path: '/dashboard',
      ),
    ],
  ),
  AdminNavSection(
    id: 'dispatch',
    label: 'Dispatch',
    items: [
      AdminNavItem(
        label: 'SOS Inbox',
        iconAsset: '$_icons/siren.svg',
        path: '/sos',
        badge: 'sos',
        moduleId: 'sos',
      ),
      AdminNavItem(
        label: 'Service Requests',
        iconAsset: '$_icons/clipboard-list.svg',
        path: '/service-requests',
        badge: 'service',
        moduleId: 'service-requests',
      ),
      AdminNavItem(
        label: 'Job Management',
        iconAsset: '$_icons/briefcase.svg',
        path: '/jobs',
        moduleId: 'jobs',
      ),
      AdminNavItem(
        label: 'Leads',
        iconAsset: '$_icons/target.svg',
        path: '/leads',
        badge: 'leads',
        moduleId: 'leads',
      ),
      AdminNavItem(
        label: 'Live Map',
        iconAsset: '$_icons/map-pinned.svg',
        path: '/live-map',
        moduleId: 'live-map',
      ),
    ],
  ),
  AdminNavSection(
    id: 'customers',
    label: 'Customers',
    items: [
      AdminNavItem(
        label: 'Clients',
        iconAsset: '$_icons/user-round.svg',
        path: '/clients',
      ),
      AdminNavItem(
        label: 'Customer Onboarding',
        iconAsset: '$_icons/user-plus.svg',
        path: '/onboarding',
      ),
      AdminNavItem(
        label: 'Support Tickets',
        iconAsset: '$_icons/life-buoy.svg',
        path: '/support-tickets',
      ),
    ],
  ),
  AdminNavSection(
    id: 'team',
    label: 'Team',
    items: [
      AdminNavItem(
        label: 'Technician Management',
        iconAsset: '$_icons/hard-hat.svg',
        path: '/technicians',
      ),
      AdminNavItem(
        label: 'Vehicle Management',
        iconAsset: '$_icons/truck.svg',
        path: '/vehicles',
      ),
      AdminNavItem(
        label: 'Technician Logs',
        iconAsset: '$_icons/scroll-text.svg',
        path: '/technician-logs',
      ),
    ],
  ),
  AdminNavSection(
    id: 'partners',
    label: 'Partners',
    items: [
      AdminNavItem(
        label: 'Business Management',
        iconAsset: '$_icons/building-2.svg',
        path: '/businesses',
      ),
      AdminNavItem(
        label: 'Partner Management',
        iconAsset: '$_icons/handshake.svg',
        path: '/partners',
      ),
    ],
  ),
  AdminNavSection(
    id: 'finance',
    label: 'Finance',
    items: [
      AdminNavItem(
        label: 'Finance',
        iconAsset: '$_icons/landmark.svg',
        path: '/finance',
      ),
      AdminNavItem(
        label: 'Money Requests',
        iconAsset: '$_icons/hand-coins.svg',
        path: '/money-requests',
        badge: 'money',
      ),
      AdminNavItem(
        label: 'Refunds',
        iconAsset: '$_icons/banknote-arrow-down.svg',
        path: '/refunds',
      ),
      AdminNavItem(
        label: 'Payment Ledger',
        iconAsset: '$_icons/book-open-text.svg',
        path: '/payment-ledger',
      ),
      AdminNavItem(
        label: 'Finance Users',
        iconAsset: '$_icons/user-cog.svg',
        path: '/finance-users',
      ),
      AdminNavItem(
        label: 'Membership Packages',
        iconAsset: '$_icons/package.svg',
        path: '/membership-plans',
      ),
      AdminNavItem(
        label: 'Customer Memberships',
        iconAsset: '$_icons/id-card.svg',
        path: '/customer-memberships',
      ),
    ],
  ),
  AdminNavSection(
    id: 'reports',
    label: 'Reports',
    items: [
      AdminNavItem(
        label: 'Heat Map',
        iconAsset: '$_icons/flame.svg',
        path: '/heat-map',
      ),
      AdminNavItem(
        label: 'Data Analysis',
        iconAsset: '$_icons/chart-column.svg',
        path: '/data-analysis',
      ),
      AdminNavItem(
        label: 'Performance',
        iconAsset: '$_icons/gauge.svg',
        path: '/performance',
      ),
    ],
  ),
  AdminNavSection(
    id: 'setup',
    label: 'Setup',
    items: [
      AdminNavItem(
        label: 'Admin Management',
        iconAsset: '$_icons/shield-user.svg',
        path: '/admin-management',
      ),
      AdminNavItem(
        label: 'App Settings',
        iconAsset: '$_icons/settings.svg',
        path: '/app-settings',
      ),
      AdminNavItem(
        label: 'Source Configurator',
        iconAsset: '$_icons/sliders-horizontal.svg',
        path: '/sources',
      ),
      AdminNavItem(
        label: 'Failed Events',
        iconAsset: '$_icons/triangle-alert.svg',
        path: '/failed-events',
      ),
    ],
  ),
];

/// Every menu page, in menu order.
final kAdminNavItems = <AdminNavItem>[
  for (final s in kAdminNavSections) ...s.items,
];

/// Titles of pages that are not in the menu (details, forms).
const _subPageTitles = <String, String>{
  r'^/more$': 'More',
  r'^/jobs/new$': 'Add New Job',
  r'^/jobs/[^/]+/edit$': 'Edit Job',
  r'^/leads/new$': 'Add Lead',
  r'^/leads/[^/]+/edit$': 'Edit Lead',
  r'^/leads/[^/]+/convert$': 'Convert Lead',
  r'^/jobs/[^/]+$': 'Job Details',
  r'^/leads/[^/]+$': 'Lead Details',
  r'^/clients/[^/]+$': 'Client Details',
  r'^/onboarding/new$': 'Add Customer',
  r'^/onboarding/[^/]+$': 'Onboarding Details',
  r'^/support-tickets/[^/]+$': 'Ticket Details',
  r'^/technicians/[^/]+$': 'Technician Details',
  r'^/vehicles/[^/]+$': 'Vehicle Details',
  r'^/vehicle-makes$': 'Vehicle Makes',
  r'^/vehicle-models$': 'Vehicle Models',
  r'^/businesses/new$': 'Add Business',
  r'^/businesses/[^/]+$': 'Business Details',
  r'^/partners/[^/]+$': 'Partner Details',
  r'^/admin-management/[^/]+$': 'Admin Details',
};

String titleForPath(String path) {
  for (final e in _subPageTitles.entries) {
    if (RegExp(e.key).hasMatch(path)) return e.value;
  }
  for (final item in kAdminNavItems) {
    if (path == item.path || path.startsWith('${item.path}/')) {
      return item.label;
    }
  }
  return 'Sanad Admin';
}

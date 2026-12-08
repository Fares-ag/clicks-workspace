import 'package:flutter_test/flutter_test.dart';

import 'package:clicks_admin/core/auth/admin_roles.dart';
import 'package:clicks_admin/core/navigation/admin_nav_config.dart';

// The rules must match clicks-interface/src/utils/adminRoles.js.
void main() {
  test('ops roles and the support specialist may use the app', () {
    for (final role in [
      'Super Admin',
      'Admin',
      'Country GM',
      'Job Dispatcher',
      'Coordinator',
      'Call Center Agent',
      'Mobile Support Specialist',
    ]) {
      expect(AdminRoles.canUseApp(role), isTrue, reason: role);
    }
    for (final role in ['Finance', '', null]) {
      expect(AdminRoles.canUseApp(role), isFalse, reason: '$role');
    }
    expect(AdminRoles.isOpsRole('Mobile Support Specialist'), isFalse);
  });

  test('full admins match the server (rbac.js FULL_ACCESS)', () {
    expect(AdminRoles.isFullAdmin('Super Admin'), isTrue);
    expect(AdminRoles.isFullAdmin('Admin'), isTrue);
    expect(AdminRoles.isFullAdmin('Country GM'), isTrue);
    expect(AdminRoles.isFullAdmin('Job Dispatcher'), isFalse);
  });

  test('full admins open every page', () {
    for (final item in kAdminNavItems) {
      expect(
        AdminRoles.canAccessPath('Admin', item.path),
        isTrue,
        reason: item.path,
      );
    }
  });

  test('a dispatcher opens the ops pages, not the admin-only ones', () {
    const role = 'Job Dispatcher';
    for (final path in [
      '/dashboard',
      '/sos',
      '/service-requests',
      '/leads/abc/convert',
      '/jobs/abc/edit',
      '/live-map',
      '/clients/abc',
      '/technicians',
      '/vehicles/abc',
      '/support-tickets',
    ]) {
      expect(AdminRoles.canAccessPath(role, path), isTrue, reason: path);
    }
    for (final path in [
      '/finance',
      '/refunds',
      '/money-requests',
      '/vehicle-makes',
      '/technician-logs',
      '/app-settings',
      '/admin-management',
      '/onboarding',
    ]) {
      expect(AdminRoles.canAccessPath(role, path), isFalse, reason: path);
    }
    expect(AdminRoles.canAccessPath('Finance', '/sos'), isFalse);
  });

  test('the support specialist opens only onboarding and tickets', () {
    const role = 'Mobile Support Specialist';
    expect(AdminRoles.canAccessPath(role, '/onboarding/new'), isTrue);
    expect(AdminRoles.canAccessPath(role, '/support-tickets/abc'), isTrue);
    expect(AdminRoles.canAccessPath(role, '/sos'), isFalse);
    expect(AdminRoles.canAccessPath(role, '/dashboard'), isFalse);
    expect(AdminRoles.homePathForRole(role), '/onboarding');
  });

  test('home pages', () {
    expect(AdminRoles.homePathForRole('Super Admin'), '/dashboard');
    expect(AdminRoles.homePathForRole('Job Dispatcher'), '/sos');
  });

  test(
    "a dispatcher's menu: Dashboard, dispatch, then the rest, website order",
    () {
      final sections = AdminRoles.filterNavSections(
        kAdminNavSections,
        'Coordinator',
      );
      expect(sections.map((s) => s.id).toList(), [
        'home',
        'dispatch',
        'customers',
        'team',
      ]);
      expect(sections[1].items.map((i) => i.path).toList(), [
        '/sos',
        '/service-requests',
        '/jobs',
        '/leads',
        '/live-map',
      ]);
      expect(sections[2].items.map((i) => i.path).toList(), [
        '/clients',
        '/support-tickets',
      ]);
      expect(sections[3].items.map((i) => i.path).toList(), [
        '/technicians',
        '/vehicles',
      ]);
    },
  );
}

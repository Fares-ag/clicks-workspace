/// Admin Management: endpoints and rules, as on the website
/// (pages/AdminManagement, components/AddAdminModal + EditAdminModal,
/// store/adminApi.js) and the server (controllers/adminController.js).
library;

import '../../core/auth/admin_roles.dart';
import '../../core/helper/cache_helper.dart';

class AdminApi {
  AdminApi._();

  static const list = '/admins';
  static String one(String id) => '/admins/$id';
  static String status(String id) => '/admins/$id/status';
  static String uploadProfile(String id) => '/admins/$id/upload-profile';
}

const superAdminRole = 'Super Admin';

/// The roles the website offers when adding or editing an admin.
const adminRoleOptions = [
  'Admin',
  superAdminRole,
  'Job Dispatcher',
  'Coordinator',
  'Call Center Agent',
  'Mobile Support Specialist',
];

/// Roles only a Super Admin may give (server: HEAD_OFFICE_ROLES).
const headOfficeRoles = {superAdminRole, AdminRoles.countryGm};

bool get currentIsSuperAdmin => AdminRoles.currentRole() == superAdminRole;

String? currentAdminId() {
  final p = CacheHelper.getUserProfileSync();
  return (p?['_id'] ?? p?['id'])?.toString();
}

/// Roles this person may pick. The server refuses Super Admin (and
/// Country GM) from anyone but a Super Admin; an unchanged role is allowed.
List<String> roleChoices({required bool bySuperAdmin, String? currentRole}) {
  final roles = [
    for (final r in adminRoleOptions)
      if (bySuperAdmin || !headOfficeRoles.contains(r)) r,
  ];
  final keep = currentRole?.trim() ?? '';
  if (keep.isNotEmpty && !roles.contains(keep)) roles.add(keep);
  return roles;
}

String adminName(Map<String, dynamic> a) {
  final name = '${a['firstName'] ?? ''} ${a['lastName'] ?? ''}'.trim();
  return name.isEmpty ? (a['email']?.toString() ?? 'Admin') : name;
}

String adminInitials(Map<String, dynamic> a) {
  final f = (a['firstName'] ?? '').toString().trim();
  final l = (a['lastName'] ?? '').toString().trim();
  final s = '${f.isEmpty ? '' : f[0]}${l.isEmpty ? '' : l[0]}'.toUpperCase();
  return s.isEmpty ? '?' : s;
}

/// The server stores `profilePicture`; the website reads `profileImage`.
String? adminPhotoUrl(Map<String, dynamic> a) {
  final url = (a['profilePicture'] ?? a['profileImage'])?.toString() ?? '';
  return url.startsWith('http') ? url : null;
}

/// Same rule as the website: 8+ characters, a number and a special character.
String? passwordError(String password) {
  if (password.isEmpty) {
    return 'Please enter password.\nPassword must be at least 8 characters, '
        'including numbers and special characters.';
  }
  if (password.length < 8 ||
      !RegExp(r'\d').hasMatch(password) ||
      !RegExp(r'[!@#$%^&*(),.?":{}|<>]').hasMatch(password)) {
    return 'Password must be at least 8 characters, including numbers and '
        'special characters.';
  }
  return null;
}

String? confirmPasswordError(String password, String confirm) {
  if (confirm.isEmpty) return 'Confirm Password required.';
  if (password.isNotEmpty && password != confirm) {
    return 'Passwords do not match.';
  }
  return null;
}

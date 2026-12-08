import 'package:intl/intl.dart';

import '../../core/helper/qatar_date.dart';

/// Addresses of the technician API, as the website's store/technicianApi.js.
class TechApi {
  TechApi._();

  static const technicians = '/technicians';
  static const avatars = '/technicians/avatars';
  static const roster = '/technicians/assignment-roster';

  static String technician(String id) => '/technicians/$id';
  static String files(String id) => '/technicians/$id/files';
  static String stats(String id) => '/technicians/$id/stats';
  static String recentJobs(String id) => '/technicians/$id/recent-jobs';
  static String settlements(String id) => '/technicians/$id/settlements';
  static String settle(String id) => '/technicians/$id/settle-balance';
  static String uploadDocuments(String id) =>
      '/technicians/$id/upload-documents';
  static String assignVehicle(String id) => '/technicians/$id/assign-vehicle';
  static String toggleActive(String id) => '/technicians/$id/toggle-active';
}

/// A field of a record as trimmed text ('' when missing).
String txt(Map? m, String key) {
  final v = m?[key];
  if (v == null) return '';
  final s = v.toString().trim();
  return s == 'null' ? '' : s;
}

String techName(Map? t, {String fallback = 'Technician'}) {
  final name = '${txt(t, 'firstName')} ${txt(t, 'lastName')}'.trim();
  return name.isEmpty ? fallback : name;
}

String techId(Map? t) =>
    txt(t, '_id').isNotEmpty ? txt(t, '_id') : txt(t, 'id');

/// "Camry - 123456", as the website's vehicle dropdown.
String vehicleLabel(dynamic v) {
  if (v is! Map) return '';
  final model =
      v['model'] is Map ? txt(v['model'] as Map, 'modelName') : txt(v, 'model');
  return '$model - ${txt(v, 'plateNumber')}';
}

/// "QR 1,234" as the website writes a cash balance.
String qr(num? value) {
  final v = value ?? 0;
  return 'QR ${NumberFormat('#,##0.##').format(v)}';
}

num? toNum(dynamic v) {
  if (v is num) return v;
  return num.tryParse('${v ?? ''}'.replaceAll(',', ''));
}

/// The calendar day of an expiry date ("2026-12-31"), or ''.
String dayOf(dynamic raw) {
  final s = '${raw ?? ''}'.trim();
  if (s.length < 10 || s == 'null') return '';
  return s.substring(0, 10);
}

/// True while the expiry day has not passed (today still counts).
bool stillValid(dynamic raw, {DateTime? now}) {
  final day = QatarDate.parseLocalDate(dayOf(raw));
  if (day == null) return false;
  final n = now ?? DateTime.now();
  return !day.isBefore(DateTime(n.year, n.month, n.day));
}

/// The four document scans, with the labels the website uses.
const kDocumentLabels = {
  'workPermitFront': 'Work Permit Front',
  'workPermitBack': 'Work Permit Back',
  'drivingLicenseFront': 'Drivers License Front',
  'drivingLicenseBack': 'Drivers License Back',
};

/// The amount inside a server money string ("QR -200", "EGP 1,200").
num? amountOf(dynamic money) {
  if (money is num) return money;
  final s = '${money ?? ''}'
      .replaceFirst(RegExp(r'^[A-Za-z.]+\s*'), '')
      .replaceAll(',', '');
  return num.tryParse(s);
}

/// Website rule for a technician password.
bool strongPassword(String p) =>
    p.length >= 8 &&
    RegExp(r'\d').hasMatch(p) &&
    RegExp(r'[!@#$%^&*(),.?":{}|<>]').hasMatch(p);

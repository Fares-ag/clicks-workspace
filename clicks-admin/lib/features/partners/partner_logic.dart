import 'package:intl/intl.dart';

import '../../core/auth/staff_countries.dart';

/// Pure helpers for the Businesses, Partners and Sources pages (tested in
/// test/partners_test.dart).

final _whole = NumberFormat('#,##0');
final _cents = NumberFormat('#,##0.00');

double numOf(dynamic v) {
  if (v is num) return v.toDouble();
  return double.tryParse('${v ?? ''}'.trim()) ?? 0;
}

/// `1,234.50` (or `10,000` for a whole amount), as the website shows it.
String amount(dynamic v) {
  final n = numOf(v);
  return n == n.roundToDouble() ? _whole.format(n) : _cents.format(n);
}

/// `QAR 1,234.50`, in the currency of the country the app works in.
String money(dynamic v) => withCurrency(amount(v));

/// Text box value for a number: `10000`, `12.5`, or empty.
String numText(dynamic v) {
  if (v == null || '$v'.trim().isEmpty) return '';
  final n = numOf(v);
  return n == n.roundToDouble() ? n.toInt().toString() : n.toString();
}

String capitalize(String s) =>
    s.isEmpty ? s : '${s[0].toUpperCase()}${s.substring(1)}';

/// Business cut as on the website: "Revenue 10%" / "Profit 12.5%".
String formatCut(Map<String, dynamic> b) {
  final type = b['cutType'] == 'profit' ? 'Profit' : 'Revenue';
  final pct = numText(b['cutPercent']);
  return '$type ${pct.isEmpty ? '0' : pct}%';
}

/// Partner status → the status pill colour to borrow.
String partnerPillStatus(String status) {
  switch (status) {
    case 'active':
      return 'active';
    case 'capped':
      return 'on_hold';
    case 'frozen':
      return 'claimed';
    default:
      return 'inactive';
  }
}

String withdrawalTypeLabel(String? type) {
  if (type == 'investment') return 'Investment';
  if (type == 'both') return 'Both';
  return 'Earnings';
}

/// Website ladder: investment + period × profit per period.
double formulaCap({
  required double investment,
  required double profitPerPeriod,
  required int period,
}) => investment + period * profitPerPeriod;

/// Period end = start + [months] calendar months (JS `setMonth` rules:
/// 31 Jan + 1 month rolls into March).
DateTime periodEnd(DateTime start, int months) =>
    DateTime(start.year, start.month + months, start.day);

/// Share of the period cap reached, 0–100.
double capPercent(dynamic accrued, dynamic cap) {
  final c = numOf(cap);
  if (c <= 0) return 0;
  final p = numOf(accrued) / c * 100;
  return p > 100 ? 100 : (p < 0 ? 0 : p);
}

/// Sources the website hides (clicks-shared/utils/systemSources.js).
bool isHiddenSourceName(String? name) =>
    (name ?? '').trim().toLowerCase() == 'historical import';

/// Website search on Sources: main name or any sub-source name contains it.
List<Map<String, dynamic>> filterSources(
  List<Map<String, dynamic>> sources,
  String query,
) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return sources;
  return sources.where((s) {
    if ('${s['mainSourceName'] ?? ''}'.toLowerCase().contains(q)) return true;
    final subs = s['subSources'];
    return subs is List &&
        subs.any(
          (sub) =>
              sub is Map && '${sub['name'] ?? ''}'.toLowerCase().contains(q),
        );
  }).toList();
}

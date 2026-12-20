import 'package:intl/intl.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';

/// Endpoints and small shared helpers of the two membership pages.
/// Mirrors store/membershipPlanApi.js and store/customerMembershipApi.js.
class MembershipApi {
  MembershipApi._();

  static const plans = '/subscription-plans';
  static const planMeta = '/subscription-plans/meta';
  static String plan(String id) => '/subscription-plans/$id';

  /// The website asks for every package at once (limit 100); the same query
  /// here shares the read memory between the packages page and Grant.
  static const plansQuery = {'limit': 100};

  static const subscriptions = '/customer-subscriptions';
  static String subscription(String id) => '/customer-subscriptions/$id';
  static String extend(String id) => '/customer-subscriptions/$id/extend';
  static String cancel(String id) => '/customer-subscriptions/$id/cancel';
  static String refund(String id) => '/customer-subscriptions/$id/refund';
  static String usage(String id) => '/customer-subscriptions/$id/usage';

  static const customerVehicles = '/customer-vehicles';

  /// The packages, as this session last saw them (or empty).
  static List<Map<String, dynamic>> rememberedPlans() =>
      plansFrom(DioHelper.remembered(plans, query: plansQuery)?.data);

  static List<Map<String, dynamic>> plansFrom(dynamic data) {
    final list = data is Map ? data['plans'] : null;
    if (list is! List) return const [];
    return list
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
  }
}

final _money = NumberFormat('#,##0.00', 'en_US');

/// `QAR 1,234.50`, in the currency of the country the app works in.
String qar(dynamic amount) {
  final n = amount is num ? amount : num.tryParse('${amount ?? ''}');
  if (n == null || !n.isFinite) return withCurrency('—');
  return withCurrency(_money.format(n));
}

String str(dynamic v) => (v ?? '').toString().trim();

Map<String, dynamic> mapOf(dynamic v) =>
    v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

List<Map<String, dynamic>> listOfMaps(dynamic v) =>
    v is List
        ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : const [];

String plural(int n, String word) => '$n $word${n == 1 ? '' : 's'}';

String intervalLabel(dynamic interval) =>
    interval == 'year' ? 'Yearly' : 'Monthly';

// --- Customer memberships (membershipUi.jsx) -------------------------------

const membershipStatusLabels = {
  'active': 'Active',
  'pending_payment': 'Pending payment',
  'expired': 'Expired',
  'cancelled': 'Cancelled',
  'paid_duplicate': 'Paid duplicate',
};

String membershipStatusLabel(String status) =>
    membershipStatusLabels[status] ?? (status.isEmpty ? '—' : status);

/// The colour of the pill: the website's tones mapped to StatusPill's.
String membershipStatusTone(String status) {
  switch (status) {
    case 'pending_payment':
      return 'pending';
    case 'paid_duplicate':
      return 'on_hold';
    default:
      return status;
  }
}

String customerLabel(Map<String, dynamic> row) {
  final c = mapOf(row['customer']);
  if (c.isEmpty) return '—';
  final name = str(c['name']);
  if (name.isNotEmpty) return name;
  final phone = str(c['phone']);
  return phone.isEmpty ? '—' : phone;
}

String plateLabel(Map<String, dynamic> row) {
  final plate = str(mapOf(row['vehicle'])['plate']);
  return plate.isEmpty ? '—' : plate;
}

String vehicleLabel(Map<String, dynamic> v) {
  if (v.isEmpty) return '—';
  final car = [
    v['make'],
    v['model'],
    v['year'],
  ].map(str).where((s) => s.isNotEmpty).join(' ');
  final parts = [str(v['plate']), car].where((s) => s.isNotEmpty).toList();
  return parts.isEmpty ? 'Vehicle' : parts.join(' · ');
}

/// The usage counters a membership has: one per included item.
List<String> usageBuckets(Map<String, dynamic> sub) {
  return listOfMaps(sub['included'])
      .map((inc) {
        final types = inc['serviceTypes'];
        final first = types is List && types.isNotEmpty ? types.first : '';
        final b = str(inc['bucket']);
        return b.isNotEmpty ? b : str(first);
      })
      .where((b) => b.isNotEmpty)
      .toList();
}

int usedFor(Map<String, dynamic> sub, String bucket) {
  for (final u in listOfMaps(sub['usage'])) {
    if (u['bucket'] == bucket || u['serviceType'] == bucket) {
      final used = u['used'];
      return used is num ? used.toInt() : int.tryParse('$used') ?? 0;
    }
  }
  return 0;
}

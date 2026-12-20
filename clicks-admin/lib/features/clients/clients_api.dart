import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/dispatch_ui.dart';

/// Endpoints of the Clients pages (website: store/customerApi.js and
/// store/customerMembershipApi.js).
class ClientsApi {
  ClientsApi._();

  /// ?page&limit&search (phone in any shape, name, email or client ID)
  /// &status=Active|Inactive. Answers { customers, total }.
  static const customers = '/customers';
  static String customer(String id) => '/customers/$id';

  /// The client's cars (full admins only). Answers { vehicles }.
  static String garage(String id) => '/customers/$id/vehicles';

  /// ?customer_id&limit. Answers { subscriptions, total } (full admins only).
  static const memberships = '/customer-subscriptions';
  static String membership(String id) => '/customer-subscriptions/$id';
  static String membershipExtend(String id) =>
      '/customer-subscriptions/$id/extend';
  static String membershipCancel(String id) =>
      '/customer-subscriptions/$id/cancel';
  static String membershipRefund(String id) =>
      '/customer-subscriptions/$id/refund';
  static String membershipUsage(String id) =>
      '/customer-subscriptions/$id/usage';

  /// Packages for "Grant membership". Answers { plans }.
  static const plans = '/subscription-plans';

  /// `?search=phone`: the jobs list, searched by the client's phone.
  static const jobs = '/jobs';
}

String clientText(Map<String, dynamic>? m, String key) {
  final v = m?[key];
  if (v == null) return '';
  final s = v.toString().trim();
  return s == 'null' ? '' : s;
}

String clientName(Map<String, dynamic> c) {
  final name =
      '${clientText(c, 'first_name')} ${clientText(c, 'last_name')}'.trim();
  return name;
}

bool clientIsActive(Map<String, dynamic> c) =>
    clientText(c, 'status') == 'Active';

/// The website's words: "Active", or "Blocked" for Inactive.
String clientStatusLabel(Map<String, dynamic> c) =>
    clientIsActive(c) ? 'Active' : 'Blocked';

final _money = NumberFormat('#,##0.00', 'en_US');

/// `QAR 1,234.50`, in the currency of the country the app works in.
String formatQar(dynamic raw) {
  final n = raw is num ? raw : num.tryParse('${raw ?? ''}') ?? 0;
  return withCurrency(_money.format(n));
}

/// Blocks or unblocks a client after asking, as the website does. Only a
/// full admin may (the server refuses anyone else). Returns true when the
/// status changed.
Future<bool> toggleClientBlock(
  BuildContext context,
  Map<String, dynamic> client,
) async {
  if (!AdminRoles.currentIsFullAdmin) return false;
  final id = clientText(client, '_id');
  if (id.isEmpty) return false;
  final blocking = clientIsActive(client);
  final name = clientName(client).isEmpty ? 'this client' : clientName(client);
  final ok = await confirmAction(
    context,
    title: blocking ? 'Block this client?' : 'Unblock this client?',
    message:
        blocking
            ? '$name will be cut off from the app, SOS and bookings included, until unblocked.'
            : '$name will be able to use the app again.',
    confirm: blocking ? 'Block' : 'Unblock',
    danger: blocking,
  );
  if (!ok || !context.mounted) return false;
  final res = await DioHelper.putData(
    url: ClientsApi.customer(id),
    data: {'status': blocking ? 'Inactive' : 'Active'},
  );
  if (!context.mounted) return DioHelper.isOk(res);
  return reportResult(
    context,
    res,
    success: blocking ? 'Client blocked' : 'Client unblocked',
    failure: "The client's status could not be changed.",
  );
}

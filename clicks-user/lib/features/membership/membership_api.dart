import 'package:flutter/foundation.dart' show kDebugMode;

import '../../core/api/dio_helper.dart';
import '../../core/config/market.dart';
import '../../core/config/public_config.dart';
import '../../core/api/end_points.dart';
import '../../core/helper/booking_errors.dart';
import '../../features/home/skipcash_api.dart';
import 'membership_models.dart';

class LaunchFlags {
  const LaunchFlags({
    required this.customerMembership,
    required this.skipcash,
    required this.membershipCard,
    this.membershipAutoRenew = false,
  });

  final bool customerMembership;

  /// Card payment for jobs.
  final bool skipcash;

  /// Card payment for packages. The two can differ: packages may be sold by
  /// card while jobs are paid to the technician.
  final bool membershipCard;

  /// A package bought by card renews by itself: the card is charged again
  /// each period until the customer cancels.
  final bool membershipAutoRenew;

  static const LaunchFlags off = LaunchFlags(
    customerMembership: false,
    skipcash: false,
    membershipCard: false,
  );

  factory LaunchFlags.fromJson(Map<String, dynamic> map) {
    // A server from before the two were separate sends only `skipcash`.
    final card = map['membershipCard'] is bool
        ? map['membershipCard'] == true
        : map['skipcash'] == true;
    return LaunchFlags(
      customerMembership: map['customerMembership'] == true,
      skipcash: map['skipcash'] == true,
      membershipCard: card,
      // The server deployed on 25 Nov 2026 renews card packages but does not
      // say so here yet. Until it does, a package sold by card is taken to
      // renew: warning of a charge that never comes is the smaller mistake
      // than staying silent about one that does.
      membershipAutoRenew: map['membershipAutoRenew'] is bool
          ? map['membershipAutoRenew'] == true
          : card,
    );
  }
}

/// The packages on sale and the kinds they come in.
class MembershipCatalog {
  const MembershipCatalog({this.plans = const [], this.categories = const []});

  final List<MembershipPlan> plans;
  final List<MembershipCategory> categories;
}

/// What the server says about one subscription. `subscriptionStatus` is the
/// field to trust: "active" means covered; "paid_duplicate" means the money
/// arrived but the vehicle already had a plan, so it is being refunded.
class MembershipStatusResult {
  const MembershipStatusResult({
    required this.subscriptionStatus,
    required this.paymentStatus,
    this.message,
  });

  final String subscriptionStatus;
  final String paymentStatus;
  final String? message;

  bool get isActive => subscriptionStatus == 'active';
  bool get isPaidDuplicate => subscriptionStatus == 'paid_duplicate';

  /// Payment finished one way or the other: stop polling the checkout.
  bool get isSettled => isActive || isPaidDuplicate;
}

class MembershipApi {
  static Future<LaunchFlags> launchFlags() async {
    try {
      // Packages and card payment are per country: ask for the one the app
      // is in. (An older server ignores it and answers for Qatar.)
      final response = await DioHelper.getData(
        url: EndPoints.launchFlags,
        query: {'country': PublicConfig.market.code},
        auth: false,
      );
      if (response.statusCode == 200 && response.data is Map) {
        return LaunchFlags.fromJson(
          Map<String, dynamic>.from(response.data as Map),
        );
      }
    } catch (_) {}
    return LaunchFlags.off;
  }

  static Future<bool> isEnabled() async {
    final flags = await launchFlags();
    if (flags.customerMembership) return true;
    // Production Railway is still on a build without this flag.
    // Keep the Settings entry visible while developing in Chrome / debug,
    // in Qatar only: another country's answer is always its own.
    return kDebugMode && PublicConfig.market.code == Market.qatar.code;
  }

  static Future<MembershipCatalog> catalog() async {
    // Packages are sold per market: ask for the one the app is in.
    final response = await DioHelper.getData(
      url: EndPoints.membershipPlans,
      query: {'country': PublicConfig.market.code},
      auth: true,
    );
    if (response.statusCode != 200 || response.data is! Map) {
      return const MembershipCatalog();
    }
    final data = response.data as Map;
    final list = data['plans'];
    final kinds = data['categories'];
    return MembershipCatalog(
      plans: list is List
          ? list
              .whereType<Map>()
              .map((e) => MembershipPlan.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
      categories: kinds is List
          ? kinds
              .whereType<Map>()
              .map((e) => MembershipCategory.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
    );
  }

  static Future<List<MembershipPlan>> plans() async => (await catalog()).plans;

  static Future<List<CustomerMembership>> mine({String? vehicleId}) async {
    final response = await DioHelper.getData(
      url: EndPoints.membershipMe,
      auth: true,
      query: vehicleId == null || vehicleId.isEmpty
          ? null
          : {'vehicle_id': vehicleId},
    );
    if (response.statusCode != 200 || response.data is! Map) return [];
    final list = (response.data as Map)['subscriptions'];
    if (list is! List) return [];
    return list
        .whereType<Map>()
        .map((e) => CustomerMembership.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  static Future<SkipcashSession> checkout({
    required String planId,
    required String interval,
    required String vehicleId,
    String? cardId,
  }) async {
    final response = await DioHelper.postData(
      url: EndPoints.membershipCheckout,
      auth: true,
      data: {
        'plan_id': planId,
        'interval': interval,
        'customer_vehicle_id': vehicleId,
        if (cardId != null) 'card_id': cardId,
      },
    );
    if (response.statusCode != 200) {
      // A saved card that cannot be used is said in the customer's language.
      final refused = SkipcashException(
        DioHelper.errorCode(response),
        errorMessageForResponse(response, fallbackKey: 'errors.card_payment_start_failed'),
      );
      if (refused.savedCardProblem) throw refused;
    }
    if (response.statusCode != 200 || response.data is! Map) {
      throw Exception(
        errorMessageForResponse(
          response,
          fallbackKey: 'membership.checkout_failed',
        ),
      );
    }
    return SkipcashSession.fromJson(
      Map<String, dynamic>.from(response.data as Map),
    );
  }

  static Future<MembershipStatusResult?> status(String subscriptionId) async {
    final response = await DioHelper.getData(
      url: EndPoints.membershipStatus(subscriptionId),
      auth: true,
    );
    if (response.statusCode != 200 || response.data is! Map) return null;
    final data = response.data as Map;
    return MembershipStatusResult(
      // Older servers only send `status`.
      subscriptionStatus:
          (data['subscription_status'] ?? data['status'])?.toString() ?? '',
      paymentStatus: data['payment_status']?.toString() ?? 'unpaid',
      message: data['message']?.toString(),
    );
  }

  /// True only when the membership is actually active. A captured payment is
  /// not enough: it may be a duplicate that is being refunded.
  static Future<bool> isPaid(String subscriptionId) async {
    final result = await status(subscriptionId);
    return result?.isActive ?? false;
  }

  /// Cancels at the end of the paid period (the customer saw the terms).
  static Future<void> cancel(String subscriptionId) async {
    final response = await DioHelper.postData(
      url: EndPoints.membershipCancel(subscriptionId),
      auth: true,
      data: const {'terms_accepted': true},
    );
    if (response.statusCode != 200) {
      throw Exception(
        errorMessageForResponse(response, fallbackKey: 'membership.cancel_failed'),
      );
    }
  }
}

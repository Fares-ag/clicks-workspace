import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/helper/booking_errors.dart';
import 'job_price.dart';

class SkipcashSession {
  final bool alreadyPaid;
  final String? payUrl;
  final String? paymentId;
  final String? amount;
  final String? currency;
  final String? returnUrl;
  final String? paymentMethod;
  final String? subscriptionId;

  const SkipcashSession({
    required this.alreadyPaid,
    this.payUrl,
    this.paymentId,
    this.amount,
    this.currency,
    this.returnUrl,
    this.paymentMethod,
    this.subscriptionId,
  });

  factory SkipcashSession.fromJson(Map<String, dynamic> json) {
    return SkipcashSession(
      alreadyPaid: json['already_paid'] == true ||
          json['payment_status']?.toString() == 'paid',
      payUrl: json['pay_url']?.toString(),
      paymentId: json['payment_id']?.toString(),
      amount: json['amount']?.toString(),
      currency: json['currency']?.toString(),
      returnUrl: json['return_url']?.toString(),
      paymentMethod: json['payment_method']?.toString(),
      subscriptionId: json['subscription_id']?.toString(),
    );
  }
}

/// A refused checkout: the server's error [code] and the translated text.
class SkipcashException implements Exception {
  const SkipcashException(this.code, this.message);
  final String? code;
  final String message;

  bool get cardPaymentOff => code == 'SKIPCASH_DISABLED';

  /// The saved card could not be used (removed, expired, refused by
  /// SkipCash), or a payment is already under way. [message] says which;
  /// the customer can pay another way.
  bool get savedCardProblem => const {
        'SAVED_CARD_NOT_FOUND',
        'SAVED_CARD_EXPIRED',
        'SAVED_CARD_REJECTED',
        'SAVED_CARD_UNAVAILABLE',
        'CHECKOUT_IN_PROGRESS',
      }.contains(code);

  @override
  String toString() => message;
}

/// How a card payment stands. [refunding]: the money arrived after the job
/// was cancelled, so it is being given back.
enum SkipcashCheck { unpaid, paid, refunding }

class SkipcashApi {
  static Future<SkipcashSession> createSession(
    String jobId, {
    String? cardId,
  }) async {
    final response = await DioHelper.postData(
      url: EndPoints.skipcashSession(jobId),
      auth: true,
      data: {if (cardId != null) 'card_id': cardId},
    );
    if (response.statusCode != 200) {
      // The code travels with the error: the caller hides the card button
      // on SKIPCASH_DISABLED, which it could not tell from translated text.
      throw SkipcashException(
        DioHelper.errorCode(response),
        errorMessageForResponse(response, fallbackKey: 'errors.card_payment_start_failed'),
      );
    }
    final data = response.data;
    if (data is! Map) {
      throw Exception(errorMessageForCode(null, fallbackKey: 'errors.card_payment_start_failed'));
    }
    return SkipcashSession.fromJson(Map<String, dynamic>.from(data));
  }

  /// Server total for the job (GET /api/jobs/:id/total), or null if unavailable.
  static Future<num?> fetchTotal(String jobId) async {
    try {
      final response = await DioHelper.getData(
        url: '/api/jobs/$jobId/total',
        auth: true,
      );
      if (response.statusCode != 200 || response.data is! Map) return null;
      noteJobCurrencyFor(jobId, (response.data as Map)['currency']);
      final total = (response.data as Map)['total'];
      if (total is num) return total;
      return num.tryParse(total?.toString() ?? '');
    } catch (_) {
      return null;
    }
  }

  static Future<bool> isPaid(String jobId) async =>
      await check(jobId) == SkipcashCheck.paid;

  /// Asks the server, which asks SkipCash, how the payment stands. Throws
  /// when there is no answer: that is not the same as "not paid".
  static Future<SkipcashCheck> check(String jobId) async {
    final response = await DioHelper.getData(
      url: EndPoints.skipcashStatus(jobId),
      auth: true,
    );
    final data = response.data;
    if (response.statusCode != 200 || data is! Map) {
      throw SkipcashException(
        DioHelper.errorCode(response),
        errorMessageForResponse(response),
      );
    }
    if (data['refund_opened'] == true) return SkipcashCheck.refunding;
    return data['payment_status']?.toString() == 'paid'
        ? SkipcashCheck.paid
        : SkipcashCheck.unpaid;
  }
}

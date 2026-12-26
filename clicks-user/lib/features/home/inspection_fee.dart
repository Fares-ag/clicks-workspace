// The SOS inspection fee: a job dispatch has created waits for the customer
// to pay a fixed fee by card. Paying confirms the request and the technician
// is assigned. The fee is on top of the work, which is billed as always.
import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/routing/app_page_route.dart';
import 'package:clicks_user/features/payment_cards/saved_cards.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/helper/booking_errors.dart';
import 'skipcash_api.dart';
import 'skipcash_checkout_screen.dart';
import 'skipcash_pay.dart';

/// The fee on a job, as the server reports it (`job.inspection_fee`).
class InspectionFee {
  const InspectionFee({
    required this.status,
    required this.amount,
    this.dueUntil,
    this.hasReceipt = false,
    this.currency,
  });

  final String status;
  final num amount;

  /// The currency of the job the fee is on; null from an older server.
  final String? currency;

  /// When the time to pay runs out. After it the request stays open, and
  /// dispatch calls.
  final DateTime? dueUntil;

  /// The fee was paid by card, so it has a receipt of its own (kept when the
  /// fee is refunded). A fee collected with the bill is on the job's receipt.
  final bool hasReceipt;

  /// Null when the job has no fee (the usual case, and every older server).
  static InspectionFee? fromJob(Map<dynamic, dynamic>? job) {
    final raw = job?['inspection_fee'];
    if (raw is! Map) return null;
    final status = raw['status']?.toString() ?? 'none';
    if (status.isEmpty || status == 'none') return null;
    return InspectionFee(
      status: status,
      amount: num.tryParse('${raw['amount']}') ?? 0,
      currency: raw['currency']?.toString() ??
          (job == null ? null : jobCurrencyCode(job)),
      dueUntil: DateTime.tryParse(raw['due_until']?.toString() ?? '')?.toLocal(),
      hasReceipt: raw['receipt'] == true,
    );
  }

  /// The request is waiting for this payment.
  bool get awaitingPayment => status == 'due' || status == 'expired';

  /// The time to pay has passed; paying is still possible.
  bool get expired => status == 'expired';

  bool get paid => status == 'paid';

  /// The fee went back to the customer's card.
  bool get refunded => status == 'refunded';

  /// Time left to pay, never negative; null when no deadline was sent.
  Duration? timeLeft(DateTime now) {
    final due = dueUntil;
    if (due == null) return null;
    final left = due.difference(now);
    return left.isNegative ? Duration.zero : left;
  }

  /// "100" for a whole amount, "99.50" otherwise.
  String get amountLabel =>
      amount == amount.roundToDouble() ? amount.toInt().toString() : amount.toStringAsFixed(2);

  @override
  bool operator ==(Object other) =>
      other is InspectionFee &&
      other.status == status &&
      other.amount == amount &&
      other.dueUntil == dueUntil &&
      other.hasReceipt == hasReceipt;

  @override
  int get hashCode => Object.hash(status, amount, dueUntil, hasReceipt);
}

/// "9:05" for the countdown.
String formatFeeTimeLeft(Duration left) {
  final total = left.inSeconds.clamp(0, 99 * 60);
  return '${total ~/ 60}:${(total % 60).toString().padLeft(2, '0')}';
}

class InspectionFeeApi {
  static Future<SkipcashSession> createSession(
    String jobId, {
    String? cardId,
  }) async {
    final response = await DioHelper.postData(
      url: EndPoints.inspectionFeeSession(jobId),
      auth: true,
      data: {if (cardId != null) 'card_id': cardId},
    );
    if (response.statusCode != 200) {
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

  /// Asks the server, which asks SkipCash: has the fee been paid? Throws
  /// when there is no answer.
  static Future<bool> isPaid(String jobId) async {
    final response = await DioHelper.getData(
      url: EndPoints.inspectionFeeStatus(jobId),
      auth: true,
    );
    if (response.statusCode != 200 || response.data is! Map) {
      throw SkipcashException(
        DioHelper.errorCode(response),
        errorMessageForResponse(response),
      );
    }
    return (response.data as Map)['paid'] == true;
  }

  /// The fee receipt as a PDF, or null when it could not be fetched.
  static Future<List<int>?> receiptPdf(String jobId) async {
    try {
      final response = await DioHelper.getBytes(
        url: EndPoints.inspectionFeeReceiptDownload(jobId),
      );
      final bytes = response.data;
      if (response.statusCode != 200 || bytes == null || bytes.length < 5) return null;
      return String.fromCharCodes(bytes.take(5)) == '%PDF-' ? bytes : null;
    } catch (_) {
      return null;
    }
  }
}

class InspectionFeePay {
  InspectionFeePay._();

  /// Opens the card checkout for the fee and reports how it ended.
  static Future<SkipcashPayResult> start(
    BuildContext context,
    String jobId,
    InspectionFee fee,
  ) async {
    if (jobId.isEmpty) return SkipcashPayResult.unavailable;
    try {
      final choice = await choosePayment(context);
      if (choice == null || !context.mounted) return SkipcashPayResult.cancelled;
      final session = await InspectionFeeApi.createSession(jobId, cardId: choice.cardId);
      if (!context.mounted) return SkipcashPayResult.cancelled;
      if (session.alreadyPaid) return SkipcashPayResult.paid;
      final payUrl = session.payUrl;
      if (payUrl == null || payUrl.isEmpty) return SkipcashPayResult.unavailable;
      final amount = (session.amount ?? '').isNotEmpty ? session.amount! : fee.amountLabel;
      final paid = await Navigator.of(context).push<bool>(
        AppPageRoute(
          page: SkipcashCheckoutScreen(
            args: SkipcashCheckoutArgs(
              jobId: jobId,
              payUrl: payUrl,
              returnUrl: session.returnUrl ?? '',
              checkPaid: () => InspectionFeeApi.isPaid(jobId),
              summaryTitle: 'dispatch.fee_checkout_title'.tr(),
              summarySubtitle: choice.checkoutNote,
              summaryAmount:
                  '${currencyLabel(session.currency ?? fee.currency)} $amount',
            ),
          ),
        ),
      );
      if (paid == true) return SkipcashPayResult.paid;
      if (paid == false) return SkipcashPayResult.failed;
      return SkipcashPayResult.cancelled;
    } catch (err) {
      if (err is SkipcashException && err.savedCardProblem) {
        AppSnackBars.errorSnackBar(err.message);
        return SkipcashPayResult.cancelled;
      }
      if (err is SkipcashException && err.cardPaymentOff) {
        return SkipcashPayResult.unavailable;
      }
      return SkipcashPayResult.failed;
    }
  }
}

import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/routing/app_page_route.dart';
import 'package:clicks_user/features/payment_cards/saved_cards.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';

import 'job_price.dart';
import 'skipcash_api.dart';
import 'skipcash_checkout_screen.dart';

/// [refunding]: paid after the job was cancelled, so the money goes back.
enum SkipcashPayResult { paid, failed, unavailable, cancelled, refunding }

class SkipcashPay {
  SkipcashPay._();

  static Future<SkipcashPayResult> start(
    BuildContext context,
    String jobId,
  ) async {
    if (jobId.isEmpty) return SkipcashPayResult.unavailable;
    try {
      // A saved card, or SkipCash's ordinary page (asked only when the
      // customer has a saved card).
      final choice = await choosePayment(context);
      if (choice == null || !context.mounted) return SkipcashPayResult.cancelled;
      final session = await SkipcashApi.createSession(jobId, cardId: choice.cardId);
      if (!context.mounted) return SkipcashPayResult.cancelled;
      if (session.alreadyPaid) return SkipcashPayResult.paid;
      final payUrl = session.payUrl;
      if (payUrl == null || payUrl.isEmpty) {
        return SkipcashPayResult.unavailable;
      }
      var check = SkipcashCheck.unpaid;
      final paid = await Navigator.of(context).push<bool>(
        AppPageRoute(
          page: SkipcashCheckoutScreen(
            args: SkipcashCheckoutArgs(
              jobId: jobId,
              payUrl: payUrl,
              returnUrl: session.returnUrl ?? '',
              checkPaid: () async {
                check = await SkipcashApi.check(jobId);
                return check != SkipcashCheck.unpaid;
              },
              summaryTitle: 'home.pay_job_title'.tr(),
              summarySubtitle: choice.checkoutNote,
              // The amount SkipCash will charge, as priced by the server.
              summaryAmount: (session.amount ?? '').isNotEmpty
                  ? '${session.currency != null ? currencyLabel(session.currency) : jobCurrencyLabel(jobId)} ${session.amount}'
                  : null,
            ),
          ),
        ),
      );
      if (paid == true) {
        return check == SkipcashCheck.refunding
            ? SkipcashPayResult.refunding
            : SkipcashPayResult.paid;
      }
      if (paid == false) return SkipcashPayResult.failed;
      return SkipcashPayResult.cancelled;
    } catch (err) {
      if (err is SkipcashException && err.savedCardProblem) {
        // Said here, in the server's words; the customer can pay another way.
        AppSnackBars.errorSnackBar(err.message);
        return SkipcashPayResult.cancelled;
      }
      if (err is SkipcashException && err.cardPaymentOff) {
        // The server has card payment switched off: stop offering it for
        // the rest of this run (the payment screens read this flag).
        PublicConfig.cardPayments = false;
        return SkipcashPayResult.unavailable;
      }
      return SkipcashPayResult.failed;
    }
  }
}

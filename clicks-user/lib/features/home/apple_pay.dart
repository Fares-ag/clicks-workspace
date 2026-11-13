import 'dart:async';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:pay/pay.dart';

import 'skipcash_api.dart';

export 'package:clicks_user/core/config/apple_pay_setup.dart';

enum ApplePayResult {
  /// The server confirmed the payment with SkipCash.
  paid,

  /// Sent to SkipCash but not confirmed yet; the job screen keeps checking.
  processing,

  /// SkipCash refused the card.
  declined,

  /// Something went wrong before any charge could be confirmed.
  failed,

  /// The customer closed the Apple Pay sheet.
  cancelled,

  /// The server has Apple Pay switched off.
  unavailable,
}

@immutable
class ApplePayOutcome {
  final ApplePayResult result;

  /// Server message for a decline, when it gave one.
  final String? message;

  const ApplePayOutcome(this.result, [this.message]);
}

/// The server's answer to `POST /api/jobs/:id/skipcash/apple-pay`.
/// Kept free of Flutter and HTTP so it can be unit-tested.
ApplePayOutcome interpretApplePayResponse(int? status, Object? body) {
  final map = body is Map ? body : const {};
  final code = map['code']?.toString();
  if (map['paid'] == true || map['payment_status']?.toString() == 'paid') {
    return const ApplePayOutcome(ApplePayResult.paid);
  }
  if (status == 202 || map['processing'] == true) {
    return const ApplePayOutcome(ApplePayResult.processing);
  }
  if (code == 'APPLE_PAY_DISABLED' || code == 'SKIPCASH_DISABLED') {
    return const ApplePayOutcome(ApplePayResult.unavailable);
  }
  if (status == 402 || code == 'APPLE_PAY_DECLINED') {
    return ApplePayOutcome(ApplePayResult.declined, map['error']?.toString());
  }
  return const ApplePayOutcome(ApplePayResult.failed);
}

/// The Apple Pay token out of the `pay` plugin's result (PKPaymentToken's
/// paymentData as a JSON string), or null when it is missing.
String? applePayTokenFrom(Map<String, dynamic> sheetResult) {
  final token = sheetResult['token'];
  if (token is String && token.trim().isNotEmpty) return token;
  return null;
}

typedef ApplePayPost = Future<({int? status, Object? body})> Function(
  String jobId,
  String token,
);
typedef ApplePayPaidCheck = Future<bool> Function(String jobId);

/// Sends the token to our server and waits briefly for a confirmation.
class ApplePayCharger {
  final ApplePayPost _post;
  final ApplePayPaidCheck _isPaid;
  final Duration pollEvery;
  final int polls;

  ApplePayCharger({
    ApplePayPost? post,
    ApplePayPaidCheck? isPaid,
    this.pollEvery = const Duration(seconds: 3),
    this.polls = 5,
  })  : _post = post ?? _postToServer,
        _isPaid = isPaid ?? SkipcashApi.isPaid;

  static Future<({int? status, Object? body})> _postToServer(
    String jobId,
    String token,
  ) async {
    final response = await DioHelper.postData(
      url: EndPoints.skipcashApplePay(jobId),
      auth: true,
      data: {'token': token},
    );
    return (status: response.statusCode, body: response.data as Object?);
  }

  /// The amount is never sent: the server prices the job.
  Future<ApplePayOutcome> chargeJob(String jobId, String token) async {
    ApplePayOutcome outcome;
    try {
      final answer = await _post(jobId, token);
      outcome = interpretApplePayResponse(answer.status, answer.body);
    } catch (_) {
      // The request may have reached the server: check before saying failed.
      outcome = const ApplePayOutcome(ApplePayResult.processing);
    }
    if (outcome.result != ApplePayResult.processing) return outcome;
    for (var i = 0; i < polls; i++) {
      await Future<void>.delayed(pollEvery);
      try {
        if (await _isPaid(jobId)) return const ApplePayOutcome(ApplePayResult.paid);
      } catch (_) {
        // Keep trying; the job screen's own resync also picks it up.
      }
    }
    return outcome;
  }
}

/// True on an iPhone/iPad build when the server has Apple Pay on.
bool get applePayOffered =>
    !kIsWeb &&
    defaultTargetPlatform == TargetPlatform.iOS &&
    PublicConfig.applePay != null;

/// Apple Pay button for a job. Renders nothing unless Apple Pay is offered
/// and the customer has a usable card in Wallet.
class ApplePayJobButton extends StatefulWidget {
  final String jobId;
  final num amount;
  final String label;
  final double height;

  /// Disables the button while another payment action is running.
  final bool enabled;
  final ValueChanged<bool>? onBusyChanged;
  final ValueChanged<ApplePayOutcome> onOutcome;

  const ApplePayJobButton({
    super.key,
    required this.jobId,
    required this.amount,
    required this.label,
    required this.onOutcome,
    this.onBusyChanged,
    this.enabled = true,
    this.height = 52,
  });

  @override
  State<ApplePayJobButton> createState() => _ApplePayJobButtonState();
}

class _ApplePayJobButtonState extends State<ApplePayJobButton> {
  var _busy = false;

  void _setBusy(bool value) {
    if (!mounted) return;
    setState(() => _busy = value);
    widget.onBusyChanged?.call(value);
  }

  Future<void> _onSheetResult(Map<String, dynamic> result) async {
    if (_busy) return;
    final token = applePayTokenFrom(result);
    if (token == null) {
      widget.onOutcome(const ApplePayOutcome(ApplePayResult.failed));
      return;
    }
    _setBusy(true);
    final outcome = await ApplePayCharger().chargeJob(widget.jobId, token);
    if (outcome.result == ApplePayResult.unavailable) PublicConfig.applePay = null;
    _setBusy(false);
    if (mounted) widget.onOutcome(outcome);
  }

  void _onSheetError(Object? error) {
    if (error is PlatformException && error.code == 'paymentCanceled') {
      widget.onOutcome(const ApplePayOutcome(ApplePayResult.cancelled));
      return;
    }
    widget.onOutcome(const ApplePayOutcome(ApplePayResult.failed));
  }

  @override
  Widget build(BuildContext context) {
    final setup = PublicConfig.applePay;
    if (!applePayOffered || setup == null || widget.amount <= 0) {
      return const SizedBox.shrink();
    }
    final amount = widget.amount.toStringAsFixed(2);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: IgnorePointer(
        ignoring: _busy || !widget.enabled,
        child: Opacity(
          opacity: _busy || !widget.enabled ? 0.5 : 1,
          child: ApplePayButton(
            // The plugin fixes the amount when the button is built.
            key: ValueKey('apple-pay-${widget.jobId}-$amount-${setup.merchantId}'),
            paymentConfiguration:
                PaymentConfiguration.fromJsonString(setup.toPayConfigJson()),
            paymentItems: [
              PaymentItem(
                label: widget.label,
                amount: amount,
                status: PaymentItemStatus.final_price,
              ),
            ],
            type: ApplePayButtonType.plain,
            style: ApplePayButtonStyle.black,
            cornerRadius: 14,
            width: double.infinity,
            height: widget.height,
            onPaymentResult: _onSheetResult,
            onError: _onSheetError,
            loadingIndicator: const SizedBox.shrink(),
            childOnError: const SizedBox.shrink(),
          ),
        ),
      ),
    );
  }
}

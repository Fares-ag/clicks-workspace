/// The customer's phone number, hidden until the technician taps Reveal
/// (owner, 12 Dec 2026).
///
/// The number shows as "•••• ••45". Reveal asks the server, which writes the
/// tap to the office's Technician Logs (who, which job, when, where); only
/// then does the number show and can be called. Reveal is offered once the
/// job is accepted ([JobReveal.phoneRevealable]); the server checks the same.
library;

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/phone_launcher.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The numbers revealed on this phone since the app was opened, by job id.
/// Kept in memory only: after the app restarts the technician taps Reveal
/// again, and that tap is logged too.
class PhoneReveals {
  PhoneReveals._();

  static final ValueNotifier<Map<String, String>> revealed =
      ValueNotifier(const {});

  static String? of(String? jobId) =>
      jobId == null || jobId.isEmpty ? null : revealed.value[jobId];

  /// The technician typed a new number for the job: they know it.
  static void remember(String jobId, String phone) {
    if (jobId.isEmpty || phone.trim().isEmpty) return;
    revealed.value = {...revealed.value, jobId: phone.trim()};
  }

  /// "•••• ••45": every digit hidden but the last two.
  static String masked(String raw) {
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return '';
    final last =
        digits.length > 2 ? digits.substring(digits.length - 2) : digits;
    return '•••• ••$last';
  }

  /// Asks the server for [jobId]'s number. Returns it, or null after telling
  /// the technician why not.
  static Future<String?> reveal({
    required String jobId,
    required String screen,
    double? latitude,
    double? longitude,
  }) async {
    try {
      final res = await DioHelper.postData(
        url: EndPoints.revealCustomerPhone(jobId),
        data: {
          'screen': screen,
          if (latitude != null) 'latitude': latitude,
          if (longitude != null) 'longitude': longitude,
        },
      );
      final data = res.data;
      final code = res.statusCode ?? 0;
      if (code >= 200 && code < 300 && data is Map) {
        final phone = (data['phone'] ?? '').toString().trim();
        if (phone.isNotEmpty) {
          remember(jobId, phone);
          return phone;
        }
      }
      final error = data is Map ? (data['error'] ?? '').toString().trim() : '';
      AppSnackBars.errorSnackBar(
        error.isNotEmpty ? t(error) : t('Could not show the number. Try again.'),
      );
    } catch (_) {
      AppSnackBars.errorSnackBar(
        t('Could not show the number. Check your connection and try again.'),
      );
    }
    return null;
  }

  @visibleForTesting
  static void resetForTests() => revealed.value = const {};
}

/// The number on a job: hidden with a Reveal button, or, once revealed, the
/// number to tap and call.
class CustomerPhone extends StatefulWidget {
  const CustomerPhone({
    super.key,
    required this.jobId,
    required this.phone,
    required this.canReveal,
    required this.screen,
    required this.style,
    this.callable = true,
    this.latitude,
    this.longitude,
  });

  final String? jobId;

  /// The number on the job, used only for its last two digits.
  final String phone;

  /// False before Accept and on a cancelled job: the number stays hidden and
  /// no Reveal is offered.
  final bool canReveal;

  /// Where the tap was made, for the log: job, client_sheet or activity.
  final String screen;

  final TextStyle style;

  /// Shown as a red link that opens the dialer once revealed.
  final bool callable;

  final double? latitude;
  final double? longitude;

  @override
  State<CustomerPhone> createState() => _CustomerPhoneState();
}

class _CustomerPhoneState extends State<CustomerPhone> {
  bool _asking = false;

  Future<void> _reveal() async {
    final id = widget.jobId;
    if (id == null || id.isEmpty || _asking) return;
    setState(() => _asking = true);
    await PhoneReveals.reveal(
      jobId: id,
      screen: widget.screen,
      latitude: widget.latitude,
      longitude: widget.longitude,
    );
    if (mounted) setState(() => _asking = false);
  }

  Future<void> _call(String number) async {
    final ok = await launchTel(number);
    if (!ok) AppSnackBars.errorSnackBar(t('Could not open dialer'));
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<Map<String, String>>(
      valueListenable: PhoneReveals.revealed,
      builder: (context, _, __) {
        final number = PhoneReveals.of(widget.jobId);
        if (number != null) return _revealed(number);
        return _hidden();
      },
    );
  }

  Widget _revealed(String number) {
    if (!widget.callable) {
      return Text(
        ltrText(number),
        key: const ValueKey('phone-revealed'),
        style: widget.style,
      );
    }
    final link = widget.style.copyWith(
      color: SanadColors.red,
      fontWeight: FontWeight.w600,
      decoration: TextDecoration.underline,
      decorationColor: SanadColors.red,
    );
    return InkWell(
      key: const ValueKey('phone-revealed'),
      onTap: () => _call(number),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.phone_outlined, size: 16.sp, color: SanadColors.red),
          SizedBox(width: 6.w),
          Text(ltrText(number), style: link),
        ],
      ),
    );
  }

  Widget _hidden() {
    final masked = PhoneReveals.masked(widget.phone);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.phone_outlined, size: 16.sp, color: SanadColors.muted),
        SizedBox(width: 6.w),
        Text(
          ltrText(masked),
          key: const ValueKey('phone-masked'),
          style: widget.style.copyWith(color: SanadColors.muted),
        ),
        if (widget.canReveal) ...[
          SizedBox(width: 10.w),
          if (_asking)
            SizedBox(
              width: 16.r,
              height: 16.r,
              child: const CircularProgressIndicator(
                strokeWidth: 2,
                color: SanadColors.red,
              ),
            )
          else
            InkWell(
              key: ValueKey('phone-reveal-${widget.screen}'),
              onTap: _reveal,
              borderRadius: BorderRadius.circular(SanadRadius.round),
              child: Container(
                padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 4.h),
                decoration: BoxDecoration(
                  border: Border.all(color: SanadColors.red),
                  borderRadius: BorderRadius.circular(SanadRadius.round),
                ),
                child: Text(
                  t('Reveal'),
                  style: widget.style.copyWith(
                    color: SanadColors.red,
                    fontWeight: FontWeight.w700,
                    fontSize: 12.sp,
                    decoration: TextDecoration.none,
                  ),
                ),
              ),
            ),
        ],
      ],
    );
  }
}

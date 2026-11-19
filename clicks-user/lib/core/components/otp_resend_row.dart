import 'dart:async';

import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// "45 seconds remaining" then "Didn't receive a code? Send again."
///
/// Shared by sign-up and forgot-password. Sign-up's resend used to throw the
/// customer back to the phone-number screen; forgot-password's was a label
/// with no action under a countdown that never moved.
class OtpResendRow extends StatefulWidget {
  const OtpResendRow({
    super.key,
    required this.onResend,
    this.waitSeconds = 60,
    this.startAt,
    this.onDark = false,
  });

  /// Seconds left when the row first appears, when the code was sent some
  /// time ago (the customer went back to the number and returned). Defaults
  /// to the full [waitSeconds].
  final int? startAt;

  /// On the dark sign-up background: light text instead of grey and red.
  final bool onDark;

  /// Requests a new code. Returns true when one was sent.
  final Future<bool> Function() onResend;
  final int waitSeconds;

  @override
  State<OtpResendRow> createState() => _OtpResendRowState();
}

class _OtpResendRowState extends State<OtpResendRow> {
  Timer? _timer;
  late int _seconds;
  var _sending = false;

  @override
  void initState() {
    super.initState();
    _start(from: widget.startAt);
  }

  void _start({int? from}) {
    _timer?.cancel();
    _seconds = (from ?? widget.waitSeconds).clamp(0, widget.waitSeconds);
    if (_seconds == 0) return;
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_seconds <= 1) {
        t.cancel();
        setState(() => _seconds = 0);
      } else {
        setState(() => _seconds--);
      }
    });
  }

  Future<void> _resend() async {
    if (_sending || _seconds > 0) return;
    setState(() => _sending = true);
    var sent = false;
    try {
      sent = await widget.onResend();
    } catch (_) {}
    if (!mounted) return;
    setState(() {
      _sending = false;
      if (sent) _start();
    });
    if (sent) AppSnackBars.successSnackBar('auth.code_sent_again'.tr());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final canResend = _seconds == 0 && !_sending;
    final muted = widget.onDark ? Colors.white70 : const Color(0xff98A2B3);
    final action = widget.onDark
        ? (canResend ? const Color(0xffFFB4AB) : Colors.white38)
        : (canResend ? const Color(0xffD92D2D) : const Color(0xff98A2B3));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_seconds > 0)
          Text(
            'auth.seconds_remaining'.tr(namedArgs: {'seconds': '$_seconds'}),
            style: widget.onDark
                ? TextStyles.font14Regular.copyWith(color: Colors.white70)
                : TextStyles.font14Regular,
          ),
        SizedBox(height: 16.h),
        Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(
              'auth.didnt_receive'.tr(),
              style: TextStyles.font14Regular.copyWith(color: muted),
            ),
            InkWell(
              onTap: canResend ? _resend : null,
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: 6.h),
                child: Text(
                  'auth.send_again'.tr(),
                  style: TextStyles.font14Regular.copyWith(color: action),
                ),
              ),
            ),
            if (_sending) ...[
              SizedBox(width: 8.w),
              SizedBox(
                width: 14.w,
                height: 14.w,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: widget.onDark ? Colors.white : null,
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }
}

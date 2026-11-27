import 'dart:async';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The countdown under a one-time code, and the "Send Again." link that
/// opens when it reaches zero. Sign-up and password reset both use it.
class ResendCodeView extends StatefulWidget {
  const ResendCodeView({
    super.key,
    required this.onResend,
    this.waitSeconds = 60,
  });

  /// Asks for a new code. True means it was sent, which restarts the
  /// countdown; false leaves the link open so it can be tried again.
  final Future<bool> Function() onResend;

  final int waitSeconds;

  @override
  State<ResendCodeView> createState() => _ResendCodeViewState();
}

class _ResendCodeViewState extends State<ResendCodeView> {
  Timer? _timer;
  int _left = 0;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    _startCountdown();
  }

  void _startCountdown() {
    _timer?.cancel();
    _left = widget.waitSeconds;
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) return;
      setState(() => _left -= 1);
      if (_left <= 0) timer.cancel();
    });
  }

  Future<void> _resend() async {
    if (_left > 0 || _sending) return;
    setState(() => _sending = true);
    final sent = await widget.onResend();
    if (!mounted) return;
    setState(() {
      _sending = false;
      if (sent) _startCountdown();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final canResend = _left <= 0 && !_sending;
    // Sign-up and password reset show this on the dark photo: white text,
    // the link bold and underlined, dimmed until it can be used.
    final note = TextStyles.font14Regular.copyWith(
      color: Colors.white.withValues(alpha: 0.88),
    );
    return SizedBox(
      width: double.infinity,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Text(
            _left > 0
                ? (_left == 1
                    ? t('{count} second remaining..', {'count': _left})
                    : t('{count} seconds remaining..', {'count': _left}))
                : "",
            style: note,
          ),
          SizedBox(height: 2.h),
          Wrap(
            alignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(t("Didn't receive a code? "), style: note),
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: canResend ? _resend : null,
                child: Padding(
                  padding: EdgeInsets.symmetric(vertical: 8.h),
                  child: Text(
                    _sending ? t("Sending..") : t("Send Again."),
                    style: TextStyles.font14Regular.copyWith(
                      fontWeight: FontWeight.w700,
                      decoration: TextDecoration.underline,
                      decorationColor: Colors.white,
                      color: canResend
                          ? Colors.white
                          : Colors.white.withValues(alpha: 0.5),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import 'money_request_form_screen.dart';
import 'money_request_parts.dart' show moneyIcon;

/// "Request money for this job": a white button with a hairline border,
/// quieter than the red ones beside it. Opens the request form with this job
/// chosen and its Job ID filled in (the technician may change it).
///
/// Shown at every step of a job, completed included (owner, 10 Dec 2026);
/// the server takes any of the technician's own jobs except a cancelled one.
class RequestMoneyButton extends StatelessWidget {
  const RequestMoneyButton({
    super.key = const ValueKey('request-money'),
    required this.jobId,
    required this.jobReference,
  });

  final String? jobId;
  final String jobReference;

  /// Every job status but cancelled, which the server refuses.
  static bool shownFor(String status) => status != 'cancelled';

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(SanadRadius.button.r);
    return SizedBox(
      height: SanadSizes.buttonHeight.h,
      width: double.infinity,
      child: OutlinedButton.icon(
        onPressed: () {
          final id = jobId;
          if (id == null || id.isEmpty) return;
          Navigator.of(context).push(
            MoneyRequestFormScreen.route(jobId: id, jobReference: jobReference),
          );
        },
        style: OutlinedButton.styleFrom(
          backgroundColor: Colors.white,
          foregroundColor: SanadColors.ink,
          side: const BorderSide(color: SanadColors.fieldLine),
          shape: RoundedRectangleBorder(borderRadius: radius),
        ),
        icon: Icon(moneyIcon, size: 20.r, color: SanadColors.red),
        label: Text(
          t('Request money for this job'),
          style: TextStyle(
            fontFamily: 'Poppins',
            fontSize: 15.sp,
            fontWeight: FontWeight.w600,
            color: SanadColors.ink,
          ),
        ),
      ),
    );
  }
}

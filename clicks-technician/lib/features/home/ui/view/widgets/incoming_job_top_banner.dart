import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_eta_line.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Urgent incoming-job alert: a dark red card across the top, under the
/// balance row, so the balance and the bell stay in view.
class IncomingJobTopBanner extends StatelessWidget {
  const IncomingJobTopBanner({
    super.key,
    required this.cubit,
    required this.onExpand,
    this.onAccept,
    this.moreWaiting = 0,
    this.onViewAll,
  });

  final HomeCubit cubit;
  final VoidCallback onExpand;
  final Future<void> Function()? onAccept;

  /// Other jobs waiting to be accepted besides the one shown.
  final int moreWaiting;
  final VoidCallback? onViewAll;

  static TextStyle _text(double size, FontWeight weight, {double alpha = 1}) =>
      TextStyle(
        fontFamily: 'Poppins',
        fontSize: size.sp,
        fontWeight: weight,
        color: Colors.white.withValues(alpha: alpha),
        height: 1.3,
      );

  @override
  Widget build(BuildContext context) {
    // What the job is shows once it is accepted (owner, 2 Dec 2026).
    final issue = !cubit.typeVisibleFor()
        ? JobReveal.typeHiddenText
        : cubit.jobIssue.trim().isEmpty
            ? t('New assignment')
            : JobDisplay.shown(cubit.jobIssue);
    final job = cubit.activeJob ?? <String, dynamic>{};
    final radius = BorderRadius.circular(SanadRadius.card.r);

    return SafeArea(
      bottom: false,
      child: Padding(
        // Below the balance pill and the bell (8 + 44 + 8).
        padding: EdgeInsets.fromLTRB(16.w, 64.h, 16.w, 0),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Material(
              borderRadius: radius,
              color: Colors.transparent,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [SanadColors.redDark, SanadColors.redDeep],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: radius,
                  border: Border.all(
                    color: Colors.white.withValues(alpha: 0.35),
                  ),
                ),
                child: InkWell(
                  onTap: onExpand,
                  borderRadius: radius,
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(14.w, 12.h, 14.w, 10.h),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.notifications_none_rounded,
                              color: Colors.white,
                              size: 20.sp,
                            ),
                            SizedBox(width: 8.w),
                            Expanded(
                              child: Text(
                                'notif.job_assigned.title'.tr(),
                                style: _text(14, FontWeight.w700),
                              ),
                            ),
                          ],
                        ),
                        SizedBox(height: 8.h),
                        Text(
                          issue,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: _text(17, FontWeight.w700),
                        ),
                        // The drive time; the place shows after Start
                        // En Route.
                        JobEtaLine(
                          cubit: cubit,
                          job: job,
                          style: _text(12, FontWeight.w400, alpha: 0.88),
                        ),
                        SizedBox(height: 10.h),
                        AppButton(
                          onPressed: cubit.isLoadingAction
                              ? null
                              : () async {
                                  if (onAccept != null) {
                                    await onAccept!();
                                  } else {
                                    await cubit.acceptJob();
                                  }
                                },
                          label: 'notif.job_assigned.accept'.tr(),
                          isLoading: cubit.isLoadingAction,
                          // The button's default 20 px margin once left the
                          // banner with a blank gap and no Accept.
                          margin: 0,
                          width: double.infinity,
                          height: SanadSizes.buttonHeight.h,
                          bgColor: Colors.white,
                          textColor: SanadColors.red,
                        ),
                        if (moreWaiting > 0)
                          Center(
                            child: InkWell(
                              onTap: onViewAll,
                              child: Padding(
                                padding: EdgeInsets.only(top: 8.h, bottom: 2.h),
                                child: Text(
                                  moreWaiting == 1
                                      ? t('+1 more job waiting · View all')
                                      : t(
                                          '+{count} more jobs waiting · View all',
                                          {'count': moreWaiting},
                                        ),
                                  style: _text(12, FontWeight.w500).copyWith(
                                    decoration: TextDecoration.underline,
                                    decorationColor: Colors.white,
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

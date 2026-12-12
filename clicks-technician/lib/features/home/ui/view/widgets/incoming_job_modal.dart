import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/customer_phone.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_eta_line.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// Incoming Job overlay, shown globally over any tab.
class IncomingJobModal extends StatelessWidget {
  const IncomingJobModal({
    super.key,
    required this.cubit,
    this.onAccept,
  });

  final HomeCubit cubit;
  final Future<void> Function()? onAccept;

  static String _localPhone(String raw) {
    var digits = raw.replaceAll(RegExp(r'\D'), '');
    // Only strip the 974 country code when the total is exactly 11 digits
    // (3 country code + 8 local). Guards against incorrectly stripping
    // numbers that merely happen to start with 974 in the local part.
    if (digits.startsWith('974') && digits.length == 11) {
      digits = digits.substring(3);
    }
    if (digits.length > 8) digits = digits.substring(digits.length - 8);
    return digits;
  }

  static TextStyle _text(double size, FontWeight weight, Color color) =>
      TextStyle(
        fontFamily: 'Poppins',
        fontSize: size.sp,
        fontWeight: weight,
        color: color,
      );

  @override
  Widget build(BuildContext context) {
    final job = cubit.activeJob ?? <String, dynamic>{};
    final phone = _localPhone(cubit.customerPhone);
    const iconColor = ColorFilter.mode(SanadColors.ink, BlendMode.srcIn);

    return Material(
      color: SanadColors.scrim,
      child: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Container(
              margin: EdgeInsets.symmetric(horizontal: 28.w),
              padding: EdgeInsets.all(22.w),
              decoration: BoxDecoration(
                color: SanadColors.ground,
                borderRadius: BorderRadius.circular(SanadRadius.dialog.r),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    t('Incoming Job'),
                    style: _text(17, FontWeight.w700, SanadColors.ink),
                  ),
                  SizedBox(height: 2.h),
                  Text(
                    t('Customer Details'),
                    style: _text(14, FontWeight.w400, SanadColors.muted),
                  ),
                  SizedBox(height: 12.h),
                  const Divider(height: 1, color: SanadColors.line),
                  SizedBox(height: 14.h),
                  Row(
                    children: [
                      SvgPicture.asset(
                        AssetsManager.userSvg,
                        width: 16.w,
                        colorFilter: iconColor,
                      ),
                      SizedBox(width: 10.w),
                      Expanded(
                        child: Text(
                          JobDisplay.shown(cubit.customerName),
                          style: _text(14, FontWeight.w700, SanadColors.ink),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                  if (phone.isNotEmpty) ...[
                    SizedBox(height: 8.h),
                    Row(
                      children: [
                        SvgPicture.asset(
                          AssetsManager.phoneSvg,
                          width: 16.w,
                          colorFilter: iconColor,
                        ),
                        SizedBox(width: 10.w),
                        // Before Accept the number stays hidden: Reveal
                        // comes on the job screen once accepted (owner,
                        // 12 Dec 2026).
                        Text(
                          ltrText(PhoneReveals.masked(phone)),
                          key: const ValueKey('incoming-phone-masked'),
                          style: _text(14, FontWeight.w400, SanadColors.muted),
                        ),
                      ],
                    ),
                  ],
                  SizedBox(height: 10.h),
                  // Where the customer is and the price show once the job
                  // is accepted: here only the drive time.
                  SanadKeyValue(
                    t('ETA'),
                    '',
                    valueWidget: JobEtaLine(
                      cubit: cubit,
                      job: job,
                      showLabel: false,
                      style: _text(14, FontWeight.w700, SanadColors.ink),
                    ),
                  ),
                  // What the job is shows once it is accepted (owner,
                  // 2 Dec 2026).
                  SanadKeyValue(
                    t('Issue'),
                    cubit.typeVisibleFor(job)
                        ? JobDisplay.shown(cubit.jobIssue)
                        : JobReveal.typeHiddenText,
                  ),
                  SanadKeyValue(
                    t('Vehicle'),
                    JobDisplay.vehicleLine(job,
                        typeVisible: cubit.typeVisibleFor(job)),
                    last: true,
                  ),
                  SizedBox(height: 16.h),
                  AppButton(
                    isLoading: cubit.isLoadingAction,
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
                    margin: 0,
                    width: double.infinity,
                    bgColor: SanadColors.red,
                    textColor: Colors.white,
                    height: SanadSizes.buttonHeight.h,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

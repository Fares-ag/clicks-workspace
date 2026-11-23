import 'package:clicks_user/core/helper/date_labels.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/inspection/free_inspection_api.dart';
import 'package:clicks_user/features/inspection/free_inspection_sheet.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Home card for the free inspection our team offered (the server sends it
/// on the session as `free_inspection`). The customer confirms the time or
/// asks for another one; once confirmed it is an ordinary upcoming booking
/// and this card is gone.
class FreeInspectionCard extends StatelessWidget {
  const FreeInspectionCard({super.key, required this.session, this.onReturn});

  final Map<String, dynamic> session;

  /// Called after the customer answered, so Home reloads its session.
  final VoidCallback? onReturn;

  @override
  Widget build(BuildContext context) {
    final offer = FreeInspectionOffer.fromSession(session);
    if (offer == null) return const SizedBox.shrink();

    Future<void> openSheet() async {
      if (await openFreeInspectionSheet(context, offer)) onReturn?.call();
    }

    Future<void> askOther() async {
      final sent = await askForAnotherInspectionTime(
        context,
        initial: offer.requestedFor,
      );
      if (sent) onReturn?.call();
    }

    final offered = offer.proposedFor;
    final asked = offer.requestedFor;
    final String body;
    if (offer.awaitingTeam) {
      body = asked == null
          ? 'inspection.requested_body_plain'.tr()
          : 'inspection.requested_body'.tr(
              namedArgs: {'when': formatWeekdayDateTime(asked)},
            );
    } else if (offer.timePassed) {
      body = 'inspection.passed_body'.tr();
    } else {
      final when = offered == null ? '' : formatWeekdayDateTime(offered);
      body = offer.vehicleName.isEmpty
          ? when
          : 'inspection.when_and_car'.tr(
              namedArgs: {'when': when, 'car': offer.vehicleName},
            );
    }

    return Padding(
      padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 4.h),
      child: Container(
        decoration: BoxDecoration(
          color: ColorsManager.wash,
          borderRadius: BorderRadius.circular(14.r),
          border: Border.all(color: ColorsManager.washBorder),
        ),
        padding: EdgeInsets.fromLTRB(16.w, 14.h, 16.w, 12.h),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.fact_check_outlined,
                  color: ColorsManager.mainColor,
                  size: 26.sp,
                ),
                SizedBox(width: 12.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        (offer.awaitingTeam
                                ? 'inspection.requested_title'
                                : 'inspection.card_title')
                            .tr(),
                        style: TextStyles.font14Medium.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (body.isNotEmpty) ...[
                        SizedBox(height: 2.h),
                        Text(body, style: TextStyles.font12RegularGrey),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            SizedBox(height: 12.h),
            if (offer.awaitingTeam || offer.timePassed)
              _CardButton(
                label: (offer.awaitingTeam
                        ? 'inspection.change_time'
                        : 'inspection.ask_other_time')
                    .tr(),
                filled: offer.timePassed,
                onTap: askOther,
              )
            else
              Row(
                children: [
                  Expanded(
                    child: _CardButton(
                      label: 'inspection.ask_other_time'.tr(),
                      filled: false,
                      onTap: askOther,
                    ),
                  ),
                  SizedBox(width: 10.w),
                  Expanded(
                    child: _CardButton(
                      label: 'inspection.confirm'.tr(),
                      filled: true,
                      onTap: openSheet,
                    ),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _CardButton extends StatelessWidget {
  const _CardButton({
    required this.label,
    required this.filled,
    required this.onTap,
  });

  final String label;
  final bool filled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(10.r),
    );
    final padding = EdgeInsets.symmetric(vertical: 11.h, horizontal: 8.w);
    final text = Text(
      label,
      textAlign: TextAlign.center,
      maxLines: 2,
      style: TextStyles.font14Medium.copyWith(
        color: filled ? Colors.white : ColorsManager.mainColor,
        fontWeight: FontWeight.w600,
      ),
    );
    if (filled) {
      return ElevatedButton(
        onPressed: onTap,
        style: ElevatedButton.styleFrom(
          backgroundColor: ColorsManager.mainColor,
          foregroundColor: Colors.white,
          elevation: 0,
          padding: padding,
          shape: shape,
        ),
        child: text,
      );
    }
    return OutlinedButton(
      onPressed: onTap,
      style: OutlinedButton.styleFrom(
        backgroundColor: Colors.white,
        padding: padding,
        side: const BorderSide(color: ColorsManager.washBorder),
        shape: shape,
      ),
      child: text,
    );
  }
}

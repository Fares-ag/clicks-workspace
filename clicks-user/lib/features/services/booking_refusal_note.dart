import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Why a booking sheet could not go ahead ("This location is outside the
/// area Sanad covers"), shown just above the sheet's buttons.
///
/// It used to be the message banner at the top of the screen, which is up
/// over the dimmed page while the customer is looking at the sheet at the
/// bottom, and gone after three seconds. This one stays until the customer
/// changes something or tries again.
class BookingRefusalNote extends StatelessWidget {
  const BookingRefusalNote(this.message, {super.key});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      liveRegion: true,
      container: true,
      child: Container(
        width: double.infinity,
        margin: EdgeInsets.only(bottom: 10.h),
        padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 10.h),
        decoration: BoxDecoration(
          color: ColorsManager.wash,
          borderRadius: BorderRadius.circular(10.r),
          border: Border.all(color: ColorsManager.mainColor),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              Icons.error_outline,
              size: 18.sp,
              color: ColorsManager.mainColor,
            ),
            SizedBox(width: 8.w),
            Expanded(
              child: Text(
                message,
                style: TextStyles.font14Medium.copyWith(
                  fontSize: 13.sp,
                  height: 1.35,
                  color: Colors.black87,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

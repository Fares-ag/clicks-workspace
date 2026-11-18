import 'package:clicks_user/core/helper/date_labels.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Home card for a scheduled booking that is not yet inside its active
/// window (the server sends it as `upcoming_booking`). Tapping it opens the
/// booking details, where the customer can still cancel it.
class UpcomingBookingCard extends StatelessWidget {
  final Map<String, dynamic> session;

  const UpcomingBookingCard({super.key, required this.session});

  /// Every upcoming booking, soonest first as the server sends them. Only
  /// the first used to be shown, so a second booking could not be opened or
  /// cancelled from the app.
  static List<Map<String, dynamic>> bookingsOf(Map<String, dynamic> session) {
    final all = session['upcoming_bookings'];
    if (all is List) {
      final list = all
          .whereType<Map>()
          .map((b) => Map<String, dynamic>.from(b))
          .toList();
      if (list.isNotEmpty) return list;
    }
    final first = session['upcoming_booking'];
    return first is Map ? [Map<String, dynamic>.from(first)] : const [];
  }

  @override
  Widget build(BuildContext context) {
    final bookings = bookingsOf(session);
    if (bookings.isEmpty) return const SizedBox.shrink();
    if (bookings.length == 1) return _card(context, bookings.first);
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [for (final b in bookings) _card(context, b)],
    );
  }

  Widget _card(BuildContext context, Map<String, dynamic> booking) {
    final when = DateTime.tryParse(booking['scheduled_for']?.toString() ?? '')
        ?.toLocal();
    final service = serviceTypeLabel(
      booking['service_type']?.toString(),
      fallbackLabel: booking['service_label']?.toString(),
    );
    final whenLabel =
        when == null ? '' : formatWeekdayDateTime(when);
    // A booking whose time has passed without a technician is not "upcoming":
    // say so, and let the customer open it to cancel or call.
    final overdue = booking['overdue'] == true ||
        (when != null && when.isBefore(DateTime.now()));

    return Padding(
      padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 4.h),
      child: Material(
        color: ColorsManager.card,
        borderRadius: BorderRadius.circular(14.r),
        child: InkWell(
          borderRadius: BorderRadius.circular(14.r),
          onTap: () => context.toNamed(
            Routes.serviceWaiting,
            arguments: ServiceWaitingArgs.fromBooking(booking),
          ),
          child: Ink(
            decoration: BoxDecoration(
              color: ColorsManager.card,
              borderRadius: BorderRadius.circular(14.r),
              border: Border.all(color: ColorsManager.cardBorder),
            ),
            padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 14.h),
            child: Row(
              children: [
                Container(
                  width: 40.w,
                  height: 40.w,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(10.r),
                    border: Border.all(color: ColorsManager.cardBorder),
                  ),
                  child: Icon(
                      overdue
                          ? Icons.event_busy_outlined
                          : Icons.event_available_outlined,
                      color: ColorsManager.mainColor,
                      size: 22.sp),
                ),
                SizedBox(width: 12.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        (overdue
                                ? 'dispatch.overdue_booking_title'
                                : 'dispatch.upcoming_booking_title')
                            .tr(),
                        style: TextStyles.font14Medium.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      SizedBox(height: 2.h),
                      Text(
                        'dispatch.upcoming_booking_body'.tr(
                          namedArgs: {'service': service, 'when': whenLabel},
                        ),
                        style: TextStyles.font12RegularGrey,
                      ),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right, color: ColorsManager.greyColor),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

import 'package:clicks_technician/core/helper/notification_time.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The light fill a job status word sits on (version 2 status pills).
SanadTone activityStatusTone(String status) {
  switch (status) {
    case 'completed':
      return SanadTone.green;
    case 'cancelled':
      return SanadTone.danger;
    case 'in_progress':
    case 'en_route':
    case 'arrived':
    case 'on_hold':
      return SanadTone.amber;
    case 'assigned':
    case 'accepted':
      return SanadTone.blue;
    default:
      return SanadTone.neutral;
  }
}

/// Activity list card: date, status pill, job id, vehicle, view details.
class ActivityJobCard extends StatelessWidget {
  const ActivityJobCard({
    super.key,
    required this.job,
    required this.onViewDetails,
  });

  final Map<String, dynamic> job;
  final VoidCallback onViewDetails;

  @override
  Widget build(BuildContext context) {
    final status = (job['job_status'] ?? job['status'] ?? '').toString();
    final statusLabel = JobDisplay.statusLabel(status);
    final affordance = _affordance(status, job);

    return SanadCard(
      padding: EdgeInsets.all(14.w),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.calendar_today_outlined,
                size: 15.r,
                color: SanadColors.muted,
              ),
              SizedBox(width: 6.w),
              Expanded(
                child: Text(
                  // The same time `JobDisplay.formatWhen` reads, written
                  // in the app's language.
                  jobDateTimeLabel(
                    job['dateTime'] ?? job['createdAt'] ?? job['assigned_at'],
                  ),
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    color: SanadColors.muted,
                    fontSize: 12.sp,
                  ),
                ),
              ),
              SizedBox(width: 8.w),
              SanadPill(statusLabel, tone: activityStatusTone(status)),
            ],
          ),
          SizedBox(height: 8.h),
          Text(
            t('Job Id: {id}', {'id': ltrCode(JobDisplay.ocId(job))}),
            style: TextStyle(
              fontFamily: 'Poppins',
              color: SanadColors.ink,
              fontWeight: FontWeight.w700,
              fontSize: 14.sp,
            ),
          ),
          SizedBox(height: 4.h),
          Text(
            JobDisplay.vehicleLine(job),
            style: TextStyle(
              fontFamily: 'Poppins',
              color: SanadColors.muted,
              fontSize: 14.sp,
              height: 1.35,
            ),
          ),
          if (affordance != null) ...[
            SizedBox(height: 4.h),
            Text(
              affordance,
              style: TextStyle(
                fontFamily: 'Poppins',
                color: SanadColors.red,
                fontWeight: FontWeight.w700,
                fontSize: 12.sp,
              ),
            ),
          ],
          SizedBox(height: 8.h),
          SizedBox(
            width: double.infinity,
            height: SanadSizes.buttonHeightSmall.h,
            child: ElevatedButton(
              onPressed: onViewDetails,
              style: ElevatedButton.styleFrom(
                backgroundColor: SanadColors.red,
                foregroundColor: Colors.white,
                elevation: 0,
                minimumSize: Size.zero,
                padding: EdgeInsets.zero,
                shape: RoundedRectangleBorder(
                  borderRadius:
                      BorderRadius.circular((SanadRadius.button - 2).r),
                ),
              ),
              child: Text(
                t('view details'),
                style: TextStyle(
                  fontFamily: 'Poppins',
                  color: Colors.white,
                  fontWeight: FontWeight.w600,
                  fontSize: 13.sp,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  String? _affordance(String status, Map<String, dynamic> job) {
    if (status == 'assigned') {
      return t('Needs accept');
    }
    if (['accepted', 'en_route', 'arrived', 'in_progress'].contains(status)) {
      return t('Active');
    }
    if (status == 'on_hold') {
      final phase = job['garage'] is Map ? job['garage']['phase']?.toString() : null;
      return phase == 'at_garage'
          ? t('At garage')
          : t('On hold — open it to resume');
    }
    if (status == 'completed' &&
        (job['payment_status']?.toString() ?? '') != 'paid') {
      return t('Needs payment');

    }
    return null;
  }
}

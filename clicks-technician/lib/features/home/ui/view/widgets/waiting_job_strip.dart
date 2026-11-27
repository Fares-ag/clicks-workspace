import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/pending_assignments_banner.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// "New job waiting" strip for the screens above Home (the job screen and the
/// Complete screen). A job assigned while one of those is open rings the
/// alarm; the banner and its Accept button live on Home, underneath, so the
/// technician heard an alarm with nothing on screen to explain it.
class WaitingJobStrip extends StatelessWidget {
  const WaitingJobStrip({super.key, required this.cubit});

  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<HomeCubit, HomeState>(
      bloc: cubit,
      builder: (context, _) {
        final onScreen = cubit.jobId;
        final count = cubit.pendingAssignedJobs
            .where((j) => (j['_id'] ?? j['job_id'])?.toString() != onScreen)
            .length;
        if (count == 0) return const SizedBox.shrink();
        final radius = BorderRadius.circular(SanadRadius.button.r);
        final text = TextStyle(
          fontFamily: 'Poppins',
          fontSize: 14.sp,
          fontWeight: FontWeight.w700,
          color: Colors.white,
        );
        return Material(
          color: SanadColors.redDark,
          borderRadius: radius,
          elevation: 3,
          shadowColor: Colors.black.withValues(alpha: 0.4),
          child: InkWell(
            borderRadius: radius,
            onTap: () => showPendingAssignmentsSheet(context, cubit),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 10.h),
              child: Row(
                children: [
                  Icon(
                    Icons.notifications_none_rounded,
                    color: Colors.white,
                    size: 20.sp,
                  ),
                  SizedBox(width: 10.w),
                  Expanded(
                    child: Text(
                      count == 1
                          ? t('New job waiting for you')
                          : t('{count} new jobs waiting for you',
                              {'count': count}),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: text,
                    ),
                  ),
                  Text(t('View'), style: text),
                  Icon(Icons.chevron_right, color: Colors.white, size: 20.sp),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

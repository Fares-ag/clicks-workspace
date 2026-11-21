import 'package:clicks_technician/core/theme/text_styles.dart';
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
        return Material(
          color: const Color(0xFF7A1A1A),
          borderRadius: BorderRadius.circular(12.r),
          elevation: 6,
          child: InkWell(
            borderRadius: BorderRadius.circular(12.r),
            onTap: () => showPendingAssignmentsSheet(context, cubit),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 10.h),
              child: Row(
                children: [
                  Icon(
                    Icons.notifications_active_rounded,
                    color: Colors.white,
                    size: 20.sp,
                  ),
                  SizedBox(width: 10.w),
                  Expanded(
                    child: Text(
                      count == 1
                          ? 'New job waiting for you'
                          : '$count new jobs waiting for you',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyles.font14RegularGrey.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  Text(
                    'View',
                    style: TextStyles.font12RegularGrey.copyWith(
                      color: Colors.white,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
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

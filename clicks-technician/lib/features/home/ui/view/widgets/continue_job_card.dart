import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The way back to a job in progress, on Home.
///
/// After the back arrow, or after the app was closed and reopened mid-job,
/// Home showed "waiting for jobs" and nothing about the job. It could only be
/// reached through Activity, then the job, then Continue.
class ContinueJobCard extends StatelessWidget {
  const ContinueJobCard({super.key, required this.cubit});

  final HomeCubit cubit;

  Future<void> _open(BuildContext context, String id) async {
    final ok = await cubit.focusJob(id);
    if (!ok || !context.mounted) return;
    await openActiveJobScreen(context, cubit);
  }

  @override
  Widget build(BuildContext context) {
    final jobs = cubit.jobsInProgress;
    if (jobs.isEmpty) return const SizedBox.shrink();

    final job = jobs.first;
    final id = (job['_id'] ?? job['job_id'])?.toString() ?? '';
    final status = (job['job_status'] ?? job['status'] ?? '').toString();
    final name = (job['clientName'] ?? '').toString().trim();
    final more = jobs.length - 1;

    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14.r),
      elevation: 8,
      child: InkWell(
        borderRadius: BorderRadius.circular(14.r),
        onTap: id.isEmpty ? null : () => _open(context, id),
        child: Padding(
          padding: EdgeInsets.fromLTRB(14.w, 12.h, 12.w, 12.h),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'Job in progress',
                      style: TextStyles.font12RegularGrey.copyWith(
                        color: ColorsManager.mainColor,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    SizedBox(height: 2.h),
                    Text(
                      name.isEmpty
                          ? JobDisplay.statusLabel(status)
                          : '$name · ${JobDisplay.statusLabel(status)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyles.font14RegularGrey.copyWith(
                        color: Colors.black87,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (more > 0) ...[
                      SizedBox(height: 2.h),
                      Text(
                        more == 1
                            ? '1 more job under Activity'
                            : '$more more jobs under Activity',
                        style: TextStyles.font12RegularGrey,
                      ),
                    ],
                  ],
                ),
              ),
              SizedBox(width: 10.w),
              Container(
                padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 9.h),
                decoration: BoxDecoration(
                  color: ColorsManager.mainColor,
                  borderRadius: BorderRadius.circular(10.r),
                ),
                child: Text(
                  'Continue',
                  style: TextStyles.font14RegularGrey.copyWith(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

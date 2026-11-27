import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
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

    final radius = BorderRadius.circular(SanadRadius.card.r);
    return Material(
      color: Colors.white,
      borderRadius: radius,
      child: InkWell(
        borderRadius: radius,
        onTap: id.isEmpty ? null : () => _open(context, id),
        child: Padding(
          padding: EdgeInsetsDirectional.fromSTEB(14.w, 12.h, 12.w, 12.h),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      t('Job in progress'),
                      style: _style(12, FontWeight.w700, SanadColors.red),
                    ),
                    SizedBox(height: 2.h),
                    Text(
                      name.isEmpty
                          ? JobDisplay.statusLabel(status)
                          : '$name · ${JobDisplay.statusLabel(status)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: _style(14, FontWeight.w700, SanadColors.ink),
                    ),
                    if (more > 0) ...[
                      SizedBox(height: 2.h),
                      Text(
                        more == 1
                            ? t('1 more job under Activity')
                            : t('{count} more jobs under Activity',
                                {'count': more}),
                        style: _style(12, FontWeight.w400, SanadColors.muted),
                      ),
                    ],
                  ],
                ),
              ),
              SizedBox(width: 10.w),
              Container(
                height: SanadSizes.buttonHeightSmall.r,
                alignment: Alignment.center,
                padding: EdgeInsets.symmetric(horizontal: 14.w),
                decoration: BoxDecoration(
                  color: SanadColors.red,
                  borderRadius: BorderRadius.circular(SanadRadius.button.r),
                ),
                child: Text(
                  t('Continue'),
                  style: _style(14, FontWeight.w600, Colors.white),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  static TextStyle _style(double size, FontWeight weight, Color color) =>
      TextStyle(
        fontFamily: 'Poppins',
        fontSize: size.sp,
        fontWeight: weight,
        color: color,
      );
}

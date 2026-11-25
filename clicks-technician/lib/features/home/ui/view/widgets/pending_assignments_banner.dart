import 'package:clicks_technician/core/config/job_fulfill_status.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import '../../../../../core/config/tech_market.dart';

/// Compact "N job(s) waiting for accept" banner shown on Home when dispatch
/// assigns more jobs while the technician is busy on another one.
///
/// Reads [HomeCubit.hasIncomingAssignedJob] / [HomeCubit.pendingAssignedJobs];
/// tapping opens a sheet listing the assigned jobs with an Accept button each
/// (see [showPendingAssignmentsSheet]).
class PendingAssignmentsBanner extends StatelessWidget {
  const PendingAssignmentsBanner({super.key, required this.cubit});

  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    final count = cubit.pendingAssignedJobs.length;
    if (count == 0 || !cubit.hasIncomingAssignedJob) {
      return const SizedBox.shrink();
    }
    final label =
        count == 1 ? '1 job waiting for accept' : '$count jobs waiting for accept';

    final radius = BorderRadius.circular(SanadRadius.button.r);
    return Material(
      color: SanadColors.redDark,
      borderRadius: radius,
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
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: _text(14, FontWeight.w700, Colors.white),
                ),
              ),
              Text('View', style: _text(14, FontWeight.w700, Colors.white)),
              Icon(Icons.chevron_right, color: Colors.white, size: 20.sp),
            ],
          ),
        ),
      ),
    );
  }
}

TextStyle _text(double size, FontWeight weight, Color color) => TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );

/// Bottom sheet listing assigned jobs from the queue, each with Accept.
Future<void> showPendingAssignmentsSheet(
  BuildContext context,
  HomeCubit cubit,
) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: SanadColors.ground,
    shape: RoundedRectangleBorder(
      borderRadius:
          BorderRadius.vertical(top: Radius.circular(SanadRadius.sheet.r)),
    ),
    builder: (_) => _PendingAssignmentsSheet(cubit: cubit),
  );
}

class _PendingAssignmentsSheet extends StatelessWidget {
  const _PendingAssignmentsSheet({required this.cubit});

  final HomeCubit cubit;

  String _idOf(Map<String, dynamic> job) =>
      (job['_id'] ?? job['job_id'] ?? '').toString();

  bool _busyOnAnotherJob(String jobId) {
    return cubit.activeJobs.any((j) {
      if (_idOf(j) == jobId) return false;
      final status = (j['job_status'] ?? j['status'] ?? '').toString();
      return JobFulfillStatus.isBlocking(
        status,
        paymentStatus: j['payment_status']?.toString(),
      );
    });
  }

  Future<void> _accept(BuildContext context, Map<String, dynamic> job) async {
    final id = _idOf(job);
    if (id.isEmpty) return;
    final busyElsewhere = _busyOnAnotherJob(id);
    final ok = await cubit.acceptJobById(id);
    if (!context.mounted) return;
    if (!ok) {
      AppSnackBars.errorSnackBar(
        cubit.lastActionError ?? 'Could not accept this job',
      );
      return;
    }
    Navigator.of(context).pop();
    if (busyElsewhere) {
      // Keep working the current job; the accepted one is reachable from
      // Activity → Continue job.
      AppSnackBars.successSnackBar('Job accepted — find it under Activity');
      return;
    }
    await cubit.focusJob(id);
    if (!context.mounted) return;
    await openActiveJobScreen(context, cubit);
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<HomeCubit, HomeState>(
      bloc: cubit,
      builder: (context, _) {
        final jobs = cubit.pendingAssignedJobs;
        return SafeArea(
          top: false,
          child: Padding(
            padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 16.h),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SanadSheetHandle(),
                SizedBox(height: 4.h),
                Text(
                  jobs.isEmpty
                      ? 'No jobs waiting for accept'
                      : 'Jobs waiting for accept',
                  style: _text(17, FontWeight.w700, SanadColors.ink),
                ),
                SizedBox(height: 12.h),
                if (jobs.isEmpty)
                  Padding(
                    padding: EdgeInsets.symmetric(vertical: 12.h),
                    child: Text(
                      'Every assignment has been accepted.',
                      style: _text(14, FontWeight.w400, SanadColors.muted),
                    ),
                  )
                else
                  ConstrainedBox(
                    constraints: BoxConstraints(maxHeight: 0.6.sh),
                    child: ListView.separated(
                      shrinkWrap: true,
                      itemCount: jobs.length,
                      separatorBuilder: (_, __) => SizedBox(height: 8.h),
                      itemBuilder: (context, i) => _PendingJobRow(
                        job: jobs[i],
                        busy: cubit.isLoadingAction,
                        onAccept: () => _accept(context, jobs[i]),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _PendingJobRow extends StatelessWidget {
  const _PendingJobRow({
    required this.job,
    required this.busy,
    required this.onAccept,
  });

  final Map<String, dynamic> job;
  final bool busy;
  final Future<void> Function() onAccept;

  @override
  Widget build(BuildContext context) {
    // A job that arrived over the live connection carries the name under
    // `customer`; one from a refresh carries `clientName`.
    final live = job['customer'];
    final customer = (job['clientName'] ??
            job['customerName'] ??
            (live is Map ? live['name'] : null) ??
            'Customer')
        .toString();
    final location = (job['location'] ?? '').toString();
    final issue = (job['issue'] ?? '').toString();
    final price = double.tryParse((job['price'] ?? '').toString());

    return SanadCard(
      padding: EdgeInsets.all(14.w),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        customer,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: _text(14, FontWeight.w700, SanadColors.ink),
                      ),
                    ),
                    if (price != null)
                      Text(
                        '${TechMarket.currency} ${price.toStringAsFixed(0)}',
                        style: _text(14, FontWeight.w700, SanadColors.ink),
                      ),
                  ],
                ),
                if (issue.isNotEmpty) ...[
                  SizedBox(height: 2.h),
                  Text(
                    issue,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: _text(12, FontWeight.w400, SanadColors.muted),
                  ),
                ],
                if (location.isNotEmpty) ...[
                  SizedBox(height: 2.h),
                  Text(
                    location,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: _text(12, FontWeight.w400, SanadColors.muted),
                  ),
                ],
              ],
            ),
          ),
          SizedBox(width: 10.w),
          SizedBox(
            height: SanadSizes.buttonHeightSmall.r,
            child: ElevatedButton(
              onPressed: busy ? null : onAccept,
              style: ElevatedButton.styleFrom(
                backgroundColor: SanadColors.red,
                foregroundColor: Colors.white,
                elevation: 0,
                minimumSize: Size(0, SanadSizes.buttonHeightSmall.r),
                padding: EdgeInsets.symmetric(horizontal: 16.w),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8.r),
                ),
              ),
              child: Text(
                'Accept',
                style: _text(14, FontWeight.w600, Colors.white),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

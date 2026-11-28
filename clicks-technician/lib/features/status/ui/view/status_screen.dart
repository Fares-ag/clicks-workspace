import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/approved_status_widget.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/pending_status_widget.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/rejected_status_widget.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class StatusScreen extends StatelessWidget {
  const StatusScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      body: SafeArea(
        child: BlocConsumer<StatusCubit, StatusState>(
          listener: (context, state) {
            context.read<StatusCubit>().goHomeIfApproved(context);
          },
          builder: (context, state) {
            final Widget card = switch (context.read<StatusCubit>().currentStatus) {
              StatusType.pending => const PendingStatusWidget(),
              StatusType.approved => const ApprovedStatusWidget(),
              StatusType.rejected => const RejectedStatusWidget(),
            };
            // The logo at the top and the card in the middle of the page.
            // It scrolls: a long rejection reason, or a small phone, can
            // make the card taller than the screen.
            return LayoutBuilder(
              builder: (context, constraints) => SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: constraints.maxHeight),
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(16.w, 22.h, 16.w, 16.h),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Padding(
                          padding: EdgeInsetsDirectional.only(start: 8.w),
                          child: Align(
                            alignment: AlignmentDirectional.centerStart,
                            child: Image.asset(
                              AssetsManager.logoFor(context),
                              height: 56.h,
                              color: SanadColors.red,
                              colorBlendMode: BlendMode.srcIn,
                            ),
                          ),
                        ),
                        SizedBox(height: 24.h),
                        _CentredCard(
                          minHeight: constraints.maxHeight - 38.h - 56.h - 24.h,
                          child: card,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Centres the card in the space under the logo; when the card is taller,
/// it simply takes the height it needs.
class _CentredCard extends StatelessWidget {
  const _CentredCard({required this.minHeight, required this.child});

  final double minHeight;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: BoxConstraints(minHeight: minHeight < 0 ? 0 : minHeight),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [child],
      ),
    );
  }
}

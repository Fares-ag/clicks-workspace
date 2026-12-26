import 'package:clicks_user/core/constants/job_status_labels.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/home/garage_job_card.dart';
import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/features/home/payment_hold_screen.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:clicks_user/features/settings/ui/view/edit_profile_screen.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// What Home has to tell the customer about, read from the session.
///
/// Each of these used to be either invisible on Home or a screen the app
/// forced open with no way out:
///  - a "service now" request waiting for dispatch (invisible, and it makes
///    the server refuse an SOS);
///  - a job on hold (a details page with no back button, on every launch);
///  - a job completed before it was paid, e.g. while a payment link is
///    outstanding (a "Payment needed" page with no Home, on every launch).
class HomeSessionInfo {
  HomeSessionInfo._();

  /// A service request dispatch has not finished arranging yet.
  static Map<String, dynamic>? activeServiceRequest(Map<String, dynamic> session) {
    final raw = session['active_service_request'];
    if (raw is! Map) return null;
    final status = raw['status']?.toString() ?? '';
    if (status != 'pending' && status != 'assigned') return null;
    return Map<String, dynamic>.from(raw);
  }

  /// A live job dispatch has paused (the garage card covers garage stays).
  static Map<String, dynamic>? heldJob(Map<String, dynamic> session) {
    final raw = session['live_job'];
    if (raw is! Map) return null;
    if (raw['job_status']?.toString() != 'on_hold') return null;
    final garage = raw['garage'];
    final phase = garage is Map ? garage['phase']?.toString() : null;
    if (phase == 'at_garage' || phase == 'returning') return null;
    final kind = session['session_kind']?.toString();
    if (kind == 'at_garage' || kind == 'returning') return null;
    return Map<String, dynamic>.from(raw);
  }

  /// The SOS or job help is on its way for. Its own screen can be left with
  /// Back, and Home then showed nothing at all about it. Held, garage and
  /// unpaid jobs have their own cards.
  static SessionTarget? activeHelp(Map<String, dynamic> session) {
    final target = SessionResume.resolve(session);
    final isSos =
        target.route == Routes.timerSos || target.route == Routes.inCall;
    if (isSos) return target;
    if (GarageJobCard.shouldShow(session)) return null;
    return const {
      Routes.findingTechnician,
      Routes.technicianTracking,
      Routes.jobInProgress,
    }.contains(target.route)
        ? target
        : null;
  }

  /// A finished job that has not been paid yet.
  static Map<String, dynamic>? unpaidJob(Map<String, dynamic> session) {
    final raw = session['unpaid_job'];
    if (raw is! Map) return null;
    return Map<String, dynamic>.from(raw);
  }
}

/// One row: icon, title, a line of detail, chevron.
class HomeNoticeCard extends StatelessWidget {
  const HomeNoticeCard({
    super.key,
    required this.icon,
    required this.title,
    required this.body,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String body;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 4.h),
      child: Material(
        color: ColorsManager.wash,
        borderRadius: BorderRadius.circular(14.r),
        child: InkWell(
          borderRadius: BorderRadius.circular(14.r),
          onTap: onTap,
          child: Ink(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14.r),
              border: Border.all(color: ColorsManager.washBorder),
            ),
            padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 14.h),
            child: Row(
              children: [
                Icon(icon, color: ColorsManager.mainColor, size: 26.sp),
                SizedBox(width: 12.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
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
                Icon(Icons.chevron_right, color: ColorsManager.greyColor),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "Your SOS is active" / "Help is under way": back to the live screen.
class ActiveHelpCard extends StatelessWidget {
  const ActiveHelpCard({super.key, required this.session, this.onReturn});

  final Map<String, dynamic> session;
  final VoidCallback? onReturn;

  @override
  Widget build(BuildContext context) {
    final target = HomeSessionInfo.activeHelp(session);
    if (target == null) return const SizedBox.shrink();
    final (title, body) = switch (target.route) {
      Routes.timerSos => (
          'home.active_sos_title'.tr(),
          'home.active_sos_waiting'.tr(),
        ),
      Routes.inCall => (
          'home.active_sos_title'.tr(),
          'home.active_sos_in_call'.tr(),
        ),
      Routes.findingTechnician => (
          'home.active_job_title'.tr(),
          'home.active_job_finding'.tr(),
        ),
      _ => (
          'home.active_job_title'.tr(),
          'home.active_job_body'.tr(
            namedArgs: {'status': JobStatusLabels.labelFor(target.status)},
          ),
        ),
    };
    return HomeNoticeCard(
      icon: Icons.emergency_share_outlined,
      title: title,
      body: body,
      onTap: () async {
        await SessionResume.go(context, session, replace: false);
        onReturn?.call();
      },
    );
  }
}

/// Signed up with only a number: asks for the name, without getting in the
/// way of anything.
class AddNameCard extends StatelessWidget {
  const AddNameCard({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SettingsCubit, SettingsState>(
      builder: (context, state) {
        final profile = context.read<SettingsCubit>().profile;
        if (profile == null || !profile.namePending) {
          return const SizedBox.shrink();
        }
        return HomeNoticeCard(
          icon: Icons.person_outline,
          title: 'home.add_name_title'.tr(),
          body: 'home.add_name_body'.tr(),
          onTap: () => context.pushSmooth(const EditProfileScreen()),
        );
      },
    );
  }
}

/// "We're arranging your Battery Change" — opens the request, where the
/// customer can cancel it.
class ActiveServiceRequestCard extends StatelessWidget {
  const ActiveServiceRequestCard({super.key, required this.session, this.onReturn});

  final Map<String, dynamic> session;
  final VoidCallback? onReturn;

  @override
  Widget build(BuildContext context) {
    final request = HomeSessionInfo.activeServiceRequest(session);
    if (request == null) return const SizedBox.shrink();
    final service = serviceTypeLabel(
      request['service_type']?.toString(),
      fallbackLabel: request['service_label']?.toString(),
    );
    return HomeNoticeCard(
      icon: Icons.build_circle_outlined,
      title: 'home.service_pending_title'.tr(namedArgs: {'service': service}),
      body: 'home.service_pending_body'.tr(),
      onTap: () async {
        await context.toNamed(
          Routes.serviceWaiting,
          arguments: ServiceWaitingArgs.fromBooking(request),
        );
        onReturn?.call();
      },
    );
  }
}

/// "Your job is on hold" — opens the job details over Home.
class HeldJobCard extends StatelessWidget {
  const HeldJobCard({super.key, required this.session, this.onReturn});

  final Map<String, dynamic> session;
  final VoidCallback? onReturn;

  @override
  Widget build(BuildContext context) {
    final job = HomeSessionInfo.heldJob(session);
    if (job == null) return const SizedBox.shrink();
    final reason = job['hold_reason']?.toString().trim() ?? '';
    return HomeNoticeCard(
      icon: Icons.pause_circle_outline,
      title: 'home.held_job_title'.tr(),
      body: reason.isNotEmpty
          ? 'home.held_job_reason'.tr(namedArgs: {'reason': reason})
          : 'home.held_job_body'.tr(),
      onTap: () async {
        await context.toNamed(
          Routes.activityDetails,
          arguments: SessionResume.jobDtoFromSession(job),
        );
        onReturn?.call();
      },
    );
  }
}

/// "Payment due · QAR 150" — opens the payment page over Home. It never
/// blocks Home: a customer who still owes for a job can raise an SOS.
class UnpaidJobCard extends StatelessWidget {
  const UnpaidJobCard({super.key, required this.session, this.onReturn});

  final Map<String, dynamic> session;
  final VoidCallback? onReturn;

  @override
  Widget build(BuildContext context) {
    final job = HomeSessionInfo.unpaidJob(session);
    if (job == null) return const SizedBox.shrink();
    final total = jobPayableTotal(job);
    return HomeNoticeCard(
      icon: Icons.receipt_long_outlined,
      title: total == null
          ? 'home.unpaid_card_title'.tr()
          : 'home.unpaid_card_title_amount'.tr(
              namedArgs: {
                'amount':
                    '${currencyLabel(jobCurrencyCode(job))} ${formatQarAmount(total)}',
              },
            ),
      body: 'home.unpaid_card_body'.tr(),
      onTap: () async {
        await context.toNamed(
          Routes.paymentHold,
          arguments: PaymentHoldArgs.fromJob(job),
        );
        onReturn?.call();
      },
    );
  }
}

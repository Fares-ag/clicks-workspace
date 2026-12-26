import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/features/home/cancel_feedback.dart';
import 'dart:async';
import 'dart:ui' as ui;

import 'package:clicks_user/core/components/clicks_card.dart';
import 'package:clicks_user/core/constants/map_style.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/assets_manager.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/helper/google_maps_loader.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/customer_notification_router.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/event_scope.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/sos_services/sos_support_contact.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/home/inspection_fee.dart';
import 'package:clicks_user/features/home/job_cancel_api.dart';
import 'package:clicks_user/features/home/skipcash_pay.dart';
import 'package:clicks_user/features/home/timer_sos_screen.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/foundation.dart' show Factory, kIsWeb, visibleForTesting;
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

class FindingTechnicianArgs {
  final String jobId;
  final String jobReference;
  final double? latitude;
  final double? longitude;

  /// The job's inspection fee as last seen, so a request waiting for the
  /// payment opens on "Confirm your request" and not on "Finding" first.
  final InspectionFee? fee;

  /// When the job was created. A cold start uses this so the "searching"
  /// clock does not begin again at 0:00.
  final DateTime? startedAt;
  const FindingTechnicianArgs({
    required this.jobId,
    this.jobReference = '',
    this.latitude,
    this.longitude,
    this.fee,
    this.startedAt,
  });
}

@visibleForTesting
String formatFindingElapsed(Duration elapsed) {
  final total = elapsed.inSeconds.clamp(0, 99 * 60);
  final minutes = total ~/ 60;
  final seconds = total % 60;
  return '$minutes:${seconds.toString().padLeft(2, '0')}';
}

@visibleForTesting
bool showFindingCallPrimary({
  required bool waitedLongEnough,
  required bool highDemand,
}) =>
    waitedLongEnough || highDemand;

/// A job exists but no technician is assigned yet (`pending`) — dispatch
/// created it without one, or the technician handed it back. Without this
/// the customer saw Home and raised a second SOS (scenarios 45, 48).
class FindingTechnicianScreen extends StatefulWidget {
  final FindingTechnicianArgs args;
  const FindingTechnicianScreen({super.key, required this.args});

  @override
  State<FindingTechnicianScreen> createState() =>
      _FindingTechnicianScreenState();
}

class _FindingTechnicianScreenState extends State<FindingTechnicianScreen>
    with WidgetsBindingObserver {
  Timer? _tick;
  bool _busy = false;
  bool _navigating = false;
  int _ticks = 0;
  late final DateTime _openedAt = widget.args.startedAt ?? DateTime.now();
  late String _jobReference = widget.args.jobReference;
  String? _vehicle;
  String? _location;
  LatLng? _pin;

  /// The SOS inspection fee on this job, when it has one. While it is
  /// unpaid this screen asks for the payment instead of "finding".
  late InspectionFee? _fee = widget.args.fee;
  bool _paying = false;

  late final EventScope _scope = EventScope(jobId: widget.args.jobId);

  Duration get _elapsed => DateTime.now().difference(_openedAt);

  bool get _canShowGoogleMap {
    if (kIsWeb && !isGoogleMapsAvailable) return false;
    final binding = WidgetsBinding.instance.runtimeType.toString();
    if (binding.contains('TestWidgets')) return false;
    return true;
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final lat = widget.args.latitude;
    final lng = widget.args.longitude;
    if (lat != null && lng != null) _pin = LatLng(lat, lng);
    ActiveSessionScreen.enter(
      Routes.findingTechnician,
      widget.args.jobId,
      () => mounted && (ModalRoute.of(context)?.isCurrent ?? true),
      this,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final cubit = context.read<SosCubit>();
      cubit.socketService.ensureConnected();
      _seedPinFromCubit(cubit);
      cubit.refreshSessionExtras().then((_) {
        if (mounted) setState(() {});
      });
      _check();
    });
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {});
      _ticks++;
      if (_ticks % 5 == 0) _check();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    ActiveSessionScreen.leave(Routes.findingTechnician, widget.args.jobId, this);
    _tick?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _check();
  }

  /// Leave as soon as the job is no longer pending (assigned, cancelled...).
  Future<void> _check() async {
    if (_navigating || !mounted) return;
    try {
      // Follow THIS job, not the session's "live job" — with two cars the
      // session may be describing the other one (scenario 62).
      final res = await SessionService.getJob(widget.args.jobId);
      if (!mounted) return;
      final job = res?['job'];
      if (job is! Map) return;
      if (job['job_status']?.toString() == 'pending') {
        _applyPendingJob(Map<String, dynamic>.from(job));
        return;
      }
      _navigating = true;
      _tick?.cancel();
      final asSession = CustomerNotificationRouter.sessionForJob(
        Map<String, dynamic>.from(job),
        res?['cancel_policy'],
      );
      if (asSession == null) {
        if (job['job_status']?.toString() == 'cancelled') {
          AppSnackBars.errorSnackBar('dispatch.job_cancelled'.tr());
        }
        context.offAllNamed(Routes.home);
        return;
      }
      await SessionResume.go(context, asSession);
    } catch (_) {}
  }

  void _seedPinFromCubit(SosCubit cubit) {
    if (_pin != null) return;
    final p = cubit.lastKnownPosition;
    if (p == null) return;
    setState(() => _pin = LatLng(p.latitude, p.longitude));
  }

  void _applyPendingJob(Map<String, dynamic> job) {
    final ref = job['job_reference']?.toString() ?? '';
    final vehicle = vehicleLineFromJob(job);
    final location = locationLineFromJob(job, context);
    final point = SessionResume.customerLatLng(job, context);
    final pin = point == null ? null : LatLng(point.$1, point.$2);
    final fee = InspectionFee.fromJob(job);
    if (ref == _jobReference &&
        vehicle == _vehicle &&
        location == _location &&
        pin == _pin &&
        fee == _fee) {
      return;
    }
    setState(() {
      if (ref.isNotEmpty) _jobReference = ref;
      _vehicle = vehicle;
      _location = location;
      if (pin != null) _pin = pin;
      _fee = fee;
    });
  }

  /// Opens the card checkout for the inspection fee. When it is paid the
  /// server assigns the technician; the next check moves this screen on.
  Future<void> _payFee() async {
    final fee = _fee;
    if (fee == null || _paying || _busy) return;
    setState(() => _paying = true);
    final result = await InspectionFeePay.start(context, widget.args.jobId, fee);
    if (!mounted) return;
    setState(() => _paying = false);
    switch (result) {
      case SkipcashPayResult.paid:
        AppSnackBars.successSnackBar('dispatch.fee_paid'.tr());
      case SkipcashPayResult.failed:
        AppSnackBars.errorSnackBar('dispatch.fee_pay_failed'.tr());
      case SkipcashPayResult.unavailable:
        AppSnackBars.errorSnackBar('dispatch.fee_pay_unavailable'.tr());
      case SkipcashPayResult.cancelled:
      case SkipcashPayResult.refunding:
        break;
    }
    await _check();
  }

  Future<void> _copyReference() async {
    if (_jobReference.isEmpty) return;
    await Clipboard.setData(ClipboardData(text: '#$_jobReference'));
    if (!mounted) return;
    AppSnackBars.successSnackBar('dispatch.reference_copied'.tr());
  }

  Future<void> _confirmCancel() async {
    if (_busy) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('dispatch.cancel_finding_title'.tr()),
        content: Text('dispatch.cancel_finding_body'.tr()),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text('dispatch.keep_waiting'.tr()),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text('dispatch.cancel_free'.tr()),
          ),
        ],
      ),
    );
    if (confirmed == true) await _cancel();
  }

  Future<void> _cancel() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await JobCancelApi.cancelCustomer(
        jobId: widget.args.jobId,
        reason: 'no_longer_needed',
      );
      if (!mounted) return;
      _navigating = true;
      _tick?.cancel();
      AppSnackBars.successSnackBar('dispatch.job_cancelled'.tr());
      context.offAllNamed(Routes.home);
    } catch (e) {
      if (!mounted) return;
      // Says why, with "Call us" one tap away when calling is the next step.
      showCancelError(e);
      setState(() => _busy = false);
      // The job may have moved on (started, put on hold, already cancelled):
      // show the screen it is really on.
      SessionSync.instance.resync(reason: 'cancel:refused', force: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cubit = context.watch<SosCubit>();
    final callPrimary = showFindingCallPrimary(
      waitedLongEnough:
          _elapsed.inSeconds >= SosCubit.contactCountdownSeconds,
      highDemand: cubit.highDemand,
    );
    final outstanding = cubit.outstandingBalance;
    final fee = _fee;
    final feeDue = fee != null && fee.awaitingPayment;
    final feeLeft = feeDue ? fee.timeLeft(DateTime.now()) : null;

    return Scaffold(
      backgroundColor: Colors.white,
      body: BlocListener<SosCubit, SosState>(
        listenWhen: (_, state) => _scope.matchesState(state),
        listener: (context, state) {
          if (state is TechnicianAssigned ||
              state is TechnicianAccepted ||
              state is TechnicianEnRoute ||
              state is JobCancelled) {
            _check();
          }
        },
        child: SafeArea(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24.w),
            child: Column(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    padding: EdgeInsets.only(top: 36.h, bottom: 16.h),
                    child: Column(
                      children: [
                        Text(
                          (feeDue
                                  ? 'dispatch.fee_title'
                                  : 'dispatch.finding_technician_title')
                              .tr(),
                          style:
                              TextStyles.font28Bold.copyWith(fontSize: 28.sp),
                          textAlign: TextAlign.center,
                        ),
                        if (_jobReference.isNotEmpty) ...[
                          SizedBox(height: 10.h),
                          _JobReferenceChip(
                            reference: _jobReference,
                            onCopy: _copyReference,
                          ),
                        ],
                        SizedBox(height: 8.h),
                        if (!feeDue)
                          Text(
                            'dispatch.finding_elapsed'.tr(
                              namedArgs: {
                                'time': ltrText(formatFindingElapsed(_elapsed)),
                              },
                            ),
                            key: const ValueKey('finding-elapsed'),
                            style: TextStyles.font14Medium.copyWith(
                              color: ColorsManager.mainColor,
                            ),
                            textAlign: TextAlign.center,
                          )
                        else if (!fee.expired &&
                            feeLeft != null &&
                            feeLeft > Duration.zero)
                          Text(
                            'dispatch.fee_time_left'.tr(
                              namedArgs: {
                                'time': ltrText(formatFeeTimeLeft(feeLeft)),
                              },
                            ),
                            key: const ValueKey('fee-time-left'),
                            style: TextStyles.font14Medium.copyWith(
                              color: ColorsManager.mainColor,
                            ),
                            textAlign: TextAlign.center,
                          )
                        else
                          Text(
                            'dispatch.fee_expired'.tr(),
                            key: const ValueKey('fee-expired'),
                            style: TextStyles.font14Medium.copyWith(
                              color: ColorsManager.mainColor,
                            ),
                            textAlign: TextAlign.center,
                          ),
                        SizedBox(height: 12.h),
                        Text(
                          feeDue
                              ? inCurrency(
                                  'dispatch.fee_body'.tr(
                                    namedArgs: {'amount': fee.amountLabel},
                                  ),
                                  fee.currency,
                                )
                              : 'dispatch.finding_technician_body'.tr(),
                          style: TextStyles.font14Regular.copyWith(
                            color: ColorsManager.grey,
                            height: 1.4,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        if (outstanding > 0)
                          OutstandingBalanceBanner(amount: outstanding),
                        if (cubit.highDemand) const HighDemandBanner(),
                        SizedBox(height: 20.h),
                        if (feeDue)
                          _FeeCard(fee: fee)
                        else ...[
                          if (_pin != null && _canShowGoogleMap)
                            _SearchingMap(pin: _pin!)
                          else
                            const _SearchingPulse(),
                          SizedBox(height: 8.h),
                          _StatusSteps(),
                        ],
                        if (_vehicle != null || _location != null) ...[
                          SizedBox(height: 16.h),
                          _ContextCard(
                            vehicle: _vehicle,
                            location: _location,
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                if (feeDue) ...[
                  _ActionButton(
                    filled: true,
                    onPressed: _paying || _busy ? null : _payFee,
                    label: inCurrency(
                      'dispatch.fee_pay_button'.tr(
                        namedArgs: {'amount': fee.amountLabel},
                      ),
                      fee.currency,
                    ),
                    child: _paying
                        ? SizedBox(
                            width: 22.w,
                            height: 22.w,
                            child: const CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : null,
                  ),
                  SizedBox(height: 12.h),
                ] else if (callPrimary) ...[
                  Text(
                    'dispatch.still_connecting_body'.tr(),
                    style: TextStyles.font12RegularBlack.copyWith(
                      color: ColorsManager.grey,
                      height: 1.35,
                    ),
                    textAlign: TextAlign.center,
                  ),
                  SizedBox(height: 10.h),
                ],
                _ActionButton(
                  // While the fee is due, paying is the one filled button.
                  filled: !feeDue,
                  onPressed: SosSupportContact.call,
                  leading: SvgPicture.asset(
                    AssetsManager.phoneCallSvg,
                    width: 20.w,
                    height: 20.w,
                    colorFilter: feeDue
                        ? const ColorFilter.mode(
                            ColorsManager.mainColor,
                            BlendMode.srcIn,
                          )
                        : null,
                  ),
                  label: 'dispatch.call_us_now'.tr(),
                ),
                SizedBox(height: feeDue ? 4.h : 12.h),
                if (feeDue)
                  TextButton(
                    onPressed: _busy || _paying ? null : _confirmCancel,
                    style: TextButton.styleFrom(
                      foregroundColor: ColorsManager.grey,
                      minimumSize: Size(double.infinity, 44.h),
                    ),
                    child: Text('dispatch.cancel_free'.tr()),
                  )
                else
                  _ActionButton(
                    filled: false,
                    onPressed: _busy ? null : _confirmCancel,
                    label: 'dispatch.cancel_free'.tr(),
                    child: _busy
                        ? SizedBox(
                            width: 22.w,
                            height: 22.w,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: ColorsManager.mainColor,
                            ),
                          )
                        : null,
                  ),
                SizedBox(height: feeDue ? 12.h : 24.h),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// What the customer is paying and what it does, while the fee is due.
class _FeeCard extends StatelessWidget {
  const _FeeCard({required this.fee});

  final InspectionFee fee;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(18.w, 18.h, 18.w, 16.h),
      decoration: BoxDecoration(
        color: ColorsManager.wash,
        borderRadius: BorderRadius.circular(16.r),
        border: Border.all(
          color: ColorsManager.mainColor.withValues(alpha: 0.25),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'dispatch.fee_card_label'.tr(),
            style: TextStyles.font14Medium.copyWith(
              color: const Color(0xFF475467),
            ),
          ),
          SizedBox(height: 6.h),
          Text(
            ltrText('${currencyLabel(fee.currency)} ${fee.amountLabel}'),
            style: TextStyles.font28Bold.copyWith(
              fontSize: 32.sp,
              color: ColorsManager.mainColor,
            ),
          ),
          SizedBox(height: 12.h),
          for (final key in const [
            'dispatch.fee_point_confirm',
            'dispatch.fee_point_on_top',
            'dispatch.fee_point_refund',
          ])
            Padding(
              padding: EdgeInsets.only(bottom: 8.h),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.check_rounded,
                    size: 18.sp,
                    color: ColorsManager.mainColor,
                  ),
                  SizedBox(width: 10.w),
                  Expanded(
                    child: Text(
                      key.tr(),
                      style: TextStyles.font14Regular.copyWith(
                        color: const Color(0xFF344054),
                        height: 1.35,
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _JobReferenceChip extends StatelessWidget {
  final String reference;
  final VoidCallback onCopy;
  const _JobReferenceChip({required this.reference, required this.onCopy});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: ltrText('#$reference'),
      onTap: onCopy,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onCopy,
          borderRadius: BorderRadius.circular(14.r),
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 8.w, vertical: 6.h),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  ltrText('#$reference'),
                  style: TextStyles.font14Medium.copyWith(
                    color: ColorsManager.blackColor,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                SizedBox(width: 6.w),
                Icon(
                  Icons.copy_outlined,
                  size: 16.sp,
                  color: ColorsManager.grey,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StatusSteps extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return ClicksCard(
      radius: 14,
      padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 12.h),
      child: Column(
        children: [
          _StepRow(
            done: true,
            active: false,
            label: 'dispatch.finding_step_received'.tr(),
          ),
          _StepRow(
            done: false,
            active: true,
            label: 'dispatch.finding_step_assigning'.tr(),
          ),
          _StepRow(
            done: false,
            active: false,
            label: 'dispatch.finding_step_enroute'.tr(),
          ),
        ],
      ),
    );
  }
}

class _StepRow extends StatelessWidget {
  final bool done;
  final bool active;
  final String label;
  const _StepRow({
    required this.done,
    required this.active,
    required this.label,
  });

  @override
  Widget build(BuildContext context) {
    final color = done || active
        ? ColorsManager.mainColor
        : ColorsManager.grey.withValues(alpha: 0.7);
    return Padding(
      padding: EdgeInsets.symmetric(vertical: 6.h),
      child: Row(
        children: [
          SizedBox(
            width: 22.w,
            height: 22.w,
            child: done
                ? Icon(
                    Icons.check_circle,
                    size: 22.sp,
                    color: ColorsManager.mainColor,
                  )
                : active
                    ? Padding(
                        padding: EdgeInsets.all(2.w),
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: ColorsManager.mainColor,
                        ),
                      )
                    : Icon(
                        Icons.radio_button_unchecked,
                        size: 22.sp,
                        color: color,
                      ),
          ),
          SizedBox(width: 10.w),
          Expanded(
            child: Text(
              label,
              style: TextStyles.font14Medium.copyWith(
                color: color,
                fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ContextCard extends StatelessWidget {
  final String? vehicle;
  final String? location;
  const _ContextCard({this.vehicle, this.location});

  @override
  Widget build(BuildContext context) {
    return ClicksCard(
      radius: 14,
      padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 12.h),
      child: Column(
        children: [
          if (vehicle != null)
            _ContextRow(
              leading: SvgPicture.asset(
                AssetsManager.carSvg,
                width: 20.w,
                height: 20.w,
                colorFilter: const ColorFilter.mode(
                  ColorsManager.mainColor,
                  BlendMode.srcIn,
                ),
              ),
              text: vehicle!,
            ),
          if (vehicle != null && location != null) SizedBox(height: 10.h),
          if (location != null)
            _ContextRow(
              leading: SizedBox(
                width: 20.w,
                height: 20.w,
                child: const _ClicksPin(size: 20),
              ),
              text: location!,
            ),
        ],
      ),
    );
  }
}

class _ContextRow extends StatelessWidget {
  final Widget leading;
  final String text;
  const _ContextRow({required this.leading, required this.text});

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        leading,
        SizedBox(width: 10.w),
        Expanded(
          child: Text(
            text,
            style: TextStyles.font14Regular.copyWith(
              color: ColorsManager.blackColor,
              height: 1.35,
            ),
          ),
        ),
      ],
    );
  }
}

class _ActionButton extends StatelessWidget {
  final bool filled;
  final VoidCallback? onPressed;
  final Widget? leading;
  final String label;
  final Widget? child;
  const _ActionButton({
    required this.filled,
    required this.onPressed,
    required this.label,
    this.leading,
    this.child,
  });

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(14.r),
    );
    final text = Text(
      label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyles.font14Medium.copyWith(
        color: filled ? Colors.white : ColorsManager.mainColor,
      ),
    );
    final content = child ??
        (leading == null
            ? text
            : Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  leading!,
                  SizedBox(width: 8.w),
                  Flexible(child: text),
                ],
              ));

    if (filled) {
      return SizedBox(
        width: double.infinity,
        height: 55.h,
        child: FilledButton(
          onPressed: onPressed,
          style: FilledButton.styleFrom(
            backgroundColor: ColorsManager.mainColor,
            shape: shape,
          ),
          child: content,
        ),
      );
    }
    return SizedBox(
      width: double.infinity,
      height: 55.h,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          side: BorderSide(color: ColorsManager.mainColor),
          shape: shape,
        ),
        child: content,
      ),
    );
  }
}

class _SearchingMap extends StatefulWidget {
  final LatLng pin;
  const _SearchingMap({required this.pin});

  @override
  State<_SearchingMap> createState() => _SearchingMapState();
}

class _SearchingMapState extends State<_SearchingMap>
    with SingleTickerProviderStateMixin {
  GoogleMapController? _map;
  Timer? _paint;
  BitmapDescriptor? _pinIcon;
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2200),
  );

  @override
  void initState() {
    super.initState();
    clicksMapPinDescriptor().then((icon) {
      if (mounted) setState(() => _pinIcon = icon);
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduce = MediaQuery.disableAnimationsOf(context);
    if (reduce) {
      _paint?.cancel();
      _paint = null;
      if (_pulse.isAnimating) _pulse.stop();
      _pulse.value = 0.35;
      return;
    }
    if (!_pulse.isAnimating) _pulse.repeat();
    _paint ??= Timer.periodic(const Duration(milliseconds: 120), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void didUpdateWidget(covariant _SearchingMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.pin != widget.pin) {
      _map?.animateCamera(CameraUpdate.newLatLng(widget.pin));
    }
  }

  @override
  void dispose() {
    _paint?.cancel();
    _pulse.dispose();
    _map?.dispose();
    super.dispose();
  }

  Set<Circle> _circles(double progress) {
    const maroon = ColorsManager.mainColor;
    final circles = <Circle>{};
    for (var i = 0; i < 3; i++) {
      final t = (progress + i / 3) % 1.0;
      circles.add(
        Circle(
          circleId: CircleId('pulse-$i'),
          center: widget.pin,
          radius: 50 + 280 * t,
          fillColor: maroon.withValues(alpha: (1 - t) * 0.10),
          strokeColor: maroon.withValues(alpha: (1 - t) * 0.45),
          strokeWidth: 2,
        ),
      );
    }
    return circles;
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'dispatch.finding_technician_title'.tr(),
      liveRegion: true,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(14.r),
        child: SizedBox(
          height: 220.h,
          width: double.infinity,
          child: GoogleMap(
            initialCameraPosition: CameraPosition(
              target: widget.pin,
              zoom: 15.5,
            ),
            style: kMapStyle,
            markers: {
              Marker(
                markerId: const MarkerId('customer'),
                position: widget.pin,
                icon: _pinIcon ??
                    BitmapDescriptor.defaultMarkerWithHue(
                      BitmapDescriptor.hueRed,
                    ),
                anchor: const Offset(0.5, 0.9),
              ),
            },
            circles: _circles(_pulse.value),
            myLocationEnabled: false,
            myLocationButtonEnabled: false,
            zoomControlsEnabled: false,
            mapToolbarEnabled: false,
            compassEnabled: false,
            rotateGesturesEnabled: false,
            tiltGesturesEnabled: false,
            scrollGesturesEnabled: false,
            zoomGesturesEnabled: true,
            onMapCreated: (controller) => _map = controller,
            gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
              Factory<OneSequenceGestureRecognizer>(
                () => EagerGestureRecognizer(),
              ),
            },
          ),
        ),
      ),
    );
  }
}

class _SearchingPulse extends StatefulWidget {
  const _SearchingPulse();

  @override
  State<_SearchingPulse> createState() => _SearchingPulseState();
}

class _SearchingPulseState extends State<_SearchingPulse>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2200),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduce = MediaQuery.disableAnimationsOf(context);
    if (reduce) {
      if (_controller.isAnimating) _controller.stop();
      _controller.value = 0.35;
    } else if (!_controller.isAnimating) {
      _controller.repeat();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'dispatch.finding_technician_title'.tr(),
      liveRegion: true,
      child: SizedBox(
        height: 168.h,
        width: double.infinity,
        child: AnimatedBuilder(
          animation: _controller,
          builder: (context, child) {
            return CustomPaint(
              painter: _PulsePainter(
                progress: _controller.value,
                color: ColorsManager.mainColor,
              ),
              child: child,
            );
          },
          child: const Center(child: _ClicksPin(size: 48)),
        ),
      ),
    );
  }
}

class _ClicksPin extends StatelessWidget {
  final double size;
  const _ClicksPin({this.size = 36});

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      size: Size(size, size),
      painter: const _ClicksPinPainter(),
    );
  }
}

class _ClicksPinPainter extends CustomPainter {
  const _ClicksPinPainter();

  @override
  void paint(Canvas canvas, Size size) {
    paintClicksPin(canvas, size);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

void paintClicksPin(Canvas canvas, Size size) {
  final fill = Paint()
    ..color = ColorsManager.mainColor
    ..style = PaintingStyle.fill;
  final w = size.width;
  final h = size.height;
  final cx = w / 2;
  final head = Offset(cx, h * 0.38);
  final headR = w * 0.28;
  final path = Path()
    ..moveTo(cx, h * 0.92)
    ..quadraticBezierTo(
      w * 0.16,
      h * 0.58,
      head.dx - headR * 0.82,
      head.dy + headR * 0.35,
    )
    ..arcTo(
      Rect.fromCircle(center: head, radius: headR),
      3.5,
      5.5,
      false,
    )
    ..quadraticBezierTo(w * 0.84, h * 0.58, cx, h * 0.92)
    ..close();
  canvas.drawPath(path, fill);
  canvas.drawCircle(
    head,
    headR * 0.38,
    Paint()..color = Colors.white,
  );
}

Future<BitmapDescriptor> clicksMapPinDescriptor() async {
  const logical = 80.0;
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  paintClicksPin(canvas, const Size(logical, logical));
  final picture = recorder.endRecording();
  final image = await picture.toImage(logical.toInt(), logical.toInt());
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  picture.dispose();
  image.dispose();
  return BitmapDescriptor.bytes(bytes!.buffer.asUint8List());
}

class _PulsePainter extends CustomPainter {
  final double progress;
  final Color color;
  _PulsePainter({required this.progress, required this.color});

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final maxR = size.shortestSide / 2;
    for (var i = 0; i < 3; i++) {
      final t = (progress + i / 3) % 1.0;
      final radius = 26 + (maxR - 26) * t;
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..color = color.withValues(alpha: (1 - t) * 0.4);
      canvas.drawCircle(center, radius, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _PulsePainter old) =>
      old.progress != progress || old.color != color;
}

@visibleForTesting
String? vehicleLineFromJob(Map job) {
  final name = SessionResume.vehicleName(job).trim();
  String plate = '';
  final vehicle = job['customer_vehicle_id'];
  if (vehicle is Map) {
    plate = vehicle['plate_number']?.toString().trim() ?? '';
  }
  if (plate.isEmpty) {
    plate = job['licensePlate']?.toString().trim() ??
        job['vehiclePlate']?.toString().trim() ??
        '';
  }
  if (name.isEmpty && plate.isEmpty) return null;
  if (name.isEmpty) return plate;
  if (plate.isEmpty) return name;
  return '$name · $plate';
}

@visibleForTesting
String? locationLineFromJob(Map job, BuildContext context) {
  final loc = job['location'];
  if (loc is String) {
    final text = loc.trim();
    if (text.isNotEmpty && !_looksLikeRawCoords(text)) return text;
  }
  if (loc is Map) {
    for (final key in ['address', 'formatted_address', 'label', 'name']) {
      final value = loc[key]?.toString().trim() ?? '';
      if (value.isNotEmpty && !_looksLikeRawCoords(value)) return value;
    }
  }
  final address = job['address']?.toString().trim() ?? '';
  if (address.isNotEmpty && !_looksLikeRawCoords(address)) return address;
  if (SessionResume.customerLatLng(job, context) != null) {
    return 'dispatch.location_confirmed'.tr();
  }
  return null;
}

bool _looksLikeRawCoords(String text) {
  final parts = text.split(',');
  if (parts.length != 2) return false;
  return double.tryParse(parts[0].trim()) != null &&
      double.tryParse(parts[1].trim()) != null;
}

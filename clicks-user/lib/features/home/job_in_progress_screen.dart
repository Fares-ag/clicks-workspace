import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/routing/live_shared.dart';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'dart:async';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/event_scope.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../settings/ui/cubit/settings_cubit.dart';
import 'job_price.dart';
import 'rating_bottom_sheet.dart';
import 'skipcash_api.dart';
import 'skipcash_pay.dart';

@immutable
class JobProgressArgs {
  final String userName;

  // Banner
  final String bannerTitle;
  final String bannerBody;

  // Job info
  final String serviceTitle; // Issue title / Flat Tire Assistance
  final String jobId; // Full MongoDB _id — shortened for display
  final String jobReference; // Technician-entered Job ID, when the job has one
  final String dateText;     // Feb 12, 2025 - 2:30 PM
  final String estimatedTime; // e.g. "45 min"
  final String statusPillText; // Working on your vehicle

  // Technician
  final String technicianName;
  final String technicianPhone;
  final String technicianAvatarUrl;

  // Vehicle
  final String vehicleName; // Audi A6 2016 Sedan
  final String vehicleCode; // 129874

  // Actions
  final VoidCallback onCallTechnician;
  final VoidCallback onCallDispatch;
  /// Amount to pay. Callers should pass the server's pricing.total; the
  /// screen also refreshes it from the API on open.
  final num? price;
  final String? paymentStatus;
  final String? paymentMethod;

  /// True for the free inspection (nothing to pay). Null when the caller
  /// does not have the job to tell; the screen then asks the server.
  final bool? freeOfCharge;

  const JobProgressArgs({
    required this.userName,
    required this.bannerTitle,
    required this.bannerBody,
    this.serviceTitle = '',
    required this.jobId,
    this.jobReference = '',
    this.dateText = '',
    this.estimatedTime = '',
    required this.statusPillText,
    required this.technicianName,
    required this.technicianPhone,
    required this.technicianAvatarUrl,
    required this.vehicleName,
    required this.vehicleCode,
    required this.onCallTechnician,
    required this.onCallDispatch,
    this.price,
    this.paymentStatus,
    this.paymentMethod,
    this.freeOfCharge,
  });

  /// Technician-entered Job ID, falling back to the tail of the mongo id for
  /// jobs that have no reference yet. Same format as the activity list/details.
  String get shortJobId {
    final ref = jobReference.trim();
    if (ref.isNotEmpty) return ref;
    if (jobId.isEmpty) return '—';
    if (jobId.length > 6) {
      return '#${jobId.substring(jobId.length - 6)}';
    }
    return '#$jobId';
  }
}

class JobInProgressScreen extends StatefulWidget {
  final JobProgressArgs args;

  const JobInProgressScreen({super.key, required this.args});

  @override
  State<JobInProgressScreen> createState() => _JobInProgressScreenState();
}

class _JobInProgressScreenState extends State<JobInProgressScreen> {
  late bool _paid;
  late bool _cashChosen;
  var _paying = false;
  num? _total;

  /// False until there is an amount to pay. Before the technician sets the
  /// price the total is absent or zero, and the server refuses a payment.
  bool get _hasAmount => (_total ?? 0) > 0;

  /// The free inspection: there is no price to wait for and nothing to pay.
  /// A zero total used to read as "Price not set yet ... you can pay once it
  /// shows here".
  late bool _free = args.freeOfCharge ?? false;

  JobProgressArgs get args => widget.args;

  late final EventScope _scope = EventScope(jobId: args.jobId);

  /// Safety net for a missed socket event. This screen used to rely on the
  /// socket alone, so a customer whose socket was down (or never opened)
  /// stayed on "Job is in Progress" after the technician had been paid and
  /// had completed the job. The resync only navigates when the session says
  /// this is no longer the right screen.
  static const Duration _resyncEvery = Duration(seconds: 15);
  Timer? _resyncTimer;
  StreamSubscription<Map<String, dynamic>>? _sessionSub;

  /// A resync that keeps this screen still carries news: the technician may
  /// have confirmed the payment while the socket was away.
  void _applySession(Map<String, dynamic> session) {
    final job = session['live_job'] ?? session['active_job'];
    if (job is! Map) return;
    final id = job['_id']?.toString() ?? job['id']?.toString() ?? '';
    if (id != args.jobId) return;
    final paid = _paid || job['payment_status']?.toString() == 'paid';
    final cash = _cashChosen || job['payment_method']?.toString() == 'cash';
    // The technician can set the price, or add parts, after this screen
    // opened. The amount was read once and went stale: the customer saw no
    // price, or the old one, while being asked for the new one.
    final total = jobPayableTotal(job) ?? _total;
    final free = jobIsFreeInspection(job);
    if (!mounted ||
        (paid == _paid &&
            cash == _cashChosen &&
            total == _total &&
            free == _free)) {
      return;
    }
    setState(() {
      _paid = paid;
      _cashChosen = cash;
      _total = total;
      _free = free;
    });
  }

  @override
  void dispose() {
    _resyncTimer?.cancel();
    _sessionSub?.cancel();
    ActiveSessionScreen.leave(Routes.jobInProgress, args.jobId, this);
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    ActiveSessionScreen.enter(
      Routes.jobInProgress,
      args.jobId,
      () => mounted && (ModalRoute.of(context)?.isCurrent ?? true),
      this,
    );
    _paid = args.paymentStatus?.toString() == 'paid';
    _cashChosen = args.paymentMethod?.toString() == 'cash';
    _total = args.price;
    _refreshTotal();
    _sessionSub = SessionSync.instance.updates.listen(_applySession);
    // A cold start lands here before Home has loaded the profile; fetch it
    // so the header can greet the customer by name.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      try {
        final settings = context.read<SettingsCubit>();
        if (settings.profile == null) {
          settings.getProfile(context, showLoading: false);
        }
      } catch (_) {
        // No SettingsCubit above this screen (tests): the header copes.
      }
      // Opened from a live event, which carries no price: ask the server
      // now whether this is the free inspection, not at the first poll.
      if (args.freeOfCharge == null) {
        SessionSync.instance.resync(reason: 'in_progress:open', force: true);
      }
    });
    _resyncTimer = Timer.periodic(_resyncEvery, (_) {
      if (!mounted) return;
      SessionSync.instance.resync(reason: 'in_progress:poll');
    });
  }

  /// The server's total (base + repairs − membership) is what SkipCash charges.
  Future<void> _refreshTotal() async {
    if (args.jobId.isEmpty) return;
    final total = await SkipcashApi.fetchTotal(args.jobId);
    if (!mounted || total == null) return;
    setState(() => _total = total);
  }

  Future<void> _payNow() async {
    if (_paying || _paid || args.jobId.isEmpty) return;
    setState(() => _paying = true);
    final result = await SkipcashPay.start(context, args.jobId);
    if (!mounted) return;
    setState(() => _paying = false);
    switch (result) {
      case SkipcashPayResult.paid:
        setState(() => _paid = true);
        AppSnackBars.successSnackBar('home.payment_received_in_job'.tr());
      case SkipcashPayResult.unavailable:
        // SkipcashPay cleared PublicConfig.cardPayments if the server has
        // card payment off; rebuild so the button goes.
        setState(() {});
        AppSnackBars.errorSnackBar('home.payment_unavailable'.tr());
      case SkipcashPayResult.failed:
        AppSnackBars.errorSnackBar('home.payment_failed'.tr());
      case SkipcashPayResult.refunding:
        AppSnackBars.successSnackBar(
          'home.payment_refunding'.tr(),
          duration: const Duration(seconds: 8),
        );
        context.offAllNamed(Routes.home);
      case SkipcashPayResult.cancelled:
        break;
    }
  }

  Future<void> _payCash() async {
    if (_paying || _paid || args.jobId.isEmpty) return;
    setState(() => _paying = true);
    try {
      final response = await DioHelper.postData(
        url: EndPoints.payCash(args.jobId),
        data: {},
        auth: true,
      );
      if (!mounted) return;
      if (response.statusCode == 200) {
        setState(() => _cashChosen = true);
        AppSnackBars.successSnackBar('home.pay_cash_success'.tr());
      } else {
        // By its code, in the customer's language; never the server's
        // English sentence.
        AppSnackBars.errorSnackBar(
          errorMessageForResponse(response, fallbackKey: 'home.pay_cash_failed'),
        );
      }
    } catch (_) {
      if (mounted) AppSnackBars.errorSnackBar('home.pay_cash_failed'.tr());
    } finally {
      if (mounted) setState(() => _paying = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF6F7F9),
      body: BlocListener<SosCubit, SosState>(
        // Only this job's events: with two live jobs, another job's
        // completion used to open the rating sheet here (scenario 62).
        listenWhen: (_, state) => _scope.matchesState(state),
        listener: (context, state) {
          if (state is PaymentConfirmed) {
            setState(() => _paid = true);
          } else if (state is JobCancelled) {
            AppSnackBars.errorSnackBar(state.cancelledBy == 'admin'
                ? 'realtime.job_cancelled_by_team'.tr()
                : 'job_progress.job_cancelled'.tr());
            context.offAllNamed(Routes.home);
          } else if (state is JobOnHold || state is JobAtGarage) {
            // Paused by dispatch / sent to a garage: the session routes it
            // to the job's details with the reason (scenarios 49, 52).
            if (state is JobOnHold && state.reason.isNotEmpty) {
              AppSnackBars.errorSnackBar(
                'realtime.on_hold_reason'.tr(namedArgs: {'reason': state.reason}),
              );
            }
            SessionSync.instance.resync(reason: 'in_progress:hold', force: true);
          } else if (state is JobCompleted &&
              state.paymentStatus != 'paid' &&
              !_paid) {
            // Completed unpaid (e.g. by dispatch): pay first, then rate.
            SessionSync.instance.resync(reason: 'completed', force: true);
          } else if (state is JobCompleted) {
            showModalBottomSheet(
              sheetAnimationStyle: AppMotion.sheet,
              context: context,
              isScrollControlled: true,
              backgroundColor: Colors.transparent,
              isDismissible: false,
              enableDrag: false,
              builder: (_) => RatingBottomSheet(
                technicianName: args.technicianName,
                technicianPhotoUrl: args.technicianAvatarUrl,
                jobId: args.jobId,
                onSubmitted: () {
                  Navigator.of(context).pop();
                  AppSnackBars.successSnackBar('job_progress.thank_you_review'.tr());
                  context.offAllNamed(Routes.home);
                },
                onSkipped: () {
                  Navigator.of(context).pop();
                  context.offAllNamed(Routes.home);
                },
              ),
            );
          }
        },
        child: SafeArea(
          child: Column(
            children: [
              _TopBar(
                userName: args.userName,
              ),
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  children: [
                    const SizedBox(height: 10),
                    _Banner(title: args.bannerTitle, body: args.bannerBody),
                    const SizedBox(height: 16),

                    _JobInfo(
                      serviceTitle: args.serviceTitle,
                      jobId: args.shortJobId,
                      dateText: args.dateText,
                      estimatedTime: args.estimatedTime,
                      statusPillText: args.statusPillText,
                    ),

                    const SizedBox(height: 14),
                    _SectionTitle('job_progress.technician'.tr()),
                    const SizedBox(height: 10),

                    _TechRow(
                      avatarUrl: args.technicianAvatarUrl,
                      name: args.technicianName,
                      phone: args.technicianPhone,
                      onCall: args.onCallTechnician,
                    ),

                    const SizedBox(height: 14),
                    _SectionTitle('job_progress.vehicle_details'.tr()),
                    const SizedBox(height: 10),

                    _VehicleRow(
                      vehicleName: args.vehicleName,
                      vehicleCode: args.vehicleCode,
                    ),

                    // Stays on the screen: the message at the top is gone
                    // after three seconds, and "did my payment go through?"
                    // is asked later than that.
                    if (_paid) ...[
                      const SizedBox(height: 18),
                      _PaidRow(
                        amount: _total != null && _total! > 0
                            ? '${jobCurrencyLabel(args.jobId)} ${formatQarAmount(_total!)}'
                            : null,
                      ),
                    ] else if (!_hasAmount && _free) ...[
                      const SizedBox(height: 18),
                      Text(
                        'home.free_inspection_title'.tr(),
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFF111827),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'home.free_inspection_body'.tr(),
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF6B7280),
                        ),
                      ),
                    ] else if (!_hasAmount) ...[
                      const SizedBox(height: 18),
                      Text(
                        'home.price_pending_title'.tr(),
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFF111827),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'home.price_pending_body'.tr(),
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF6B7280),
                        ),
                      ),
                    ] else ...[
                      const SizedBox(height: 18),
                      Text(
                        'home.pay_job_title'.tr(),
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFF111827),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        (PublicConfig.cardPayments
                                ? 'home.pay_job_body'
                                // A country that takes cash only is told
                                // so: no card machine, no bank transfer.
                                : PublicConfig.market.takesCards
                                    ? 'home.pay_job_body_cash'
                                    : 'home.pay_job_body_cash_only')
                            .tr(),
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF6B7280),
                        ),
                      ),
                      if (_total != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          '${jobCurrencyLabel(args.jobId)} ${formatQarAmount(_total!)}',
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF111827),
                          ),
                        ),
                      ],
                      const SizedBox(height: 12),
                      if (_cashChosen)
                        Text(
                          'home.pay_cash_success'.tr(),
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF111827),
                          ),
                        )
                      else ...[
                        if (PublicConfig.cardPayments) ...[
                        SizedBox(
                          height: 52,
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF8B1A1B),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                              elevation: 0,
                            ),
                            onPressed: _paying ? null : _payNow,
                            child: _paying
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : Text(
                                    _total != null
                                        ? '${'home.pay_now'.tr()} · ${jobCurrencyLabel(args.jobId)} ${formatQarAmount(_total!)}'
                                        : 'home.pay_now'.tr(),
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      color: Colors.white,
                                    ),
                                  ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        ],
                        SizedBox(
                          height: 52,
                          child: OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFF8B1A1B),
                              side: const BorderSide(color: Color(0xFF8B1A1B)),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            onPressed: _paying ? null : _payCash,
                            child: Text(
                              'home.pay_cash'.tr(),
                              style: const TextStyle(fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                      ],
                    ],

                    const SizedBox(height: 18),

                    SizedBox(
                      height: 52,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: _paid
                              ? const Color(0xFF8B1A1B)
                              : Colors.white,
                          foregroundColor: _paid
                              ? Colors.white
                              : const Color(0xFF8B1A1B),
                          side: const BorderSide(color: Color(0xFF8B1A1B)),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                          elevation: 0,
                        ),
                        onPressed: args.onCallDispatch,
                        child: Text(
                          'home.call_dispatch'.tr(),
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ),

                    const SizedBox(height: 22),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Welcome," reads wrong with nothing after it: drop the trailing comma
/// (Latin or Arabic) when there is no name to show.
String welcomeWithoutName(String welcome) =>
    welcome.trim().replaceFirst(RegExp(r'[,،]\s*$'), '');

class _TopBar extends StatelessWidget {
  final String userName;
  // final int notificationsCount;
  // final VoidCallback onTapNotifications;

  const _TopBar({
    required this.userName,
    // required this.notificationsCount,
    // required this.onTapNotifications,
  });

  @override
  Widget build(BuildContext context) {
    // The name passed in can be empty (cold start, opened from Activity);
    // the profile fills it in as soon as it has loaded.
    var name = userName.trim();
    if (name.isEmpty) {
      try {
        name = context.watch<SettingsCubit?>()?.profile?.firstName?.trim() ?? '';
      } catch (_) {}
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name.isEmpty
                      ? welcomeWithoutName('home.welcome'.tr())
                      : 'home.welcome'.tr(),
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF111827),
                  ),
                ),
                if (name.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    name,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF6B7280),
                    ),
                  ),
                ],
              ],
            ),
          ),

          // InkWell(
          //   // onTap: onTapNotifications,
          //   borderRadius: BorderRadius.circular(12),
          //   child: Stack(
          //     clipBehavior: Clip.none,
          //     children: [
          //       Container(
          //         width: 40,
          //         height: 40,
          //         decoration: BoxDecoration(
          //           color: Colors.white,
          //           borderRadius: BorderRadius.circular(12),
          //           boxShadow: const [
          //             BoxShadow(
          //               color: Color(0x14000000),
          //               blurRadius: 12,
          //               offset: Offset(0, 4),
          //             )
          //           ],
          //         ),
          //         child: const Icon(Icons.notifications_none, color: Color(0xFF111827)),
          //       ),
          //       if (notificationsCount > 0)
          //         Positioned(
          //           right: -2,
          //           top: -2,
          //           child: Container(
          //             padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          //             decoration: BoxDecoration(
          //               color: const Color(0xFFB91C1C),
          //               borderRadius: BorderRadius.circular(999),
          //               border: Border.all(color: const Color(0xFFF6F7F9), width: 2),
          //             ),
          //             child: Text(
          //               '$notificationsCount',
          //               style: const TextStyle(
          //                 color: Colors.white,
          //                 fontSize: 11,
          //                 fontWeight: FontWeight.w800,
          //               ),
          //             ),
          //           ),
          //         ),
          //     ],
          //   ),
          // ),
        ],
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  final String title;
  final String body;

  const _Banner({required this.title, required this.body});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        gradient: const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFF7A0F12), Color(0xFF4D0B0D)],
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x22000000),
            blurRadius: 14,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 10),
          Text(
            body,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 14,
              height: 1.25,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class _JobInfo extends StatelessWidget {
  final String serviceTitle;
  final String jobId;
  final String dateText;
  final String estimatedTime;
  final String statusPillText;

  const _JobInfo({
    required this.serviceTitle,
    required this.jobId,
    required this.dateText,
    required this.estimatedTime,
    required this.statusPillText,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (serviceTitle.isNotEmpty) ...[
          Text(
            serviceTitle,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w900,
              color: Color(0xFF111827),
            ),
          ),
          const SizedBox(height: 6),
        ],
        Text(
          'job_progress.job_id'.tr(namedArgs: {'id': ltrText(jobId)}),
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: Color(0xFF6B7280),
          ),
        ),
        if (dateText.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            dateText,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: Color(0xFF9CA3AF),
            ),
          ),
        ],
        if (estimatedTime.isNotEmpty) ...[
          const SizedBox(height: 10),
          Text(
            'job_progress.estimated_job_time'.tr(namedArgs: {'time': estimatedTime}),
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: Color(0xFF6B7280),
            ),
          ),
        ],
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: const Color(0xFFF59E0B),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            statusPillText,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: Colors.white,
            ),
          ),
        ),
      ],
    );
  }
}

/// "Payment received · QAR 150".
class _PaidRow extends StatelessWidget {
  const _PaidRow({this.amount});
  final String? amount;

  @override
  Widget build(BuildContext context) {
    return Container(
      key: const Key('job_paid_row'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFECFDF3),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFABEFC6)),
      ),
      child: Row(
        children: [
          const Icon(Icons.check_circle, color: Color(0xFF067647), size: 22),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              'home.job_paid'.tr(),
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w800,
                color: Color(0xFF067647),
              ),
            ),
          ),
          if (amount != null)
            Text(
              amount!,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w800,
                color: Color(0xFF067647),
              ),
            ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  final String title;
  const _SectionTitle(this.title);

  @override
  Widget build(BuildContext context) {
    return Text(
      title,
      style: const TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w900,
        color: Color(0xFF111827),
      ),
    );
  }
}

class _TechRow extends StatelessWidget {
  final String avatarUrl;
  final String name;
  final String phone;
  final VoidCallback onCall;

  const _TechRow({
    required this.avatarUrl,
    required this.name,
    required this.phone,
    required this.onCall,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Row(
          children: [
            // The technician followed on the map, arriving here.
            LiveShared(
              tag: LiveShared.technician,
              child: CircleAvatar(
                radius: 16,
                backgroundImage: NetworkImage(avatarUrl),
                backgroundColor: const Color(0xFFE5E7EB),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                name,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF111827),
                ),
              ),
            ),
            InkWell(
              onTap: onCall,
              borderRadius: BorderRadius.circular(10),
              child: Row(
                children: [
                  const Icon(Icons.call, size: 18, color: Color(0xFF111827)),
                  const SizedBox(width: 8),
                  Text(
                    ltrText(phone),
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF111827),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        const Divider(height: 1, color: Color(0xFFE5E7EB)),
      ],
    );
  }
}

class _VehicleRow extends StatelessWidget {
  final String vehicleName;
  final String vehicleCode;

  const _VehicleRow({required this.vehicleName, required this.vehicleCode});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                localDigits(vehicleName),
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF111827),
                ),
              ),
            ),
            Text(
              localDigits(vehicleCode),
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w800,
                color: Color(0xFF111827),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        const Divider(height: 1, color: Color(0xFFE5E7EB)),
      ],
    );
  }
}

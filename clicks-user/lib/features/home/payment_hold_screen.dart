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
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:clicks_user/features/activity/widgets/contact_support_sheet.dart';
import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/features/home/skipcash_api.dart';
import 'package:clicks_user/features/home/skipcash_pay.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class PaymentHoldArgs {
  final String jobId;
  final String jobReference;
  /// Server-priced total (pricing.total), 2 decimals when shown.
  final num? price;

  const PaymentHoldArgs({
    required this.jobId,
    required this.jobReference,
    this.price,
  });

  factory PaymentHoldArgs.fromJob(Map<String, dynamic> job) {
    return PaymentHoldArgs(
      jobId: job['_id']?.toString() ?? job['id']?.toString() ?? '',
      jobReference: job['job_reference']?.toString() ?? '',
      price: jobPayableTotal(job),
    );
  }
}

class PaymentHoldScreen extends StatefulWidget {
  final PaymentHoldArgs args;
  const PaymentHoldScreen({super.key, required this.args});

  @override
  State<PaymentHoldScreen> createState() => _PaymentHoldScreenState();
}

class _PaymentHoldScreenState extends State<PaymentHoldScreen> {
  var _paying = false;
  var _cashChosen = false;
  num? _total;

  /// The job is usually paid somewhere else — the technician's card machine,
  /// a Fawran transfer, the payment link — so this page checks by itself and
  /// closes when the payment has been recorded.
  static const Duration _checkEvery = Duration(seconds: 15);
  Timer? _checkTimer;

  PaymentHoldArgs get args => widget.args;

  @override
  void initState() {
    super.initState();
    // A session screen: a resync (resume / reconnect) that finds the job paid
    // elsewhere (cash confirmed, card webhook) moves on from here.
    ActiveSessionScreen.enter(
      Routes.paymentHold,
      args.jobId,
      () => mounted && (ModalRoute.of(context)?.isCurrent ?? true),
      this,
    );
    _total = args.price;
    _refreshTotal();
    _checkTimer = Timer.periodic(_checkEvery, (_) {
      if (!mounted) return;
      SessionSync.instance.resync(reason: 'payment:poll');
    });
  }

  @override
  void dispose() {
    _checkTimer?.cancel();
    ActiveSessionScreen.leave(Routes.paymentHold, args.jobId, this);
    super.dispose();
  }

  Future<void> _refreshTotal() async {
    if (args.jobId.isEmpty) return;
    final total = await SkipcashApi.fetchTotal(args.jobId);
    if (!mounted || total == null) return;
    setState(() => _total = total);
  }

  Future<void> _payNow() async {
    if (_paying || args.jobId.isEmpty) return;
    setState(() => _paying = true);
    final result = await SkipcashPay.start(context, args.jobId);
    if (!mounted) return;
    setState(() => _paying = false);
    switch (result) {
      case SkipcashPayResult.paid:
        _leavePaid();
      case SkipcashPayResult.unavailable:
        // SkipcashPay cleared PublicConfig.cardPayments if the server has
        // card payment off; rebuild so the button goes.
        setState(() {});
        _showError('home.payment_unavailable'.tr());
      case SkipcashPayResult.failed:
        _showError('home.payment_failed'.tr());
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
    if (_paying || args.jobId.isEmpty) return;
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
        _showError('home.pay_cash_hold_success'.tr());
      } else {
        _showError(
          // By its code, in the customer's language; never the server's
          // English sentence.
          errorMessageForResponse(response, fallbackKey: 'home.pay_cash_failed'),
        );
      }
    } catch (_) {
      if (mounted) _showError('home.pay_cash_failed'.tr());
    } finally {
      if (mounted) setState(() => _paying = false);
    }
  }

  void _leavePaid() {
    AppSnackBars.successSnackBar('home.payment_success'.tr());
    context.offAllNamed(Routes.home);
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      // Opened over Home, so this bar carries the way back.
      appBar: AppBar(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        elevation: 0,
      ),
      body: SafeArea(
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 24.w),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(height: 8.h),
              Text(
                'home.payment_needed_title'.tr(),
                style: TextStyles.font28Bold.copyWith(fontSize: 26.sp),
              ),
              SizedBox(height: 12.h),
              Text(
                (PublicConfig.cardPayments
                        ? 'home.payment_needed_body'
                        : PublicConfig.market.takesCards
                            ? 'home.payment_needed_body_cash'
                            : 'home.payment_needed_body_cash_only')
                    .tr(),
                style: TextStyles.font14RegularGrey,
              ),
              if (args.jobReference.isNotEmpty) ...[
                SizedBox(height: 16.h),
                Text(
                  args.jobReference,
                  style: TextStyles.font16RegularBlack
                      .copyWith(fontWeight: FontWeight.w600),
                ),
              ],
              if (_total != null) ...[
                SizedBox(height: 8.h),
                Text(
                  '${jobCurrencyLabel(args.jobId)} ${formatQarAmount(_total!)}',
                  style: TextStyles.font16RegularBlack,
                ),
              ],
              const Spacer(),
              // Card payment switched off on the server: cash and support only.
              if (PublicConfig.cardPayments) ...[
                SizedBox(
                  width: double.infinity,
                  height: 50.h,
                  child: FilledButton(
                    onPressed: _paying ? null : _payNow,
                    style: FilledButton.styleFrom(
                      backgroundColor: ColorsManager.mainColor,
                    ),
                    child: _paying
                        ? SizedBox(
                            width: 20.w,
                            height: 20.w,
                            child: const CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : Text('home.pay_now'.tr()),
                  ),
                ),
                SizedBox(height: 12.h),
              ],
              SizedBox(
                width: double.infinity,
                height: 50.h,
                child: OutlinedButton(
                  onPressed: (_paying || _cashChosen) ? null : _payCash,
                  child: Text(
                    _cashChosen
                        ? 'home.pay_cash_hold_success'.tr()
                        : 'home.pay_cash_hold'.tr(),
                  ),
                ),
              ),
              SizedBox(height: 12.h),
              SizedBox(
                width: double.infinity,
                height: 50.h,
                child: OutlinedButton(
                  onPressed: () async {
                    await showModalBottomSheet<bool>(
                      sheetAnimationStyle: AppMotion.sheet,
                      context: context,
                      isScrollControlled: true,
                      builder: (_) => const ContactSupportSheet(),
                    );
                  },
                  child: Text('activity_details.contact_support'.tr()),
                ),
              ),
              SizedBox(height: 12.h),
              SizedBox(
                width: double.infinity,
                height: 50.h,
                child: TextButton(
                  onPressed: () => context.offAllNamed(Routes.home),
                  child: Text('home.back_to_home'.tr()),
                ),
              ),
              SizedBox(height: 24.h),
            ],
          ),
        ),
      ),
    );
  }
}

JobDto unpaidJobDto(PaymentHoldArgs args) {
  return JobDto(
    id: args.jobId,
    jobReference: args.jobReference,
    dateTime: DateTime.now(),
    jobType: '',
    issue: '',
    location: '',
    price: args.price?.round(),
    status: JobStatus.completed,
    paymentStatus: 'unpaid',
    rejectionReasons: const [],
  );
}

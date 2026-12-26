import 'dart:async';

import 'package:clicks_user/core/components/clicks_app_header.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'checkout_wallets.dart';
import 'skipcash_api.dart';

class SkipcashCheckoutArgs {
  final String jobId;
  final String payUrl;
  final String returnUrl;
  final Future<bool> Function()? checkPaid;
  final String? summaryTitle;
  final String? summaryAmount;
  final String? summarySubtitle;

  const SkipcashCheckoutArgs({
    required this.jobId,
    required this.payUrl,
    required this.returnUrl,
    this.checkPaid,
    this.summaryTitle,
    this.summaryAmount,
    this.summarySubtitle,
  });
}

class SkipcashCheckoutScreen extends StatefulWidget {
  final SkipcashCheckoutArgs args;

  const SkipcashCheckoutScreen({super.key, required this.args});

  @override
  State<SkipcashCheckoutScreen> createState() => _SkipcashCheckoutScreenState();
}

class _SkipcashCheckoutScreenState extends State<SkipcashCheckoutScreen>
    with WidgetsBindingObserver {
  WebViewController? _controller;
  Timer? _pollTimer;
  var _finishing = false;
  var _closing = false;
  var _loading = true;

  @override
  void initState() {
    super.initState();
    if (kIsWeb) {
      _loading = false;
      unawaited(_openPaymentTab());
      _pollTimer = Timer.periodic(
        const Duration(seconds: 3),
        (_) => _poll(),
      );
      return;
    }
    WidgetsBinding.instance.addObserver(this);
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.white)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageStarted: (_) {
            if (mounted) setState(() => _loading = true);
          },
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
          onNavigationRequest: (request) {
            if (_isReturnUrl(request.url)) {
              _finish();
              return NavigationDecision.prevent;
            }
            return NavigationDecision.navigate;
          },
          onUrlChange: (change) {
            final url = change.url;
            if (url != null && _isReturnUrl(url)) {
              _finish();
            }
          },
        ),
      );
    _controller = controller;
    unawaited(_openPage(controller));
  }

  /// SkipCash's page offers Google Pay on Android and Apple Pay on iPhone
  /// next to the card form. Google Pay only works inside an in-app page once
  /// the page is allowed to reach the phone's payment apps, which has to be
  /// switched on before the page loads. Apple Pay needs nothing from us.
  Future<void> _openPage(WebViewController controller) async {
    await enableWalletPayments(controller);
    if (!mounted) return;
    await controller.loadRequest(Uri.parse(widget.args.payUrl));
  }

  @override
  void dispose() {
    if (!kIsWeb) WidgetsBinding.instance.removeObserver(this);
    _pollTimer?.cancel();
    super.dispose();
  }

  /// Back from the browser (see [_openInBrowser]): has it been paid?
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _pollTimer != null) {
      _poll();
    }
  }

  /// The way out when something on the in-app page will not work on this
  /// phone (an older Android cannot run Google Pay inside an app): the same
  /// payment, in the phone's browser. We keep asking the server whether it
  /// was paid, and ask again the moment the customer comes back.
  Future<void> _openInBrowser() async {
    final opened = await launchUrl(
      Uri.parse(widget.args.payUrl),
      mode: LaunchMode.externalApplication,
    );
    if (!opened || !mounted) return;
    _pollTimer ??= Timer.periodic(
      const Duration(seconds: 3),
      (_) => _poll(),
    );
  }

  bool _isReturnUrl(String url) {
    final expected = widget.args.returnUrl.trim();
    if (expected.isEmpty) return false;
    return url.startsWith(expected);
  }

  Future<void> _openPaymentTab() async {
    final uri = Uri.parse(widget.args.payUrl);
    if (!await launchUrl(uri, webOnlyWindowName: '_blank')) {
      if (mounted) {
        await launchUrl(uri, mode: LaunchMode.externalApplication);
      }
    }
  }

  /// How long to wait for "has it been paid?" before letting go.
  static const _checkTimeout = Duration(seconds: 10);
  var _left = false;

  /// Whether it has been paid; null when the server could not be asked.
  Future<bool?> _askPaid() async {
    try {
      final ask = widget.args.checkPaid != null
          ? widget.args.checkPaid!()
          : SkipcashApi.isPaid(widget.args.jobId);
      return await ask.timeout(_checkTimeout);
    } catch (_) {
      return null;
    }
  }

  void _leave(bool? result) {
    if (_left || !mounted) return;
    _left = true;
    Navigator.of(context).pop(result);
  }

  /// The quiet check behind the page (it never closes it unless it is paid).
  Future<void> _poll() async {
    if (_finishing || _left) return;
    _finishing = true;
    final paid = await _askPaid();
    _finishing = false;
    if (paid == true) _leave(true);
  }

  /// SkipCash sent the customer back, or they tapped the X. It always
  /// closes: with no signal the check used to fail and leave the X dead.
  Future<void> _finish() async {
    if (_closing || _left) return;
    _closing = true;
    if (mounted) setState(() => _loading = true);
    final paid = await _askPaid();
    if (paid == null && mounted && !_left) {
      AppSnackBars.errorSnackBar(
        'home.payment_check_failed'.tr(),
        duration: const Duration(seconds: 6),
      );
    }
    _leave(paid);
  }

  Future<void> _confirmPayment() async {
    if (_closing || _left) return;
    _closing = true;
    setState(() => _loading = true);
    final paid = await _askPaid();
    if (!mounted) return;
    if (paid == null) {
      // Stay: they can tap again once the connection is back.
      _closing = false;
      setState(() => _loading = false);
      AppSnackBars.errorSnackBar('home.payment_check_failed'.tr());
      return;
    }
    _leave(paid);
  }

  void _close() {
    if (kIsWeb) {
      _leave(null);
    } else {
      _finish();
    }
  }

  PreferredSizeWidget _header() {
    return ClicksAppHeader(
      title: 'home.checkout_title'.tr(),
      automaticallyImplyLeading: false,
      leading: IconButton(
        icon: const Icon(Icons.close),
        onPressed: _close,
      ),
    );
  }

  bool get _hasSummary =>
      (widget.args.summaryTitle?.trim().isNotEmpty ?? false) ||
      (widget.args.summaryAmount?.trim().isNotEmpty ?? false);

  Widget _summaryCard() {
    if (!_hasSummary) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(16.w, 16.h, 16.w, 16.h),
      decoration: BoxDecoration(
        color: ColorsManager.card,
        borderRadius: BorderRadius.circular(16.r),
        border: Border.all(color: ColorsManager.cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.args.summaryTitle?.trim().isNotEmpty ?? false)
            Text(
              widget.args.summaryTitle!.trim(),
              style: TextStyles.font16RegularBlack.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
          if (widget.args.summarySubtitle?.trim().isNotEmpty ?? false) ...[
            SizedBox(height: 4.h),
            Text(
              widget.args.summarySubtitle!.trim(),
              style: TextStyles.font14RegularGrey.copyWith(
                color: const Color(0xFF667085),
              ),
            ),
          ],
          if (widget.args.summaryAmount?.trim().isNotEmpty ?? false) ...[
            SizedBox(height: 12.h),
            Text(
              widget.args.summaryAmount!.trim(),
              style: TextStyles.font20Bold.copyWith(
                fontSize: 28.sp,
                height: 1.1,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _secureNote() {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(
          Icons.lock_outline,
          size: 18.sp,
          color: ColorsManager.mainColor,
        ),
        SizedBox(width: 8.w),
        Expanded(
          child: Text(
            'home.checkout_powered_by'.tr(),
            style: TextStyles.font14RegularGrey.copyWith(
              color: const Color(0xFF667085),
              height: 1.4,
            ),
          ),
        ),
      ],
    );
  }

  Widget _primaryButton({
    required String label,
    required VoidCallback? onPressed,
    bool loading = false,
  }) {
    return SizedBox(
      width: double.infinity,
      height: 52.h,
      child: ElevatedButton(
        onPressed: loading ? null : onPressed,
        style: ElevatedButton.styleFrom(
          elevation: 0,
          backgroundColor: ColorsManager.mainColor,
          foregroundColor: Colors.white,
          disabledBackgroundColor: ColorsManager.mainColor.withValues(alpha: 0.4),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12.r),
          ),
        ),
        child: loading
            ? SizedBox(
                height: 22.h,
                width: 22.h,
                child: const CircularProgressIndicator(
                  strokeWidth: 2,
                  color: Colors.white,
                ),
              )
            : Text(
                label,
                style: TextStyles.font16RegularBlack.copyWith(
                  color: Colors.white,
                  fontWeight: FontWeight.w600,
                ),
              ),
      ),
    );
  }

  Widget _secondaryButton({
    required String label,
    required VoidCallback? onPressed,
  }) {
    return SizedBox(
      width: double.infinity,
      height: 52.h,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          foregroundColor: ColorsManager.mainColor,
          side: const BorderSide(color: ColorsManager.cardBorder),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12.r),
          ),
        ),
        child: Text(
          label,
          style: TextStyles.font16RegularBlack.copyWith(
            color: ColorsManager.mainColor,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }

  Widget _webBody() {
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: EdgeInsets.fromLTRB(20.w, 8.h, 20.w, 24.h),
            children: [
              _summaryCard(),
              if (_hasSummary) SizedBox(height: 20.h),
              _secureNote(),
              SizedBox(height: 16.h),
              Text(
                'home.checkout_web_hint'.tr(),
                style: TextStyles.font14RegularGrey.copyWith(
                  color: const Color(0xFF344054),
                  height: 1.5,
                ),
              ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Container(
            padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 12.h),
            decoration: BoxDecoration(
              color: ColorsManager.card,
              border: Border(top: BorderSide(color: ColorsManager.cardBorder)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _primaryButton(
                  label: 'home.checkout_open_skipcash'.tr(),
                  onPressed: _openPaymentTab,
                ),
                SizedBox(height: 10.h),
                _loading
                    ? _primaryButton(
                        label: 'home.checkout_confirm_payment'.tr(),
                        onPressed: null,
                        loading: true,
                      )
                    : _secondaryButton(
                        label: 'home.checkout_confirm_payment'.tr(),
                        onPressed: _confirmPayment,
                      ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  /// True while the keyboard is up. The summary card and the footer then
  /// step aside: with them on screen the card form was left a thin strip
  /// between them and the keyboard.
  static bool keyboardOpen(BuildContext context) =>
      MediaQuery.viewInsetsOf(context).bottom > 0;

  Widget _mobileBody() {
    final typing = keyboardOpen(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_hasSummary && !typing)
          Padding(
            padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 0),
            child: _summaryCard(),
          ),
        if (_loading)
          LinearProgressIndicator(
            minHeight: 2,
            color: ColorsManager.mainColor,
            backgroundColor: ColorsManager.progressBackgroundColor,
          ),
        // Keyed: the pieces around it come and go with the keyboard, and
        // without a key Flutter rebuilt the page view when they did, which
        // dropped the card field's focus and closed the keyboard again.
        Expanded(
          key: const ValueKey('checkout_webview'),
          child: WebViewWidget(controller: _controller!),
        ),
        if (!typing)
          SafeArea(
            top: false,
            child: Padding(
              padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 4.h),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _secureNote(),
                  Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: TextButton(
                      key: const Key('checkout_open_browser'),
                      onPressed: _openInBrowser,
                      style: TextButton.styleFrom(
                        foregroundColor: ColorsManager.mainColor,
                        padding: EdgeInsets.zero,
                        minimumSize: Size(0, 44.h),
                      ),
                      child: Text('home.checkout_open_browser'.tr()),
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: _header(),
      body: kIsWeb ? _webBody() : _mobileBody(),
    );
  }
}

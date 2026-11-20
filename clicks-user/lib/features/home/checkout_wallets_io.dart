import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

/// Lets the payment page reach the phone's payment apps (Google Pay), where
/// this phone's WebView can do that. Call before the page is loaded. True
/// when it was switched on. Never throws: the card form works either way.
///
/// iPhone needs nothing here: Apple Pay on a web page works inside an app's
/// page from iOS 16, as long as the app injects no script into the page,
/// which this checkout does not.
Future<bool> enableWalletPayments(WebViewController controller) async {
  final platform = controller.platform;
  if (platform is! AndroidWebViewController) return false;
  try {
    final supported = await platform.isWebViewFeatureSupported(
      WebViewFeatureType.paymentRequest,
    );
    if (!supported) return false;
    await platform.setPaymentRequestEnabled(true);
    return true;
  } catch (_) {
    return false;
  }
}

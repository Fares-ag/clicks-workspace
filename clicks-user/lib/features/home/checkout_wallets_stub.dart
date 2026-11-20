import 'package:webview_flutter/webview_flutter.dart';

/// Nothing to switch on where there is no in-app payment page.
Future<bool> enableWalletPayments(WebViewController controller) async => false;

// Google Pay on SkipCash's payment page, inside the app.
//
// The page shows a Google Pay button on Android. Inside an in-app page that
// button can only reach the phone's payment apps when the page's "Payment
// Request" support is switched on, which is an Android-only setting. The web
// build has no in-app page, so it gets a stub.
export 'checkout_wallets_stub.dart'
    if (dart.library.io) 'checkout_wallets_io.dart';

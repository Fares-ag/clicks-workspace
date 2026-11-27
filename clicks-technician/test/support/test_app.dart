import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// The page that sits under the screen being tested, so "left the screen"
/// can be seen.
const underneath = 'page underneath';

/// The app shell the screens expect: the 375 x 812 design size and the
/// navigator the messages are shown through. [routes] stand in for the
/// screens a test navigates to.
Widget testApp({Widget? home, Map<String, WidgetBuilder> routes = const {}}) {
  return ScreenUtilInit(
    designSize: const Size(375, 812),
    builder: (_, __) => MaterialApp(
      navigatorKey: AppContext.navigatorKey,
      home: home ?? const Scaffold(body: Center(child: Text(underneath))),
      routes: routes,
    ),
  );
}

/// Plugins with no phone behind them answer "nothing" instead of failing.
/// A refresh of the session stops the alarm and re-registers for pushes, and
/// without this those calls fail outside anything the app can catch.
void mockPhonePlugins() {
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  for (final name in const [
    'flutter_ringtone_player',
    'dexterous.com/flutter/local_notifications',
    'plugins.flutter.io/firebase_messaging',
    'plugins.flutter.io/url_launcher',
    'clicks_technician/urgent_alarm',
    'sanad_alarm_volume',
  ]) {
    messenger.setMockMethodCallHandler(MethodChannel(name), (_) async => null);
  }
}

/// Loads the app's own font. Tests otherwise draw text in a font whose
/// letters are all one wide square, and a line that fits on a phone overflows.
/// Call from setUpAll.
Future<void> loadAppFont() async {
  final font = FontLoader('Poppins');
  for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
    font.addFont(rootBundle.load('assets/fonts/Poppins-$weight.ttf'));
  }
  await font.load();
}

/// Makes the test screen the size of the phone the screens were drawn for,
/// instead of the 800 x 600 default.
void usePhoneScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
}

/// Opens [screen] on top of the page underneath, the way the app opens
/// sign-up and password reset on top of sign-in.
Future<void> open(WidgetTester tester, Widget screen) async {
  usePhoneScreen(tester);
  await tester.pumpWidget(testApp());
  AppContext.navigatorKey.currentState!.push(
    MaterialPageRoute<void>(builder: (_) => screen),
  );
  await routeChange(tester);
}

/// The phone's Back button or gesture.
Future<void> systemBack(WidgetTester tester) async {
  await tester.binding.handlePopRoute();
  await routeChange(tester);
}

/// Lets a screen or dialog finish opening or closing.
Future<void> routeChange(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 800));
  await tester.pump();
}

/// Lets a request made by a tap be answered and the screen redraw.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 5; i += 1) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

/// Closes any message still on screen so its timer does not outlive the test.
Future<void> closeMessages(WidgetTester tester) async {
  AppSnackBars.clear();
  await tester.pump(const Duration(seconds: 1));
}

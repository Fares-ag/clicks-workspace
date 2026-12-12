// Renders every screen to a PNG, with the real Roboto and icon fonts, using
// the sample answers in test/fixtures.dart. Not part of the normal tests.
//
//   flutter test --update-goldens test_visual/render_screens_test.dart
//
// The pictures land in test_visual/out/.

// ignore_for_file: invalid_use_of_visible_for_testing_member

import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qtree_hq/screens/alerts.dart';
import 'package:qtree_hq/screens/countries.dart';
import 'package:qtree_hq/screens/country.dart';
import 'package:qtree_hq/screens/customers.dart';
import 'package:qtree_hq/screens/map.dart';
import 'package:qtree_hq/screens/money.dart';
import 'package:qtree_hq/screens/more.dart';
import 'package:qtree_hq/screens/office.dart';
import 'package:qtree_hq/screens/ops.dart';
import 'package:qtree_hq/screens/people.dart';
import 'package:qtree_hq/screens/settings.dart';
import 'package:qtree_hq/screens/shell.dart';
import 'package:qtree_hq/screens/sign_in.dart';
import 'package:qtree_hq/screens/summary.dart';
import 'package:qtree_hq/screens/tasks.dart';
import 'package:qtree_hq/screens/lock.dart';
import 'package:qtree_hq/screens/welcome.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../test/screens_test.dart' show host, FakeApi;

Future<void> _font(String family, List<String> files) async {
  final sdk = '${Platform.environment['FLUTTER_ROOT'] ?? 'C:/Users/TS/flutter'}/bin/cache/artifacts/material_fonts';
  final loader = FontLoader(family);
  for (final f in files) {
    loader.addFont(File('$sdk/$f').readAsBytes().then((b) => ByteData.view(b.buffer)));
  }
  await loader.load();
}

Future<void> _appFont(String family, List<String> files) async {
  final loader = FontLoader(family);
  for (final f in files) {
    loader.addFont(File(f).readAsBytes().then((b) => ByteData.view(b.buffer)));
  }
  await loader.load();
}

void main() {
  setUpAll(() async {
    await _appFont('TitilliumWeb', [
      'assets/fonts/TitilliumWeb-Light.ttf',
      'assets/fonts/TitilliumWeb-Regular.ttf',
      'assets/fonts/TitilliumWeb-SemiBold.ttf',
      'assets/fonts/TitilliumWeb-Bold.ttf',
    ]);
    await _appFont('Poppins', [
      'assets/fonts/Poppins-Regular.ttf',
      'assets/fonts/Poppins-Medium.ttf',
      'assets/fonts/Poppins-SemiBold.ttf',
      'assets/fonts/Poppins-Bold.ttf',
    ]);
    const roboto = ['roboto-regular.ttf', 'roboto-medium.ttf', 'roboto-bold.ttf', 'roboto-black.ttf'];
    await _font('Roboto', roboto);
    // Text with no family set (some button labels) uses the test default,
    // which has no letters; on a phone it is Roboto, so draw it as Roboto.
    await _font('FlutterTest', roboto);
    await _font('MaterialIcons', ['materialicons-regular.otf']);
  });

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
  });

  final screens = <String, Widget>{
    '00-sign-in': const SignInFlow(),
    '01-set-pin': const SetPinScreen(),
    '02-welcome': const WelcomeScreen(),
    '10-overview': const Shell(),
    '11-country-today': const CountryScreen(code: 'QA', name: 'Qatar'),
    '20-alerts': const AlertsScreen(),
    '21-morning-summary': const SummaryScreen(),
    '30-live-map': const MapScreen(),
    '31-heat-map': const HeatMapScreen(country: 'QA'),
    '40-money': const MoneyScreen(),
    '41-cash-to-chase': const CashChaseScreen(),
    '50-more': const MoreScreen(),
    '51-operations': const OperationsScreen(),
    '52-shift-cover': const ShiftCoverScreen(period: '30'),
    '53-customers': const CustomersScreen(),
    '54-countries': const CountriesScreen(),
    '55-zones': const ZonesScreen(code: 'QA', name: 'Qatar'),
    '56-stale-jobs': const StaleJobsScreen(code: 'QA', name: 'Qatar'),
    '57-tasks': const TasksScreen(),
    '58-announcements': const AnnouncementsScreen(),
    '59-people': const PeopleScreen(),
    '60-activity': const ActivityScreen(),
    '61-health': const HealthScreen(),
    '62-wall-remote': const WallRemoteScreen(),
    '63-settings': const SettingsScreen(),
  };

  for (final e in screens.entries) {
    testWidgets(e.key, (tester) async {
      tester.view.physicalSize = const Size(1080, 2340);
      tester.view.devicePixelRatio = 2.625;
      // The Galaxy A16's status bar and gesture bar, so the red header sits
      // under the clock as it does on the phone.
      tester.view.padding = const FakeViewPadding(top: 36 * 2.625, bottom: 16 * 2.625);
      tester.view.viewPadding = const FakeViewPadding(top: 36 * 2.625, bottom: 16 * 2.625);
      addTearDown(tester.view.reset);
      // Real soft shadows, as on the phone (tests draw them solid by default).
      debugDisableShadows = false;
      await tester.pumpWidget(RepaintBoundary(child: host(e.value, FakeApi())));
      for (var i = 0; i < 8; i++) {
        await tester.pump(const Duration(milliseconds: 300));
      }
      // Images (the van on the plain map) decode outside the fake clock.
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
      await tester.pump(const Duration(seconds: 1));
      await expectLater(find.byType(RepaintBoundary).first, matchesGoldenFile('out/${e.key}.png'));
      // The test checks this is back to its default before it ends.
      debugDisableShadows = true;
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
    });
  }
}

// Draws every Stage 1 screen to a PNG, in English and in Arabic, with the
// real fonts and the sample answers in test/fixtures.dart. Not part of the
// normal tests.
//
//   flutter test --update-goldens test_visual/render_screens_test.dart
//
// The pictures land in test_visual/out/. Arabic letters come from the
// phone's own font on a device; here Segoe UI stands in for it.

// ignore_for_file: invalid_use_of_visible_for_testing_member

import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:sanad_finance/core/models.dart';
import 'package:sanad_finance/screens/lock.dart';
import 'package:sanad_finance/screens/package_sales.dart';
import 'package:sanad_finance/screens/refunds.dart';
import 'package:sanad_finance/screens/request.dart';
import 'package:sanad_finance/screens/settings.dart';
import 'package:sanad_finance/screens/shell.dart';
import 'package:sanad_finance/screens/sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../test/fixtures.dart';
import '../test/support.dart';

Future<void> _family(String family, List<String> files) async {
  final loader = FontLoader(family);
  for (final f in files) {
    loader.addFont(File(f).readAsBytes().then((b) => ByteData.view(b.buffer)));
  }
  await loader.load();
}

/// What to tap after the screen opens, by language.
typedef Steps = Future<void> Function(WidgetTester tester, bool ar);

Future<void> _tapText(WidgetTester tester, String text) async {
  await tester.tap(find.text(text).first);
  await settle(tester);
}

void main() {
  setUpAll(() async {
    await initializeDateFormatting();
    await _family('Poppins', [
      'assets/fonts/Poppins-Regular.ttf',
      'assets/fonts/Poppins-Medium.ttf',
      'assets/fonts/Poppins-SemiBold.ttf',
      'assets/fonts/Poppins-Bold.ttf',
    ]);
    final sdk = '${Platform.environment['FLUTTER_ROOT'] ?? 'C:/Users/TS/flutter'}/bin/cache/artifacts/material_fonts';
    const roboto = ['roboto-regular.ttf', 'roboto-medium.ttf', 'roboto-bold.ttf'];
    await _family('Roboto', [for (final f in roboto) '$sdk/$f']);
    // Text with no family of its own uses the test default, which has no
    // letters: draw it as Roboto, as a phone would.
    await _family('FlutterTest', [for (final f in roboto) '$sdk/$f']);
    await _family('MaterialIcons', ['$sdk/materialicons-regular.otf']);
    await _family('sans-serif', ['C:/Windows/Fonts/segoeui.ttf', 'C:/Windows/Fonts/seguisb.ttf', 'C:/Windows/Fonts/segoeuib.ttf']);
  });

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
  });

  final shots = <String, (Widget, Steps?)>{
    '00-sign-in': (const SignInScreen(), null),
    '01-set-pin': (const SetPinScreen(), null),
    '02-locked': (const LockScreen(), null),
    '10-home': (const Shell(), null),
    '11-requests-asked': (const Shell(), (t, ar) => _tapText(t, ar ? 'الطلبات' : 'Requests')),
    '12-requests-sent': (
      const Shell(),
      (t, ar) async {
        await _tapText(t, ar ? 'الطلبات' : 'Requests');
        await _tapText(t, ar ? 'أُرسلت' : 'Sent');
      },
    ),
    '13-request-approve': (RequestScreen(request: MoneyRequest(waiting1042)), null),
    '14-request-send': (RequestScreen(request: MoneyRequest(approved1039)), null),
    '15-request-sent': (RequestScreen(request: MoneyRequest(sent1030)), null),
    '16-request-refused': (RequestScreen(request: MoneyRequest(refused1020)), null),
    '20-package-sales': (const PackageSalesScreen(), null),
    '21-refunds': (const RefundsScreen(), null),
    '30-more': (const Shell(), (t, ar) => _tapText(t, ar ? 'المزيد' : 'More')),
    '31-alerts': (const AlertsScreen(), null),
    '32-pin-and-fingerprint': (const SecurityScreen(), null),
  };

  for (final lang in ['en', 'ar']) {
    for (final MapEntry(key: name, value: (screen, steps)) in shots.entries) {
      testWidgets('$name $lang', (tester) async {
        // A 1080 x 2340 phone (Galaxy A16 class).
        tester.view.physicalSize = const Size(1080, 2340);
        tester.view.devicePixelRatio = 2.625;
        addTearDown(tester.view.reset);
        final rig = Rig(language: lang, user: name == '00-sign-in' ? null : admin);
        await tester.pumpWidget(rig.wrap(screen));
        await settle(tester);
        if (steps != null) await steps(tester, lang == 'ar');
        // Pictures (the logo, the sign-in photo) load off the test clock:
        // wait for them, then draw.
        await tester.runAsync(() async {
          for (final el in find.byType(Image).evaluate()) {
            await precacheImage((el.widget as Image).image, el);
          }
        });
        await tester.pump();
        await expectLater(find.byType(MaterialApp), matchesGoldenFile('out/$name-$lang.png'));
        await close(tester);
      });
    }
  }
}

import 'dart:ui' as ui;

import 'package:clicks_technician/app_root.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// On an Arabic phone the app used to lay itself out right to left while
/// every word on screen was English, and wrote dates in Arabic.
void main() {
  test('English is the only language the app runs in', () {
    expect(appLocales, const [Locale('en')]);
  });

  testWidgets('an Arabic phone still gets English, left to right', (tester) async {
    // The phone is in Arabic, and an earlier version saved Arabic as the choice.
    tester.platformDispatcher.localesTestValue = const [Locale('ar', 'QA')];
    tester.platformDispatcher.localeTestValue = const Locale('ar', 'QA');
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
    addTearDown(tester.platformDispatcher.clearLocaleTestValue);
    SharedPreferences.setMockInitialValues({'locale': 'ar'});

    late BuildContext page;
    await tester.runAsync(() async {
      await EasyLocalization.ensureInitialized();
      // Set up as main.dart sets it up.
      await tester.pumpWidget(
        EasyLocalization(
          supportedLocales: appLocales,
          path: 'assets/translations',
          fallbackLocale: appLocales.first,
          child: Builder(
            builder: (context) => MaterialApp(
              localizationsDelegates: context.localizationDelegates,
              supportedLocales: context.supportedLocales,
              locale: context.locale,
              home: Builder(
                builder: (context) {
                  page = context;
                  return const Text('Sign In');
                },
              ),
            ),
          ),
        ),
      );
      // The translation file is read from disk.
      await Future<void>.delayed(const Duration(milliseconds: 200));
      await tester.pump();
    });
    await tester.pump();

    expect(find.text('Sign In'), findsOneWidget);
    expect(Directionality.of(page), ui.TextDirection.ltr);
    expect(Localizations.localeOf(page), const Locale('en'));
    expect(DateFormat('EEE, d MMM yyyy').format(DateTime(2026, 11, 22)), 'Sun, 22 Nov 2026');
    expect(DateFormat('MMMM yyyy').format(DateTime(2026, 11, 22)), 'November 2026');
  });
}

// The app runs in English and in Arabic (owner, 27 Nov 2026). In Arabic it
// is laid out right to left, its words come from the Arabic tables through
// `t()`, and its digits are Arabic.
import 'dart:ui' as ui;

import 'package:clicks_technician/app_root.dart';
import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/settings/ui/view/language_screen.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Builds the language set-up as main.dart builds it and returns a context
/// inside it.
Future<BuildContext> _start(WidgetTester tester) async {
  late BuildContext page;
  await tester.runAsync(() async {
    await EasyLocalization.ensureInitialized();
    await tester.pumpWidget(
      EasyLocalization(
        key: UniqueKey(),
        supportedLocales: appLocales,
        path: 'assets/translations',
        fallbackLocale: appLocales.first,
        child: Builder(
          builder: (context) {
            // As AppRoot does on every build.
            Intl.defaultLocale = context.locale.languageCode;
            return MaterialApp(
              localizationsDelegates: context.localizationDelegates,
              supportedLocales: context.supportedLocales,
              locale: context.locale,
              home: Builder(
                builder: (context) {
                  page = context;
                  return Text(t('Language'));
                },
              ),
            );
          },
        ),
      ),
    );
    // The translation file is read from disk.
    await Future<void>.delayed(const Duration(milliseconds: 200));
    await tester.pump();
  });
  await tester.pump();
  return page;
}

void _phoneIn(WidgetTester tester, Locale locale) {
  tester.platformDispatcher.localesTestValue = [locale];
  tester.platformDispatcher.localeTestValue = locale;
  addTearDown(tester.platformDispatcher.clearLocalesTestValue);
  addTearDown(tester.platformDispatcher.clearLocaleTestValue);
}

void main() {
  tearDown(() => debugSetAppLanguage(null));

  test('the app has two languages: English and Arabic', () {
    expect(appLocales, const [Locale('en'), Locale('ar')]);
  });

  testWidgets('an English phone: English, left to right, Western digits',
      (tester) async {
    _phoneIn(tester, const Locale('en', 'QA'));
    SharedPreferences.setMockInitialValues({});
    final page = await _start(tester);

    expect(Directionality.of(page), ui.TextDirection.ltr);
    expect(Localizations.localeOf(page).languageCode, 'en');
    expect(appIsArabic, isFalse);
    expect(find.text('Language'), findsOneWidget);
    expect(localDigits('QAR 150'), 'QAR 150');
  });

  // Which language a phone with no choice saved starts in is decided by the
  // language package from the phone's own setting, which a test on a
  // computer cannot stand in for. What is checked here is the saved choice.
  testWidgets('Arabic chosen: Arabic, right to left', (tester) async {
    _phoneIn(tester, const Locale('en', 'QA'));
    SharedPreferences.setMockInitialValues({'locale': 'ar'});
    final page = await _start(tester);

    expect(Directionality.of(page), ui.TextDirection.rtl);
    expect(Localizations.localeOf(page).languageCode, 'ar');
    expect(appIsArabic, isTrue);
  });

  testWidgets('English chosen stays English on an Arabic phone',
      (tester) async {
    _phoneIn(tester, const Locale('ar', 'QA'));
    SharedPreferences.setMockInitialValues({'locale': 'en'});
    final page = await _start(tester);

    expect(Directionality.of(page), ui.TextDirection.ltr);
    expect(appIsArabic, isFalse);
  });

  testWidgets('choosing Arabic turns the app over, and it is remembered',
      (tester) async {
    _phoneIn(tester, const Locale('en', 'QA'));
    SharedPreferences.setMockInitialValues({});
    var page = await _start(tester);
    expect(Directionality.of(page), ui.TextDirection.ltr);

    await tester.runAsync(() async {
      await EasyLocalization.of(page)!.setLocale(const Locale('ar'));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pump();
    await tester.pump();

    page = tester.element(find.byType(Text).first);
    expect(Directionality.of(page), ui.TextDirection.rtl);
    expect(appIsArabic, isTrue);
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('locale'), 'ar');
  });

  testWidgets('choosing Arabic on the Language page rewrites the screens '
      'under it and goes back to them', (tester) async {
    _phoneIn(tester, const Locale('en', 'QA'));
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    // As the app is built: one navigator with the app's own key, and a
    // screen under the Language page that nothing else would redraw.
    var settingsBuilt = 0;
    await tester.runAsync(() async {
      await EasyLocalization.ensureInitialized();
      await tester.pumpWidget(
        EasyLocalization(
          key: UniqueKey(),
          supportedLocales: appLocales,
          path: 'assets/translations',
          fallbackLocale: appLocales.first,
          child: Builder(
            builder: (context) {
              Intl.defaultLocale = context.locale.languageCode;
              return ScreenUtilInit(
                designSize: const Size(375, 812),
                builder: (_, __) => MaterialApp(
                  navigatorKey: AppContext.navigatorKey,
                  localizationsDelegates: context.localizationDelegates,
                  supportedLocales: context.supportedLocales,
                  locale: context.locale,
                  home: _SettingsStandIn(onBuild: () => settingsBuilt++),
                ),
              );
            },
          ),
        ),
      );
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pump();
    expect(find.text('Settings'), findsOneWidget);

    AppContext.navigatorKey.currentState!.push(
      MaterialPageRoute<void>(builder: (_) => const LanguageScreen()),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byType(LanguageScreen), findsOneWidget);
    final builtBefore = settingsBuilt;

    await tester.runAsync(() async {
      await tester.tap(find.byKey(const ValueKey('language-ar')));
      await Future<void>.delayed(const Duration(milliseconds: 300));
    });
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump(const Duration(milliseconds: 400));

    expect(appIsArabic, isTrue);
    // Back on the screen underneath, which was drawn again, in Arabic.
    expect(find.byType(LanguageScreen), findsNothing);
    expect(settingsBuilt, greaterThan(builtBefore));
    expect(find.text('Settings'), findsNothing);
    expect(find.text(t('Settings')), findsOneWidget);
    expect(t('Settings'), isNot('Settings'));
    final page = tester.element(find.byType(_SettingsStandIn));
    expect(Directionality.of(page), ui.TextDirection.rtl);
  });

  test('signing out keeps the chosen language', () async {
    SharedPreferences.setMockInitialValues({'locale': 'ar', 'other': 'x'});
    FlutterSecureStorage.setMockInitialValues({});
    await CacheHelper.init();

    await CacheHelper.clear();

    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('locale'), 'ar');
    expect(prefs.getString('other'), isNull);
  });

  group('codes and stored numbers', () {
    test('what is stored has Western digits whatever keyboard typed it', () {
      expect(storedDigits('٤٨٢١'), '4821');
      expect(storedDigits('۲۰۲۲'), '2022');
      expect(storedDigits('CLK-٢٦-0147'), 'CLK-26-0147');
      expect(storedDigits('Villa 12'), 'Villa 12');
    });

    test('a Job ID is shown with its own digits in Arabic too', () {
      debugSetAppLanguage('ar');
      expect(ltrCode('4821'), contains('4821'));
      expect(ltrCode('26-0147'), contains('26-0147'));
      // A number that is not a code is still written in Arabic digits.
      expect(ltrText('4821'), isNot(contains('4821')));
      debugSetAppLanguage('en');
      expect(ltrCode('4821'), '4821');
    });
  });

  group('the words', () {
    test('in English a sentence comes back as written, values filled in', () {
      debugSetAppLanguage('en');
      expect(t('Start En Route'), 'Start En Route');
      expect(
        t('Move within {max}m to start ({away}m away)', {'max': 200, 'away': 340}),
        'Move within 200m to start (340m away)',
      );
    });

    test('in Arabic a sentence with no Arabic yet stays English, and is noted',
        () {
      debugSetAppLanguage('ar');
      missingArabic.clear();
      const sentence = 'A sentence nobody has translated';
      expect(t(sentence), sentence);
      expect(missingArabic, contains(sentence));
    });

    test('every Arabic sentence keeps the values its English one names', () {
      final braces = RegExp(r'\{[a-zA-Z_]+\}');
      arabicStrings.forEach((english, arabic) {
        final wanted = braces.allMatches(english).map((m) => m[0]).toSet();
        final got = braces.allMatches(arabic).map((m) => m[0]).toSet();
        expect(got, wanted, reason: 'values differ in: $english');
        expect(arabic.trim(), isNotEmpty, reason: 'empty Arabic for: $english');
      });
    });

    test('the brand is written in Arabic letters, never in Latin ones', () {
      arabicStrings.forEach((english, arabic) {
        expect(arabic.toLowerCase().contains('sanad'), isFalse,
            reason: 'Latin brand name in the Arabic for: $english');
      });
    });
  });

  group('money', () {
    test('English: the code, then the amount', () {
      debugSetAppLanguage('en');
      expect(money('150'), 'QAR 150');
      expect(money('150', short: true), 'QR 150');
      expect(money('75.50', currency: 'EGP'), 'EGP 75.50');
    });

    test('Arabic: the amount in Arabic digits, then the currency in Arabic', () {
      debugSetAppLanguage('ar');
      expect(money('150'), '١٥٠ ر.ق');
      expect(money('150', short: true), '١٥٠ ر.ق');
      expect(money('75.50', currency: 'EGP'), '٧٥.٥٠ ج.م');
    });
  });

  group('digits', () {
    test('Arabic text uses Arabic digits', () {
      debugSetAppLanguage('ar');
      expect(localDigits('12 دقيقة'), '١٢ دقيقة');
      expect(localDigits('150'), '١٥٠');
    });

    test('codes keep their own digits', () {
      debugSetAppLanguage('ar');
      expect(localDigits('JOB-1001'), 'JOB-1001');
      expect(localDigits('#288a27'), '#288a27');
      expect(localDigits('ali7@example.com'), 'ali7@example.com');
    });

    test('a phone number stays in reading order', () {
      debugSetAppLanguage('ar');
      final shown = ltrText('+974 5512 3456');
      // Left-to-right isolate at both ends, groups in the same order.
      expect(shown.codeUnitAt(0), 0x2066);
      expect(shown.codeUnitAt(shown.length - 1), 0x2069);
      expect(shown.indexOf('٩٧٤'), lessThan(shown.indexOf('٥٥١٢')));
      expect(shown.indexOf('٥٥١٢'), lessThan(shown.indexOf('٣٤٥٦')));
    });

    test('English is left as it is', () {
      debugSetAppLanguage('en');
      expect(ltrText('+974 5512 3456'), '+974 5512 3456');
      expect(localDigits('12 min'), '12 min');
    });
  });
}

/// A screen that is open under the Language page. Its constructor is
/// const and nothing it depends on changes, so only a deliberate redraw
/// writes it again.
class _SettingsStandIn extends StatelessWidget {
  const _SettingsStandIn({required this.onBuild});

  final VoidCallback onBuild;

  @override
  Widget build(BuildContext context) {
    onBuild();
    return Scaffold(body: Center(child: Text(t('Settings'))));
  }
}

// Renders the app's real screens to PNG files, in Arabic (and optionally
// English), so right-to-left layout can be LOOKED at without a device.
//
// It is a tool, not part of the test suite: it lives outside test/ so
// `flutter test` does not run it.
//
//   flutter test test_visual/arabic_screens_test.dart
//
// Images go to build/arabic_screens/<locale>_<screen>.png. Layout errors
// (overflowing rows, for example) are collected and printed per screen
// instead of failing, because finding them is the point.
//
// Environment:
//   SHOT_LOCALES   comma-separated, default "ar"
//   SHOT_ONLY      comma-separated screen names to render, default all
//   SHOT_SCALE     pixels per logical pixel in the PNG, default 1.5
//                  (3 gives 1170 x 2532, sharp enough for the website)
//   SHOT_SAFE_AREA "1" lays the screens out below a status bar and above a
//                  home indicator, as on a real phone (the website draws both)
//   SHOT_FONT      a font file covering Latin + Arabic, default Arial on
//                  Windows. The brand font has no Arabic glyphs; on a phone
//                  the system Arabic font is used for them.
import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/features/main/ui/cubit/home_cubit.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/settings/ui/cubit/profile_response_model.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'screens.dart';

final _shotKey = GlobalKey();
final _outDir = Directory('build/arabic_screens');
final _scale =
    double.tryParse(Platform.environment['SHOT_SCALE'] ?? '') ?? 1.5;
final _safeArea = Platform.environment['SHOT_SAFE_AREA'] == '1';

Future<void> _loadFonts() async {
  final fontPath =
      Platform.environment['SHOT_FONT'] ?? r'C:\Windows\Fonts\arial.ttf';
  // SHOT_FONTS: several files of one family (its weights), comma-separated,
  // so bold text is drawn bold. It wins over SHOT_FONT.
  final fontPaths = (Platform.environment['SHOT_FONTS'] ?? fontPath)
      .split(',')
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toList();
  for (final family in ['HelveticaNeue', 'Roboto', 'Arial']) {
    final loader = FontLoader(family);
    for (final path in fontPaths) {
      final bytes = File(path).readAsBytesSync();
      loader.addFont(Future.value(ByteData.view(bytes.buffer)));
    }
    await loader.load();
  }
  final flutterRoot = Platform.environment['FLUTTER_ROOT'] ?? '';
  final icons = File(
    '$flutterRoot/bin/cache/artifacts/material_fonts/materialicons-regular.otf',
  );
  if (icons.existsSync()) {
    final bytes = icons.readAsBytesSync();
    final loader = FontLoader('MaterialIcons')
      ..addFont(Future.value(ByteData.view(bytes.buffer)));
    await loader.load();
  }
}

/// Lets real async work (asset loads, image decodes, failed requests) finish,
/// then draws the result.
Future<void> settle(WidgetTester tester, {int rounds = 6}) async {
  for (var i = 0; i < rounds; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 40)),
    );
    await tester.pump(const Duration(milliseconds: 150));
  }
}

Future<void> shoot(WidgetTester tester, String name) async {
  final boundary =
      tester.renderObject<RenderRepaintBoundary>(find.byKey(_shotKey));
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: _scale);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    File('${_outDir.path}/$name.png')
        .writeAsBytesSync(data!.buffer.asUint8List());
  });
}

/// One app for the whole run; [current] chooses the screen. Every screen
/// gets fresh cubits and a fresh Navigator.
Widget host(Locale locale, ValueNotifier<ShotScreen?> current) {
  return RepaintBoundary(
    key: _shotKey,
    child: EasyLocalization(
      supportedLocales: const [Locale('en'), Locale('ar')],
      path: 'assets/translations',
      fallbackLocale: const Locale('en'),
      startLocale: locale,
      saveLocale: false,
      child: Builder(
        builder: (context) => ScreenUtilInit(
          designSize: const Size(375, 812),
          minTextAdapt: true,
          builder: (_, __) => ValueListenableBuilder<ShotScreen?>(
            valueListenable: current,
            builder: (context, screen, _) {
              Intl.defaultLocale = context.locale.toLanguageTag();
              return MultiBlocProvider(
                key: ValueKey<String>(screen?.name ?? '-'),
                providers: [
                  BlocProvider(
                    create: (_) => SettingsCubit()
                      ..profile = ProfileResponseModel(
                        firstName: customerFirstName,
                        lastName: customerLastName,
                      ),
                  ),
                  BlocProvider(create: (_) => MyCarsCubit()),
                  BlocProvider(create: (_) => MembershipCubit()),
                  BlocProvider(
                    create: (_) => SosCubit(CustomerSocketService()),
                  ),
                  BlocProvider(create: (_) => HomeCubit()),
                ],
                child: MaterialApp(
                  debugShowCheckedModeBanner: false,
                  localizationsDelegates: context.localizationDelegates,
                  supportedLocales: context.supportedLocales,
                  locale: context.locale,
                  theme: ThemeData(
                    fontFamily: 'HelveticaNeue',
                    scaffoldBackgroundColor: Colors.white,
                    appBarTheme: const AppBarTheme(
                      surfaceTintColor: Colors.white,
                      backgroundColor: Colors.white,
                      elevation: 0,
                      iconTheme: IconThemeData(color: Colors.black),
                    ),
                    primaryColor: Colors.white,
                    canvasColor: ColorsManager.mainColor,
                    progressIndicatorTheme: const ProgressIndicatorThemeData(
                      color: ColorsManager.mainColor,
                    ),
                  ),
                  // With insets on, the tab screens leave the status-bar and
                  // home-indicator strips unpainted; give them the page white.
                  builder: (_, child) => _safeArea
                      ? ColoredBox(color: Colors.white, child: child)
                      : child!,
                  home: screen == null
                      ? const Scaffold(body: SizedBox())
                      : screen.pushed
                          ? null
                          : Builder(builder: screen.build),
                  // A screen the app pushes gets a route underneath it, so
                  // its header draws the back arrow.
                  onGenerateRoute: screen != null && screen.pushed
                      ? (_) => MaterialPageRoute<void>(builder: screen.build)
                      : null,
                  onGenerateInitialRoutes: screen != null && screen.pushed
                      ? (_) => [
                            MaterialPageRoute<void>(
                              builder: (_) => const SizedBox(),
                            ),
                            MaterialPageRoute<void>(builder: screen.build),
                          ]
                      : null,
                ),
              );
            },
          ),
        ),
      ),
    ),
  );
}

/// Answers the sample technician's picture address with the file next to
/// this harness, so avatars render without a network. Every other address
/// gets "not found", as before.
class _PhotoClient implements HttpClient {
  _PhotoClient(this.bytes);
  final Uint8List bytes;

  @override
  bool autoUncompress = true;

  @override
  Future<HttpClientRequest> getUrl(Uri url) async =>
      _PhotoRequest(url.toString() == technicianPhotoUrl ? bytes : null);

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _PhotoRequest implements HttpClientRequest {
  _PhotoRequest(this.bytes);
  final Uint8List? bytes;

  @override
  HttpHeaders get headers => _PhotoHeaders();

  @override
  Future<HttpClientResponse> close() async => _PhotoResponse(bytes);

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _PhotoHeaders implements HttpHeaders {
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _PhotoResponse extends Stream<List<int>> implements HttpClientResponse {
  _PhotoResponse(this.bytes);
  final Uint8List? bytes;

  @override
  int get statusCode => bytes == null ? HttpStatus.notFound : HttpStatus.ok;

  @override
  int get contentLength => bytes?.length ?? 0;

  @override
  HttpClientResponseCompressionState get compressionState =>
      HttpClientResponseCompressionState.notCompressed;

  @override
  StreamSubscription<List<int>> listen(
    void Function(List<int> event)? onData, {
    Function? onError,
    void Function()? onDone,
    bool? cancelOnError,
  }) =>
      Stream<List<int>>.value(bytes ?? const <int>[]).listen(
        onData,
        onError: onError,
        onDone: onDone,
        cancelOnError: cancelOnError,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

void main() {
  final locales = (Platform.environment['SHOT_LOCALES'] ?? 'ar')
      .split(',')
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toList();
  final only = (Platform.environment['SHOT_ONLY'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toSet();

  setUpAll(() async {
    _outDir.createSync(recursive: true);
    final photo = File('test_visual/technician.jpg');
    if (photo.existsSync()) {
      final bytes = photo.readAsBytesSync();
      debugNetworkImageHttpClientProvider = () => _PhotoClient(bytes);
    }
    // ignore: invalid_use_of_visible_for_testing_member
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await _loadFonts();
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
    try {
      await CacheHelper.init();
    } catch (_) {}
    await EasyLocalization.ensureInitialized();
  });

  // One test (one process) per locale: the translation layer only loads once
  // per process.
  final code = locales.first;
  testWidgets('render every screen in $code', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    if (_safeArea) {
      const insets = FakeViewPadding(top: 47, bottom: 34);
      tester.view.padding = insets;
      tester.view.viewPadding = insets;
    }
    shotLocale = code;
    addTearDown(tester.view.reset);

    final problems = <String>[];
    final previous = FlutterError.onError;
    FlutterError.onError = (details) {
      final text = details.exceptionAsString().split('\n').first;
      if (!problems.contains(text)) problems.add(text);
    };

    final current = ValueNotifier<ShotScreen?>(null);
    await tester.pumpWidget(host(Locale(code), current));
    // The translation file is decoded on another isolate: wait for it in real
    // time until the app has actually built.
    for (var i = 0; i < 60; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 50)),
      );
      await tester.pump(const Duration(milliseconds: 50));
      if (find.byType(Scaffold).evaluate().isNotEmpty) break;
    }

    for (final screen in screens) {
      if (only.isNotEmpty && !only.contains(screen.name)) continue;
      problems.clear();
      try {
        // Every screen starts in Qatar; the few that show another country
        // say so themselves.
        PublicConfig.resetMarketsForTests();
        current.value = screen;
        await tester.pump();
        await settle(tester);
        if (screen.after != null) {
          await screen.after!(tester);
          await settle(tester, rounds: 4);
        }
        // Arabic text uses Arabic digits: list every piece of drawn text
        // that still shows 0-9 (typed fields are not RichText, so what the
        // customer types is not counted).
        if (code == 'ar') {
          final western = <String>{};
          for (final element in find.byType(RichText).evaluate()) {
            final text = (element.widget as RichText).text.toPlainText();
            if (localDigits(text, arabic: true) != text) {
              final shown = text.replaceAll(RegExp(r'\s+'), ' ');
              // SHOT_WHERE=1 adds the chain of widgets that drew it.
              final where = Platform.environment['SHOT_WHERE'] == '1'
                  ? '  <= ${element.debugGetCreatorChain(14)}'
                  : '';
              western.add('$shown$where');
            }
          }
          if (western.isNotEmpty) {
            // ignore: avoid_print
            print('DIGITS ${screen.name}: ${western.join('  ||  ')}');
          }
        }
        await shoot(tester, '${code}_${screen.name}');
      } catch (e) {
        problems.add('HARNESS: ${e.toString().split('\n').first}');
      }
      // ignore: avoid_print
      print('SHOT $code ${screen.name}: '
          '${problems.isEmpty ? 'clean' : problems.join(' | ')}');
    }

    current.value = null;
    await tester.pump();
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 2));
    FlutterError.onError = previous;
  });
}

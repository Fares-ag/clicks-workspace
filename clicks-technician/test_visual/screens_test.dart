// Renders the technician app's real screens to PNG files, so they can be
// LOOKED at without a phone or an emulator.
//
// It is a tool, not part of the test suite: it lives outside test/ so
// `flutter test` does not run it.
//
//   flutter test --no-pub test_visual/screens_test.dart
//
// Images go to build/screens/<SHOT_LABEL>/<id>.png at 780 x 1688 (a 390 x 844
// phone at 2x). Layout errors (overflowing rows, for example) are collected
// per screen and printed at the end instead of failing, because finding them
// is the point.
//
// Environment:
//   SHOT_LABEL   output folder name, default "before"
//   SHOT_ONLY    comma-separated screen ids to render, default all
//   SHOT_LANG    "ar" renders the app in Arabic (right to left). Each screen
//                then also lists the words still shown in Latin letters
//                (LATIN <id>: ...): English that has no Arabic yet, next to
//                names, plates and codes that are meant to stay as they are.
//
// The app runs as on a phone: the real AppRoot (theme, routes, navigator),
// the real screens and cubits. The server is FakeServer (sample JSON), GPS is
// FakeGeolocator, the live connection stays off, push never starts, and the
// Google map is drawn as a flat stand-in.
// This is test code outside test/: the test-only hooks are meant for it.
// ignore_for_file: invalid_use_of_visible_for_testing_member, invalid_use_of_protected_member
import 'dart:io';
import 'dart:ui' as ui;

import 'package:clicks_technician/app_root.dart';
import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/di/di.dart';
import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/permissions/technician_permissions.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fake_platform.dart';
import 'fake_server.dart';
import 'screens.dart';

final _shotKey = GlobalKey();

/// Lets real async work (asset loads, image decodes) finish, then draws the
/// result. Fake time moves on too, so routes, sheets and dialogs finish
/// opening.
Future<void> settle(WidgetTester tester, {int rounds = 8}) async {
  for (var i = 0; i < rounds; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 30)),
    );
    await tester.pump(const Duration(milliseconds: 150));
  }
}

Future<void> shoot(WidgetTester tester, Directory dir, String id) async {
  final boundary =
      tester.renderObject<RenderRepaintBoundary>(find.byKey(_shotKey));
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 2);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    File('${dir.path}/$id.png').writeAsBytesSync(data!.buffer.asUint8List());
  });
}

/// The texts on screen that hold Latin letters, once each, in the order
/// they are drawn. In the Arabic app these are either English left
/// untranslated or things that stay Latin on purpose (a name from the
/// server, a plate, an email).
List<String> latinOnScreen(WidgetTester tester) {
  final latin = RegExp(r'[A-Za-z]{2,}');
  final seen = <String>{};
  final out = <String>[];
  void take(String? text) {
    final t = (text ?? '').trim();
    if (t.isEmpty || !latin.hasMatch(t) || !seen.add(t)) return;
    out.add(t.length > 70 ? '${t.substring(0, 70)}…' : t);
  }

  for (final element in find.byType(Text).evaluate()) {
    final widget = element.widget as Text;
    take(widget.data ?? widget.textSpan?.toPlainText());
  }
  for (final element in find.byType(EditableText).evaluate()) {
    take((element.widget as EditableText).controller.text);
  }
  return out;
}

void main() {
  final label = (Platform.environment['SHOT_LABEL'] ?? '').trim();
  final outDir = Directory('build/screens/${label.isEmpty ? 'before' : label}');
  final only = (Platform.environment['SHOT_ONLY'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toSet();

  final arabic =
      (Platform.environment['SHOT_LANG'] ?? '').trim().toLowerCase() == 'ar';

  final server = FakeServer();
  final geo = FakeGeolocator();

  setUpAll(() async {
    outDir.createSync(recursive: true);
    // A signed-out phone: the app opens on Welcome, never on a live session.
    SharedPreferences.setMockInitialValues(<String, Object>{
      'technician_id': Sample.techId,
      'technician_name': storeText(Sample.techName),
      'technician_phone': storeText(Sample.techPhone),
      'technician_email': Sample.techEmail,
    });
    FlutterSecureStorage.setMockInitialValues({});
    mockPluginChannels();
    GeolocatorPlatform.instance = geo;
    await loadFonts(arabic: arabic);
    await CacheHelper.init();
    EasyLocalization.logger.enableBuildModes = [];
    await EasyLocalization.ensureInitialized();
    DioHelper.init();
    DioHelper.dio.httpClientAdapter = server;
    DioHelper.onUnauthorized = null;
    setupGetIt();
    LiveJobMap.debugPlaceholder = mapStandIn;
  });

  testWidgets('render the technician screens', (tester) async {
    // A 390 x 844 phone at 2x, with an Android status bar.
    tester.view.physicalSize = const Size(780, 1688);
    tester.view.devicePixelRatio = 2.0;
    // The store pictures get a phone's full status bar and gesture bar.
    final insets = storeShots
        ? const FakeViewPadding(top: 92, bottom: 40)
        : const FakeViewPadding(top: 48);
    tester.view.padding = insets;
    tester.view.viewPadding = insets;
    addTearDown(tester.view.reset);

    final problems = <String>[];
    final report = <String, List<String>>{};
    final previous = FlutterError.onError;
    final debug = Platform.environment['SHOT_DEBUG'] == '1';
    FlutterError.onError = (details) {
      final text = details.exceptionAsString().split('\n').first;
      if (!problems.contains(text)) problems.add(text);
      // ignore: avoid_print
      if (debug) print(details.toString());
    };

    /// Starts the app from cold, as a phone does: splash, then Welcome.
    Future<void> mountApp() async {
      await tester.pumpWidget(const SizedBox());
      await tester.pump();
      await tester.pumpWidget(
        RepaintBoundary(
          key: _shotKey,
          child: EasyLocalization(
            key: UniqueKey(),
            supportedLocales: appLocales,
            path: 'assets/translations',
            fallbackLocale: appLocales.first,
            startLocale: arabic ? const Locale('ar') : const Locale('en'),
            saveLocale: false,
            child: const AppRoot(),
          ),
        ),
      );
      // The translation file loads for real: wait until the app has built
      // and the splash has moved on.
      for (var i = 0; i < 80; i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 50)),
        );
        await tester.pump(const Duration(milliseconds: 100));
        if (AppContext.navigatorKey.currentState != null &&
            find.byType(Scaffold).evaluate().isNotEmpty) {
          break;
        }
      }
      await settle(tester);
    }

    for (final screen in screens) {
      if (only.isNotEmpty && !only.contains(screen.id)) continue;
      // Every screen starts from a cold app, so nothing one screen leaves
      // behind (an open dialog, a broken widget tree) reaches the next.
      server.reset();
      mapTechAtPin = screen.id == 'job-arrived';
      await mountApp();
      problems.clear();
      final shot = Shot(tester, server, geo, settle);
      try {
        await screen.run(shot);
        await settle(tester, rounds: 4);
        await shoot(tester, outDir, screen.id);
        if (arabic) {
          final latin = latinOnScreen(tester);
          if (latin.isNotEmpty) {
            // ignore: avoid_print
            print('LATIN ${screen.id}: ${latin.map((t) => '"$t"').join(' | ')}');
          }
        }
      } catch (e) {
        problems.add('HARNESS: ${e.toString().split('\n').first}');
        // Where it stopped is worth seeing too.
        await shoot(tester, outDir, screen.id);
      }
      report[screen.id] = List.of(problems);
      // ignore: avoid_print
      print('SHOT ${screen.id}: '
          '${problems.isEmpty ? 'clean' : problems.join(' | ')}');

      // Close the app. Errors while it closes belong to this screen too.
      problems.clear();
      TechnicianPermissions.debugMissingSteps = null;
      AppSnackBars.clear();
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 4));
      await shot.cubit?.close();
      await tester.pump();
      if (problems.isNotEmpty) {
        report[screen.id]!.addAll(problems.map((p) => 'on close: $p'));
        // ignore: avoid_print
        print('SHOT ${screen.id} (closing): ${problems.join(' | ')}');
      }
    }

    if (arabic && missingArabic.isNotEmpty) {
      // ignore: avoid_print
      print('\n==== Asked for in Arabic, with none yet (${missingArabic.length}) ====');
      for (final sentence in missingArabic.toList()..sort()) {
        // ignore: avoid_print
        print('MISSING: $sentence');
      }
    }
    // ignore: avoid_print
    print('\n==== Layout and other errors per screen ====');
    report.forEach((id, list) {
      if (list.isEmpty) return;
      // ignore: avoid_print
      print('$id:\n  - ${list.join('\n  - ')}');
    });
    if (server.unknown.isNotEmpty) {
      // ignore: avoid_print
      print('\nPaths with no sample answer: ${server.unknown.join(', ')}');
    }
    // ignore: avoid_print
    print('\nPNGs in ${outDir.absolute.path}');

    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 5));
    FlutterError.onError = previous;
  });
}

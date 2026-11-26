// The owner's rule of 26 November 2026: the customer never chooses which
// country the app changes to. The app works out where the phone is and asks
// them to accept the change; they answer yes or "not now". No list of
// countries is offered anywhere, not at first launch and not in Settings.
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_context.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/features/market/market_switch.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _qatar = {
  'code': 'QA',
  'brand_name': 'Sanad RSA',
  'name': {'en': 'Qatar', 'ar': 'قطر'},
  'currency': 'QAR',
  'calling_code': '+974',
  'national_length': {'min': 8, 'max': 8},
  'map_center': {'lat': 25.2854, 'lng': 51.531},
  'payment_adapter': 'skipcash',
};

const _egypt = {
  'code': 'EG',
  'brand_name': 'Sanad RSA',
  'name': {'en': 'Egypt', 'ar': 'مصر'},
  'currency': 'EGP',
  'calling_code': '+20',
  'national_length': {'min': 10, 'max': 10},
  'map_center': {'lat': 30.03, 'lng': 31.47},
  'payment_adapter': 'cash_only',
};

const _areas = {
  'QA': {'minLat': 24.4, 'maxLat': 26.3, 'minLng': 50.7, 'maxLng': 51.8},
  'EG': {'minLat': 29.7, 'maxLat': 30.4, 'minLng': 30.8, 'maxLng': 31.9},
};

/// The public settings as the server answers them: for the country a pin
/// is in, else for the country asked for, else for Qatar.
class _Server implements HttpClientAdapter {
  _Server({this.open = const ['QA', 'EG']});

  final List<String> open;
  final List<Map<String, dynamic>> asked = [];

  String? _countryAt(double lat, double lng) {
    for (final code in open) {
      final b = _areas[code]!;
      if (lat >= b['minLat']! &&
          lat <= b['maxLat']! &&
          lng >= b['minLng']! &&
          lng <= b['maxLng']!) {
        return code;
      }
    }
    return null;
  }

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final q = options.queryParameters;
    asked.add(Map<String, dynamic>.from(q));
    String code = 'QA';
    final lat = q['lat'], lng = q['lng'];
    if (lat is num && lng is num) {
      code = _countryAt(lat.toDouble(), lng.toDouble()) ?? 'QA';
    } else if (q['country'] is String && open.contains(q['country'])) {
      code = q['country'] as String;
    }
    final body = {
      'market': code == 'EG' ? _egypt : _qatar,
      'markets': [
        if (open.contains('QA')) _qatar,
        if (open.contains('EG')) _egypt,
      ],
      'service_areas': [
        {'id': 'a', 'country': code, 'bounds': _areas[code]},
      ],
      'flags': const <String, dynamic>{},
    };
    return ResponseBody.fromString(jsonEncode(body), 200, headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    });
  }

  @override
  void close({bool force = false}) {}
}

_Server _serve({List<String> open = const ['QA', 'EG']}) {
  final server = _Server(open: open);
  DioHelper.dio = Dio(
    BaseOptions(
      baseUrl: 'https://example.invalid',
      validateStatus: (s) => s != null && s < 600,
    ),
  )..httpClientAdapter = server;
  return server;
}

Position _at(double lat, double lng) => Position(
      latitude: lat,
      longitude: lng,
      timestamp: DateTime(2026, 11, 26),
      accuracy: 10,
      altitude: 0,
      altitudeAccuracy: 0,
      heading: 0,
      headingAccuracy: 0,
      speed: 0,
      speedAccuracy: 0,
    );

final _cairo = _at(30.05, 31.25);
final _doha = _at(25.29, 51.53);
// Riyadh: in no country that is open.
final _elsewhere = _at(24.71, 46.67);

late BuildContext _context;

Future<void> _pumpApp(WidgetTester tester) async {
  await tester.pumpWidget(
    MaterialApp(
      navigatorKey: AppContext.navigatorKey,
      home: Builder(
        builder: (context) {
          _context = context;
          return const Scaffold(body: SizedBox());
        },
      ),
    ),
  );
}

/// Runs [act] (which talks to the scripted server) and lets the screen
/// catch up, without waiting for it to finish: it may be waiting on a
/// question the test still has to answer.
Future<Future<T>> _start<T>(
  WidgetTester tester,
  Future<T> Function() act,
) async {
  late Future<T> running;
  await tester.runAsync(() async {
    running = act();
    await Future<void>.delayed(const Duration(milliseconds: 50));
  });
  await tester.pumpAndSettle();
  return running;
}

Future<void> _finish(WidgetTester tester, Future<void> running) async {
  await tester.runAsync(() async {
    await Future<void>.delayed(const Duration(milliseconds: 50));
    await running;
  });
  await tester.pumpAndSettle();
}

Future<void> _answer(WidgetTester tester, String button) async {
  await tester.tap(find.text(button));
  await tester.pumpAndSettle();
}

final _question = find.text('market.switch_title');

void main() {
  setUp(() async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await CacheHelper.init();
    PublicConfig.resetMarketsForTests();
    resetMarketPromptsForTests();
  });

  tearDown(() {
    AppSnackBars.clear();
    PublicConfig.resetMarketsForTests();
    resetMarketPromptsForTests();
  });

  group('the customer is never given countries to choose from', () {
    testWidgets('one country open: nothing is looked up or asked',
        (tester) async {
      _serve(open: const ['QA']);
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);
      var looked = false;

      final running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async {
          looked = true;
          return _cairo;
        }),
      );
      await _finish(tester, running);

      expect(looked, isFalse);
      expect(_question, findsNothing);
      expect(PublicConfig.market.code, 'QA');
    });

    testWidgets(
        'first launch, the phone does not know where it is: no question and '
        'no list, the app stays as it is', (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      final running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async => null),
      );
      await _finish(tester, running);

      expect(find.byType(AlertDialog), findsNothing);
      expect(find.byType(BottomSheet), findsNothing);
      expect(find.text('Egypt'), findsNothing);
      expect(PublicConfig.market.code, 'QA');
      expect(PublicConfig.rememberedMarketCode, isNull);
    });

    testWidgets('the phone is in a country that is not open: no question',
        (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      final running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async => _elsewhere),
      );
      await _finish(tester, running);

      expect(_question, findsNothing);
      expect(PublicConfig.market.code, 'QA');
    });

    testWidgets(
        'the phone is in Egypt: the app asks to switch to Egypt, with yes '
        'and "not now" and nothing else to pick', (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      final running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async => _cairo),
      );

      expect(_question, findsOneWidget);
      expect(find.text('market.switch_body'), findsOneWidget);
      expect(find.text('market.switch'), findsOneWidget);
      expect(find.text('market.not_now'), findsOneWidget);
      // Two answers, and no row per country.
      expect(find.byType(TextButton), findsOneWidget);
      expect(find.byType(FilledButton), findsOneWidget);
      expect(find.byType(ListTile), findsNothing);
      // Nothing has moved before the customer answers.
      expect(PublicConfig.market.code, 'QA');

      await _answer(tester, 'market.switch');
      await _finish(tester, running);

      expect(PublicConfig.market.code, 'EG');
      expect(PublicConfig.rememberedMarketCode, 'EG');
    });

    testWidgets('"not now" keeps the country and is not asked again this run',
        (tester) async {
      final server = _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      var running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async => _cairo),
      );
      await _answer(tester, 'market.not_now');
      await _finish(tester, running);

      expect(PublicConfig.market.code, 'QA');
      expect(server.asked.where((q) => q['country'] == 'EG'), isEmpty);

      // Home looks again straight after the start screen.
      running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async => _cairo),
      );
      await _finish(tester, running);
      expect(_question, findsNothing);
      expect(PublicConfig.market.code, 'QA');
    });

    testWidgets('a screen that has taken over is not interrupted',
        (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      final running = await _start(
        tester,
        () => checkMarketAtStart(
          _context,
          knownPlace: () async => _cairo,
          canAsk: () => false,
        ),
      );
      await _finish(tester, running);

      expect(_question, findsNothing);
      expect(PublicConfig.market.code, 'QA');
    });
  });

  group('Country in Settings looks at where the phone is', () {
    testWidgets('in the same country: says the country follows the location',
        (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      final running = await _start(
        tester,
        () => checkMarketFromSettings(_context, findPlace: () async => _doha),
      );
      await _finish(tester, running);

      expect(_question, findsNothing);
      expect(find.byType(ListTile), findsNothing);
      expect(AppSnackBars.showing?.message, 'market.follows_location');
      expect(AppSnackBars.showing?.type, SnackBarType.success);
      expect(PublicConfig.market.code, 'QA');
    });

    testWidgets('in Egypt after a "not now": asks again, and yes switches',
        (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      var running = await _start(
        tester,
        () => checkMarketAtStart(_context, knownPlace: () async => _cairo),
      );
      await _answer(tester, 'market.not_now');
      await _finish(tester, running);

      running = await _start(
        tester,
        () => checkMarketFromSettings(_context, findPlace: () async => _cairo),
      );
      expect(_question, findsOneWidget);
      await _answer(tester, 'market.switch');
      await _finish(tester, running);

      expect(PublicConfig.market.code, 'EG');
      expect(AppSnackBars.showing?.message, 'market.switched');
    });

    testWidgets('the phone cannot be found: says so and changes nothing',
        (tester) async {
      _serve();
      await tester.runAsync(PublicConfig.load);
      await _pumpApp(tester);

      final running = await _start(
        tester,
        () => checkMarketFromSettings(_context, findPlace: () async => null),
      );
      await _finish(tester, running);

      expect(_question, findsNothing);
      expect(AppSnackBars.showing?.message, 'market.location_unknown');
      expect(AppSnackBars.showing?.type, SnackBarType.error);
      expect(PublicConfig.market.code, 'QA');
    });
  });

  test('the wording offers no choice of country, in either language', () {
    for (final language in ['en', 'ar']) {
      final all = jsonDecode(
        File('assets/translations/$language.json').readAsStringSync(),
      ) as Map<String, dynamic>;
      final market = (all['market'] as Map).keys.toSet();
      expect(
        market.where((k) => k.startsWith('choose') || k.startsWith('suggest')),
        isEmpty,
        reason: '$language still has wording for a country list',
      );
      expect(market, containsAll(['switch_title', 'switch_body', 'not_now']));
    }
  });
}

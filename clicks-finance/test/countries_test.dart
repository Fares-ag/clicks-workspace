// ignore_for_file: invalid_use_of_visible_for_testing_member

// A finance login that keeps the books of several countries (16 Dec 2026):
// which country after sign-in, X-Country on every request, a country taken
// off the login, and switching under More.

import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:sanad_finance/app.dart';
import 'package:sanad_finance/core/api.dart';
import 'package:sanad_finance/core/session.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fixtures.dart';
import 'support.dart';

/// A server on the phone; [seen] keeps "METHOD path country" for each
/// request (the X-Country sent, or "-").
class _Server implements HttpClientAdapter {
  _Server(this.route);
  final ResponseBody Function(RequestOptions o) route;
  final seen = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    seen.add('${options.method} ${options.path} ${options.headers['X-Country'] ?? '-'}');
    await Future<void>.delayed(Duration.zero);
    return route(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _reply(int status, Object body) => ResponseBody.fromString(
  jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: [Headers.jsonContentType],
  },
);

Api _apiOn(_Server server) => Api(dio: Dio(BaseOptions(baseUrl: 'https://finance.example/api'))..httpClientAdapter = server);

const Map<String, Object?> qatar = {
  'code': 'QA',
  'name': {'en': 'Qatar', 'ar': 'قطر'},
  'currency': 'QAR',
  'active': true,
  'role': 'admin',
  'home': true,
};

const Map<String, Object?> egypt = {
  'code': 'EG',
  'name': {'en': 'Egypt', 'ar': 'مصر'},
  'currency': 'EGP',
  'active': true,
  'role': 'operator',
  'home': false,
};

final login = {
  'accessToken': 'a1',
  'refreshToken': 'r1',
  'user': admin.toJson(),
  'market': qatar,
  'markets': [qatar, egypt],
};

void main() {
  setUpAll(() => initializeDateFormatting());

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
  });

  group('Session', () {
    test('two countries: asks which, then sends it with every request and keeps it', () async {
      final server = _Server((o) {
        switch (o.path) {
          case '/finance/auth/login':
            return _reply(200, login);
          case '/finance/me':
            final eg = o.headers['X-Country'] == 'EG';
            return _reply(200, {
              'user': {...admin.toJson(), 'role': eg ? 'operator' : 'admin'},
              'market': eg ? egypt : qatar,
              'markets': [qatar, egypt],
            });
        }
        return _reply(200, {'ok': true});
      });
      final session = Session(_apiOn(server));
      await session.signIn('tarek@example.qa', 'secret');
      expect(server.seen.last, 'POST /finance/auth/login -');
      expect(session.multiCountry, isTrue);
      expect(session.needsCountry, isTrue);

      await session.chooseCountry('EG');
      expect(session.needsCountry, isFalse);
      expect(session.market.code, 'EG');
      expect(session.market.currency, 'EGP');
      expect(session.user!.isAdmin, isFalse, reason: 'an operator in Egypt');
      expect(await const FlutterSecureStorage().read(key: 'country'), 'EG');

      await session.refreshMe();
      expect(server.seen.last, 'GET /finance/me EG');
      expect(session.market.code, 'EG');
      expect(session.user!.role, 'operator');

      await session.signOut(local: true);
      expect(session.chosen, isNull);
      expect(await const FlutterSecureStorage().read(key: 'country'), isNull);
    });

    test('one country: no question and no country sent', () async {
      final server = _Server((o) {
        if (o.path == '/finance/auth/login') {
          return _reply(200, {
            ...login,
            'markets': [qatar],
          });
        }
        return _reply(200, {
          'user': admin.toJson(),
          'market': qatar,
          'markets': [qatar],
        });
      });
      final session = Session(_apiOn(server));
      await session.signIn('tarek@example.qa', 'secret');
      expect(session.needsCountry, isFalse);
      await session.refreshMe();
      expect(server.seen.last, 'GET /finance/me -');
      expect(session.market.code, 'QA');
    });

    test('a country taken off the login is forgotten and the list read again', () async {
      var egyptOn = true;
      final server = _Server((o) {
        if (o.path == '/finance/auth/login') return _reply(200, login);
        final sent = o.headers['X-Country'];
        if (!egyptOn && sent == 'EG') {
          return _reply(403, {'code': 'COUNTRY_NOT_ALLOWED', 'message': 'You do not work in that country'});
        }
        if (o.path == '/finance/me') {
          return _reply(200, {
            'user': admin.toJson(),
            'market': qatar,
            'markets': egyptOn ? [qatar, egypt] : [qatar],
          });
        }
        return _reply(200, {'ok': true});
      });
      final session = Session(_apiOn(server));
      await session.signIn('tarek@example.qa', 'secret');
      await session.chooseCountry('EG');
      egyptOn = false;

      await expectLater(
        session.api.get('/finance/money-requests/journey'),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', 'COUNTRY_NOT_ALLOWED')),
      );
      expect(session.chosen, isNull);
      expect(session.refused?.code, 'EG');

      // The list is read again for the home country: Qatar alone is left.
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(server.seen, contains('GET /finance/me -'));
      expect(session.multiCountry, isFalse);
      expect(session.needsCountry, isFalse);
      expect(session.market.code, 'QA');
      expect(session.user!.isAdmin, isTrue);
      expect(session.signedIn, isTrue, reason: 'a refused country is not a sign-out');
    });
  });

  group('the app', () {
    testWidgets('asks which country between sign-in and the PIN', (tester) async {
      final rig = Rig(user: null);
      rig.session.signedInForTest(admin, at: Market.qatar, pin: false, countries: [Market.fromJson(qatar), Market.fromJson(egypt)]);
      phone(tester);
      await tester.pumpWidget(SanadFinanceApp(session: rig.session, push: rig.push, desk: rig.desk));
      await settle(tester);
      expect(find.text('Which country?'), findsOneWidget);
      expect(find.text('Finance admin · QAR'), findsOneWidget);
      expect(find.text('Finance staff · EGP'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('country-EG')));
      await settle(tester);
      expect(rig.session.chosen, 'EG');
      expect(rig.session.market.code, 'EG');
      expect(find.text('Choose a 4-digit PIN'), findsOneWidget);
      await close(tester);
    });

    testWidgets('More switches the country: the figures are read again for it', (tester) async {
      final rig = Rig(user: null);
      rig.session.signedInForTest(admin, at: Market.fromJson(qatar), countries: [Market.fromJson(qatar), Market.fromJson(egypt)], choice: 'QA');
      phone(tester);
      await tester.pumpWidget(SanadFinanceApp(session: rig.session, push: rig.push, desk: rig.desk));
      await settle(tester);
      expect(find.textContaining('· Qatar'), findsOneWidget);
      int journeyReads() => rig.api.reads.where((r) => r == '/finance/money-requests/journey').length;
      final before = journeyReads();

      await tester.tap(find.text('More'));
      await settle(tester);
      await tester.tap(find.text('Switch country'));
      await settle(tester);
      await tester.tap(find.byKey(const ValueKey('switch-EG')));
      await settle(tester);

      expect(rig.session.chosen, 'EG');
      expect(rig.session.market.code, 'EG');
      expect(rig.session.user!.isAdmin, isFalse, reason: 'an operator in Egypt');
      expect(journeyReads(), greaterThan(before));
      expect(find.textContaining('· Egypt'), findsOneWidget);
      await close(tester);
    });
  });
}

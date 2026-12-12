// ignore_for_file: invalid_use_of_visible_for_testing_member

import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:sanad_finance/core/api.dart';
import 'package:sanad_finance/core/desk.dart';
import 'package:sanad_finance/core/models.dart';
import 'package:sanad_finance/core/session.dart';
import 'package:sanad_finance/core/words.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fixtures.dart';
import 'support.dart';

/// A server on the phone: [route] answers each request; [seen] keeps
/// "METHOD path token" for each.
class FakeServer implements HttpClientAdapter {
  FakeServer(this.route);
  final ResponseBody Function(RequestOptions o) route;
  final seen = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    seen.add('${options.method} ${options.path} ${options.headers['Authorization'] ?? '-'}');
    await Future<void>.delayed(Duration.zero);
    return route(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody reply(int status, Object body) => ResponseBody.fromString(
  jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: [Headers.jsonContentType],
  },
);

Api apiOn(FakeServer server) => Api(dio: Dio(BaseOptions(baseUrl: 'https://finance.example/api'))..httpClientAdapter = server);

void main() {
  setUpAll(() => initializeDateFormatting());

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
  });

  group('Words', () {
    const en = Words(false);
    const ar = Words(true);

    test('money in English and Arabic', () {
      expect(en.money(1240, 'QAR'), 'QAR 1,240');
      expect(en.money(350.5, 'QAR'), 'QAR 350.50');
      expect(ar.money(1240, 'QAR'), '١٬٢٤٠ ر.ق');
      expect(ar.money(350.5, 'QAR'), '٣٥٠٫٥٠ ر.ق');
      expect(ar.money(10, 'SAR'), '١٠ ر.س');
      expect(ar.currency('XYZ'), 'XYZ');
      expect(en.currency(null), 'QAR');
    });

    test('counts use Arabic digits; typed IDs stay as typed', () {
      expect(ar.n(12), '١٢');
      expect(en.n(1240), '1,240');
      expect(ar.id('MR-1042'), '\u2068MR-1042\u2069');
      expect(en.id('MR-1042'), 'MR-1042');
      expect(ar.batch('B-1210'), 'الدفعة \u2068B-1210\u2069');
    });

    test('how long ago and how long it waited', () {
      final now = DateTime(2026, 12, 10, 14, 0);
      expect(en.ago(now.subtract(const Duration(seconds: 20)), now: now), 'just now');
      expect(en.ago(now.subtract(const Duration(minutes: 12)), now: now), '12\u00A0min ago');
      expect(ar.ago(now.subtract(const Duration(minutes: 12)), now: now), 'منذ ١٢\u00A0د');
      expect(en.ago(now.subtract(const Duration(hours: 3)), now: now), '3\u00A0h ago');
      expect(en.ago(DateTime(2026, 12, 9, 18, 0), now: now), 'yesterday');
      expect(en.ago(DateTime(2026, 12, 7, 9, 0), now: now), '7 Dec');
      expect(en.waited(now.subtract(const Duration(minutes: 42)), now: now), '42\u00A0min');
      expect(en.waited(now.subtract(const Duration(hours: 3)), now: now), '3\u00A0h');
      expect(en.waited(now.subtract(const Duration(days: 2, hours: 1)), now: now), '2\u00A0days');
      expect(ar.waited(now.subtract(const Duration(hours: 1)), now: now), 'ساعة');
      expect(ar.waited(now.subtract(const Duration(hours: 2)), now: now), 'ساعتين');
      expect(ar.waited(now.subtract(const Duration(hours: 3)), now: now), '٣\u00A0ساعات');
      expect(ar.waited(now.subtract(const Duration(hours: 11)), now: now), '١١\u00A0ساعة');
      expect(ar.waited(now.subtract(const Duration(days: 12)), now: now), '١٢\u00A0يومًا');
    });

    test('days and months', () {
      expect(en.isoDay('2026-12-07'), '7 Dec');
      expect(ar.isoDay('2026-12-07'), '٧ ديسمبر');
      expect(en.month('2026-12'), 'December');
      expect(ar.month('2026-12'), 'ديسمبر');
      expect(en.dayLong(DateTime(2026, 12, 10)), 'Thursday 10 December');
    });

    test('the server refusals people see', () {
      expect(en.error(ApiError('batch_number is required', status: 400, code: 'BATCH_REQUIRED')), 'Type the batch number.');
      expect(ar.error(ApiError('x', status: 409, code: 'NOT_WAITING')), 'تم الرد على هذا الطلب من قبل.');
      expect(en.error(ApiError('No connection. Check the phone is online.')), 'No connection. Check the phone is online.');
      expect(en.error(ApiError('slow', timedOut: true)), 'The server took too long to answer. Try again.');
      expect(en.error(ApiError('Too many', status: 429)), 'Too many tries. Wait a minute and try again.');
      expect(en.error(ApiError('Vendor is archived', status: 400)), 'Vendor is archived');
      expect(ar.error(ApiError('Vendor is archived', status: 400)), 'تعذر ذلك: Vendor is archived');
      expect(en.error(StateError('x')), 'Something went wrong. Try again.');
    });

    test('a name in the reader\'s language when the server has one', () {
      expect(nameIn(ar, vendor), 'المفتاح لقطع الغيار');
      expect(nameIn(en, vendor), 'Al Muftah Auto Parts');
      expect(nameIn(ar, {'name': 'Battery House'}), 'Battery House');
    });
  });

  group('typed amounts', () {
    test('Arabic digits and separators', () {
      expect(latinDigits('١٢٣٫٥'), '123.5');
      expect(latinDigits('۱۲۳'), '123');
      expect(latinDigits('1,240'), '1240');
      expect(latinDigits('TR-٥٥٢١'), 'TR-5521');
    });

    test('only an amount above 0', () {
      expect(typedAmount('٣٥٠'), 350);
      expect(typedAmount(' 1,240.5 '), 1240.5);
      expect(typedAmount('0'), isNull);
      expect(typedAmount('-5'), isNull);
      expect(typedAmount('abc'), isNull);
      expect(typedAmount(''), isNull);
    });
  });

  group('MoneyRequest', () {
    test('steps and the amount each step shows', () {
      expect(MoneyRequest(waiting1042).step, 1);
      expect(MoneyRequest(waiting1042).amount, 350);
      expect(MoneyRequest(approved1039).step, 2);
      expect(MoneyRequest(approved1039).amount, 480);
      expect(MoneyRequest(sent1030).step, 3);
      expect(MoneyRequest({...sent1030, 'settlement': {'number': 57, 'status': 'closed'}}).step, 4);
      expect(MoneyRequest(refused1020).step, 0);
      expect(MoneyRequest(refused1020).closed, isTrue);
    });

    test('vendor or shop', () {
      expect(MoneyRequest(waiting1042).vendorName(const Words(false)), 'Al Muftah Auto Parts');
      expect(MoneyRequest(waiting1041).vendorName(const Words(false)), 'Battery House');
      expect(MoneyRequest(waiting1042).transferDetails, 'QNB 0123-456789-001');
      expect(MoneyRequest(waiting1041).jobRef, '');
    });
  });

  group('signing in stays on', () {
    test('only an ended sign-in is renewed', () {
      expect(signInIsOver(401, null), isTrue);
      expect(signInIsOver(403, {'message': 'Invalid token'}), isTrue);
      expect(signInIsOver(403, {'message': 'Finance user inactive or not found'}), isTrue);
      expect(signInIsOver(403, {'message': 'Only a finance admin can approve refunds', 'code': 'REFUND_APPROVER_ROLE'}), isFalse);
      expect(signInIsOver(500, {'message': 'Invalid token'}), isFalse);
      expect(signInIsOver(null, null), isFalse);
    });

    test('an expired token is renewed once and the request sent again', () async {
      var token = 'old';
      var renewals = 0;
      final server = FakeServer(
        (o) => o.headers['Authorization'] == 'Bearer new' ? reply(200, {'ok': 1}) : reply(403, {'message': 'Invalid token'}),
      );
      final api = apiOn(server)
        ..token = (() => token)
        ..refresh = () async {
          renewals++;
          token = 'new';
          return true;
        };
      expect(await api.get('/finance/me'), {'ok': 1});
      expect(renewals, 1);
      expect(server.seen, ['GET /finance/me Bearer old', 'GET /finance/me Bearer new']);
    });

    test('five reads that fail together renew once', () async {
      var token = 'old';
      var renewals = 0;
      final server = FakeServer((o) => o.headers['Authorization'] == 'Bearer new' ? reply(200, {'ok': 1}) : reply(401, {'message': 'expired'}));
      final api = apiOn(server)
        ..token = (() => token)
        ..refresh = () async {
          renewals++;
          await Future<void>.delayed(const Duration(milliseconds: 5));
          token = 'new';
          return true;
        };
      final results = await Future.wait([for (var i = 0; i < 5; i++) api.get('/finance/x$i')]);
      expect(results, everyElement({'ok': 1}));
      expect(renewals, 1);
    });

    test('a refused renewal signs the phone out', () async {
      var out = 0;
      final api = apiOn(FakeServer((o) => reply(401, {'message': 'Session ended', 'code': 'SESSION_ENDED'})))
        ..token = (() => 'old')
        ..refresh = (() async => false)
        ..onSignedOut = () => out++;
      await expectLater(api.get('/finance/me'), throwsA(isA<ApiError>().having((e) => e.code, 'code', 'SESSION_ENDED')));
      expect(out, 1);
    });

    test('no connection for the renewal keeps the sign-in', () async {
      var out = 0;
      final api = apiOn(FakeServer((o) => reply(403, {'message': 'Invalid token'})))
        ..token = (() => 'old')
        ..refresh = (() async => null)
        ..onSignedOut = () => out++;
      await expectLater(api.get('/finance/me'), throwsA(isA<ApiError>()));
      expect(out, 0);
    });

    test('a rule refusal is not a reason to renew', () async {
      var renewals = 0;
      final api = apiOn(FakeServer((o) => reply(403, {'message': 'Only a finance admin can approve refunds', 'code': 'REFUND_APPROVER_ROLE'})))
        ..token = (() => 'old')
        ..refresh = () async {
          renewals++;
          return true;
        };
      await expectLater(api.post('/finance/refunds/rf1/approve', {}), throwsA(isA<ApiError>().having((e) => e.code, 'code', 'REFUND_APPROVER_ROLE')));
      expect(renewals, 0);
    });
  });

  group('Session', () {
    final login = {
      'accessToken': 'a1',
      'refreshToken': 'r1',
      'user': admin.toJson(),
      'market': {
        'code': 'QA',
        'name': {'en': 'Qatar', 'ar': 'قطر'},
        'currency': 'QAR',
      },
    };

    test('signs in by email or phone and asks to stay signed in', () async {
      final api = FakeApi(posts: {'/finance/auth/login': login});
      final session = Session(api);
      await session.signIn(' tarek@example.qa ', 'secret');
      expect(api.bodies['POST /finance/auth/login'], {'password': 'secret', 'keep_signed_in': true, 'email': 'tarek@example.qa'});
      expect(session.signedIn, isTrue);
      expect(session.user!.isAdmin, isTrue);
      expect(session.market.nameAr, 'قطر');
      expect(await const FlutterSecureStorage().read(key: 'refresh'), 'r1');

      await session.signIn('5512 3456', 'secret');
      expect(api.bodies['POST /finance/auth/login'], {'password': 'secret', 'keep_signed_in': true, 'phone': '5512 3456'});
    });

    test('renews with the refresh token and keeps the new one', () async {
      String? refreshSent;
      final server = FakeServer((o) {
        switch (o.path) {
          case '/finance/auth/login':
            return reply(200, login);
          case '/finance/auth/refresh':
            refreshSent = (o.data as Map)['refreshToken'] as String?;
            return reply(200, {'accessToken': 'a2', 'refreshToken': 'r2'});
          case '/finance/me':
            if (o.headers['Authorization'] != 'Bearer a2') return reply(403, {'message': 'Invalid token'});
            return reply(200, {
              'user': {...admin.toJson(), 'name': 'Tarek S. Saleh'},
              'market': login['market'],
            });
        }
        return reply(404, {'message': 'Not found'});
      });
      final session = Session(apiOn(server));
      await session.signIn('tarek@example.qa', 'secret');
      await session.refreshMe();
      expect(refreshSent, 'r1');
      expect(session.user!.name, 'Tarek S. Saleh');
      expect(await const FlutterSecureStorage().read(key: 'access'), 'a2');
      expect(await const FlutterSecureStorage().read(key: 'refresh'), 'r2');
    });

    test('a password reset on the website signs this phone out and stops its alerts', () async {
      final server = FakeServer((o) {
        if (o.path == '/finance/auth/login') return reply(200, login);
        if (o.path == '/finance/auth/refresh') return reply(401, {'message': 'Session ended', 'code': 'SESSION_ENDED'});
        return reply(401, {'message': 'Session ended', 'code': 'SESSION_ENDED'});
      });
      final session = Session(apiOn(server));
      var alertsStopped = 0;
      session.beforeForcedWipe = () async => alertsStopped++;
      await session.signIn('tarek@example.qa', 'secret');
      await session.setPin('1234');
      await session.refreshMe();
      // The sign-out runs on its own once the renewal is refused.
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(session.signedIn, isFalse);
      expect(session.hasPin, isFalse);
      expect(alertsStopped, 1);
      expect(await const FlutterSecureStorage().read(key: 'refresh'), isNull);
      expect(await const FlutterSecureStorage().read(key: 'pin'), isNull);
    });

    test('the PIN opens the lock', () async {
      final session = Session(FakeApi())..signedInForTest(admin);
      await session.setPin('2580');
      session.lockNow();
      expect(session.locked, isTrue);
      expect(await session.checkPin('1111'), isFalse);
      expect(session.locked, isTrue);
      expect(await session.checkPin('2580'), isTrue);
      expect(session.locked, isFalse);
    });

    test('initials', () {
      expect(admin.initials, 'TS');
      expect(const FinanceUser(id: '', name: 'منى', email: '', phone: '', role: 'operator').initials, 'م');
    });
  });

  group('Desk', () {
    test('reads the figures together', () async {
      final api = FakeApi();
      final desk = Desk(api);
      await desk.refresh();
      expect(desk.asked, 2);
      expect(desk.approved, 1);
      expect(desk.salesWaiting, 1);
      expect(desk.refundsWaiting, 3);
      expect(desk.firstRefund!['_id'], 'rf1');
      expect(desk.jobsToday['audited'], 11);
      expect(desk.at, isNotNull);
      expect(desk.error, isNull);
      final day = Desk.isoDay(DateTime.now());
      expect(api.reads, contains('/finance/jobs/summary'));
      expect(day, today());
    });

    test('one read failing leaves the others', () async {
      final desk = Desk(FakeApi(fail: {'/finance/package-sales/counts'}));
      await desk.refresh();
      expect(desk.asked, 2);
      expect(desk.salesWaiting, 0);
      expect(desk.isOffline, isTrue);
      expect(desk.at, isNotNull);
    });

    test('two refreshes at once read once', () async {
      final api = FakeApi();
      final desk = Desk(api);
      await Future.wait([desk.refresh(), desk.refresh()]);
      expect(api.reads.where((r) => r == '/finance/money-requests/journey').length, 1);
    });
  });
}

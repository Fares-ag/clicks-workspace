import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qtree_hq/core/api.dart';
import 'package:qtree_hq/core/format.dart';

/// Answers each request with the next scripted reply.
class Script implements HttpClientAdapter {
  Script(this.replies);
  final List<Object Function(RequestOptions)> replies;
  final seen = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    seen.add('${o.method} ${o.path} ${o.headers['Authorization'] ?? '-'}');
    final r = replies[seen.length - 1](o);
    if (r is Exception) throw r;
    return r as ResponseBody;
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody reply(int status, Object body) => ResponseBody.fromString(
  jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: ['application/json'],
  },
);

Api apiWith(Script s) => Api(dio: Dio(BaseOptions(baseUrl: 'http://hq.test/api'))..httpClientAdapter = s);

void main() {
  group('numbers', () {
    test('rates and changes arrive as percents', () {
      expect(F.percent(5.25), '5.3%');
      expect(F.percent(12.5), '13%'); // whole numbers from 10 up
      expect(F.percent(0.5), '0.5%');
      expect(F.percent(55.04), '55%');
      expect(F.percent(null), '–');
      expect(F.change(4.7), '+5%');
      expect(F.change(-2.1), '-2%');
      expect(F.change(0.2), 'same as before');
      expect(F.change(null), '');
    });

    test('money in its own currency, dollars beside it', () {
      final m = {'amount': 221000, 'currency': 'QAR', 'usd': 60714.29};
      expect(F.amt(m), 'QAR 221,000');
      expect(F.amtUsd(m), r'$60,714');
      expect(F.amtUsd({'amount': 5, 'currency': 'EGP', 'usd': null}), 'no dollar rate');
      expect(F.amt(null), '–');
      expect(F.usd(1234.4), r'$1,234');
      expect(F.compact(41900, prefix: r'$'), r'$42k');
      expect(F.minutes(23.8), '24 min');
      expect(F.minutes(150), '2.5 h');
    });

    test('numbers from JSON, whole or not', () {
      expect(F.d(3), 3.0);
      expect(F.d(2.5), 2.5);
      expect(F.d('7'), 7.0);
      expect(F.d(null), null);
      expect(asInt(4.6), 5);
      expect(asInt(null), 0);
    });

    test('the JSON helpers apply at every step of a chain', () {
      final Object? data = jsonDecode('{"total":{"daily":[{"jobs":3}]},"name":null}');
      expect(data.map['total'].map['daily'].list.first.map['jobs'], 3);
      expect(data.map['missing'].map, isEmpty);
      expect(data.map['missing'].list, isEmpty);
      expect(data.map['name'].str('none'), 'none');
    });

    test('periods are UTC days, as the website sends them', () {
      final now = DateTime.now().toUtc();
      final today = now.toIso8601String().substring(0, 10);
      expect(periodQuery('today'), {'from': today, 'to': today});
      final thirty = periodQuery('30');
      expect(thirty['to'], today);
      expect(DateTime.parse(thirty['to']!).difference(DateTime.parse(thirty['from']!)).inDays, 29);
      expect(DateTime.parse(periodQuery('7')['to']!).difference(DateTime.parse(periodQuery('7')['from']!)).inDays, 6);
    });
  });

  group('sign-in renewal', () {
    test('a 403 without a code renews once and tries again', () async {
      final s = Script([
        (_) => reply(403, {'message': 'Invalid token'}),
        (_) => reply(200, {'ok': true}),
      ]);
      final api = apiWith(s);
      var token = 'old';
      var renewals = 0;
      api.token = () => token;
      api.refresh = () async {
        renewals++;
        token = 'new';
        return true;
      };
      final res = await api.get('/super/insights/alerts');
      expect(res.map['ok'], true);
      expect(renewals, 1);
      expect(s.seen, ['GET /super/insights/alerts Bearer old', 'GET /super/insights/alerts Bearer new']);
    });

    test('a 403 with a code is a real refusal: no renewal', () async {
      final s = Script([
        (_) => reply(403, {'message': 'Only Super Admins', 'code': 'FORBIDDEN'}),
      ]);
      final api = apiWith(s);
      var renewals = 0;
      api.token = () => 't';
      api.refresh = () async {
        renewals++;
        return true;
      };
      await expectLater(api.get('/super/access'), throwsA(isA<ApiError>().having((e) => e.status, 'status', 403)));
      expect(renewals, 0);
    });

    test('a refused renewal signs the phone out', () async {
      final api = apiWith(
        Script([
          (_) => reply(401, {'message': 'Expired'}),
        ]),
      );
      var out = false;
      api.token = () => 't';
      api.refresh = () async => false;
      api.onSignedOut = () => out = true;
      await expectLater(api.get('/super/tasks'), throwsA(isA<ApiError>()));
      expect(out, true);
    });

    test('a renewal that could not reach the server keeps the sign-in', () async {
      final api = apiWith(
        Script([
          (_) => reply(401, {'message': 'Expired'}),
        ]),
      );
      var out = false;
      api.token = () => 't';
      api.refresh = () async => null;
      api.onSignedOut = () => out = true;
      await expectLater(api.get('/super/tasks'), throwsA(isA<ApiError>()));
      expect(out, false);
    });

    test('no connection reads as offline, in words', () async {
      final api = apiWith(Script([(_) => const SocketException('down')]));
      api.token = () => 't';
      try {
        await api.get('/super/tasks');
        fail('should throw');
      } on ApiError catch (e) {
        expect(e.offline, true);
        expect(e.message, contains('No connection'));
      }
    });

    test('server words are passed through; missing ones are filled in', () async {
      final api = apiWith(
        Script([
          (_) => reply(409, {'message': 'The list has changed: 12 jobs would be closed now.'}),
          (_) => reply(429, 'busy'),
        ]),
      );
      api.token = () => 't';
      await expectLater(api.post('/x'), throwsA(isA<ApiError>().having((e) => e.message, 'message', startsWith('The list has changed'))));
      await expectLater(api.post('/x'), throwsA(isA<ApiError>().having((e) => e.message, 'message', startsWith('Too many tries'))));
    });

    test('query values that are null are left out', () async {
      final s = Script([
        (o) => reply(200, {'q': o.queryParameters}),
      ]);
      final api = apiWith(s);
      api.token = () => 't';
      const q = {'from': '2026-12-01', 'countries': null};
      final res = await api.get('/super/insights/overview', query: q);
      expect(res.map['q'], {'from': '2026-12-01'});
    });
  });
}

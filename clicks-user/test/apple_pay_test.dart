import 'dart:convert';

import 'package:clicks_user/features/home/apple_pay.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('ApplePaySetup (from /api/config/public)', () {
    test('parses the server payload and builds the pay plugin configuration', () {
      final setup = ApplePaySetup.fromJson({
        'merchant_id': 'merchant.com.roya.clicksUser',
        'merchant_name': 'Clicks',
        'country_code': 'QA',
        'currency_code': 'QAR',
        'supported_networks': ['visa', 'masterCard', 'amex'],
      })!;
      final config = jsonDecode(setup.toPayConfigJson()) as Map<String, dynamic>;
      expect(config['provider'], 'apple_pay');
      expect(config['data'], {
        'merchantIdentifier': 'merchant.com.roya.clicksUser',
        'displayName': 'Clicks',
        'merchantCapabilities': ['3DS'],
        'supportedNetworks': ['visa', 'masterCard', 'amex'],
        'countryCode': 'QA',
        'currencyCode': 'QAR',
      });
    });

    test('no Merchant ID means Apple Pay is not offered', () {
      expect(ApplePaySetup.fromJson(null), isNull);
      expect(ApplePaySetup.fromJson({'merchant_name': 'Clicks'}), isNull);
      expect(ApplePaySetup.fromJson({'merchant_id': '  '}), isNull);
    });

    test('defaults: Qatar, QAR, the three networks, name "Clicks"', () {
      final setup = ApplePaySetup.fromJson({'merchant_id': 'merchant.x'})!;
      expect(setup.countryCode, 'QA');
      expect(setup.currencyCode, 'QAR');
      expect(setup.supportedNetworks, ['visa', 'masterCard', 'amex']);
      expect(setup.merchantName, 'Clicks');
    });
  });

  group('interpretApplePayResponse (server answer)', () {
    test('200 paid', () {
      final o = interpretApplePayResponse(200, {'paid': true, 'payment_status': 'paid'});
      expect(o.result, ApplePayResult.paid);
    });

    test('202 processing: sent, not confirmed yet', () {
      final o = interpretApplePayResponse(202, {'paid': false, 'processing': true});
      expect(o.result, ApplePayResult.processing);
    });

    test('402 declined carries the server message', () {
      final o = interpretApplePayResponse(402, {
        'paid': false,
        'code': 'APPLE_PAY_DECLINED',
        'error': 'Card declined',
      });
      expect(o.result, ApplePayResult.declined);
      expect(o.message, 'Card declined');
    });

    test('503 switched off on the server', () {
      expect(
        interpretApplePayResponse(503, {'code': 'APPLE_PAY_DISABLED'}).result,
        ApplePayResult.unavailable,
      );
      expect(
        interpretApplePayResponse(503, {'code': 'SKIPCASH_DISABLED'}).result,
        ApplePayResult.unavailable,
      );
    });

    test('anything else is a failure, never "paid"', () {
      expect(interpretApplePayResponse(500, {'error': 'boom'}).result, ApplePayResult.failed);
      expect(interpretApplePayResponse(400, {'code': 'APPLE_PAY_INVALID_TOKEN'}).result,
          ApplePayResult.failed);
      expect(interpretApplePayResponse(200, 'not a map').result, ApplePayResult.failed);
      expect(interpretApplePayResponse(null, null).result, ApplePayResult.failed);
    });
  });

  group('applePayTokenFrom (pay plugin result)', () {
    test('reads the token string', () {
      expect(applePayTokenFrom({'token': '{"data":"x"}', 'transactionIdentifier': 't'}),
          '{"data":"x"}');
    });
    test('missing or empty token is null', () {
      expect(applePayTokenFrom({}), isNull);
      expect(applePayTokenFrom({'token': '  '}), isNull);
      expect(applePayTokenFrom({'token': 42}), isNull);
    });
  });

  group('ApplePayCharger', () {
    ApplePayCharger charger({
      required ApplePayPost post,
      List<bool> paidAnswers = const [],
    }) {
      var i = 0;
      return ApplePayCharger(
        post: post,
        isPaid: (_) async => i < paidAnswers.length ? paidAnswers[i++] : false,
        pollEvery: Duration.zero,
        polls: 3,
      );
    }

    test('sends only the job and the token; paid answer returns paid at once', () async {
      String? sentJob;
      String? sentToken;
      final c = charger(post: (jobId, token) async {
        sentJob = jobId;
        sentToken = token;
        return (status: 200, body: <String, dynamic>{'paid': true});
      });
      final o = await c.chargeJob('job-1', 'tok');
      expect(o.result, ApplePayResult.paid);
      expect(sentJob, 'job-1');
      expect(sentToken, 'tok');
    });

    test('processing is polled until the server says paid', () async {
      final c = charger(
        post: (_, __) async => (status: 202, body: <String, dynamic>{'processing': true}),
        paidAnswers: [false, true],
      );
      expect((await c.chargeJob('job-1', 'tok')).result, ApplePayResult.paid);
    });

    test('still unconfirmed after the polls stays "processing", not failed', () async {
      final c = charger(
        post: (_, __) async => (status: 202, body: <String, dynamic>{'processing': true}),
      );
      expect((await c.chargeJob('job-1', 'tok')).result, ApplePayResult.processing);
    });

    test('a lost response is checked before anything is reported', () async {
      final c = charger(
        post: (_, __) async => throw Exception('connection reset'),
        paidAnswers: [true],
      );
      expect((await c.chargeJob('job-1', 'tok')).result, ApplePayResult.paid);
    });

    test('a decline is returned without polling', () async {
      var polled = 0;
      final c = ApplePayCharger(
        post: (_, __) async => (
          status: 402,
          body: <String, dynamic>{'code': 'APPLE_PAY_DECLINED', 'error': 'Card declined'},
        ),
        isPaid: (_) async {
          polled += 1;
          return false;
        },
        pollEvery: Duration.zero,
      );
      final o = await c.chargeJob('job-1', 'tok');
      expect(o.result, ApplePayResult.declined);
      expect(polled, 0);
    });
  });
}

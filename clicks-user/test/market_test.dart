import 'package:clicks_user/core/config/market.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:flutter_test/flutter_test.dart';

/// What the server sends for a market in `GET /api/config/public`.
Map<String, dynamic> marketJson({
  String code = 'EG',
  String brand = 'Sanad RSA',
  String currency = 'EGP',
  String calling = '+20',
  int length = 10,
  String adapter = 'cash_only',
}) =>
    {
      'code': code,
      'brand_name': brand,
      'name': {'en': 'Egypt', 'ar': 'مصر'},
      'currency': currency,
      'calling_code': calling,
      'national_length': {'min': length, 'max': length},
      'timezone': 'Africa/Cairo',
      'map_center': {'lat': 30.03, 'lng': 31.47},
      'payment_adapter': adapter,
    };

final qatarJson = {
  'code': 'QA',
  'brand_name': 'Sanad RSA',
  'name': {'en': 'Qatar', 'ar': 'قطر'},
  'currency': 'QAR',
  'calling_code': '+974',
  'national_length': {'min': 8, 'max': 8},
  'timezone': 'Asia/Qatar',
  'map_center': {'lat': 25.2854, 'lng': 51.531},
  'payment_adapter': 'skipcash',
};

void main() {
  setUp(PublicConfig.resetMarketsForTests);
  tearDown(PublicConfig.resetMarketsForTests);

  group('Market', () {
    test('reads what the server sends', () {
      final egypt = Market.fromJson(marketJson())!;
      expect(egypt.code, 'EG');
      expect(egypt.brandName, 'Sanad RSA');
      expect(egypt.name(arabic: false), 'Egypt');
      expect(egypt.currency, 'EGP');
      expect(egypt.callingCode, '+20');
      expect(egypt.nationalMin, 10);
      expect(egypt.nationalMax, 10);
      expect(egypt.mapLat, 30.03);
      expect(egypt.takesCards, isFalse);
      expect(egypt.name(arabic: false), 'Egypt');
      expect(egypt.name(arabic: true), 'مصر');
      expect(egypt.currencyArabic, 'ج.م');
    });

    test('a row that is not a market is refused, not guessed', () {
      expect(Market.fromJson(null), isNull);
      expect(Market.fromJson('EG'), isNull);
      expect(Market.fromJson({'code': 'EGY', 'currency': 'EGP', 'calling_code': '+20'}), isNull);
      expect(Market.fromJson({'code': 'EG', 'currency': 'pounds', 'calling_code': '+20'}), isNull);
      expect(Market.fromJson({'code': 'EG', 'currency': 'EGP', 'calling_code': '20'}), isNull);
    });

    test('Qatar is what the app assumes until the server says otherwise', () {
      expect(PublicConfig.market, Market.qatar);
      expect(PublicConfig.markets, [Market.qatar]);
      expect(PublicConfig.hasSeveralMarkets, isFalse);
      expect(PublicConfig.currency, 'QAR');
      expect(Market.qatar.takesCards, isTrue);
    });
  });

  group('the public config', () {
    test('one market: nothing to choose', () {
      PublicConfig.applyMarkets({
        'market': qatarJson,
        'markets': [qatarJson],
      });
      expect(PublicConfig.market.code, 'QA');
      expect(PublicConfig.hasSeveralMarkets, isFalse);
    });

    test('an older server that sends no market leaves the app in Qatar', () {
      PublicConfig.applyMarkets({'flags': {}, 'coverage': {'country': 'QA'}});
      expect(PublicConfig.market, Market.qatar);
      expect(PublicConfig.markets, [Market.qatar]);
    });

    test('two markets, and the app is told it is in Egypt', () {
      Market? heard;
      void listener() => heard = PublicConfig.marketListenable.value;
      PublicConfig.marketListenable.addListener(listener);
      addTearDown(() => PublicConfig.marketListenable.removeListener(listener));

      PublicConfig.applyMarkets({
        'market': marketJson(),
        'markets': [qatarJson, marketJson(), 'not a market'],
      });
      expect(PublicConfig.market.code, 'EG');
      expect(PublicConfig.markets.map((m) => m.code), ['QA', 'EG']);
      expect(PublicConfig.hasSeveralMarkets, isTrue);
      expect(PublicConfig.currency, 'EGP');
      // Whatever shows the brand or the currency is told.
      expect(heard?.code, 'EG');
    });
  });

  group('wording for the market', () {
    final egypt = Market.fromJson(marketJson())!;

    test('in Qatar every sentence is exactly as written', () {
      const sentences = [
        'Pay QAR 100',
        'ادفع 100 ر.ق',
        'Please pick a time between 06:00 and 22:00 Qatar time, within the next 60 days.',
        'يرجى اختيار وقت بين 06:00 و 22:00 بتوقيت قطر، خلال 60 يوماً.',
      ];
      for (final s in sentences) {
        expect(marketText(s, Market.qatar, arabic: false), s);
        expect(marketText(s, Market.qatar, arabic: true), s);
      }
    });

    test('in Egypt amounts are in pounds, in both languages', () {
      expect(marketText('Pay QAR 100', egypt, arabic: false), 'Pay EGP 100');
      expect(
        marketText('QAR 249 / month', egypt, arabic: false),
        'EGP 249 / month',
      );
      expect(marketText('ادفع 100 ر.ق', egypt, arabic: true), 'ادفع 100 ج.م');
      expect(marketText('ر.ق 249 / شهر', egypt, arabic: true), 'ج.م 249 / شهر');
    });

    test('and the clock is the place the customer is in', () {
      expect(
        marketText('between 06:00 and 22:00 Qatar time', egypt, arabic: false),
        'between 06:00 and 22:00 Egypt time',
      );
      expect(
        marketText('بين 06:00 و 22:00 بتوقيت قطر', egypt, arabic: true),
        'بين 06:00 و 22:00 بتوقيت مصر',
      );
    });

    test('a currency with no usual Arabic form is written as its code', () {
      final market = Market.fromJson(
        marketJson(code: 'KE', brand: 'Sanad Kenya', currency: 'KES', calling: '+254', length: 9),
      )!;
      expect(marketText('ادفع 100 ر.ق', market, arabic: true), 'ادفع 100 KES');
    });

    test('text with no currency or place in it is left alone', () {
      const plain = 'Your technician is on the way.';
      expect(marketText(plain, egypt, arabic: false), plain);
    });
  });
}

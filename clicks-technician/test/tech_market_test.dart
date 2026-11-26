import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  setUp(TechMarket.reset);
  tearDown(TechMarket.reset);

  test('Qatar until the server says otherwise, written as it always was', () {
    expect(TechMarket.code, 'QA');
    expect(TechMarket.currency, 'QAR');
    expect(TechMarket.currencyShort, 'QR');
    expect(TechMarket.brandName, 'Sanad RSA');
  });

  test('the sign-in answer sets the currency and where the map opens', () async {
    await TechMarket.apply({
      'code': 'EG',
      'brand_name': 'Sanad Egypt',
      'currency': 'EGP',
      'map_center': {'lat': 30.03, 'lng': 31.47},
    });
    expect(TechMarket.code, 'EG');
    expect(TechMarket.brandName, 'Sanad Egypt');
    expect(TechMarket.currency, 'EGP');
    // One form only outside Qatar.
    expect(TechMarket.currencyShort, 'EGP');
    expect(TechMarket.mapLat, 30.03);
    expect(TechMarket.mapLng, 31.47);
  });

  test('an older server, or a broken answer, leaves Qatar in place', () async {
    await TechMarket.apply(null);
    await TechMarket.apply('EG');
    await TechMarket.apply({'code': 'EGY', 'currency': 'EGP'});
    await TechMarket.apply({'code': 'EG', 'currency': 'pounds'});
    expect(TechMarket.code, 'QA');
    expect(TechMarket.currency, 'QAR');
  });

  test('a country that takes cash only is remembered as such', () async {
    TechMarket.reset();
    expect(TechMarket.cashOnly, isFalse);
    await TechMarket.apply({
      'code': 'EG',
      'currency': 'EGP',
      'brand_name': 'Sanad Egypt',
      'payment_adapter': 'cash_only',
    });
    expect(TechMarket.cashOnly, isTrue);
    // An older server does not say how the country is paid: Qatar's way.
    await TechMarket.apply({'code': 'QA', 'currency': 'QAR'});
    expect(TechMarket.cashOnly, isFalse);
    TechMarket.reset();
    expect(TechMarket.cashOnly, isFalse);
  });
}

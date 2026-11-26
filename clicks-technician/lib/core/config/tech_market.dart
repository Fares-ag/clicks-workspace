import '../helper/cache_helper.dart';

/// The country this technician works in.
///
/// A technician is hired into one country and stays there, so there is
/// nothing to choose: the server says which at sign-in (`market` in the
/// sign-in answer) and the app remembers it. It decides the currency written
/// beside amounts and where the map opens before the phone has a position.
///
/// Qatar until the server says otherwise, which is what every build before
/// markets assumed. A technician who signed in before this build stays on
/// Qatar's values until they sign in again, which is correct: every
/// technician from before markets is Qatar's.
class TechMarket {
  TechMarket._();

  static const String _codeKey = 'market_code';
  static const String _brandKey = 'market_brand';
  static const String _currencyKey = 'market_currency';
  static const String _latKey = 'market_lat';
  static const String _lngKey = 'market_lng';
  static const String _adapterKey = 'market_payment_adapter';

  static String code = 'QA';
  static String brandName = 'Sanad RSA';
  static String currency = 'QAR';
  static double mapLat = 25.276987;
  static double mapLng = 51.520008;

  /// "skipcash" where customers can pay by card, "cash_only" where the
  /// country takes cash and nothing else.
  static String paymentAdapter = 'skipcash';

  /// Cash is the only way to pay in this country: no card machine, no
  /// transfer, no card payment in the customer's app.
  static bool get cashOnly => paymentAdapter == 'cash_only';

  /// The short form some screens have always used for Qatar ("QR 150").
  /// Other countries have one form only: the currency code.
  static String get currencyShort => currency == 'QAR' ? 'QR' : currency;

  /// Reads the market from a sign-in answer and remembers it.
  static Future<void> apply(Object? raw) async {
    if (raw is! Map) return;
    final nextCode = raw['code']?.toString().trim().toUpperCase() ?? '';
    final nextCurrency = raw['currency']?.toString().trim().toUpperCase() ?? '';
    if (nextCode.length != 2 || nextCurrency.length != 3) return;
    code = nextCode;
    currency = nextCurrency;
    final brand = raw['brand_name']?.toString().trim() ?? '';
    if (brand.isNotEmpty) brandName = brand;
    final center = raw['map_center'];
    if (center is Map && center['lat'] is num && center['lng'] is num) {
      mapLat = (center['lat'] as num).toDouble();
      mapLng = (center['lng'] as num).toDouble();
    }
    // An older server does not say: Qatar's way stands.
    final adapter = raw['payment_adapter']?.toString().trim() ?? '';
    paymentAdapter = adapter == 'cash_only' ? 'cash_only' : 'skipcash';
    try {
      await CacheHelper.save(_adapterKey, paymentAdapter);
      await CacheHelper.save(_codeKey, code);
      await CacheHelper.save(_brandKey, brandName);
      await CacheHelper.save(_currencyKey, currency);
      await CacheHelper.save(_latKey, mapLat);
      await CacheHelper.save(_lngKey, mapLng);
    } catch (_) {
      // Not remembered: the next sign-in says it again.
    }
  }

  /// At app start: what was remembered from the last sign-in.
  static void restore() {
    try {
      final savedCode = CacheHelper.get(_codeKey);
      final savedCurrency = CacheHelper.get(_currencyKey);
      if (savedCode is! String || savedCurrency is! String) return;
      if (savedCode.length != 2 || savedCurrency.length != 3) return;
      code = savedCode;
      currency = savedCurrency;
      final savedBrand = CacheHelper.get(_brandKey);
      if (savedBrand is String && savedBrand.isNotEmpty) brandName = savedBrand;
      final savedAdapter = CacheHelper.get(_adapterKey);
      paymentAdapter = savedAdapter == 'cash_only' ? 'cash_only' : 'skipcash';
      final lat = CacheHelper.get(_latKey);
      final lng = CacheHelper.get(_lngKey);
      if (lat is num && lng is num) {
        mapLat = lat.toDouble();
        mapLng = lng.toDouble();
      }
    } catch (_) {
      // Nothing remembered: Qatar's values stand.
    }
  }

  /// Back to Qatar (sign-out, tests).
  static void reset() {
    code = 'QA';
    brandName = 'Sanad RSA';
    currency = 'QAR';
    mapLat = 25.276987;
    mapLng = 51.520008;
    paymentAdapter = 'skipcash';
  }
}

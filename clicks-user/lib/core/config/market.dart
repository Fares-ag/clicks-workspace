/// A market: the country the app is being used in right now (Qatar, Egypt,
/// the United Arab Emirates). The brand is Sanad RSA in all of them.
///
/// The customer has one account in every market. Which market the app is in
/// follows where the pin is; it decides the brand name, the currency written
/// beside amounts, the phone format offered at sign-up, and whether packages
/// and card payment are offered. The server sends it in
/// `GET /api/config/public` (`market`, and `markets` for the switch).
class Market {
  const Market({
    required this.code,
    required this.brandName,
    required this.nameEn,
    required this.nameAr,
    required this.currency,
    required this.callingCode,
    required this.nationalMin,
    required this.nationalMax,
    required this.mapLat,
    required this.mapLng,
    required this.paymentAdapter,
  });

  /// ISO country code: "QA", "EG", "AE".
  final String code;

  /// "Sanad RSA", in every country. Countries are listed by their name
  /// ([name]), never by this and never by code.
  final String brandName;
  final String nameEn;
  final String nameAr;

  /// ISO currency code: "QAR", "EGP", "AED".
  final String currency;

  /// With the plus sign: "+974".
  final String callingCode;
  final int nationalMin;
  final int nationalMax;
  final double mapLat;
  final double mapLng;

  /// "skipcash" where cards are taken, "cash_only" where they are not.
  final String paymentAdapter;

  /// What every screen meant before there was more than one market.
  static const qatar = Market(
    code: 'QA',
    brandName: 'Sanad RSA',
    nameEn: 'Qatar',
    nameAr: 'قطر',
    currency: 'QAR',
    callingCode: '+974',
    nationalMin: 8,
    nationalMax: 8,
    mapLat: 25.2854,
    mapLng: 51.531,
    paymentAdapter: 'skipcash',
  );

  bool get takesCards => paymentAdapter == 'skipcash';

  /// The country's name in the app's language.
  String name({required bool arabic}) {
    final local = arabic ? nameAr : nameEn;
    return local.isNotEmpty ? local : (nameEn.isNotEmpty ? nameEn : brandName);
  }

  /// The currency as written in Arabic text. Known ones have their usual
  /// short form; any other is written as its code.
  String get currencyArabic => arabicCurrency(currency);

  /// [currency] as written in Arabic text.
  static String arabicCurrency(String currency) {
    switch (currency) {
      case 'QAR':
        return 'ر.ق';
      case 'EGP':
        return 'ج.م';
      case 'AED':
        return 'د.إ';
      case 'SAR':
        return 'ر.س';
      case 'JOD':
        return 'د.أ';
      default:
        return currency;
    }
  }

  /// Null when the row is not a usable market.
  static Market? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final code = raw['code']?.toString().trim().toUpperCase() ?? '';
    final currency = raw['currency']?.toString().trim().toUpperCase() ?? '';
    final calling = raw['calling_code']?.toString().trim() ?? '';
    if (code.length != 2 || currency.length != 3 || !calling.startsWith('+')) {
      return null;
    }
    final name = raw['name'];
    final length = raw['national_length'];
    final center = raw['map_center'];
    double number(Object? v, double fallback) =>
        v is num ? v.toDouble() : fallback;
    int whole(Object? v, int fallback) => v is num ? v.toInt() : fallback;
    return Market(
      code: code,
      brandName: raw['brand_name']?.toString().trim().isNotEmpty == true
          ? raw['brand_name'].toString().trim()
          : code,
      nameEn: name is Map ? (name['en']?.toString() ?? '') : '',
      nameAr: name is Map ? (name['ar']?.toString() ?? '') : '',
      currency: currency,
      callingCode: calling,
      nationalMin: whole(length is Map ? length['min'] : null, 8),
      nationalMax: whole(length is Map ? length['max'] : null, 8),
      mapLat: number(center is Map ? center['lat'] : null, qatar.mapLat),
      mapLng: number(center is Map ? center['lng'] : null, qatar.mapLng),
      paymentAdapter: raw['payment_adapter']?.toString() ?? 'cash_only',
    );
  }

  @override
  bool operator ==(Object other) => other is Market && other.code == code;

  @override
  int get hashCode => code.hashCode;
}

/// Rewrites text that names the money of [market] (as every translated
/// sentence does once it has been through `tr()`) so that it names
/// [currency] instead: a package bought in Qatar is still priced in riyals
/// when the app is showing Egypt.
String textInCurrency(
  String text,
  String? currency, {
  required Market market,
}) {
  final code = currency?.trim().toUpperCase() ?? '';
  if (code.length != 3 || code == market.currency) return text;
  return text
      .replaceAll(market.currency, code)
      .replaceAll(market.currencyArabic, Market.arabicCurrency(code));
}

/// Writes text for the market the app is in.
///
/// Translations were written for Qatar: "QAR {amount}", "ر.ق", "Qatar
/// time". Every one of them passes through the app's `tr()`, so the
/// currency and the place are swapped there, in one place, instead of in
/// each sentence. In Qatar the text comes back exactly as it was written.
String marketText(String text, Market market, {required bool arabic}) {
  if (market.code == Market.qatar.code) return text;
  var out = text;
  if (market.currency != Market.qatar.currency) {
    out = out
        .replaceAll('QAR', market.currency)
        .replaceAll('ر.ق', market.currencyArabic);
  }
  final place = market.name(arabic: arabic);
  out = out
      .replaceAll('Qatar time', '$place time')
      .replaceAll('بتوقيت قطر', 'بتوقيت $place');
  return out;
}

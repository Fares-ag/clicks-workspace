import '../helper/cache_helper.dart';
import '../helper/phone_utils.dart';

/// One country this login works in, as the server lists it in `countries`
/// on the sign-in answer and on GET /auth/me:
/// `{code, name: {en, ar}, currency, active, role, home}`.
class StaffCountry {
  const StaffCountry({
    required this.code,
    this.nameEn = '',
    this.nameAr = '',
    this.currency = '',
    this.active = true,
    this.role = '',
    this.home = false,
    this.callingCode = '',
  });

  /// Two letters: QA, EG.
  final String code;
  final String nameEn;
  final String nameAr;

  /// Three letters: QAR, EGP. Empty when the server did not say.
  final String currency;

  /// False for a country head office has not opened yet.
  final bool active;

  /// This login's role in this country.
  final String role;

  /// The login's own (first) country.
  final bool home;

  /// `+20`, only when the server sends one.
  final String callingCode;

  String get name => nameEn.isNotEmpty ? nameEn : code;

  static StaffCountry? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final code = (raw['code'] ?? '').toString().trim().toUpperCase();
    if (code.isEmpty) return null;
    final names = raw['name'];
    var en = '';
    var ar = '';
    if (names is Map) {
      en = (names['en'] ?? '').toString().trim();
      ar = (names['ar'] ?? '').toString().trim();
    } else if (names != null) {
      en = names.toString().trim();
    }
    return StaffCountry(
      code: code,
      nameEn: en,
      nameAr: ar,
      currency: (raw['currency'] ?? '').toString().trim().toUpperCase(),
      active: raw['active'] != false,
      role: (raw['role'] ?? '').toString().trim(),
      home: raw['home'] == true,
      callingCode:
          (raw['callingCode'] ?? raw['calling_code'] ?? '').toString().trim(),
    );
  }
}

/// The countries this login works in, and the one the app works in now.
///
/// A login may work in several countries with a role in each (Admin in
/// Qatar, Job Dispatcher in Egypt). With 2+ countries the person picks one
/// after sign-in; every request then carries `X-Country` and the app shows
/// the pages of the role there. One country: straight in, no header (the
/// server uses the home country). A Super Admin has no list ([]) and works
/// as before.
class StaffCountries {
  StaffCountries._();

  /// Where the list is kept: inside the stored profile, so it is renewed
  /// with it (sign-in, launch) and cleared with it at sign-out.
  static const profileKey = 'staffCountries';

  /// When the country's currency is not known.
  static const fallbackCurrency = 'QAR';

  /// Calling codes of the countries the phone boxes already know
  /// (phone_utils.dart kCountryCodes), for when the server sends none.
  static const _knownCallingCodes = {
    'QA': '+974',
    'AE': '+971',
    'SA': '+966',
    'BH': '+973',
    'OM': '+968',
    'KW': '+965',
    'EG': '+20',
  };

  static Object? _parsedFrom;
  static List<StaffCountry> _parsed = const [];

  /// The login's countries, home first ([] for a Super Admin or an older
  /// server).
  static List<StaffCountry> list() {
    final raw = CacheHelper.getUserProfileSync()?[profileKey];
    if (!identical(raw, _parsedFrom)) {
      _parsedFrom = raw;
      _parsed =
          raw is List
              ? [
                for (final c in raw)
                  if (StaffCountry.fromJson(c) case final StaffCountry country)
                    country,
              ]
              : const [];
    }
    return _parsed;
  }

  static bool get isMultiCountry => list().length > 1;

  /// The country the person chose, while it is still on their list.
  static StaffCountry? chosen() {
    final code = CacheHelper.getChosenCountry();
    if (code == null || code.isEmpty) return null;
    for (final c in list()) {
      if (c.code == code) return c;
    }
    return null;
  }

  /// The country the app works in now: the chosen one, or the only one.
  static StaffCountry? current() {
    final picked = chosen();
    if (picked != null) return picked;
    final all = list();
    return all.length == 1 ? all.first : null;
  }

  /// `X-Country` (and the socket's `country`): only a choice the person
  /// made. Without one the server works in the home country.
  static String? requestCode() => chosen()?.code;

  /// After sign-in and at launch: 2+ countries and no choice still on the
  /// list, so ask "Which country?" first.
  static bool needsPick() => isMultiCountry && chosen() == null;

  static Future<void> choose(String code) => CacheHelper.setChosenCountry(code);

  static Future<void> forget() => CacheHelper.setChosenCountry(null);

  /// The role in the country the app works in; null when not known (then
  /// the profile's own role counts).
  static String? currentRole() {
    final role = current()?.role ?? '';
    return role.isEmpty ? null : role;
  }

  /// The currency of the country the app works in; QAR when not known.
  static String get currency {
    final c = current()?.currency ?? '';
    return c.isEmpty ? fallbackCurrency : c;
  }

  /// The calling code of the country the app works in, when known.
  static String? callingCode() {
    final c = current();
    if (c == null) return null;
    if (c.callingCode.isNotEmpty) return c.callingCode;
    return _knownCallingCodes[c.code];
  }

  /// "Job Dispatcher · Egypt" for a login in several countries; [text]
  /// alone otherwise.
  static String withCountry(String text) {
    if (!isMultiCountry) return text;
    final c = current();
    return c == null ? text : '$text · ${c.name}';
  }

  /// The profile to store from a sign-in answer or GET /auth/me: the
  /// `user` with the answer's top-level `countries` kept beside it.
  static Map<String, dynamic> profileFrom(Map user, dynamic body) {
    final raw = body is Map ? body['countries'] : null;
    return {
      for (final e in user.entries) e.key.toString(): e.value,
      profileKey: raw is List ? raw : const [],
    };
  }
}

/// The currency of the country the app works in (QAR when not known).
String currentCurrency() => StaffCountries.currency;

/// `EGP 1,234.50`: an already formatted [number] with that currency.
String withCurrency(String number) => '${currentCurrency()} $number';

/// The prefix a new phone box starts on: the country's calling code when
/// the phone boxes know it, else +974.
String phoneDefaultCode() {
  final code = StaffCountries.callingCode();
  return code != null && kCountryCodes.contains(code)
      ? code
      : defaultCountryCode;
}

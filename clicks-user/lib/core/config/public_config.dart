import 'package:flutter/foundation.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/dio_helper.dart';
import '../helper/cache_helper.dart';
import '../helper/phone_number.dart';
import 'app_config.dart';
import 'market.dart';
import 'service_catalog.dart';

/// Runtime config served by the API at `GET /api/config/public` (WS-I 2).
///
/// Read once at splash; the last good copy of the support number is cached
/// in SharedPreferences so the "Call us" buttons work offline.
class PublicConfig {
  PublicConfig._();

  static const String endpoint = '/api/config/public';

  /// Fallback when the server has no SUPPORT_PHONE yet (or is unreachable
  /// on first launch). The support number for all of Sanad, 7009 0220
  /// (the owner's decision, 26 Dec 2026); the receipt PDF prints the same.
  static const String fallbackSupportPhone = '+97470090220';

  static const String _supportPhoneCacheKey = 'public_config_support_phone';

  static String? _supportPhone;
  static String? _minVersion;
  static String? _storeUrl;
  static bool? publicSos;

  static const String _cardPaymentsCacheKey = 'public_config_card_payments';
  static bool? _cardPayments;

  /// Whether card payment inside the app (SkipCash) is switched on.
  ///
  /// Off until the server says it is on. It used to default to on, so when
  /// the settings call failed at launch (weak signal) the app showed a
  /// "Pay now" button for a feature that was off. The last answer from the
  /// server is remembered, so a later launch without signal still knows.
  static bool get cardPayments {
    final live = _cardPayments;
    if (live != null) return live;
    try {
      final cached = CacheHelper.get(_cardPaymentsCacheKey);
      if (cached is bool) return cached;
    } catch (_) {}
    return false;
  }

  static set cardPayments(bool value) {
    _cardPayments = value;
    try {
      CacheHelper.save(_cardPaymentsCacheKey, value);
    } catch (_) {}
  }

  /// Whether a customer can keep a card on SkipCash's page and pay with it
  /// next time. Off until the server says it is on.
  static bool savedCards = false;

  /// Whether sign-in starts with a code by text message. On unless the
  /// server says it is off (the text provider is down, say): the sign-in
  /// screen then opens on the password.
  static bool codeSignIn = true;

  /// Whether a new customer signs up with only a phone number and the code.
  /// Off until the server says it knows how: an older server still needs the
  /// name, email and password, and the app then shows those steps.
  static bool quickSignUp = false;

  /// Services that are booked for a chosen time only, until the server says
  /// otherwise (Admin > App Settings). Same defaults as the server.
  static const Set<String> _scheduleOnlyByDefault = {
    'Full Service',
    'Car Tinting',
  };

  /// What the server allows per service: `enabled` and `allow_now`.
  static Map<String, ({bool enabled, bool allowNow})> _serviceRules = const {};

  /// How many bookings one time slot takes; 0 = no limit, so the app does
  /// not ask which times are full.
  static int slotCapacity = 0;

  /// Whether a customer may attach photos to a booking. Off until the
  /// server says so: it needs file storage that production does not have yet.
  static bool bookingPhotos = false;

  /// The Services tab as the admin set it up, in the order to show; empty
  /// until a server that sends names answers (the app's own list is used).
  static List<ServiceCatalogEntry> serviceCatalog = const [];

  /// The admin's entry for a service, ignoring case; null if none.
  static ServiceCatalogEntry? serviceEntry(String? serviceType) {
    final key = (serviceType ?? '').trim().toLowerCase();
    if (key.isEmpty) return null;
    for (final entry in serviceCatalog) {
      if (entry.type.toLowerCase() == key) return entry;
    }
    return null;
  }

  /// False when an admin switched the service off.
  static bool serviceEnabled(String serviceType) =>
      _serviceRules[serviceType]?.enabled ?? true;

  /// False when the service is only offered for a chosen date and time.
  static bool serviceAllowsNow(String serviceType) =>
      _serviceRules[serviceType]?.allowNow ??
      !_scheduleOnlyByDefault.contains(serviceType);

  /// Reads the `service_booking` part of the public config.
  static void applyServiceBooking(Object? raw) {
    if (raw is! Map) return;
    final rules = <String, ({bool enabled, bool allowNow})>{};
    final catalog = <ServiceCatalogEntry>[];
    final services = raw['services'];
    if (services is List) {
      for (final row in services) {
        if (row is! Map) continue;
        final type = row['type']?.toString() ?? '';
        if (type.isEmpty) continue;
        rules[type] = (
          enabled: row['enabled'] != false,
          allowNow: row['allow_now'] != false,
        );
        final entry =
            ServiceCatalogEntry.fromJson(row, apiBase: AppConfig.apiBaseUrl);
        if (entry != null) catalog.add(entry);
      }
    }
    if (rules.isNotEmpty) _serviceRules = rules;
    if (catalog.isNotEmpty) serviceCatalog = List.unmodifiable(catalog);
    final capacity = raw['slot_capacity'];
    slotCapacity = capacity is num ? capacity.toInt() : 0;
    bookingPhotos = raw['photos'] == true;
  }

  /// Back to "nothing heard from the server" (tests).
  static void resetServiceBookingForTests() {
    _serviceRules = const {};
    serviceCatalog = const [];
    slotCapacity = 0;
    bookingPhotos = false;
  }

  // -------------------------------------------------------------------
  // The market the app is in
  // -------------------------------------------------------------------

  static const String _marketCacheKey = 'current_market';

  /// The market this app is in right now. Qatar until the server says
  /// otherwise, which is what every build before markets assumed.
  static Market market = Market.qatar;

  /// Every market that is open, for the country switch. One entry (Qatar)
  /// until another market is opened, and then nothing about markets shows.
  static List<Market> markets = const [Market.qatar];

  /// Rebuilds whatever shows the market (brand, currency) when it changes.
  static final ValueNotifier<Market> marketListenable =
      ValueNotifier<Market>(Market.qatar);

  /// True once more than one market is open: only then is there anything
  /// to choose, confirm or switch.
  static bool get hasSeveralMarkets => markets.length > 1;

  /// The market the customer was last in on this phone, or null when they
  /// have not been asked yet.
  static String? get rememberedMarketCode {
    try {
      final cached = CacheHelper.get(_marketCacheKey);
      if (cached is String && cached.length == 2) return cached;
    } catch (_) {}
    return null;
  }

  static void rememberMarket(String code) {
    try {
      CacheHelper.save(_marketCacheKey, code);
    } catch (_) {}
  }

  /// Reads `market` and `markets` from a public-config answer.
  static void applyMarkets(Map data) {
    final listed = data['markets'];
    if (listed is List) {
      final parsed = listed.map(Market.fromJson).whereType<Market>().toList();
      if (parsed.isNotEmpty) markets = parsed;
    }
    final current = Market.fromJson(data['market']);
    if (current != null) {
      market = current;
      marketListenable.value = current;
    }
  }

  /// The currency written beside amounts: the market's ("QAR", "EGP").
  static String get currency => market.currency;

  /// Which market a pin is in, without changing anything: the app asks
  /// before it switches. Null when the pin is in no open market, or the
  /// server could not be reached.
  static Future<Market?> marketAt(double lat, double lng) async {
    try {
      final res = await DioHelper.getData(
        url: endpoint,
        query: {'lat': lat, 'lng': lng},
        auth: false,
      ).timeout(const Duration(seconds: 8));
      final data = res.data;
      if (res.statusCode != 200 || data is! Map) return null;
      final found = Market.fromJson(data['market']);
      if (found == null) return null;
      // Away from every market the server answers with the default one.
      // That is "no market here", not "you are in Qatar": the answer only
      // counts when one of that market's own areas holds the pin.
      final areas = data['service_areas'];
      if (areas is! List) return null;
      final inside = areas.any(
        (a) =>
            a is Map &&
            (a['country']?.toString().toUpperCase() ?? found.code) ==
                found.code &&
            _areaHolds(a, lat, lng),
      );
      return inside ? found : null;
    } catch (_) {
      return null;
    }
  }

  static bool _areaHolds(Map area, double lat, double lng) {
    final b = area['bounds'];
    if (b is! Map) return false;
    num? n(Object? v) => v is num ? v : null;
    final minLat = n(b['minLat']), maxLat = n(b['maxLat']);
    final minLng = n(b['minLng']), maxLng = n(b['maxLng']);
    if (minLat == null || maxLat == null || minLng == null || maxLng == null) {
      return false;
    }
    return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng;
  }

  /// Moves the app to another market: remembers it and reloads everything
  /// that follows the market (currency, switches, support number, areas).
  static Future<bool> switchMarket(String code) async {
    rememberMarket(code);
    return load(country: code);
  }

  /// Back to "nothing heard from the server" (tests).
  static void resetMarketsForTests() {
    market = Market.qatar;
    markets = const [Market.qatar];
    marketListenable.value = Market.qatar;
  }

  static const String _dialCodeCacheKey = 'last_phone_dial_code';

  /// Countries whose phone numbers customers may use, as allowed by the
  /// server (Admin > App Settings). Qatar only until the server says more.
  static List<PhoneCountry> phoneCountries = const [PhoneCountry.qatar];

  /// The code to preselect: the one this customer used last when it is still
  /// allowed, else the first allowed country.
  static String get defaultDialCode {
    try {
      final cached = CacheHelper.get(_dialCodeCacheKey);
      if (cached is String && phoneCountries.any((c) => c.dialCode == cached)) {
        return cached;
      }
    } catch (_) {}
    // A new customer is offered the code of the market they are in.
    if (phoneCountries.any((c) => c.dialCode == market.callingCode)) {
      return market.callingCode;
    }
    return phoneCountries.isNotEmpty ? phoneCountries.first.dialCode : PhoneCountry.qatar.dialCode;
  }

  static void rememberDialCode(String dialCode) {
    try {
      CacheHelper.save(_dialCodeCacheKey, dialCode);
    } catch (_) {}
  }
  static bool loaded = false;

  /// The ONE support number every "Call us" button uses (scenario 41).
  static String get supportPhone {
    final live = _supportPhone;
    if (live != null && live.isNotEmpty) return live;
    try {
      final cached = CacheHelper.get(_supportPhoneCacheKey);
      if (cached is String && cached.isNotEmpty) return cached;
    } catch (_) {}
    return fallbackSupportPhone;
  }

  static Uri get supportPhoneUri => Uri.parse('tel:$supportPhone');

  static Future<void> callSupport() async {
    try {
      await launchUrl(supportPhoneUri);
    } catch (_) {}
  }

  /// "ios" / "android" / "web" — sent as X-Platform and used for min version.
  static String get platform {
    if (kIsWeb) return 'web';
    switch (defaultTargetPlatform) {
      case TargetPlatform.iOS:
        return 'ios';
      case TargetPlatform.android:
        return 'android';
      default:
        return defaultTargetPlatform.name.toLowerCase();
    }
  }

  /// Version name without the build number ("1.2.0" from "1.2.0+17").
  static String get appVersionName => AppConfig.appVersion.split('+').first;

  static String? get storeUrl => _storeUrl;

  /// True when this build is below the server's minimum for this platform.
  static bool get updateRequired {
    final min = _minVersion;
    if (min == null || min.isEmpty) return false;
    return compareVersions(appVersionName, min) < 0;
  }

  /// Marks an update as required after the server answered 426.
  static void markUpdateRequired({String? minVersion, String? storeUrl}) {
    _minVersion = minVersion ?? _minVersion ?? '999.0.0';
    if (storeUrl != null && storeUrl.isNotEmpty) _storeUrl = storeUrl;
  }

  /// Fetches the config. Never throws; returns false when unreachable.
  ///
  /// [lat] and [lng]: where the phone is, when known. The server answers
  /// for the market that pin is in. [country]: the market to answer for
  /// when there is no pin; left out, the one this phone was last in.
  static Future<bool> load({double? lat, double? lng, String? country}) async {
    try {
      final asked = country ?? rememberedMarketCode;
      final query = <String, dynamic>{
        if (lat != null && lng != null) ...{'lat': lat, 'lng': lng},
        if (asked != null) 'country': asked,
      };
      final res = await DioHelper.getData(
        url: endpoint,
        query: query.isEmpty ? null : query,
        auth: false,
      ).timeout(const Duration(seconds: 8));
      final data = res.data;
      if (res.statusCode != 200 || data is! Map) return false;
      applyMarkets(data);
      final phone = data['support_phone']?.toString();
      if (phone != null && phone.isNotEmpty) {
        _supportPhone = phone;
        try {
          await CacheHelper.save(_supportPhoneCacheKey, phone);
        } catch (_) {}
      }
      final min = data['min_app_version'];
      if (min is Map) _minVersion = min[platform]?.toString();
      final store = data['store_url'];
      if (store is Map) _storeUrl = store[platform]?.toString();
      final phones = data['phone_countries'];
      if (phones is Map && phones['countries'] is List) {
        final parsed = (phones['countries'] as List)
            .map(PhoneCountry.fromJson)
            .whereType<PhoneCountry>()
            .toList();
        if (parsed.isNotEmpty) phoneCountries = parsed;
      } else if (data['otp_allowed_prefixes'] is List) {
        // A server that does not send `phone_countries` yet still says which
        // dial codes it accepts. Offer those, so a customer from an allowed
        // country is not shown Qatar alone.
        final parsed = (data['otp_allowed_prefixes'] as List)
            .map((p) => PhoneCountry.fromDialCode(p?.toString() ?? ''))
            .whereType<PhoneCountry>()
            .toList();
        if (parsed.isNotEmpty) phoneCountries = parsed;
      }
      applyServiceBooking(data['service_booking']);
      final flags = data['flags'];
      if (flags is Map && flags['public_sos'] is bool) {
        publicSos = flags['public_sos'] as bool;
      }
      if (flags is Map && flags['skipcash'] is bool) {
        cardPayments = flags['skipcash'] as bool;
      }
      savedCards = flags is Map && flags['saved_cards'] == true;
      codeSignIn = !(flags is Map && flags['code_sign_in'] == false);
      quickSignUp =
          codeSignIn && flags is Map && flags['quick_sign_up'] == true;
      loaded = true;
      return true;
    } catch (_) {
      return false;
    }
  }

  /// -1 / 0 / 1. Non-numeric parts count as 0.
  static int compareVersions(String a, String b) {
    List<int> parts(String v) => v
        .split('+')
        .first
        .split('.')
        .map((p) => int.tryParse(p.trim()) ?? 0)
        .toList();
    final pa = parts(a);
    final pb = parts(b);
    final len = pa.length > pb.length ? pa.length : pb.length;
    for (var i = 0; i < len; i++) {
      final x = i < pa.length ? pa[i] : 0;
      final y = i < pb.length ? pb[i] : 0;
      if (x != y) return x < y ? -1 : 1;
    }
    return 0;
  }
}

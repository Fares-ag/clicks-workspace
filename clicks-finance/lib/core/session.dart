import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart' show StringCharacters;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'config.dart';
import 'json.dart';

/// The finance user as /api/finance/auth/login and /me give it.
class FinanceUser {
  const FinanceUser({required this.id, required this.name, required this.email, required this.phone, required this.role});
  final String id;
  final String name;
  final String email;
  final String phone;

  /// "admin" (may decide refunds) or "operator".
  final String role;

  bool get isAdmin => role == 'admin';

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return 'F';
    final first = parts.first.characters.first;
    return parts.length == 1 ? first.toUpperCase() : (first + parts.last.characters.first).toUpperCase();
  }

  factory FinanceUser.fromJson(Json j) => FinanceUser(
    id: j['id'].str(j['_id'].str()),
    name: j['name'].str().trim().isEmpty ? 'Finance' : j['name'].str().trim(),
    email: j['email'].str(),
    phone: j['phone'].str(),
    role: j['role'].str('operator'),
  );

  Json toJson() => {'id': id, 'name': name, 'email': email, 'phone': phone, 'role': role};

  /// The same person with their role in another country (a login with
  /// several countries has a role in each).
  FinanceUser withRole(String r) =>
      r.isEmpty || r == role ? this : FinanceUser(id: id, name: name, email: email, phone: phone, role: r);
}

/// The market whose books the person keeps: its name and currency. In the
/// list of a login's countries ([Session.markets]) each one also says the
/// person's role there and which one is their home.
class Market {
  const Market({
    required this.code,
    required this.nameEn,
    required this.nameAr,
    required this.currency,
    this.role = '',
    this.home = false,
    this.active = true,
  });
  final String code;
  final String nameEn;
  final String nameAr;
  final String currency;

  /// "admin" or "operator" in this country; empty when the server did not say.
  final String role;
  final bool home;
  final bool active;

  static const qatar = Market(code: 'QA', nameEn: 'Qatar', nameAr: 'قطر', currency: 'QAR');

  String name(bool arabic) => arabic && nameAr.isNotEmpty ? nameAr : nameEn;

  factory Market.fromJson(Json j) {
    final code = j['code'].str('QA').toUpperCase();
    return Market(
      code: code,
      nameEn: j['name'].map['en'].str(j['name'] is String ? j['name'].str() : (code == 'QA' ? 'Qatar' : code)),
      nameAr: j['name'].map['ar'].str(),
      currency: j['currency'].str('QAR'),
      role: j['role'].str(),
      home: j['home'] == true,
      active: j['active'] != false,
    );
  }

  Json toJson() => {
    'code': code,
    'name': {'en': nameEn, 'ar': nameAr},
    'currency': currency,
    if (role.isNotEmpty) 'role': role,
    'home': home,
    'active': active,
  };

  /// The server's `markets` list; anything that is not a country is left out.
  static List<Market> listOf(Object? raw) => [
    for (final m in raw.list)
      if (m.map['code'].str().isNotEmpty) Market.fromJson(m.map),
  ];
}

/// Who is signed in, the lock, and the few settings kept on the phone.
/// Tokens live in the phone's encrypted storage and are wiped at sign-out.
///
/// The sign-in asks the server to keep this phone signed in: an 8-hour
/// access token and a 30-day refresh token that turns over on every renewal.
/// A password reset on the website ends it (the server answers 401).
class Session extends ChangeNotifier {
  Session(this.api, {FlutterSecureStorage? secure}) : _secure = secure ?? const FlutterSecureStorage() {
    api.token = () => _access;
    api.refresh = _renew;
    api.onSignedOut = () => signOut(local: true);
    api.country = () => chosen;
    api.onCountryRefused = _countryRefused;
  }

  final Api api;
  final FlutterSecureStorage _secure;
  SharedPreferences? _prefs;

  String? _access;
  String? _refresh;
  FinanceUser? user;

  /// The country whose figures the app shows now: the chosen one, or home.
  Market market = Market.qatar;

  /// Every country this login works in (home first), each with the
  /// person's role there. Empty from a server that does not list them:
  /// the login then works in [market] alone.
  List<Market> markets = const [];

  /// The country chosen on this phone when the login has several. Sent as
  /// X-Country with every request; kept with the sign-in, wiped at sign-out.
  String? chosen;

  /// The country the server refused (taken off this login): the picker
  /// says so when it asks again.
  Market? refused;

  bool ready = false;

  bool locked = false;
  DateTime? _awaySince;
  bool hasPin = false;

  /// Runs before the phone is wiped at a sign-out the server forced (the
  /// app's own sign-out passes it in itself): stops alerts to this phone.
  Future<void> Function()? beforeForcedWipe;

  bool get signedIn => _access != null && user != null;

  /// The login keeps the books of more than one country.
  bool get multiCountry => markets.length > 1;

  /// Signed in with several countries and none chosen on this phone (or the
  /// one chosen is no longer on the login): ask which, before anything else.
  bool get needsCountry => signedIn && multiCountry && !markets.any((m) => m.code == chosen);

  Market? _onList(String? code) => code == null ? null : markets.where((m) => m.code == code).firstOrNull;

  // ---- settings kept on the phone ----

  bool get biometrics => _prefs?.getBool('biometrics') ?? true;
  bool get blockScreenshots => _prefs?.getBool('blockScreenshots') ?? true;

  /// "en" or "ar". The phone's own language until the person picks one.
  String get language {
    final saved = _prefs?.getString('language');
    if (saved == 'en' || saved == 'ar') return saved!;
    return PlatformDispatcher.instance.locale.languageCode == 'ar' ? 'ar' : 'en';
  }

  bool get arabic => language == 'ar';

  Future<void> load() async {
    _prefs = await SharedPreferences.getInstance();
    try {
      _access = await _secure.read(key: 'access');
      _refresh = await _secure.read(key: 'refresh');
      final u = await _secure.read(key: 'user');
      if (u != null) user = FinanceUser.fromJson(jsonDecode(u) as Json);
      final m = await _secure.read(key: 'market');
      if (m != null) market = Market.fromJson(jsonDecode(m) as Json);
      final ms = await _secure.read(key: 'markets');
      if (ms != null) markets = Market.listOf(jsonDecode(ms));
      chosen = await _secure.read(key: 'country');
      hasPin = (await _secure.read(key: 'pin')) != null;
    } catch (_) {
      // A phone restored from a backup cannot open the old keys: start again.
      await _secure.deleteAll();
      _access = _refresh = null;
      user = null;
      markets = const [];
      chosen = null;
    }
    locked = signedIn && hasPin;
    ready = true;
    notifyListeners();
  }

  /// [login] is an email (has "@") or a phone number, as on the website.
  Future<void> signIn(String login, String password) async {
    final who = login.trim();
    final body = <String, Object?>{'password': password, 'keep_signed_in': true, if (who.contains('@')) 'email': who else 'phone': who};
    final res = (await api.open('POST', '/finance/auth/login', body)).map;
    final access = res['accessToken'] as String?;
    if (access == null) throw ApiError('The server did not sign you in. Try again.', status: 500);
    _access = access;
    _refresh = res['refreshToken'] as String?;
    user = FinanceUser.fromJson(res['user'].map);
    // The answer is for the home country (no country is sent with the
    // sign-in). With several countries the gate asks which one next.
    if (res['market'] is Map) market = Market.fromJson(res['market'].map);
    markets = Market.listOf(res['markets']);
    chosen = null;
    refused = null;
    await _secure.write(key: 'access', value: _access);
    await _secure.write(key: 'refresh', value: _refresh);
    await _secure.write(key: 'user', value: jsonEncode(user!.toJson()));
    await _secure.write(key: 'market', value: jsonEncode(market.toJson()));
    await _saveMarkets();
    await _secure.delete(key: 'country');
    locked = false;
    notifyListeners();
  }

  Future<void> _saveMarkets() => _secure.write(key: 'markets', value: jsonEncode([for (final m in markets) m.toJson()]));

  /// Works on [code] from now on: its figures, its currency, and the
  /// person's role there. The caller clears what was on screen.
  Future<void> chooseCountry(String code) async {
    final m = _onList(code);
    if (m == null) return;
    chosen = m.code;
    market = m;
    refused = null;
    user = user?.withRole(m.role);
    await _secure.write(key: 'country', value: m.code);
    await _secure.write(key: 'market', value: jsonEncode(market.toJson()));
    if (user != null) await _secure.write(key: 'user', value: jsonEncode(user!.toJson()));
    notifyListeners();
  }

  Future<void>? _asking;

  /// The server refused the chosen country (head office took it off this
  /// login): forget the choice, read the list again, and ask again when
  /// there is still more than one. Several reads refused at once ask once.
  void _countryRefused(String sent) {
    if (chosen != sent) return;
    refused = _onList(sent);
    chosen = null;
    _secure.delete(key: 'country').catchError((_) {});
    notifyListeners();
    _asking ??= refreshMe().whenComplete(() => _asking = null);
  }

  /// The person and their market again (a role or name changed on the
  /// website, or head office changed their countries). The server answers
  /// for the country sent with the request, so the chosen one stays.
  Future<void> refreshMe() async {
    if (!signedIn) return;
    final asked = chosen;
    try {
      final res = (await api.get('/finance/me')).map;
      // Chosen again while this was on its way: the answer is for the old one.
      final stale = asked != chosen;
      if (res['markets'] is List) {
        markets = Market.listOf(res['markets']);
        await _saveMarkets();
      }
      // The choice is for a login with several countries, and only for one
      // still on it (the server refuses any other).
      if (chosen != null && (!multiCountry || _onList(chosen) == null)) {
        chosen = null;
        await _secure.delete(key: 'country');
      }
      if (stale) {
        notifyListeners();
        return;
      }
      if (res['user'] is Map) user = FinanceUser.fromJson(res['user'].map);
      final mine = _onList(chosen);
      if (mine != null) {
        market = mine;
        user = user?.withRole(mine.role);
      } else if (res['market'] is Map) {
        market = Market.fromJson(res['market'].map);
      }
      if (user != null) await _secure.write(key: 'user', value: jsonEncode(user!.toJson()));
      await _secure.write(key: 'market', value: jsonEncode(market.toJson()));
      notifyListeners();
    } catch (_) {
      /* the saved copy is good enough until next time */
    }
  }

  Future<bool?> _renew() async {
    final rt = _refresh;
    if (rt == null) return false;
    try {
      final res = (await api.open('POST', '/finance/auth/refresh', {'refreshToken': rt})).map;
      final access = res['accessToken'] as String?;
      if (access == null) return false;
      _access = access;
      await _secure.write(key: 'access', value: access);
      final next = res['refreshToken'] as String?;
      if (next != null) {
        _refresh = next;
        await _secure.write(key: 'refresh', value: next);
      }
      return true;
    } on ApiError catch (e) {
      // 401/403: the sign-in is over (30 days passed, the password was
      // reset, or the account was switched off). Anything else (no
      // connection, 5xx): keep it and try later.
      return (e.status == 401 || e.status == 403) ? false : null;
    }
  }

  bool _signingOut = false;

  /// [local]: the server already ended the session; only clear the phone.
  Future<void> signOut({bool local = false, Future<void> Function()? beforeWipe}) async {
    // Once at a time: stopping alerts with an ended sign-in is itself
    // refused, which would ask for a sign-out again.
    if (_signingOut || _access == null) return;
    _signingOut = true;
    try {
      final before = beforeWipe ?? (local ? beforeForcedWipe : null);
      if (before != null) {
        try {
          await before();
        } catch (_) {
          /* signing out on the phone matters more */
        }
      }
      _access = _refresh = null;
      user = null;
      markets = const [];
      chosen = null;
      refused = null;
      locked = false;
      hasPin = false;
      await _secure.deleteAll();
    } finally {
      _signingOut = false;
    }
    notifyListeners();
  }

  // ---- lock ----

  void wentAway() => _awaySince = DateTime.now();

  void cameBack() {
    final since = _awaySince;
    _awaySince = null;
    if (signedIn && hasPin && since != null && DateTime.now().difference(since) >= Config.lockAfter) {
      locked = true;
      notifyListeners();
    }
  }

  void lockNow() {
    if (signedIn && hasPin) {
      locked = true;
      notifyListeners();
    }
  }

  Future<void> setPin(String pin) async {
    await _secure.write(key: 'pin', value: pin);
    hasPin = true;
    notifyListeners();
  }

  Future<bool> checkPin(String pin) async {
    final saved = await _secure.read(key: 'pin');
    final ok = saved != null && saved == pin;
    if (ok) unlock();
    return ok;
  }

  void unlock() {
    locked = false;
    notifyListeners();
  }

  // ---- phone settings ----

  Future<void> setBiometrics(bool on) async {
    await _prefs?.setBool('biometrics', on);
    notifyListeners();
  }

  Future<void> setBlockScreenshots(bool on) async {
    await _prefs?.setBool('blockScreenshots', on);
    notifyListeners();
  }

  Future<void> setLanguage(String code) async {
    await _prefs?.setString('language', code == 'ar' ? 'ar' : 'en');
    notifyListeners();
  }

  /// For tests: a signed-in session without the server.
  @visibleForTesting
  void signedInForTest(FinanceUser who, {Market? at, bool pin = true, List<Market>? countries, String? choice}) {
    _access = 'test';
    user = who;
    if (at != null) market = at;
    if (countries != null) markets = countries;
    chosen = choice;
    hasPin = pin;
    ready = true;
  }

  @visibleForTesting
  void usePrefs(SharedPreferences prefs) => _prefs = prefs;
}

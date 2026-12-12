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
}

/// The market whose books the person keeps: its name and currency.
class Market {
  const Market({required this.code, required this.nameEn, required this.nameAr, required this.currency});
  final String code;
  final String nameEn;
  final String nameAr;
  final String currency;

  static const qatar = Market(code: 'QA', nameEn: 'Qatar', nameAr: 'قطر', currency: 'QAR');

  String name(bool arabic) => arabic && nameAr.isNotEmpty ? nameAr : nameEn;

  factory Market.fromJson(Json j) => Market(
    code: j['code'].str('QA'),
    nameEn: j['name'].map['en'].str(j['name'] is String ? j['name'].str() : 'Qatar'),
    nameAr: j['name'].map['ar'].str(),
    currency: j['currency'].str('QAR'),
  );

  Json toJson() => {
    'code': code,
    'name': {'en': nameEn, 'ar': nameAr},
    'currency': currency,
  };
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
  }

  final Api api;
  final FlutterSecureStorage _secure;
  SharedPreferences? _prefs;

  String? _access;
  String? _refresh;
  FinanceUser? user;
  Market market = Market.qatar;
  bool ready = false;

  bool locked = false;
  DateTime? _awaySince;
  bool hasPin = false;

  /// Runs before the phone is wiped at a sign-out the server forced (the
  /// app's own sign-out passes it in itself): stops alerts to this phone.
  Future<void> Function()? beforeForcedWipe;

  bool get signedIn => _access != null && user != null;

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
      hasPin = (await _secure.read(key: 'pin')) != null;
    } catch (_) {
      // A phone restored from a backup cannot open the old keys: start again.
      await _secure.deleteAll();
      _access = _refresh = null;
      user = null;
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
    if (res['market'] is Map) market = Market.fromJson(res['market'].map);
    await _secure.write(key: 'access', value: _access);
    await _secure.write(key: 'refresh', value: _refresh);
    await _secure.write(key: 'user', value: jsonEncode(user!.toJson()));
    await _secure.write(key: 'market', value: jsonEncode(market.toJson()));
    locked = false;
    notifyListeners();
  }

  /// The person and their market again (a role or name changed on the website).
  Future<void> refreshMe() async {
    if (!signedIn) return;
    try {
      final res = (await api.get('/finance/me')).map;
      if (res['user'] is Map) {
        user = FinanceUser.fromJson(res['user'].map);
        await _secure.write(key: 'user', value: jsonEncode(user!.toJson()));
      }
      if (res['market'] is Map) {
        market = Market.fromJson(res['market'].map);
        await _secure.write(key: 'market', value: jsonEncode(market.toJson()));
      }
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
  void signedInForTest(FinanceUser who, {Market? at, bool pin = true}) {
    _access = 'test';
    user = who;
    if (at != null) market = at;
    hasPin = pin;
    ready = true;
  }

  @visibleForTesting
  void usePrefs(SharedPreferences prefs) => _prefs = prefs;
}

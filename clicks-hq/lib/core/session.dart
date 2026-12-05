import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'config.dart';
import 'format.dart';

const superAdminRole = 'Super Admin';

class HqUser {
  HqUser({required this.id, required this.firstName, required this.lastName, required this.email, required this.role});
  final String id;
  final String firstName;
  final String lastName;
  final String email;
  final String role;

  String get name => [firstName, lastName].where((s) => s.trim().isNotEmpty).join(' ').trim().isEmpty
      ? 'Head Office'
      : [firstName, lastName].where((s) => s.trim().isNotEmpty).join(' ');

  factory HqUser.fromJson(Json j) => HqUser(
    id: '${j['id'] ?? j['_id'] ?? ''}',
    firstName: '${j['firstName'] ?? ''}',
    lastName: '${j['lastName'] ?? ''}',
    email: '${j['email'] ?? ''}',
    role: '${j['role'] ?? ''}',
  );

  Json toJson() => {'id': id, 'firstName': firstName, 'lastName': lastName, 'email': email, 'role': role};
}

/// What the sign-in asks for next.
enum SignInStep { done, code, newPassword }

/// Who is signed in, the lock, and the few settings kept on the phone.
/// Tokens and saved figures live in the phone's encrypted storage and are
/// wiped at sign-out.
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
  HqUser? user;
  bool ready = false;

  bool locked = false;
  DateTime? _awaySince;

  bool get signedIn => _access != null && user != null;

  // Settings kept on the phone.
  bool get biometrics => _prefs?.getBool('biometrics') ?? true;
  bool get blockScreenshots => _prefs?.getBool('blockScreenshots') ?? true;
  bool get welcomed => _prefs?.getBool('welcomed') ?? false;
  bool hasPin = false;

  Future<void> load() async {
    _prefs = await SharedPreferences.getInstance();
    try {
      _access = await _secure.read(key: 'access');
      _refresh = await _secure.read(key: 'refresh');
      final u = await _secure.read(key: 'user');
      if (u != null) user = HqUser.fromJson(jsonDecode(u) as Json);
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

  /// One call per step. Returns the next step the server asks for.
  Future<SignInStep> signIn(String email, String password, {String? code, String? newPassword}) async {
    final body = <String, dynamic>{'email': email.trim(), 'password': password};
    if (code != null) body['code'] = code.trim();
    if (newPassword != null) body['newPassword'] = newPassword;
    // A wrong code or a weak new password comes back as an ApiError whose
    // `step` says which step to stay on.
    final res = await api.open('POST', '/auth/login', body);
    final map = (res as Map).cast<String, dynamic>();
    final step = map['step'];
    if (step == 'two_step') return SignInStep.code;
    if (step == 'new_password') return SignInStep.newPassword;
    final who = HqUser.fromJson((map['user'] as Map).cast<String, dynamic>());
    if (who.role != superAdminRole) {
      throw ApiError('QTree HQ is for Super Admins. Your account works in your country\'s admin website.', status: 403);
    }
    _access = map['accessToken'] as String?;
    _refresh = map['refreshToken'] as String?;
    user = who;
    await _secure.write(key: 'access', value: _access);
    await _secure.write(key: 'refresh', value: _refresh);
    await _secure.write(key: 'user', value: jsonEncode(who.toJson()));
    locked = false;
    notifyListeners();
    return SignInStep.done;
  }

  Future<bool?> _renew() async {
    final rt = _refresh;
    if (rt == null) return false;
    try {
      final res = await api.open('POST', '/auth/refresh-token', {'refreshToken': rt});
      final token = (res as Map)['accessToken'] as String?;
      if (token == null) return false;
      _access = token;
      await _secure.write(key: 'access', value: token);
      return true;
    } on ApiError catch (e) {
      // 401/403: the sign-in is over (7 days passed, or switched off).
      // Anything else (no connection, 5xx): keep it and try later.
      return (e.status == 401 || e.status == 403) ? false : null;
    }
  }

  /// [local]: the server already ended the session; only clear the phone.
  Future<void> signOut({bool local = false, Future<void> Function()? beforeWipe}) async {
    if (!local && _access != null) {
      try {
        if (beforeWipe != null) await beforeWipe();
        await api.post('/auth/logout');
      } catch (_) {
        /* signing out on the phone matters more */
      }
    }
    _access = _refresh = null;
    user = null;
    locked = false;
    hasPin = false;
    await _secure.deleteAll();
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

  Future<void> setWelcomed() async {
    await _prefs?.setBool('welcomed', true);
    notifyListeners();
  }

  // ---- saved figures (encrypted, wiped at sign-out) ----

  Future<void> keep(String key, Object? data) async {
    try {
      await _secure.write(key: 'cache:$key', value: jsonEncode({'at': DateTime.now().toIso8601String(), 'data': data}));
    } catch (_) {}
  }

  Future<({DateTime at, dynamic data})?> kept(String key) async {
    try {
      final raw = await _secure.read(key: 'cache:$key');
      if (raw == null) return null;
      final j = jsonDecode(raw) as Json;
      return (at: DateTime.parse(j['at'] as String), data: j['data']);
    } catch (_) {
      return null;
    }
  }
}

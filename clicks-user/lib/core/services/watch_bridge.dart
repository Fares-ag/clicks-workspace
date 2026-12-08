import 'dart:async';

import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/services/car_bridge.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Hands the customer's sign-in to their watch, so nobody signs in on a
/// watch (docs/specs/watch-sos/SPEC.md, API.md 5.1), and keeps the car side
/// ([CarBridge]) in step with it.
///
/// The watch talks to the server itself with this token, and the phone
/// relays for it when it cannot. Each platform implements the channel
/// `sanad/watch` natively (Android: `WatchBridge.kt` for Wear OS; iOS:
/// `WatchLink.swift` for Apple Watch):
///   * `setSession {token, base_url, language}`: keep it and pass it to the
///     watch;
///   * `clearSession`: the customer signed out, the watch must forget it.
///
/// A phone with no watch, or a platform with no native side, is not an
/// error: every call here is best effort and never throws.
class WatchBridge with WidgetsBindingObserver {
  WatchBridge._();
  static final WatchBridge instance = WatchBridge._();

  static const MethodChannel _channel = MethodChannel('sanad/watch');

  bool _started = false;
  String? _lastSent;

  /// Once, after the first frame (the app's language is known only then).
  /// Also follows sign-in, renewal and sign-out through
  /// [CacheHelper.onAuthTokenChanged], and resume.
  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    CacheHelper.onAuthTokenChanged = (_) => sync();
    sync();
  }

  /// An Apple Watch can miss a hand-over, so an iPhone sends again on every
  /// resume. Wear OS keeps the last value itself: there, only a change (a
  /// renewed token, another language) is sent.
  static bool get _resendOnResume =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) sync(force: _resendOnResume);
  }

  /// The arguments of `setSession`, or null when nobody is signed in.
  @visibleForTesting
  static Map<String, String>? sessionArgs({
    required String? token,
    required String baseUrl,
    required bool arabic,
  }) {
    if (token == null || token.isEmpty) return null;
    return {
      'token': token,
      'base_url': baseUrl,
      'language': arabic ? 'ar' : 'en',
    };
  }

  /// Pushes the current sign-in (or its absence). Unchanged values are not
  /// sent again unless [force]d.
  void sync({bool force = false}) {
    CarBridge.instance.sync(force: force);
    final args = sessionArgs(
      token: CacheHelper.getAuthToken(),
      baseUrl: EndPoints.baseUrl,
      arabic: appIsArabic,
    );
    // Unreadable (phone locked at start) is not signed out: keep the watch in.
    if (args == null && CacheHelper.authTokenUnreadable) return;
    final key =
        args == null
            ? ''
            : '${args['token']}|${args['base_url']}|${args['language']}';
    if (!force && key == _lastSent) return;
    _lastSent = key;
    unawaited(_invoke(args == null ? 'clearSession' : 'setSession', args));
  }

  Future<void> _invoke(String method, Map<String, String>? args) async {
    if (kIsWeb) return;
    try {
      await _channel.invokeMethod<void>(method, args);
    } on MissingPluginException {
      // No native side on this platform or in tests.
    } catch (_) {
      // No watch, no Play services: the next change or resume tries again.
      _lastSent = null;
    }
  }
}

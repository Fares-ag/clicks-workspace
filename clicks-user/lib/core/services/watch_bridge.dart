import 'dart:async';

import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/services/car_bridge.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Hands the customer's sign-in to the watch (API.md 5.1).
///
/// The watch talks to the server itself with this token, and the phone
/// relays for it when it cannot. Each platform implements `sanad/watch`
/// natively (iOS: `WatchLink.swift`); where nothing answers, calls are
/// ignored.
class WatchBridge with WidgetsBindingObserver {
  WatchBridge._();
  static final WatchBridge instance = WatchBridge._();

  static const _channel = MethodChannel('sanad/watch');

  bool _started = false;
  String? _lastSent;

  /// At app start. Also follows sign-in, renewal and sign-out through
  /// [CacheHelper.onAuthTokenChanged], and resume.
  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    CacheHelper.onAuthTokenChanged = sync;
    sync();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) sync(force: true);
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
  /// sent again unless [force]d: resume re-sends in case the watch missed it.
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
    } catch (_) {}
  }
}

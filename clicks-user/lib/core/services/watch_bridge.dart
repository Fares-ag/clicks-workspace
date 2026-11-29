import 'dart:io' show Platform;

import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../config/app_config.dart';
import '../helper/app_context.dart';
import '../helper/cache_helper.dart';

/// Hands the customer's sign-in to their watch, so nobody signs in on a
/// watch. The watch app (Wear OS today, Apple Watch later) then talks to the
/// server by itself: see docs/specs/watch-sos/SPEC.md.
///
/// The native side of the channel `sanad/watch`:
///   * `setSession {token, base_url, language}`: keep it and pass it to the
///     watch;
///   * `clearSession`: the customer signed out, the watch must forget it.
///
/// A phone with no watch, or a platform with no native side yet, is not an
/// error: every call here is best effort and never throws.
class WatchBridge with WidgetsBindingObserver {
  WatchBridge._();
  static final WatchBridge instance = WatchBridge._();

  static const MethodChannel _channel = MethodChannel('sanad/watch');

  bool _attached = false;
  String? _lastSent;

  /// Call once at start-up, after [CacheHelper.init].
  void attach() {
    if (_attached) return;
    _attached = true;
    CacheHelper.onAuthTokenChanged = (_) => sync();
    WidgetsBinding.instance.addObserver(this);
    sync();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // The token may have been refreshed, or the language changed.
    if (state == AppLifecycleState.resumed) sync();
  }

  static bool get _supported =>
      !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  String get _language {
    final context = AppContext.navigatorKey.currentContext;
    if (context != null) {
      try {
        return context.locale.languageCode;
      } catch (_) {}
    }
    return WidgetsBinding.instance.platformDispatcher.locale.languageCode == 'ar'
        ? 'ar'
        : 'en';
  }

  /// Sends the current sign-in (or its absence) to the watch. Safe to call
  /// often: nothing is sent when nothing changed.
  Future<void> sync() async {
    if (!_supported) return;
    final token = CacheHelper.getAuthToken();
    final signedIn = token != null && token.isNotEmpty;
    final language = _language;
    final fingerprint = signedIn ? '$token|$language' : '';
    if (fingerprint == _lastSent) return;
    try {
      if (signedIn) {
        await _channel.invokeMethod<void>('setSession', {
          'token': token,
          'base_url': AppConfig.apiBaseUrl,
          'language': language,
        });
      } else {
        await _channel.invokeMethod<void>('clearSession');
      }
      _lastSent = fingerprint;
    } on MissingPluginException {
      // No native side on this platform yet.
      _lastSent = fingerprint;
    } catch (_) {
      // No watch, no Play services: try again at the next change.
    }
  }
}

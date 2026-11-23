import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';

/// Raises the Android alarm volume to its maximum so an urgent job alert is
/// heard even when the phone's alarm volume was turned down.
///
/// This is a plugin, not a channel on the app's own screen, because a job
/// alert usually arrives while the app is closed: the push is handled in a
/// separate isolate that has no screen, and only plugins are available there.
class SanadAlarmVolume {
  SanadAlarmVolume._();

  static const MethodChannel _channel =
      MethodChannel('qa.sanad/alarm_volume');

  /// True when the volume was raised. False on other platforms, or when the
  /// phone refused (for example Do Not Disturb without access).
  static Future<bool> boostToMax() async {
    if (kIsWeb || !Platform.isAndroid) return false;
    try {
      return await _channel.invokeMethod<bool>('boostToMax') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// Starts the looping job alarm, one for the whole app: a second start
  /// while it is playing does nothing, whichever part of the app asks.
  /// True when the alarm is playing afterwards. False on other platforms or
  /// when the phone could not play it; the caller then rings another way.
  static Future<bool> startAlarm() async {
    if (kIsWeb || !Platform.isAndroid) return false;
    try {
      return await _channel.invokeMethod<bool>('startAlarm') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// Stops the job alarm, whichever part of the app started it.
  static Future<void> stopAlarm() async {
    if (kIsWeb || !Platform.isAndroid) return;
    try {
      await _channel.invokeMethod<bool>('stopAlarm');
    } catch (_) {}
  }

  static Future<bool> isAlarmPlaying() async {
    if (kIsWeb || !Platform.isAndroid) return false;
    try {
      return await _channel.invokeMethod<bool>('isAlarmPlaying') ?? false;
    } catch (_) {
      return false;
    }
  }
}

import 'package:sanad_alarm_volume/sanad_alarm_volume.dart';

/// Boosts Android STREAM_ALARM to max so urgent job alerts stay loud even when
/// media/notification volume is turned down.
///
/// Goes through a plugin so it also works when the alert is raised by a push
/// while the app is closed. The earlier channel lived on the app's screen and
/// did nothing there.
class UrgentAlarmVolume {
  UrgentAlarmVolume._();

  static Future<void> boostToMax() async {
    await SanadAlarmVolume.boostToMax();
  }

  /// The looping job alarm, one for the whole app. See [SanadAlarmVolume].
  static Future<bool> startAlarm() => SanadAlarmVolume.startAlarm();

  static Future<void> stopAlarm() => SanadAlarmVolume.stopAlarm();
}

import 'dart:io' show Platform;

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/foundation.dart' show kIsWeb, visibleForTesting;
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:geolocator/geolocator.dart';

/// Tracks and requests everything a technician needs before going Online.
class TechnicianPermissions {
  TechnicianPermissions._();

  static const _batteryChannel = MethodChannel('clicks_technician/urgent_alarm');

  /// Tests only: when set, answers [missingSteps] instead of the phone, so
  /// the setup sheet can be shown on a computer.
  @visibleForTesting
  static Future<List<PermissionSetupStep>> Function()? debugMissingSteps;

  /// Minimum set to go Online with background Live Map + urgent job alerts.
  static Future<List<PermissionSetupStep>> missingSteps() async {
    final debugSteps = debugMissingSteps;
    if (debugSteps != null) return debugSteps();
    if (kIsWeb) return const [];

    final steps = <PermissionSetupStep>[];
    if (Platform.isAndroid) {
      if (!await _notificationsGranted()) {
        steps.add(PermissionSetupStep.notifications);
      }
      if (!await _locationAlwaysGranted()) {
        steps.add(PermissionSetupStep.locationAlways);
      }
      if (!await _dndBypassGranted()) {
        steps.add(PermissionSetupStep.doNotDisturb);
      }
      if (!await _fullScreenIntentGranted()) {
        steps.add(PermissionSetupStep.fullScreenAlerts);
      }
      if (!await _batteryUnrestricted()) {
        steps.add(PermissionSetupStep.battery);
      }
    } else if (Platform.isIOS) {
      if (!await _locationAlwaysGranted()) {
        steps.add(PermissionSetupStep.locationAlways);
      }
      final settings = await Geolocator.checkPermission();
      if (settings == LocationPermission.denied) {
        steps.add(PermissionSetupStep.locationAlways);
      }
    }
    return steps;
  }

  static Future<bool> readyForOnline() async {
    final missing = await missingSteps();
    return missing.isEmpty;
  }

  /// Whether [step] is already satisfied. Checks only; opens nothing.
  static Future<bool> isGranted(PermissionSetupStep step) async {
    switch (step) {
      case PermissionSetupStep.notifications:
        return _notificationsGranted();
      case PermissionSetupStep.locationAlways:
        return _locationAlwaysGranted();
      case PermissionSetupStep.doNotDisturb:
        return _dndBypassGranted();
      case PermissionSetupStep.fullScreenAlerts:
        return _fullScreenIntentGranted();
      case PermissionSetupStep.battery:
        return _batteryUnrestricted();
    }
  }

  /// Run one wizard step. Returns true when that step is satisfied.
  static Future<bool> runStep(PermissionSetupStep step) async {
    switch (step) {
      case PermissionSetupStep.notifications:
        return _requestNotifications();
      case PermissionSetupStep.locationAlways:
        return _requestLocationAlways();
      case PermissionSetupStep.doNotDisturb:
        return _requestDndBypass();
      case PermissionSetupStep.fullScreenAlerts:
        return _requestFullScreenIntent();
      case PermissionSetupStep.battery:
        return _requestBatteryUnrestricted();
    }
  }

  static Future<bool> _notificationsGranted() async {
    if (!Platform.isAndroid) return true;
    final android = FlutterLocalNotificationsPlugin()
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>();
    final enabled = await android?.areNotificationsEnabled();
    return enabled == true;
  }

  static Future<bool> _requestNotifications() async {
    if (!Platform.isAndroid) return true;
    final android = FlutterLocalNotificationsPlugin()
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>();
    final result = await android?.requestNotificationsPermission();
    if (result == true) return true;
    if (await _notificationsGranted()) return true;
    // Refused twice: Android no longer shows its dialog, so the button did
    // nothing. The app's own settings page is the only place left to allow it.
    await Geolocator.openAppSettings();
    return false;
  }

  static Future<bool> _locationAlwaysGranted() async {
    final serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) return false;

    final permission = await Geolocator.checkPermission();
    return permission == LocationPermission.always;
  }

  /// Foreground first, then background / Always. Opens Settings when Android requires it.
  static Future<bool> _requestLocationAlways() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      await Geolocator.openLocationSettings();
      return false;
    }

    var permission = await Geolocator.checkPermission();

    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      permission = await Geolocator.requestPermission();
    }

    if (permission == LocationPermission.deniedForever) {
      await Geolocator.openAppSettings();
      return false;
    }

    if (permission == LocationPermission.denied) {
      return false;
    }

    // Already "Allow all the time" / Always.
    if (permission == LocationPermission.always) {
      return true;
    }

    // While-in-use only — Android 10 may show a second prompt; Android 11+ needs Settings.
    if (permission == LocationPermission.whileInUse) {
      await Geolocator.requestPermission();
      permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.always) {
        return true;
      }
      await Geolocator.openAppSettings();
      return false;
    }

    return permission == LocationPermission.always;
  }

  static Future<bool> _dndBypassGranted() async {
    if (!Platform.isAndroid) return true;
    final android = FlutterLocalNotificationsPlugin()
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>();
    final granted = await android?.hasNotificationPolicyAccess();
    return granted == true;
  }

  static Future<bool> _requestDndBypass() async {
    if (!Platform.isAndroid) return true;
    final android = FlutterLocalNotificationsPlugin()
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>();
    if (await _dndBypassGranted()) return true;
    await android?.requestNotificationPolicyAccess();
    return _dndBypassGranted();
  }

  static Future<bool> _fullScreenIntentGranted() async {
    if (!Platform.isAndroid) return true;
    try {
      final ok =
          await _batteryChannel.invokeMethod<bool>('canUseFullScreenIntent');
      return ok != false;
    } catch (_) {
      return true;
    }
  }

  static Future<bool> _requestFullScreenIntent() async {
    if (!Platform.isAndroid) return true;
    if (await _fullScreenIntentGranted()) return true;
    final android = FlutterLocalNotificationsPlugin()
        .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>();
    await android?.requestFullScreenIntentPermission();
    return _fullScreenIntentGranted();
  }

  static Future<bool> _batteryUnrestricted() async {
    if (!Platform.isAndroid) return true;
    try {
      final ok = await _batteryChannel.invokeMethod<bool>('isBatteryUnrestricted');
      return ok == true;
    } catch (_) {
      return true;
    }
  }

  static Future<bool> _requestBatteryUnrestricted() async {
    if (!Platform.isAndroid) return true;
    if (await _batteryUnrestricted()) return true;
    try {
      await _batteryChannel.invokeMethod<void>('requestBatteryUnrestricted');
    } catch (_) {}
    return _batteryUnrestricted();
  }

  static Future<void> openAppSettings() => Geolocator.openAppSettings();
}

enum PermissionSetupStep {
  notifications,
  locationAlways,
  doNotDisturb,
  fullScreenAlerts,
  battery,
}

extension PermissionSetupStepCopy on PermissionSetupStep {
  String get title {
    switch (this) {
      case PermissionSetupStep.notifications:
        return t('Allow notifications');
      case PermissionSetupStep.locationAlways:
        return t('Allow location all the time');
      case PermissionSetupStep.doNotDisturb:
        return t('Allow urgent alerts in Do Not Disturb');
      case PermissionSetupStep.fullScreenAlerts:
        return t('Allow full-screen job alerts');
      case PermissionSetupStep.battery:
        return t('Keep app running in background');
    }
  }

  String get body {
    switch (this) {
      case PermissionSetupStep.notifications:
        return t('So you never miss a new job assignment, even when the app is closed.');
      case PermissionSetupStep.locationAlways:
        return t('Dispatch needs your location on the Live Map while you are Online, even when the screen is off.\n\n'
            'On the next screen: tap Permissions → Location → Allow all the time.');
      case PermissionSetupStep.doNotDisturb:
        return t('Urgent job alarms should ring even when Do Not Disturb is on.\n\n'
            'On the next screen: turn on access for Sanad Technician.');
      case PermissionSetupStep.fullScreenAlerts:
        return t('New jobs can pop up over the lock screen so you see them immediately.\n\n'
            'On the next screen: allow full-screen notifications for this app.');
      case PermissionSetupStep.battery:
        return t('Some phones stop background apps and hide alerts. Unrestricted battery lets the app stay online reliably.\n\n'
            'On the next screen: tap Allow or Unrestricted.');
    }
  }

  String get actionLabel {
    switch (this) {
      case PermissionSetupStep.notifications:
        return t('Allow notifications');
      case PermissionSetupStep.locationAlways:
        return t('Continue');
      case PermissionSetupStep.doNotDisturb:
        return t('Open settings');
      case PermissionSetupStep.fullScreenAlerts:
        return t('Continue');
      case PermissionSetupStep.battery:
        return t('Allow unrestricted');
    }
  }

  bool get opensExternalSettings {
    switch (this) {
      case PermissionSetupStep.locationAlways:
      case PermissionSetupStep.doNotDisturb:
      case PermissionSetupStep.fullScreenAlerts:
      case PermissionSetupStep.battery:
      // After two refusals the only way left is the app's settings page.
      case PermissionSetupStep.notifications:
        return true;
    }
  }
}

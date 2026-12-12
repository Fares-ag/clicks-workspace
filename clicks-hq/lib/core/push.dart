import 'dart:async';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart' show Color;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'config.dart';
import 'format.dart';

/// Must be a top-level function: runs when a push arrives with the app closed.
@pragma('vm:entry-point')
Future<void> hqBackgroundPush(RemoteMessage message) async {
  // The system shows notification pushes itself; nothing else to do.
}

/// Pushes: the phone's token goes to the server (POST /super/devices), the
/// server decides what to send. Without Firebase settings in the build the
/// app simply runs without pushes and says so in Settings.
class Push {
  Push(this.api);
  final Api api;

  bool available = false;
  String? deviceId;
  StreamSubscription<String>? _refreshing;
  final _taps = StreamController<Json>.broadcast();

  /// A push the person tapped: {type: alert|summary, kind, country, severity}.
  Stream<Json> get taps => _taps.stream;

  final _local = FlutterLocalNotificationsPlugin();

  static const urgent = AndroidNotificationChannel(
    'hq_urgent',
    'Urgent alerts',
    description: 'An SOS waiting, no technician online, a country far below its usual day.',
    importance: Importance.max,
  );
  static const updates = AndroidNotificationChannel(
    'hq_updates',
    'Updates and morning summary',
    description: 'Things to look at, every 30 minutes at most, and the morning summary.',
    importance: Importance.defaultImportance,
  );

  Future<void> init() async {
    if (!Config.pushConfigured) return;
    try {
      await Firebase.initializeApp(
        options: const FirebaseOptions(
          apiKey: Config.fbApiKey,
          appId: Config.fbAppId,
          messagingSenderId: Config.fbSenderId,
          projectId: Config.fbProjectId,
        ),
      );
      FirebaseMessaging.onBackgroundMessage(hqBackgroundPush);
      await _local.initialize(
        const InitializationSettings(android: AndroidInitializationSettings('@drawable/ic_stat_qtree'), iOS: DarwinInitializationSettings()),
        onDidReceiveNotificationResponse: (r) => _taps.add({'type': r.payload ?? 'alert'}),
      );
      final android = _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      await android?.createNotificationChannel(urgent);
      await android?.createNotificationChannel(updates);

      // In the foreground the system shows nothing by itself: show it here.
      FirebaseMessaging.onMessage.listen((m) {
        final n = m.notification;
        if (n == null) return;
        final isUrgent = m.data['severity'] == 'urgent';
        final channel = isUrgent ? urgent : updates;
        _local.show(
          m.hashCode,
          n.title,
          n.body,
          NotificationDetails(
            android: AndroidNotificationDetails(
              channel.id,
              channel.name,
              importance: channel.importance,
              priority: isUrgent ? Priority.max : Priority.defaultPriority,
              color: const Color(0xFF0A3344),
            ),
          ),
          payload: m.data['type']?.toString() ?? 'alert',
        );
      });
      FirebaseMessaging.onMessageOpenedApp.listen((m) => _taps.add(Json.from(m.data)));
      final first = await FirebaseMessaging.instance.getInitialMessage();
      if (first != null) scheduleMicrotask(() => _taps.add(Json.from(first.data)));
      available = true;
      deviceId = (await SharedPreferences.getInstance()).getString('deviceId');
    } catch (e) {
      debugPrint('push off: $e');
      available = false;
    }
  }

  /// Asks the person (Android 13+ and iPhone), then tells the server.
  Future<bool> enable() async {
    if (!available) return false;
    final perm = await FirebaseMessaging.instance.requestPermission(alert: true, badge: true, sound: true);
    if (perm.authorizationStatus == AuthorizationStatus.denied) return false;
    return register();
  }

  Future<bool> register() async {
    if (!available) return false;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token == null) return false;
      final res = await api.post('/super/devices', {
        'token': token,
        'platform': Platform.isIOS ? 'ios' : 'android',
        'model': Platform.operatingSystemVersion,
        'appVersion': Config.appVersion,
      });
      final id = (res is Map ? (res['device'] ?? res) : const {}) as Map;
      deviceId = '${id['id'] ?? id['_id'] ?? ''}';
      if (deviceId!.isNotEmpty) (await SharedPreferences.getInstance()).setString('deviceId', deviceId!);
      // One listener for the life of the app, however often this runs.
      _refreshing ??= FirebaseMessaging.instance.onTokenRefresh.listen((_) => register());
      return true;
    } catch (e) {
      debugPrint('push register failed: $e');
      return false;
    }
  }

  /// Before sign-out: stop pushes to this phone.
  Future<void> forget() async {
    final id = deviceId;
    if (id == null || id.isEmpty) return;
    try {
      await api.delete('/super/devices/$id');
    } catch (_) {}
    deviceId = null;
    (await SharedPreferences.getInstance()).remove('deviceId');
    if (available) {
      try {
        await FirebaseMessaging.instance.deleteToken();
      } catch (_) {}
    }
  }
}

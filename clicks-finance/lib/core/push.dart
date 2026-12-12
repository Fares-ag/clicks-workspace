import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart' show Color;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'config.dart';
import 'json.dart';

/// Must be a top-level function: runs when an alert arrives with the app
/// closed. The system shows the notification itself; nothing else to do.
@pragma('vm:entry-point')
Future<void> financeBackgroundPush(RemoteMessage message) async {}

/// Alerts. The phone's token goes to the server (POST /finance/devices) and
/// the server decides what to send: a new money request, a Fawran package
/// sale to confirm, a refund to approve (refunds only to finance admins).
/// Each alert carries {type, id}: tapping it opens that item.
///
/// Without Firebase settings in the build the app runs without alerts and
/// says so under More.
class Push extends ChangeNotifier {
  Push(this.api);
  final Api api;

  /// Firebase is set up in this build and started.
  bool available = false;

  /// The person allowed notifications; null until asked.
  bool? allowed;

  String? deviceId;

  /// Which alerts this phone gets: {money_requests, package_sales, refunds}.
  Json prefs = const {'money_requests': true, 'package_sales': true, 'refunds': true};

  StreamSubscription<String>? _tokenTurns;
  final _taps = StreamController<Json>.broadcast();
  final _arrived = StreamController<Json>.broadcast();

  /// An alert the person tapped: {type: money_request|package_sale|refund, id}.
  Stream<Json> get taps => _taps.stream;

  /// The last tapped alert, until the tab bar has opened it (the app may
  /// have been started by the tap, before the tab bar was there).
  Json? pending;

  void _tapped(Json data) {
    if (data.isEmpty) return;
    pending = data;
    _taps.add(data);
  }

  /// The tab bar has opened [pending].
  Json? takePending() {
    final p = pending;
    pending = null;
    return p;
  }

  /// An alert that arrived while the app was open (the figures are stale).
  Stream<Json> get arrived => _arrived.stream;

  final _local = FlutterLocalNotificationsPlugin();

  static const channel = AndroidNotificationChannel(
    'finance_alerts',
    'Finance alerts',
    description: 'Money requests, package sales to confirm and refunds to approve.',
    importance: Importance.high,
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
      FirebaseMessaging.onBackgroundMessage(financeBackgroundPush);
      await _local.initialize(
        const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher'), iOS: DarwinInitializationSettings()),
        onDidReceiveNotificationResponse: (r) => _tapped(_payload(r.payload)),
      );
      await _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.createNotificationChannel(channel);

      // In the foreground the system shows nothing by itself: show it here.
      FirebaseMessaging.onMessage.listen((m) {
        final data = Json.from(m.data);
        _arrived.add(data);
        final n = m.notification;
        if (n == null) return;
        _local.show(
          m.hashCode,
          n.title,
          n.body,
          NotificationDetails(
            android: AndroidNotificationDetails(
              channel.id,
              channel.name,
              channelDescription: channel.description,
              importance: Importance.high,
              priority: Priority.high,
              color: const Color(0xFF981F1F),
            ),
            iOS: const DarwinNotificationDetails(),
          ),
          payload: jsonEncode(data),
        );
      });
      FirebaseMessaging.onMessageOpenedApp.listen((m) => _tapped(Json.from(m.data)));
      final first = await FirebaseMessaging.instance.getInitialMessage();
      if (first != null) _tapped(Json.from(first.data));
      final launch = await _local.getNotificationAppLaunchDetails();
      if (launch?.didNotificationLaunchApp == true) {
        final payload = launch!.notificationResponse?.payload;
        _tapped(_payload(payload));
      }
      final settings = await FirebaseMessaging.instance.getNotificationSettings();
      allowed = switch (settings.authorizationStatus) {
        AuthorizationStatus.authorized || AuthorizationStatus.provisional => true,
        AuthorizationStatus.denied => false,
        _ => null,
      };
      available = true;
      deviceId = (await SharedPreferences.getInstance()).getString('deviceId');
    } catch (e) {
      debugPrint('alerts off: $e');
      available = false;
    }
    notifyListeners();
  }

  static Json _payload(String? raw) {
    if (raw == null || raw.isEmpty) return const {};
    try {
      return (jsonDecode(raw) as Object?).map;
    } catch (_) {
      return const {};
    }
  }

  /// Asks the person (Android 13+ and iPhone), then tells the server.
  Future<bool> enable(String language) async {
    if (!available) return false;
    final perm = await FirebaseMessaging.instance.requestPermission(alert: true, badge: true, sound: true);
    allowed = perm.authorizationStatus != AuthorizationStatus.denied;
    notifyListeners();
    if (allowed != true) return false;
    return register(language);
  }

  /// Tells the server about this phone (or brings it up to date). Runs on
  /// every start once alerts are allowed.
  Future<bool> register(String language) async {
    if (!available) return false;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token == null) return false;
      final device = (await api.post('/finance/devices', {
        'token': token,
        'platform': Platform.isIOS ? 'ios' : 'android',
        'model': Platform.operatingSystemVersion,
        'appVersion': Config.appVersion,
        'language': language,
      })).map;
      _take(device);
      // One listener for the life of the app, however often this runs.
      _tokenTurns ??= FirebaseMessaging.instance.onTokenRefresh.listen((_) => register(language));
      return true;
    } catch (e) {
      debugPrint('alerts: register failed: $e');
      return false;
    }
  }

  void _take(Json device) {
    final id = device['id'].str();
    if (id.isNotEmpty) {
      deviceId = id;
      SharedPreferences.getInstance().then((p) => p.setString('deviceId', id));
    }
    if (device['prefs'] is Map) prefs = device['prefs'].map;
    notifyListeners();
  }

  /// Which alerts this phone gets, e.g. {refunds: false}.
  Future<void> setPrefs(Json changes) async {
    final id = deviceId;
    if (id == null || id.isEmpty) throw ApiError('This phone is not set up for alerts yet.', status: 400);
    final before = prefs;
    prefs = {...prefs, ...changes};
    notifyListeners();
    try {
      _take((await api.patch('/finance/devices/$id/prefs', changes)).map);
    } catch (_) {
      prefs = before;
      notifyListeners();
      rethrow;
    }
  }

  /// Alerts arrive in the language the app is in.
  Future<void> setLanguage(String language) async {
    final id = deviceId;
    if (!available || id == null || id.isEmpty) return;
    try {
      await api.patch('/finance/devices/$id/prefs', {'language': language});
    } catch (_) {
      /* the next start registers again with the language */
    }
  }

  /// Before sign-out: stop alerts to this phone.
  Future<void> forget() async {
    final id = deviceId;
    if (id != null && id.isNotEmpty) {
      try {
        await api.delete('/finance/devices/$id');
      } catch (_) {}
    }
    deviceId = null;
    prefs = const {'money_requests': true, 'package_sales': true, 'refunds': true};
    (await SharedPreferences.getInstance()).remove('deviceId');
    if (available) {
      try {
        await FirebaseMessaging.instance.deleteToken();
      } catch (_) {}
    }
    notifyListeners();
  }

  @visibleForTesting
  void tap(Json data) => _tapped(data);

  @visibleForTesting
  void arrive(Json data) => _arrived.add(data);
}

import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart' show kDebugMode, kIsWeb;
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import '../api/dio_helper.dart';
import '../api/end_points.dart';

/// SOS: loud, vibrates, shows on the lock screen.
const String kSosChannelId = 'sanad_dispatch_sos_v1';

/// Bookings, leads and job news.
const String kDispatchChannelId = 'sanad_dispatch_alerts_v1';

/// The channel the server names on its dispatch pushes (fcmService.js
/// ADMIN_DISPATCH_CHANNEL). Android shows a push on a channel the app never
/// made at low priority in "Miscellaneous", so it is made here.
const String kServerDispatchChannelId = 'clicks_admin_dispatch_v1';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print('[DispatchNotif] $msg');
  }
}

/// Push from the server while the app is closed or in the background.
@pragma('vm:entry-point')
Future<void> adminFirebaseBackgroundHandler(RemoteMessage message) async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await Firebase.initializeApp();
  } catch (_) {}
  // A push that carries its own notification block is shown by Android
  // itself; only data-only pushes need drawing here.
  if (message.notification != null) return;
  // This runs in its own isolate: the plugin must be set up here too.
  await AdminNotificationService._local.initialize(
    const InitializationSettings(
      android: AndroidInitializationSettings('@drawable/ic_stat_sanad'),
      iOS: DarwinInitializationSettings(),
    ),
  );
  await AdminNotificationService.showFromRemoteData(message.data);
}

class AdminNotificationService {
  AdminNotificationService._();
  static final AdminNotificationService instance = AdminNotificationService._();

  static final FlutterLocalNotificationsPlugin _local =
      FlutterLocalNotificationsPlugin();

  /// True when Firebase started (the app was built with google-services.json).
  bool pushAvailable = false;
  bool _initialized = false;
  bool _appInForeground = true;
  String? _lastToken;

  bool get isForeground => _appInForeground;

  /// Called with the payload of a tapped notification
  /// (`type|id|leadId`, or the push's own `type`).
  void Function(String payload)? onOpened;

  /// A tap that launched the app before anyone listened.
  String? pendingOpen;

  void setForeground(bool value) => _appInForeground = value;

  Future<void> init() async {
    if (_initialized || kIsWeb) return;
    _initialized = true;

    await _local.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings('@drawable/ic_stat_sanad'),
        iOS: DarwinInitializationSettings(),
      ),
      onDidReceiveNotificationResponse: (response) {
        final payload = response.payload;
        if (payload != null && payload.isNotEmpty) _open(payload);
      },
    );
    final launch = await _local.getNotificationAppLaunchDetails();
    final launchPayload = launch?.notificationResponse?.payload;
    if ((launch?.didNotificationLaunchApp ?? false) &&
        launchPayload != null &&
        launchPayload.isNotEmpty) {
      pendingOpen = launchPayload;
    }

    if (Platform.isAndroid) {
      final android =
          _local
              .resolvePlatformSpecificImplementation<
                AndroidFlutterLocalNotificationsPlugin
              >();
      await android?.createNotificationChannel(
        const AndroidNotificationChannel(
          kSosChannelId,
          'SOS alerts',
          description: 'A customer needs help now',
          importance: Importance.max,
          playSound: true,
          enableVibration: true,
        ),
      );
      await android?.createNotificationChannel(
        const AndroidNotificationChannel(
          kDispatchChannelId,
          'Dispatch alerts',
          description: 'Bookings, leads and job updates',
          importance: Importance.high,
        ),
      );
      await android?.createNotificationChannel(
        const AndroidNotificationChannel(
          kServerDispatchChannelId,
          'SOS and bookings (while closed)',
          description: 'New SOS and bookings when the app is not open',
          importance: Importance.max,
          playSound: true,
          enableVibration: true,
        ),
      );
    }

    try {
      await Firebase.initializeApp();
      pushAvailable = true;
    } catch (e) {
      _log('Firebase not set up in this build, push off: $e');
      return;
    }

    FirebaseMessaging.onMessage.listen((message) async {
      // In the front the live connection already shows a pop-up.
      if (_appInForeground) return;
      await showFromRemoteData(message.data);
    });
    FirebaseMessaging.onMessageOpenedApp.listen((message) {
      _open(_payloadFromData(message.data));
    });
    final initial = await FirebaseMessaging.instance.getInitialMessage();
    if (initial != null) pendingOpen = _payloadFromData(initial.data);

    FirebaseMessaging.instance.onTokenRefresh.listen(_registerToken);
  }

  void _open(String payload) {
    final handler = onOpened;
    if (handler == null) {
      pendingOpen = payload;
    } else {
      handler(payload);
    }
  }

  /// Ask for permission (Android 13+) and send this phone's token.
  Future<void> registerAfterLogin() async {
    if (Platform.isAndroid) {
      try {
        await _local
            .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin
            >()
            ?.requestNotificationsPermission();
      } catch (_) {}
    }
    if (!pushAvailable) return;
    try {
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(alert: true, badge: true, sound: true);
      final token = await messaging.getToken();
      if (token != null) await _registerToken(token);
    } catch (e) {
      _log('FCM register failed: $e');
    }
  }

  Future<void> clearToken() async {
    if (!pushAvailable) return;
    try {
      await DioHelper.deleteData(
        url: EndPoints.fcmToken,
        data: _lastToken == null ? null : {'fcm_token': _lastToken},
      );
      await FirebaseMessaging.instance.deleteToken();
    } catch (e) {
      _log('FCM clear failed: $e');
    }
  }

  Future<void> _registerToken(String token) async {
    _lastToken = token;
    final res = await DioHelper.putData(
      url: EndPoints.fcmToken,
      data: {'fcm_token': token, 'platform': Platform.operatingSystem},
    );
    _log('FCM token upload: ${res.statusCode}');
  }

  static bool _isSosType(String type) => type.toLowerCase().contains('sos');

  static String _payloadFromData(Map<String, dynamic> data) {
    final type = (data['type'] ?? '').toString();
    final id =
        (data['sos_id'] ??
                data['job_id'] ??
                data['service_request_id'] ??
                data['lead_id'] ??
                data['id'] ??
                '')
            .toString();
    final lead = (data['lead_id'] ?? '').toString();
    return '$type|$id|$lead';
  }

  static Future<void> showFromRemoteData(Map<String, dynamic> data) async {
    final type = data['type']?.toString() ?? '';
    final title =
        data['title']?.toString() ??
        (_isSosType(type) ? 'New SOS' : 'Sanad Admin');
    final body = data['body']?.toString() ?? 'Tap to open';
    await _show(
      title: title,
      body: body,
      payload: _payloadFromData(data),
      urgent: _isSosType(type),
    );
  }

  Future<void> showLocal({
    required String title,
    required String body,
    String? payload,
    bool urgent = false,
    String? tag,
  }) {
    return _show(
      title: title,
      body: body,
      payload: payload,
      urgent: urgent,
      tag: tag,
    );
  }

  static Future<void> _show({
    required String title,
    required String body,
    String? payload,
    bool urgent = false,
    String? tag,
  }) async {
    if (kIsWeb) return;
    final details = NotificationDetails(
      android: AndroidNotificationDetails(
        urgent ? kSosChannelId : kDispatchChannelId,
        urgent ? 'SOS alerts' : 'Dispatch alerts',
        importance: urgent ? Importance.max : Importance.high,
        priority: urgent ? Priority.max : Priority.high,
        category:
            urgent
                ? AndroidNotificationCategory.alarm
                : AndroidNotificationCategory.message,
        tag: tag,
        visibility: NotificationVisibility.public,
        ticker: title,
        color: const Color(0xFF981F1F),
      ),
    );
    final id =
        tag == null
            ? DateTime.now().millisecondsSinceEpoch ~/ 1000
            : tag.hashCode & 0x7fffffff;
    try {
      await _local.show(id, title, body, details, payload: payload);
    } catch (e) {
      _log('show failed: $e');
    }
  }
}

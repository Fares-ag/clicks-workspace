import 'dart:convert';
import 'dart:io' show Platform;
import 'dart:isolate';
import 'dart:typed_data';
import 'dart:ui' show IsolateNameServer, PlatformDispatcher;

import 'package:dio/dio.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart' show kDebugMode, kIsWeb, visibleForTesting;
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_ringtone_player/flutter_ringtone_player.dart';

import '../api/end_points/end_points.dart';
import '../helper/cache_helper.dart';
import '../l10n/tr.dart';
import '../../firebase_options.dart';
import 'urgent_alarm_volume.dart';
import '../../features/job_papers/logic/papers_events.dart';
import '../../features/money_requests/logic/money_request_events.dart';
import '../../features/package_sales/logic/package_sale_events.dart';

/// Bumped channel id when sound / insistent behavior changes (Android channels
/// are immutable after first create). v5 (28 Nov 2026): Sanad's own new-job
/// sound.
const String kJobUrgentChannelId = 'clicks_job_urgent_v5';

/// Earlier urgent channels, removed so the phone's settings list one alarm
/// channel. A push that still names one of them (a server not yet updated)
/// then lands on the app's default channel from the manifest, which is
/// [kJobUrgentChannelId], so it rings with the new sound and is cleared as a
/// push copy like any other.
const List<String> kOldJobUrgentChannelIds = <String>[
  'clicks_job_urgent_v1',
  'clicks_job_urgent_v2',
  'clicks_job_urgent_v3',
  'clicks_job_urgent_v4',
];

/// The same alert on a channel with no sound of its own: used while the
/// app's alarm is ringing, so one job makes one sound.
const String kJobUrgentQuietChannelId = 'clicks_job_urgent_quiet_v1';

/// Must match the server's reassign push (fcmService.js).
const String kJobUpdatesChannelId = 'clicks_job_updates_v1';
const String kAcceptJobActionId = 'accept_job';
const int kJobAssignedNotifId = 42001;
const String kPendingJobIdKey = 'pending_fcm_job_id';
const String kAcceptedFromNotifJobIdKey = 'accepted_from_notif_job_id';
const String kAcceptNotifFailedKey = 'accept_notif_failed_message';
/// Set only when the technician pressed Accept on the alert itself. The app
/// retries that accept when it opens; it must never accept a job just because
/// an alert for it arrived.
const String kAcceptRequestedJobIdKey = 'accept_requested_job_id';
/// Job ids whose urgent alarm was dismissed (accept/cancel). Cleared when the
/// same job is assigned again so a legitimate re-dispatch still alerts.
const String kHandledAlarmJobIdsKey = 'handled_alarm_job_ids';
const int _kMaxHandledAlarmJobIds = 32;

/// job id -> assigned_at of the last alert for it (see _forgetIfAssignedAgain).
const String kAlertAssignedAtKey = 'alert_assigned_at_by_job';

/// Android Notification.FLAG_INSISTENT — sound/vibration repeats until cancel.
const int kInsistentFlag = 4;

/// A push is handled in its own Dart isolate, and so is the alert's Accept
/// button. Each has its own ringtone player and its own copy of saved values,
/// so they talk through these named ports: "stop" silences a ringtone another
/// isolate started; `accepted:<jobId>` tells the open app a job was accepted
/// from the alert.
const String _kMainIsolatePort = 'clicks_job_alert_main';
const String _kPushIsolatePort = 'clicks_job_alert_push';

bool _isQaOnlyJobId(String jobId) =>
    jobId.startsWith('qa-live-') || jobId.startsWith('qa-bg-');

/// What to do with the alert in the notification list when a job rings.
class JobAlertPlan {
  const JobAlertPlan({
    required this.post,
    required this.clearFirst,
    required this.quiet,
  });

  /// Put the alert in the notification list.
  final bool post;

  /// Take down the alert already there first.
  final bool clearFirst;

  /// Post the alert without a sound of its own: the alarm is ringing.
  final bool quiet;
}

/// One job, one alert and one sound.
///
/// The sound is the app's looping alarm, in every case. The alert's own
/// sound cannot be relied on: Android cuts it off as soon as the lock screen
/// lights up or the alert's full-screen view opens, which left a waiting job
/// silent (phone test, 23 Nov). So the alarm always rings, and the alert is
/// posted quiet while it does. The alert only makes a sound of its own when
/// the alarm could not start.
///
/// With the app on screen nothing is posted, and an alert left up by a push
/// is taken down: the app shows the waiting job itself.
///
/// An alert already up for another job is taken down before the new one is
/// posted. Changing it in place did not wake a locked screen; a newly posted
/// alert does.
JobAlertPlan planJobAlert({
  required bool appOnScreen,
  required bool alertOnDisplay,
  required bool sameJob,
  required bool alarmRinging,
}) {
  if (appOnScreen) {
    return JobAlertPlan(post: false, clearFirst: alertOnDisplay, quiet: true);
  }
  if (alertOnDisplay && sameJob) {
    // Already up for this job. Posting it again would buzz and pop again.
    return const JobAlertPlan(post: false, clearFirst: false, quiet: true);
  }
  return JobAlertPlan(
    post: true,
    clearFirst: alertOnDisplay,
    quiet: alarmRinging,
  );
}

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print('[JobNotif] $msg');
  }
}

/// The push finance's answer to a money request comes as.
const String kMoneyRequestPushType = 'money_request_updated';

/// The push a package sale's news comes as (paid, ran out, finance's answer).
const String kPackageSalePushType = 'package_sale_updated';

/// Top-level FCM background handler (must be entry-point).
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  WidgetsFlutterBinding.ensureInitialized();
  JobNotificationService.instance._listenToOtherIsolates(_kPushIsolatePort);
  try {
    await FirebaseBootstrap.initialize();
  } catch (e) {
    _log('background Firebase init failed (continuing with local notif): $e');
  }
  final type = message.data['type']?.toString() ?? '';
  // Finance answered a money request: the phone shows the push itself (it
  // carries a notification). Nothing to ring, nothing to wake.
  if (type == kMoneyRequestPushType || type == kPackageSalePushType) return;
  if (PapersEvents.isMine(type)) return;
  if (type == 'job_reassigned' || type == 'job_cancelled') {
    // The job is no longer this technician's. With the app closed its alert
    // stayed up, still offering Accept for a job that had gone elsewhere.
    await JobNotificationService.instance
        .clearAlertIfFor(message.data['job_id']?.toString() ?? '');
    return;
  }
  await JobNotificationService.showUrgentJobFromBackground(message.data);
}

/// Urgent job assignment notifications (FCM + local channel).
///
/// Graceful no-op when Firebase / google-services.json is missing (Android) or
/// GoogleService-Info.plist is missing (iOS) — see ios/Runner/README-FIREBASE.md.
class JobNotificationService {
  JobNotificationService._();
  static final JobNotificationService instance = JobNotificationService._();

  final FlutterLocalNotificationsPlugin _local =
      FlutterLocalNotificationsPlugin();

  bool enabled = false;
  bool _initialized = false;

  /// Local notifications are set up in this isolate.
  bool _localReady = false;

  /// The push token reached the server during this run of the app.
  bool _tokenRegistered = false;

  /// Set while the old push address is being dropped. Registering waits for
  /// it, so a quick sign-in cannot register the address that is about to go.
  Future<void>? _droppingToken;
  String? _isolatePortName;
  bool _appInForeground = true;
  bool _tokenRefreshWired = false;
  bool _alarmPlaying = false;
  String? _activeAlarmJobId;
  final Set<String> _handledAlarmJobIds = <String>{};
  bool _handledAlarmJobIdsLoaded = false;

  /// Optional UI hook after Accept action or notification tap.
  void Function(String jobId)? onJobAcceptedFromNotification;
  void Function(String jobId)? onNotificationOpened;
  void Function(Map<String, dynamic> data)? onForegroundJobAssigned;
  void Function(String jobId, String message)? onJobAcceptFromNotificationFailed;

  void setForeground(bool value) {
    final cameToFront = value && !_appInForeground;
    _appInForeground = value;
    if (cameToFront && _localReady) {
      // ignore: discarded_futures
      _takeOverFromAlert();
    }
  }

  /// The app has come to the front and shows the waiting job itself. Left in
  /// place, the alert stays pinned over the top of every screen until the job
  /// is accepted. The alarm carries on (and starts, if only the alert was
  /// making a sound).
  Future<void> _takeOverFromAlert() async {
    final wasRinging = await _ownAlertOnDisplay();
    try {
      await _local.cancel(kJobAssignedNotifId);
    } catch (_) {}
    await _clearPushCopies();
    if (!wasRinging || !_appInForeground) return;
    var id = _activeAlarmJobId;
    if (id == null || id.isEmpty) {
      // The alert was posted by a push, in another isolate.
      await _ensureHandledAlarmJobIdsLoaded();
      id = CacheHelper.get(kPendingJobIdKey)?.toString();
    }
    if (id == null || id.isEmpty) return;
    await startInsistentAlarm(jobId: id);
  }

  /// This app's own job alert is in the notification list.
  Future<bool> _ownAlertOnDisplay() async {
    if (kIsWeb) return false;
    try {
      final active = await _local.getActiveNotifications();
      return active.any((n) => n.id == kJobAssignedNotifId && n.tag == null);
    } catch (_) {
      return false;
    }
  }

  /// A job push also carries a plain notification, which Android posts by
  /// itself when the app is not on screen. Next to this app's own alert the
  /// same job showed twice and its sound played over the alarm. Only called
  /// once the app's alert is up or the app is on screen, so a phone where the
  /// app's alert cannot be posted still keeps the plain one.
  ///
  /// [settle] looks again shortly after: the plain one can land a moment
  /// after the alert.
  Future<void> _clearPushCopies({bool settle = false}) async {
    if (kIsWeb || !Platform.isAndroid) return;
    for (final wait in settle ? const [0, 1200, 2500] : const [0]) {
      if (wait > 0) await Future<void>.delayed(Duration(milliseconds: wait));
      try {
        final active = await _local.getActiveNotifications();
        for (final n in active) {
          // The server tags each job push with the job id. Match that too:
          // Android 7 reports no channel, and a push that landed before this
          // build created its channel sits on Android's fallback channel.
          final taggedJob =
              RegExp(r'^[0-9a-f]{24}$').hasMatch((n.tag ?? '').trim());
          if (n.channelId != kJobUrgentChannelId && !taggedJob) continue;
          if (n.id == kJobAssignedNotifId && n.tag == null) continue;
          await _local.cancel(n.id ?? 0, tag: n.tag);
        }
      } catch (_) {}
    }
  }

  Future<void> init() async {
    if (_initialized) return;
    _initialized = true;

    if (kIsWeb) {
      _log('web — FCM disabled');
      return;
    }

    // Before Firebase, and not depending on it: a job that arrives over the
    // live connection while the app is in the background must still be able
    // to post its alert on a phone or build where push is unavailable.
    await _initLocalNotifications();
    _listenToOtherIsolates(_kMainIsolatePort);

    try {
      await FirebaseBootstrap.initialize();
    } catch (e) {
      _log('Firebase.initializeApp failed (missing platform config?): $e');
      enabled = false;
      return;
    }

    enabled = true;

    // Registered in main() before any await — do not register again here.

    FirebaseMessaging.onMessage.listen((message) async {
      final type = message.data['type']?.toString() ?? '';
      if (type == kMoneyRequestPushType) {
        // The app is open: the money screens read again and a short notice
        // says what finance did (once, though the live connection usually
        // brings the same news).
        MoneyRequestEvents.receive(message.data);
        return;
      }
      if (type == kPackageSalePushType) {
        PackageSaleEvents.receive(message.data);
        return;
      }
      if (PapersEvents.isMine(type)) {
        PapersEvents.receive(message.data);
        return;
      }
      if (type.isNotEmpty && type != 'job_assigned') return;

      if (_appInForeground) {
        final jobId = message.data['job_id']?.toString() ?? '';
        if (jobId.isNotEmpty) {
          await CacheHelper.save(kPendingJobIdKey, jobId);
        }
        onForegroundJobAssigned?.call(
          Map<String, dynamic>.from(message.data),
        );
        // Keep beeping in-app until Accept (modal may also be visible).
        await showFromRemoteData(message.data);
        _log('foreground FCM job_assigned → insistent alert');
        return;
      }
      await showFromRemoteData(message.data);
    });

    FirebaseMessaging.onMessageOpenedApp.listen((message) {
      if (message.data['type']?.toString() == kMoneyRequestPushType) {
        MoneyRequestEvents.receive(message.data, notice: false);
        MoneyRequestEvents.open(MoneyRequestEvents.requestIdOf(message.data));
        return;
      }
      if (message.data['type']?.toString() == kPackageSalePushType) {
        PackageSaleEvents.receive(message.data, notice: false);
        PackageSaleEvents.open(PackageSaleEvents.saleIdOf(message.data));
        return;
      }
      if (PapersEvents.isMine(message.data['type'])) {
        // Before job_id is looked at: that job is finished, not a new one.
        PapersEvents.receive(message.data, notice: false);
        PapersEvents.open(message.data);
        return;
      }
      final jobId = message.data['job_id']?.toString();
      if (jobId != null && jobId.isNotEmpty) {
        CacheHelper.save(kPendingJobIdKey, jobId);
        onNotificationOpened?.call(jobId);
        // Hybrid FCM may show a system tray notification first; upgrade to
        // the full insistent alarm channel when the tech opens the app.
        showFromRemoteData(message.data, fromBackground: true);
      }
    });

    final initial = await FirebaseMessaging.instance.getInitialMessage();
    if (initial != null &&
        initial.data['type']?.toString() == kMoneyRequestPushType) {
      // Opened from a money push while the app was closed: the request opens
      // once the signed-in app is on screen.
      MoneyRequestEvents.openLater(MoneyRequestEvents.requestIdOf(initial.data));
    } else if (initial != null &&
        initial.data['type']?.toString() == kPackageSalePushType) {
      PackageSaleEvents.openLater(PackageSaleEvents.saleIdOf(initial.data));
    } else if (initial != null && PapersEvents.isMine(initial.data['type'])) {
      PapersEvents.openLater(initial.data);
    } else if (initial != null) {
      final jobId = initial.data['job_id']?.toString();
      if (jobId != null && jobId.isNotEmpty) {
        await CacheHelper.save(kPendingJobIdKey, jobId);
        // Not awaited: this runs before the first frame, and the app must
        // open even if the alert cannot be shown.
        // ignore: discarded_futures
        showFromRemoteData(initial.data, fromBackground: true);
      }
    }

    if (!kIsWeb && Platform.isAndroid) {
      await FirebaseMessaging.instance
          .setForegroundNotificationPresentationOptions(
        alert: false,
        badge: false,
        sound: false,
      );
    } else if (!kIsWeb && Platform.isIOS) {
      await FirebaseMessaging.instance
          .setForegroundNotificationPresentationOptions(
        alert: true,
        badge: true,
        sound: true,
      );
    }

    _wireTokenRefresh();

    _log('initialized');
  }

  void _wireTokenRefresh() {
    if (_tokenRefreshWired) return;
    _tokenRefreshWired = true;
    FirebaseMessaging.instance.onTokenRefresh.listen((newToken) async {
      _log('FCM token refreshed');
      await _postFcmTokenToBackend(newToken);
    });
  }

  Future<void> _ensureIosApnsToken() async {
    if (kIsWeb || !Platform.isIOS) return;
    try {
      var apns = await FirebaseMessaging.instance.getAPNSToken();
      if (apns != null && apns.isNotEmpty) return;
      for (var i = 0; i < 6; i++) {
        await Future.delayed(const Duration(milliseconds: 500));
        apns = await FirebaseMessaging.instance.getAPNSToken();
        if (apns != null && apns.isNotEmpty) {
          _log('APNS token ready');
          return;
        }
      }
      _log('APNS token not available yet');
    } catch (e) {
      _log('APNS token check failed: $e');
    }
  }

  Future<void> _postFcmTokenToBackend(String fcmToken) async {
    final authToken = CacheHelper.getAuthToken();
    if (authToken == null || authToken.isEmpty) return;
    try {
      await Dio(
        BaseOptions(
          baseUrl: EndPoints.baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 15),
          headers: {
            'Authorization': 'Bearer $authToken',
            'Accept': 'application/json',
            'Content-Type': 'application/json',
          },
        ),
      ).post(EndPoints.fcmToken, data: {'fcm_token': fcmToken});
      _tokenRegistered = true;
      _log('FCM token registered with backend');
    } catch (e) {
      _log('FCM backend register failed: $e');
    }
  }

  Future<void> requestPermissions() async {
    if (!enabled) return;
    try {
      if (!kIsWeb && Platform.isIOS) {
        final ios = _local.resolvePlatformSpecificImplementation<
            IOSFlutterLocalNotificationsPlugin>();
        await ios?.requestPermissions(
          alert: true,
          badge: true,
          sound: true,
          critical: true,
        );
      }

      await FirebaseMessaging.instance.requestPermission(
        alert: true,
        badge: true,
        sound: true,
        criticalAlert: true,
      );

      if (!kIsWeb && Platform.isIOS) {
        await _ensureIosApnsToken();
      }

      final android = _local.resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin>();
      await android?.requestNotificationsPermission();
      await android?.requestFullScreenIntentPermission();
      // Required before bypassDnd channel can take effect on Android 6+.
      await android?.requestNotificationPolicyAccess();
    } catch (e) {
      _log('permission request failed: $e');
    }
  }

  /// Safe to call often: it does nothing once the token has reached the
  /// server in this run. It used to be tried once per app start, so one failed
  /// request left the phone without push alerts until the next restart.
  Future<void> registerTokenWithBackend() async {
    if (!enabled || _tokenRegistered) return;
    final token = CacheHelper.getAuthToken();
    if (token == null || token.isEmpty) return;

    try {
      final dropping = _droppingToken;
      if (dropping != null) await dropping;

      if (!kIsWeb && Platform.isIOS) {
        await _ensureIosApnsToken();
      }

      final fcm = await FirebaseMessaging.instance.getToken();
      if (fcm == null || fcm.isEmpty) {
        _log('no FCM token yet');
        return;
      }
      await _postFcmTokenToBackend(fcm);
    } catch (e) {
      _log('register token failed: $e');
    }
  }

  Future<void> clearTokenOnBackend() async {
    _tokenRegistered = false;
    final token = CacheHelper.getAuthToken();
    if (token == null || token.isEmpty) return;
    try {
      await Dio(
        BaseOptions(
          baseUrl: EndPoints.baseUrl,
          // Sign-out waits for this; never let a dead connection hold it.
          connectTimeout: const Duration(seconds: 5),
          receiveTimeout: const Duration(seconds: 5),
          headers: {
            'Authorization': 'Bearer $token',
            'Accept': 'application/json',
          },
        ),
      ).delete(EndPoints.fcmToken);
    } catch (_) {}
    await forgetDeviceToken();
  }

  /// Drops this phone's push address. The server is told on a normal
  /// sign-out, but that request cannot succeed when the session has expired
  /// or there is no connection, and the old address then kept delivering job
  /// alerts to a signed-out phone. Without the address nothing can arrive;
  /// the next sign-in gets a new one and registers it.
  Future<void> forgetDeviceToken() {
    _tokenRegistered = false;
    if (!enabled) return Future<void>.value();
    return _droppingToken ??= _dropDeviceToken();
  }

  Future<void> _dropDeviceToken() async {
    try {
      await FirebaseMessaging.instance
          .deleteToken()
          .timeout(const Duration(seconds: 5));
      _log('device push token dropped');
    } catch (e) {
      _log('device push token could not be dropped: $e');
    } finally {
      _droppingToken = null;
    }
  }

  /// The session ended without the technician signing out (it expired, or the
  /// account was signed in elsewhere): silence anything ringing and stop this
  /// phone receiving job alerts.
  Future<void> onSessionEnded() async {
    try {
      await cancelUrgentJobNotification(markHandled: false);
    } catch (_) {}
    await forgetDeviceToken();
  }

  Future<void> _initLocalNotifications() async {
    if (_localReady) return;
    try {
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      const iosInit = DarwinInitializationSettings(
        requestAlertPermission: false,
        requestBadgePermission: false,
        requestSoundPermission: false,
      );
      await _local.initialize(
        const InitializationSettings(android: androidInit, iOS: iosInit),
        onDidReceiveNotificationResponse: _onNotificationResponse,
        onDidReceiveBackgroundNotificationResponse:
            notificationActionBackground,
      );
      await _ensureChannel();
      _localReady = true;
      await _handleLaunchNotificationAction();
    } catch (e) {
      _log('local notifications init failed: $e');
    }
  }

  /// Listen for "stop" and "accepted" from the other isolates of this app.
  void _listenToOtherIsolates(String portName) {
    if (kIsWeb || _isolatePortName != null) return;
    try {
      final port = ReceivePort();
      IsolateNameServer.removePortNameMapping(portName);
      if (!IsolateNameServer.registerPortWithName(port.sendPort, portName)) {
        port.close();
        return;
      }
      _isolatePortName = portName;
      port.listen((message) {
        final text = message?.toString() ?? '';
        if (text == 'stop') {
          // ignore: discarded_futures
          _stopOwnRingtone();
        } else if (text.startsWith('accepted:')) {
          onJobAcceptedFromNotification?.call(text.substring(9));
        }
      });
    } catch (e) {
      _log('isolate port setup failed: $e');
    }
  }

  void _tellOtherIsolates(String message) {
    if (kIsWeb) return;
    for (final name in const [_kMainIsolatePort, _kPushIsolatePort]) {
      if (name == _isolatePortName) continue;
      try {
        IsolateNameServer.lookupPortByName(name)?.send(message);
      } catch (_) {}
    }
  }

  Future<void> _ensureChannel() async {
    final android = _local.resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin>();
    if (android == null) return;

    for (final old in kOldJobUrgentChannelIds) {
      try {
        await android.deleteNotificationChannel(old);
      } catch (_) {}
    }

    const channel = AndroidNotificationChannel(
      kJobUrgentChannelId,
      'Urgent jobs (alarm)',
      description: 'Repeating alarm until you accept a new job',
      importance: Importance.max,
      playSound: true,
      enableVibration: true,
      bypassDnd: true,
      sound: RawResourceAndroidNotificationSound('job_urgent'),
      audioAttributesUsage: AudioAttributesUsage.alarm,
    );
    await android.createNotificationChannel(channel);
    // The same alert without a sound of its own, for when the alarm rings.
    const quiet = AndroidNotificationChannel(
      kJobUrgentQuietChannelId,
      'Urgent jobs (alert)',
      description: 'Shows a new job on screen while the alarm rings',
      importance: Importance.max,
      playSound: false,
      enableVibration: true,
      bypassDnd: true,
    );
    await android.createNotificationChannel(quiet);
    // Notices about a job ("given to another technician"): the phone's normal
    // notification sound. Without it they landed on the default channel,
    // which is the new-job alarm, and played the whole 36-second alarm.
    const updates = AndroidNotificationChannel(
      kJobUpdatesChannelId,
      'Job updates',
      description: 'A job you had was changed, cancelled or given to someone else',
      importance: Importance.high,
      playSound: true,
      enableVibration: true,
    );
    await android.createNotificationChannel(updates);
  }

  /// Reads the saved list every time: the push isolate and the open app each
  /// keep their own copy in memory, and each used to overwrite the other's.
  Future<void> _ensureHandledAlarmJobIdsLoaded() async {
    try {
      if (_handledAlarmJobIdsLoaded) {
        await CacheHelper.reload();
      } else {
        await CacheHelper.init();
      }
    } catch (_) {}
    _handledAlarmJobIdsLoaded = true;
    _handledAlarmJobIds.clear();
    final raw = CacheHelper.get(kHandledAlarmJobIdsKey)?.toString() ?? '';
    if (raw.isEmpty) return;
    try {
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        for (final id in decoded) {
          final s = id?.toString() ?? '';
          if (s.isNotEmpty) _handledAlarmJobIds.add(s);
        }
      }
    } catch (_) {}
  }

  Future<void> _persistHandledAlarmJobIds() async {
    try {
      await CacheHelper.init();
    } catch (_) {}
    final ids = _handledAlarmJobIds.toList(growable: false);
    await CacheHelper.save(kHandledAlarmJobIdsKey, jsonEncode(ids));
  }

  /// Fresh assignment — allow alarm again even if this job id was handled before.
  Future<void> clearAlarmHandledForJob(String jobId) async {
    if (jobId.isEmpty) return;
    await _ensureHandledAlarmJobIdsLoaded();
    final accepted =
        CacheHelper.get(kAcceptedFromNotifJobIdKey)?.toString() ?? '';
    if (accepted == jobId) {
      await CacheHelper.remove(kAcceptedFromNotifJobIdKey);
    }
    if (!_handledAlarmJobIds.remove(jobId)) return;
    await _persistHandledAlarmJobIds();
  }

  /// A job id dealt with once can come back: the office reassigns it to
  /// someone else and later gives it back. Each alert remembers which
  /// assignment (assigned_at) it was for; a different one is a new job to
  /// ring for, not a late copy of the old one.
  Future<void> _forgetIfAssignedAgain(String jobId, String assignedAt) async {
    if (jobId.isEmpty || assignedAt.isEmpty) return;
    await _ensureHandledAlarmJobIdsLoaded();
    Map<String, dynamic> seen = {};
    try {
      final raw = CacheHelper.get(kAlertAssignedAtKey)?.toString() ?? '';
      if (raw.isNotEmpty) {
        final decoded = jsonDecode(raw);
        if (decoded is Map) seen = Map<String, dynamic>.from(decoded);
      }
    } catch (_) {}
    final before = seen[jobId]?.toString();
    if (before != null && before != assignedAt) {
      await clearAlarmHandledForJob(jobId);
    }
    seen.remove(jobId);
    seen[jobId] = assignedAt;
    while (seen.length > _kMaxHandledAlarmJobIds) {
      seen.remove(seen.keys.first);
    }
    try {
      await CacheHelper.save(kAlertAssignedAtKey, jsonEncode(seen));
    } catch (_) {}
  }

  Future<bool> shouldStartAlarmForJob(String jobId) async {
    if (jobId.isEmpty) return false;
    await _ensureHandledAlarmJobIdsLoaded();
    if (_handledAlarmJobIds.contains(jobId)) return false;
    final accepted =
        CacheHelper.get(kAcceptedFromNotifJobIdKey)?.toString() ?? '';
    if (accepted.isNotEmpty && accepted == jobId) return false;
    return true;
  }

  Future<void> markAlarmHandledForJob(String jobId) async {
    if (jobId.isEmpty) return;
    await _ensureHandledAlarmJobIdsLoaded();
    _handledAlarmJobIds.add(jobId);
    while (_handledAlarmJobIds.length > _kMaxHandledAlarmJobIds) {
      _handledAlarmJobIds.remove(_handledAlarmJobIds.first);
    }
    await _persistHandledAlarmJobIds();
    if (_activeAlarmJobId == jobId) {
      _activeAlarmJobId = null;
    }
  }

  /// The looping alarm. True when it is ringing after this call.
  ///
  /// On Android it is one alarm for the whole app (see [UrgentAlarmVolume]):
  /// the open app and the push isolate can both ask, and it still plays once.
  /// Each used to start a ringtone of its own, which is how two alarms
  /// played at the same time. Elsewhere, or if that alarm cannot play, this
  /// isolate's own ringtone is used as before.
  Future<bool> startInsistentAlarm({String? jobId}) async {
    if (kIsWeb) return false;
    if (jobId != null && jobId.isNotEmpty) {
      if (!await shouldStartAlarmForJob(jobId)) {
        _log('skip insistent alarm for handled job=$jobId');
        return false;
      }
      _activeAlarmJobId = jobId;
    }
    if (await UrgentAlarmVolume.startAlarm()) {
      _log('alarm ringing job=${jobId ?? _activeAlarmJobId ?? "?"}');
      return true;
    }
    if (_alarmPlaying) return true;
    _alarmPlaying = true;
    try {
      // A phone with no alarm tone set never answers this call. Do not let
      // that hold up the alert or the app start.
      await FlutterRingtonePlayer()
          .play(
            android: AndroidSounds.alarm,
            ios: IosSounds.alarm,
            looping: true,
            volume: 1.0,
            asAlarm: true,
          )
          .timeout(const Duration(seconds: 4));
      _log('insistent ringtone started job=${jobId ?? _activeAlarmJobId ?? "?"}');
      return true;
    } catch (e) {
      _alarmPlaying = false;
      _log('ringtone start failed: $e');
      return false;
    }
  }

  Future<void> _stopOwnRingtone() async {
    if (kIsWeb) return;
    _alarmPlaying = false;
    try {
      await FlutterRingtonePlayer().stop().timeout(const Duration(seconds: 4));
    } catch (_) {}
  }

  /// Stops the ringtone here and in the app's other isolates. A ringtone
  /// started by a push while the app was in the background belongs to the push
  /// isolate; stopping only this isolate's player left it ringing after Accept.
  Future<void> stopInsistentAlarm() async {
    if (kIsWeb) return;
    _tellOtherIsolates('stop');
    await UrgentAlarmVolume.stopAlarm();
    await _stopOwnRingtone();
  }

  /// Entry point for FCM background/killed isolates — does not rely on singleton state.
  static Future<void> showUrgentJobFromBackground(
    Map<String, dynamic> data,
  ) async {
    await JobNotificationService.instance._showUrgentJobNotification(
      data,
      fromBackground: true,
      forceShow: true,
      // Nothing else keeps a push isolate busy, so wait here.
      waitForPushCopy: true,
    );
  }

  Future<void> showFromRemoteData(
    Map<String, dynamic> data, {
    bool fromBackground = false,
  }) async {
    await _showUrgentJobNotification(
      data,
      fromBackground: fromBackground,
      forceShow: fromBackground || !_appInForeground,
    );
  }

  Future<void> _showUrgentJobNotification(
    Map<String, dynamic> data, {
    required bool fromBackground,
    required bool forceShow,
    bool waitForPushCopy = false,
  }) async {
    final type = data['type']?.toString() ?? '';
    if (type.isNotEmpty && type != 'job_assigned') return;

    final jobId = data['job_id']?.toString() ?? '';
    if (jobId.isEmpty) return;

    await _forgetIfAssignedAgain(
      jobId,
      data['assigned_at']?.toString() ?? '',
    );
    if (!await shouldStartAlarmForJob(jobId)) {
      _log('skip stale urgent notif job=$jobId');
      return;
    }

    try {
      await CacheHelper.init();
    } catch (_) {}
    // The check above re-read what is saved, so this is the job the alert
    // was last posted for, whichever isolate posted it.
    final previousJobId = CacheHelper.get(kPendingJobIdKey)?.toString() ?? '';
    await CacheHelper.save(kPendingJobIdKey, jobId);

    // The language chosen in the app, which the language package keeps on
    // the phone; the phone's own language only when none was chosen. With
    // the app closed this isolate knows nothing else, and the alert used to
    // follow the phone while the app followed its own setting.
    final chosen = CacheHelper.get('locale')?.toString() ?? '';
    final language = chosen.isNotEmpty
        ? chosen
        : PlatformDispatcher.instance.locale.languageCode;
    final isAr = language.toLowerCase().startsWith('ar');
    final strings = _localized(isAr);

    // The alert says only that a job came. Where it is shows in the app
    // after Start En Route, and what it is once the technician accepts it
    // (owner, 2 Dec 2026), so neither is written on the lock screen.
    final body = (strings['body'] ?? '').trim();

    final payload = jsonEncode({
      'type': 'job_assigned',
      'job_id': jobId,
      ...data.map((k, v) => MapEntry(k, v?.toString() ?? '')),
    });

    NotificationDetails detailsFor({required bool quiet}) => NotificationDetails(
          android: AndroidNotificationDetails(
            quiet ? kJobUrgentQuietChannelId : kJobUrgentChannelId,
            quiet ? 'Urgent jobs (alert)' : 'Urgent jobs (alarm)',
            channelDescription: quiet
                ? 'Shows a new job on screen while the alarm rings'
                : 'Repeating alarm until you accept a new job',
            importance: Importance.max,
            priority: Priority.max,
            category: AndroidNotificationCategory.alarm,
            channelBypassDnd: true,
            ongoing: true,
            autoCancel: false,
            fullScreenIntent: true,
            // Quiet: the app's alarm is the sound. Otherwise the alert rings
            // by itself, because the alarm could not start.
            playSound: !quiet,
            enableVibration: true,
            audioAttributesUsage: AudioAttributesUsage.alarm,
            // Keep sound/vibration looping until cancelled (Accept).
            additionalFlags: Int32List.fromList(<int>[kInsistentFlag]),
            vibrationPattern: Int64List.fromList(
              [0, 600, 200, 600, 200, 600, 400, 800],
            ),
            sound: quiet
                ? null
                : const RawResourceAndroidNotificationSound('job_urgent'),
            actions: <AndroidNotificationAction>[
              AndroidNotificationAction(
                kAcceptJobActionId,
                strings['accept'] ?? 'Accept Job',
                // Run accept in background without forcing a cold-start race.
                showsUserInterface: false,
                // The alert is removed when the accept succeeds, not before:
                // if the request fails the technician must still see it.
                cancelNotification: false,
              ),
            ],
          ),
          iOS: const DarwinNotificationDetails(
            presentAlert: true,
            presentBadge: true,
            presentSound: true,
            interruptionLevel: InterruptionLevel.timeSensitive,
          ),
        );

    // The plugin may not be set up yet in a push isolate. Access to Do Not
    // Disturb is asked for in the setup sheet only: asking here needs a screen
    // to ask on, and from a push isolate it threw, so neither the alert nor
    // the ringtone below ever ran.
    await _initLocalNotifications();

    try {
      await UrgentAlarmVolume.boostToMax();
    } catch (_) {}

    // Ring first: the alarm is the sound, whatever happens to the alert.
    final ringing = await startInsistentAlarm(jobId: jobId);
    final alertOnDisplay = await _ownAlertOnDisplay();
    final plan = planJobAlert(
      appOnScreen: !forceShow,
      alertOnDisplay: alertOnDisplay,
      sameJob: alertOnDisplay && previousJobId == jobId,
      alarmRinging: ringing,
    );
    var alertUp = alertOnDisplay;
    if (plan.clearFirst) {
      try {
        await _local.cancel(kJobAssignedNotifId);
      } catch (_) {}
      alertUp = false;
    }
    if (plan.post) {
      try {
        await _local.show(
          kJobAssignedNotifId,
          strings['title'] ?? 'New job assigned',
          body,
          detailsFor(quiet: plan.quiet),
          payload: payload,
        );
        alertUp = true;
      } catch (e) {
        _log('urgent notification could not be shown: $e');
      }
    }
    if (alertUp || !forceShow) {
      final cleared = _clearPushCopies(settle: true);
      if (waitForPushCopy) await cleared;
    }
    _log(
      'job alert job=$jobId bg=$fromBackground force=$forceShow '
      'post=${plan.post} clearFirst=${plan.clearFirst} quiet=${plan.quiet} '
      'ringing=$ringing',
    );
  }

  /// Silences the alert. [markHandled] also records the job as dealt with, so
  /// a late or repeated push for it stays silent. Pass false when the alert is
  /// only being cleared because nothing appears to be waiting: a refresh that
  /// was sent before a new job was assigned must not mute that job for good.
  Future<void> cancelUrgentJobNotification({
    String? jobId,
    bool markHandled = true,
  }) async {
    var id = jobId ?? _activeAlarmJobId;
    if (id == null || id.isEmpty) {
      try {
        await CacheHelper.init();
      } catch (_) {}
      id = CacheHelper.get(kPendingJobIdKey)?.toString();
    }
    if (markHandled && id != null && id.isNotEmpty) {
      await markAlarmHandledForJob(id);
    }
    _activeAlarmJobId = null;
    await stopInsistentAlarm();
    try {
      await _local.cancel(kJobAssignedNotifId);
    } catch (_) {}
    await _clearPushCopies();
  }

  /// Takes the new-job alert down if it is the one for [jobId] (the job was
  /// given to someone else or cancelled). An alert for another job stays.
  Future<void> clearAlertIfFor(String jobId) async {
    if (jobId.isEmpty) return;
    try {
      await CacheHelper.init();
    } catch (_) {}
    final pending = CacheHelper.get(kPendingJobIdKey)?.toString() ?? '';
    if (pending != jobId) return;
    // Taken away, not dealt with: recording it as handled muted the job for
    // good if the office later gave it back to this technician.
    await cancelUrgentJobNotification(jobId: jobId, markHandled: false);
  }

  Future<void> _handleLaunchNotificationAction() async {
    try {
      final details = await _local.getNotificationAppLaunchDetails();
      if (details?.didNotificationLaunchApp != true) return;
      final response = details?.notificationResponse;
      if (response == null) return;
      _log('processing notification launch action');
      await _handleResponse(response);
    } catch (e) {
      _log('launch notification action failed: $e');
    }
  }

  void _onNotificationResponse(NotificationResponse response) {
    // ignore: discarded_futures
    _handleResponse(response);
  }

  static Future<void> _handleResponse(NotificationResponse response) async {
    Map<String, dynamic> data = {};
    try {
      if (response.payload != null && response.payload!.isNotEmpty) {
        final decoded = jsonDecode(response.payload!);
        if (decoded is Map) {
          data = Map<String, dynamic>.from(decoded);
        }
      }
    } catch (_) {}

    var jobId = data['job_id']?.toString() ?? '';
    if (jobId.isEmpty) {
      try {
        await CacheHelper.init();
      } catch (_) {}
      jobId = CacheHelper.get(kPendingJobIdKey)?.toString() ?? '';
    }
    if (jobId.isEmpty) {
      _log('notification action ignored — no job_id in payload or cache');
      return;
    }

    if (response.actionId == kAcceptJobActionId) {
      _log('accept action for job=$jobId');
      if (_isQaOnlyJobId(jobId)) {
        try {
          await CacheHelper.init();
          await CacheHelper.save(
            kAcceptNotifFailedKey,
            'Test alert only — assign a real job from admin to test Accept.',
          );
          await CacheHelper.remove(kPendingJobIdKey);
        } catch (_) {}
        await JobNotificationService.instance.cancelUrgentJobNotification();
        _log('accept skipped for QA-only job=$jobId');
        return;
      }
      try {
        await CacheHelper.init();
        await CacheHelper.save(kAcceptRequestedJobIdKey, jobId);
      } catch (_) {}
      final outcome = await acceptFromAlert(jobId);
      if (outcome == AlertAcceptOutcome.gone) {
        // Cancelled, reassigned or deleted before Accept: nothing to accept,
        // so take the alert and the alarm down instead of failing.
        try {
          await CacheHelper.init();
          await CacheHelper.remove(kPendingJobIdKey);
          await CacheHelper.remove(kAcceptRequestedJobIdKey);
        } catch (_) {}
        await JobNotificationService.instance
            .cancelUrgentJobNotification(jobId: jobId);
        JobNotificationService.instance._tellOtherIsolates('stop');
        _log('accept from alert: job gone job=$jobId');
        return;
      }
      final ok = outcome == AlertAcceptOutcome.accepted;
      if (ok) {
        try {
          await CacheHelper.init();
          await CacheHelper.save(kAcceptedFromNotifJobIdKey, jobId);
          await CacheHelper.remove(kPendingJobIdKey);
          await CacheHelper.remove(kAcceptNotifFailedKey);
          await CacheHelper.remove(kAcceptRequestedJobIdKey);
        } catch (_) {}
        await JobNotificationService.instance
            .cancelUrgentJobNotification(jobId: jobId);
        JobNotificationService.instance.onJobAcceptedFromNotification
            ?.call(jobId);
        // The open app runs in another isolate and has not seen any of this.
        JobNotificationService.instance._tellOtherIsolates('accepted:$jobId');
        _log('accept action succeeded job=$jobId');
      } else {
        _log('accept action failed job=$jobId');
        try {
          await CacheHelper.init();
          await CacheHelper.save(
            kAcceptNotifFailedKey,
            'Could not accept job from notification. Open the app and tap Accept again.',
          );
        } catch (_) {}
        // Only the open app listens here, so its language is known and the
        // message can be in it. The sentence saved just above is read later
        // by the app and stays English: whoever shows it translates it.
        JobNotificationService.instance.onJobAcceptFromNotificationFailed
            ?.call(
          jobId,
          t('Could not accept job. Open the app and try again.'),
        );

      }
      return;
    }

    try {
      await CacheHelper.init();
      await CacheHelper.save(kPendingJobIdKey, jobId);
    } catch (_) {}
    JobNotificationService.instance.onNotificationOpened?.call(jobId);
  }

  /// Accept from the alert's own button, with what became of the job: a
  /// second tap (or a retry after a lost reply) finds it already accepted,
  /// which is success, not an error; a job cancelled or given to someone else
  /// is gone.
  static Future<AlertAcceptOutcome> acceptFromAlert(String jobId) async {
    final res = await _postAccept(jobId);
    if (res == null) return AlertAcceptOutcome.failed;
    return alertAcceptOutcomeOf(res.statusCode ?? 0, res.data);
  }

  /// The server's answer to Accept, read as what became of the job.
  @visibleForTesting
  static AlertAcceptOutcome alertAcceptOutcomeOf(int code, Object? data) {
    if (code == 200 || code == 201) return AlertAcceptOutcome.accepted;
    if (code == 404) return AlertAcceptOutcome.gone;
    final err = data is Map
        ? (data['error'] ?? data['message'])?.toString() ?? ''
        : '';
    final m = RegExp(r'status: ([a-z_]+)').firstMatch(err);
    if (code == 400 && m != null) {
      final status = m.group(1)!;
      if (status == 'cancelled') return AlertAcceptOutcome.gone;
      if (status != 'assigned') return AlertAcceptOutcome.accepted;
    }
    return AlertAcceptOutcome.failed;
  }

  /// Accept job using cached JWT (works from notification action isolate).
  static Future<bool> acceptJobById(String jobId) async =>
      await acceptFromAlert(jobId) == AlertAcceptOutcome.accepted;

  static Future<Response<dynamic>?> _postAccept(String jobId) async {
    try {
      await CacheHelper.init();
    } catch (_) {}
    final token = CacheHelper.getAuthToken();
    if (token == null || token.isEmpty) {
      _log('accept from notif failed: no auth token in cache');
      return null;
    }
    try {
      final dio = Dio(
        BaseOptions(
          baseUrl: EndPoints.baseUrl,
          connectTimeout: const Duration(seconds: 20),
          receiveTimeout: const Duration(seconds: 20),
          headers: {
            'Authorization': 'Bearer $token',
            'Accept': 'application/json',
            'Content-Type': 'application/json',
          },
          validateStatus: (s) => s != null && s < 600,
        ),
      );
      final res = await dio.post(EndPoints.acceptJob(jobId), data: {});
      if (res.statusCode != 200 && res.statusCode != 201) {
        final err = res.data is Map
            ? (res.data['error'] ?? res.data['message'])?.toString()
            : null;
        _log(
          'accept from notif HTTP ${res.statusCode} job=$jobId${err != null ? ' — $err' : ''}',
        );
      }
      return res;
    } catch (e) {
      _log('accept from notif failed: $e');
      return null;
    }
  }

  static Map<String, String> _localized(bool isAr) {
    // Prefer easy_localization keys when the widget tree is ready; fall back
    // for background isolates.
    try {
      final title = 'notif.job_assigned.title'.tr();
      final body = 'notif.job_assigned.body'.tr();
      final accept = 'notif.job_assigned.accept'.tr();
      if (title.isNotEmpty && !title.startsWith('notif.')) {
        return {'title': title, 'body': body, 'accept': accept};
      }
    } catch (_) {}

    if (isAr) {
      return {
        'title': 'مهمة جديدة',
        'body': 'اقبل المهمة لتعرف نوعها.',
        'accept': 'قبول المهمة',
      };
    }
    return {
      'title': 'New job assigned',
      'body': 'Accept the job to see what it is.',
      'accept': 'Accept Job',
    };
  }
}

/// Background notification action (Accept Job).
@pragma('vm:entry-point')
Future<void> notificationActionBackground(NotificationResponse response) async {
  await JobNotificationService._handleResponse(response);
}

/// What pressing Accept on the alert came to.
enum AlertAcceptOutcome { accepted, gone, failed }

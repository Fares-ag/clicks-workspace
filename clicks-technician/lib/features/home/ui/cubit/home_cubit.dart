import 'dart:async';
import 'dart:io' show Platform;
import 'dart:typed_data';

import 'package:bloc/bloc.dart';
import 'package:dio/dio.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart'
    show ValueNotifier, debugPrint, kIsWeb, visibleForTesting;
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';

import '../../../../core/config/device_capability.dart';
import '../../../../core/config/job_fulfill_status.dart';
import '../../../../core/config/job_reveal.dart';
import '../../../../core/config/location_tracking.dart';
import '../../../../core/api/dio_helper.dart';
import '../../../../core/api/end_points/end_points.dart';
import '../../../../core/helper/action_errors.dart';
import '../../../../core/helper/cache_helper.dart';
import '../../../../core/helper/payment_reply.dart';
import '../../../../core/l10n/tr.dart';
import '../../../../core/notifications/job_notification_service.dart';
import '../../../../core/monitoring/request_failures.dart';
import '../../../../core/monitoring/sentry_config.dart';
import '../../../../core/sos_services/technician_socket_service.dart';
import '../../../job_papers/logic/papers_events.dart';
import '../../../money_requests/logic/money_request_events.dart';
import '../../../package_sales/logic/package_sale_events.dart';

part 'home_state.dart';

class HomeCubit extends Cubit<HomeState> {
  HomeCubit() : super(HomeInitial()) {
    _init();
  }

  /// For tests: no socket, no session fetch, no timers.
  @visibleForTesting
  HomeCubit.detached() : super(HomeInitial());

  @visibleForTesting
  void debugJobTakenAway(dynamic data, {required bool reassigned}) =>
      _onJobTakenAway(data, reassigned: reassigned);

  @visibleForTesting
  void debugSyncQueueAfterAction(String? actedId) =>
      _syncQueueAfterAction(actedId);

  final TechnicianSocketService _socketService = TechnicianSocketService();

  /// Background GPS stream (movement-based updates).
  StreamSubscription<Position>? _locationStream;

  /// Time-based heartbeat so a stationary tech still reports liveness and the
  /// admin Live Map + disconnect policy stay fresh (critical at fleet scale).
  Timer? _locationHeartbeat;

  Timer? _sessionPollTimer;
  int _revision = 0;

  String get technicianId =>
      CacheHelper.get('technician_id')?.toString() ?? '';
  String get technicianName =>
      CacheHelper.get('technician_name')?.toString() ?? '';

  bool isOnline = false;
  bool isLoadingStatus = false;
  bool isLoadingAction = false;
  bool sessionLoadFailed = false;
  bool locationWarning = false;
  bool socketConnected = false;
  String? homeHeroUrl;
  bool signatureClearedBanner = false;
  String? lastActionError;

  /// Waiting for a GPS fix before Start Job is sent.
  bool isLocating = false;

  /// Android "Use precise location" is off for this app.
  bool preciseLocationOff = false;

  /// Tracking is on but no usable GPS fix has arrived yet.
  bool weakGps = false;
  DateTime? _locationStreamStartedAt;
  bool _locationErrorReported = false;

  /// The job the technician has just completed. The job screen underneath
  /// then leaves the closing to the Complete screen.
  String? lastCompletedJobId;

  /// What to tell the technician about jobs that left their list without
  /// them doing anything (cancelled, reassigned, closed by the office).
  final List<String> _jobNotices = [];

  /// Next waiting notice, or null. The shell shows it in a dialog.
  String? takeJobNotice() =>
      _jobNotices.isEmpty ? null : _jobNotices.removeAt(0);

  /// Last GPS fix from location tracking (for live Active Job map).
  double? lastLatitude;
  double? lastLongitude;

  /// Bumped when the van marker and start-job distance should redraw.
  /// This does not emit [HomeLoaded], so Home and the bottom bar stay still
  /// while GPS wanders. Server heartbeats are unchanged.
  final ValueNotifier<int> locationUiTick = ValueNotifier<int>(0);

  /// Last coordinates sent to dispatch (Live Map pin).
  double? _lastDispatchedLat;
  double? _lastDispatchedLng;
  double? _lastDispatchedAccuracy;
  /// When the last dispatched pin was actually measured by the OS.
  DateTime? _lastFixAt;
  /// When we last sent any location/liveness payload (socket or REST).
  DateTime? _lastHeartbeatSentAt;
  /// When Home last rebuilt because the pin moved. Independent of heartbeat.
  DateTime? _lastLocationUiEmitAt;
  /// When we last used the REST transport (see _shouldSendRest).
  DateTime? _lastRestSentAt;

  /// Last lifecycle state reported to the server (dedupes paused + hidden).
  bool _appInBackground = false;

  /// Dashboard balance for Home pill (totalEarnings).
  double? balanceQar;

  /// Unread notification count for bell badge.
  int unreadNotifications = 0;

  /// Raw job JSON — REST session or `newJobAssigned` socket payload.
  Map<String, dynamic>? activeJob;

  /// Job the technician explicitly opened (Accept, Activity → Continue, Add
  /// job). The server's `active_job` is its own priority pick (in_progress
  /// beats accepted), so without this the 25s session poll swapped the
  /// ActiveJobScreen to another job. Cleared when that job leaves the queue.
  String? _focusedJobId;

  /// All fulfill-path / unpaid jobs from session (multi-job queue).
  List<Map<String, dynamic>> activeJobs = [];

  /// Client-side start proximity hint (meters). Server enforces the real limit.
  static const double startMaxMeters = 500;

  /// Recent completed jobs (read-only history).
  List<Map<String, dynamic>> jobHistory = [];
  int historyPage = 1;
  bool historyHasMore = true;
  bool historyLoadingMore = false;

  /// The last jobs request failed. Activity says so instead of "no jobs".
  bool historyLoadFailed = false;

  /// Bumped on every history load so a newer reset can discard the response of
  /// an older in-flight append instead of interleaving the two.
  int _historyRequestToken = 0;

  /// Same idea for session. Socket connect, the 45s poll, and Accept can all
  /// be in flight together; the slower reply must not rewind a newer status.
  int _sessionRequestToken = 0;
  DateTime? _lastHomeMetaAt;

  /// Counts balance refreshes, so only the newest one's answers are used.
  int _homeMetaToken = 0;

  void _emitLoaded() {
    if (isClosed) return;
    _revision++;
    emit(HomeLoaded(_revision));
  }

  Future<void> _init() async {
    _wireNotificationCallbacks();
    _connectSocket();
    _emitLoaded();
    // Session is live and can be slow — do not leave Home on a spinner.
    // ignore: discarded_futures
    fetchSession();
    // Notification accept reconciliation can trigger a second session fetch —
    // do not block the first Home paint on it.
    // ignore: discarded_futures
    _reconcileNotificationAcceptState();
    // History loads when the Activity tab opens; earnings when Earnings opens.
    // Home balance/meta only (parallel, cached 45s on client).
    // ignore: discarded_futures
    fetchHomeMeta();
    JobNotificationService.instance.registerTokenWithBackend();
  }

  /// After session load: surface notification accept results and retry real jobs.
  Future<void> _reconcileNotificationAcceptState() async {
    // The alert's Accept button runs in another isolate; pick up what it saved.
    try {
      await CacheHelper.reload();
    } catch (_) {}
    final failedMsg = CacheHelper.get(kAcceptNotifFailedKey)?.toString();
    if (failedMsg != null && failedMsg.isNotEmpty) {
      await CacheHelper.remove(kAcceptNotifFailedKey);
      if (isClosed) return;
      emit(HomeActionError(t(failedMsg)));
      _emitLoaded();
    }

    final acceptedId =
        CacheHelper.get(kAcceptedFromNotifJobIdKey)?.toString();
    if (acceptedId != null && acceptedId.isNotEmpty) {
      await CacheHelper.remove(kAcceptedFromNotifJobIdKey);
      await CacheHelper.remove(kPendingJobIdKey);
      await fetchSession();
      return;
    }

    await _retryAcceptPressedOnAlert();

    final pendingId = CacheHelper.get(kPendingJobIdKey)?.toString();
    if (pendingId == null || pendingId.isEmpty) return;

    if (pendingId.startsWith('qa-live-') || pendingId.startsWith('qa-bg-')) {
      await CacheHelper.remove(kPendingJobIdKey);
      if (failedMsg == null || failedMsg.isEmpty) {
        if (isClosed) return;
        emit(HomeActionError(
          t('Test alert only — assign a real job from admin to test Accept.'),
        ));
        _emitLoaded();
      }
      return;
    }
  }

  /// The technician pressed Accept on the alert and that request failed: try
  /// again now. This used to run for any job whose alert had merely arrived,
  /// so coming back to the app accepted a job nobody had tapped.
  Future<void> _retryAcceptPressedOnAlert() async {
    final requestedId = CacheHelper.get(kAcceptRequestedJobIdKey)?.toString();
    if (requestedId == null || requestedId.isEmpty) return;
    if (activeJob == null && activeJobs.isEmpty) await fetchSession();
    await CacheHelper.remove(kAcceptRequestedJobIdKey);
    if (activeJob != null && jobStatus == 'assigned' && jobId == requestedId) {
      await acceptJob();
      return;
    }
    final queued = _findQueuedJob(requestedId);
    final status = (queued?['job_status'] ?? queued?['status'] ?? '').toString();
    if (status == 'assigned') await acceptJobById(requestedId);
  }

  /// On resume: refresh session when Accept succeeded from a background
  /// notification action, or when the user opened the app from a job alert.
  Future<void> _hydrateFromPendingNotification() async {
    await _reconcileNotificationAcceptState();
    final pendingId = CacheHelper.get(kPendingJobIdKey)?.toString();
    if (pendingId == null || pendingId.isEmpty) return;
    // Refresh UI but keep pending id — Accept on the notification still needs it.
    await fetchSession();
  }

  void _wireNotificationCallbacks() {
    final notif = JobNotificationService.instance;
    notif.onJobAcceptedFromNotification = (_) {
      fetchSession();
      fetchHistory();
      notif.cancelUrgentJobNotification();
    };
    notif.onNotificationOpened = (_) {
      fetchSession();
    };
    notif.onForegroundJobAssigned = (_) {
      fetchSession();
    };
    notif.onJobAcceptFromNotificationFailed = (_, message) {
      if (isClosed) return;
      emit(HomeActionError(
        message.trim().isEmpty
            ? t('Could not accept job from notification')
            : message,
      ));
      _emitLoaded();
    };
  }

  /// Balance pill + notification unread (non-blocking for fulfill path).
  Future<void> fetchHomeMeta({bool force = false}) async {
    if (!force &&
        _lastHomeMetaAt != null &&
        DateTime.now().difference(_lastHomeMetaAt!) <
            const Duration(seconds: 45)) {
      return;
    }
    Future<Response?> safeGet(String url) async {
      try {
        return await DioHelper.getData(url: url);
      } catch (_) {
        return null;
      }
    }

    // Two refreshes can overlap (a job is completed while an earlier one is
    // still out). The older answer, counted before the job was finished,
    // must not land on top of the newer one.
    final token = ++_homeMetaToken;
    bool current() => token == _homeMetaToken && !isClosed;
    var gotBalance = false;

    // Each answer is shown as it arrives. The balance used to wait for the
    // profile and the unread count as well.
    await Future.wait([
      safeGet(EndPoints.dashboard).then((dash) {
        if (!current() || dash == null || dash.statusCode != 200) return;
        final perf = dash.data['performance'];
        if (perf is! Map) return;
        final v = perf['totalEarnings'] ?? perf['cashBalance'];
        if (v is num) {
          balanceQar = v.toDouble();
        } else {
          balanceQar = double.tryParse(v?.toString() ?? '');
        }
        if (perf.containsKey('homeHeroVersion')) {
          // Since 1.2.7 the photo is not inside this answer (it was 0.2-3 MB
          // on every Home or Earnings tap): only its version, and the photo
          // itself is read once per version from its own address.
          final version = perf['homeHeroVersion']?.toString() ?? '';
          homeHeroUrl = version.isEmpty
              ? null
              : '${EndPoints.baseUrl}${EndPoints.homeHero}?v=$version';
        } else {
          final hero = perf['homeHeroUrl']?.toString();
          if (hero != null && hero.isNotEmpty) homeHeroUrl = hero;
        }
        gotBalance = true;
        _emitLoaded();
      }),
      // The profile used to be read here too, for a photo it never carries;
      // it only downloaded the technician's profile picture each time.
      safeGet(EndPoints.technicianNotificationsUnread).then((unread) {
        if (!current() || unread == null || unread.statusCode != 200) return;
        final c = unread.data['count'];
        unreadNotifications = c is num ? c.toInt() : int.tryParse('$c') ?? 0;
        _emitLoaded();
      }),
    ]);

    // Only a balance that arrived counts as fresh. A failed request used to
    // count too, and held back the next try for 45 seconds.
    if (current() && gotBalance) _lastHomeMetaAt = DateTime.now();
  }

  void _connectSocket() {
    _socketService.clearHandlers();
    _socketService.reconnect();

    _socketService.onConnected = () {
      socketConnected = true;
      _emitLoaded();
      fetchSession();
      if (_appInBackground) {
        _socketService.emitAppLifecycle('background');
      }
      if (isOnline) {
        _sendCurrentPositionNow();
      }
    };

    _socketService.onDisconnected = () {
      socketConnected = false;
      _emitLoaded();
    };

    _socketService.onNewJobAssigned = (data) {
      // A refresh sent before this job existed may still be on its way back.
      // Its reply would drop the job from the list and silence its alarm.
      _sessionRequestToken++;
      final incoming = Map<String, dynamic>.from(data as Map);
      final incomingId =
          (incoming['_id'] ?? incoming['job_id'])?.toString();

      final incomingStatus =
          (incoming['job_status'] ?? incoming['status'] ?? 'assigned')
              .toString();
      // Never drop an assignment: keep the queue in sync even while busy on
      // another job so it surfaces via the Home pending-assignments banner
      // and Activity → Accept job.
      _upsertQueuedJob(incoming);

      if (activeJob != null) {
        final currentId = jobId;
        final currentStatus = jobStatus;
        if (incomingId != null &&
            incomingId == currentId &&
            currentStatus == 'assigned') {
          activeJob = incoming;
        } else if (_isFulfillPathStatus(currentStatus)) {
          // Mid-fulfill on another job — do not swap activeJob; the new
          // assignment waits in [activeJobs] (see pendingAssignedJobs).
        } else {
          activeJob = incoming;
          _focusedJobId = incomingId;
        }
      } else {
        activeJob = incoming;
        _focusedJobId = incomingId;
      }
      if (incomingStatus == 'assigned' && !isLoadingAction && incomingId != null) {
        // Fresh assignment — clear any prior handled flag so re-dispatch alerts.
        // Keep beeping until Accept — start alarm even if FCM was missed.
        // In the background this also posts the alert itself: the alarm used
        // to ring with nothing on screen or in the notification list.
        // The clear must land first: run side by side, the alert's check
        // re-read the old list and skipped the job, and the clear then wrote
        // the old list back.
        final alert = _alertData(incoming, incomingId);
        // ignore: discarded_futures
        JobNotificationService.instance
            .clearAlarmHandledForJob(incomingId)
            .then((_) => JobNotificationService.instance.showFromRemoteData(alert));
      } else if (incomingStatus != 'assigned' && !hasRingableAssignedJob) {
        // ignore: discarded_futures
        JobNotificationService.instance
            .cancelUrgentJobNotification(markHandled: false);
      }
      _upsertHistoryJob(incoming);
      _emitLoaded();
      _syncLocationTracking();
      _syncSessionPoll();
      // The news of a job is short: an address, no pin, few details. Read
      // the job in full now. Left to the 45-second refresh, a technician who
      // accepted and set off at once had no pin: the map could not place
      // the customer and arrival could not be marked by GPS.
      fetchSession();
    };

    _socketService.onEnRouteConfirmed = (data) => _mergeJobStatus(data);
    _socketService.onArrivedConfirmed = (data) => _mergeJobStatus(data);
    _socketService.onJobStartedConfirmed = (data) => _mergeJobStatus(data);

    _socketService.onPaymentConfirmed = (data) {
      // Payment is mid-job now — keep active job and mark paid.
      // Only clear if the job is already completed (legacy unpaid-complete path).
      final status = (data is Map
              ? (data['job_status'] ?? data['status'])
              : null)
          ?.toString();
      if (status == 'completed') {
        activeJob = null;
        _focusedJobId = null;
        fetchHistory();
        // A finished job that has now been paid counts toward the balance.
        fetchHomeMeta(force: true);
      } else if (activeJob != null) {
        activeJob!['payment_status'] = 'paid';
        if (data is Map && data['payment_method'] != null) {
          activeJob!['payment_method'] = data['payment_method'];
        }
      }
      _emitLoaded();
      _syncLocationTracking();
      _syncSessionPoll();
    };

    _socketService.onJobCancelled =
        (data) => _onJobTakenAway(data, reassigned: false);

    // A hold approved or refused, a job taken off hold by the office: the
    // technician used to find out at the next 45-second refresh.
    _socketService.onJobUpdated = (_) {
      if (!isClosed) fetchSession();
    };
    // Finance answered a money request: the money screens read again and
    // the technician is told with a short notice.
    _socketService.onMoneyRequestUpdated = MoneyRequestEvents.receive;
    // A package the technician sold was paid or answered by finance.
    _socketService.onPackageSaleUpdated = PackageSaleEvents.receive;
    // Finance's news about job papers, and the answer to a salary advance.
    _socketService.onJobPapersUpdated =
        (data) => PapersEvents.receiveAs(PapersEvents.papersType, data);
    _socketService.onSalaryAdvanceUpdated =
        (data) => PapersEvents.receiveAs(PapersEvents.advanceType, data);
    _socketService.onJobReassigned =
        (data) => _onJobTakenAway(data, reassigned: true);

    _socketService.onError = (data) {
      final message =
          (data is Map ? data['message'] : null)?.toString() ??
              t('Something went wrong');
      if (isClosed) return;
      emit(HomeActionError(message));
      _emitLoaded();
    };
  }

  /// The office or the customer took a job away. Only that job is touched.
  /// Both events used to clear whatever job was on screen, whichever job they
  /// were about, and say nothing: the screen went blank or showed another
  /// customer and price.
  void _onJobTakenAway(dynamic data, {required bool reassigned}) {
    final goneId =
        data is Map ? (data['job_id'] ?? data['_id'])?.toString() ?? '' : '';
    final onScreen = goneId.isEmpty || goneId == jobId;
    final byCustomer =
        data is Map && data['cancelled_by']?.toString() == 'customer';

    if (goneId.isNotEmpty) {
      activeJobs.removeWhere(
        (j) => (j['_id'] ?? j['job_id'])?.toString() == goneId,
      );
      // If the office assigns it again later it must ring again.
      // ignore: discarded_futures
      JobNotificationService.instance.clearAlarmHandledForJob(goneId);
    }

    final String notice;
    if (onScreen) {
      notice = reassigned
          ? t('The office gave this job to another technician.')
          : byCustomer
              ? t('The customer cancelled this job.')
              : t('This job was cancelled.');
      activeJob = null;
      _focusedJobId = null;
    } else {
      notice = reassigned
          ? t('Another of your jobs was given to another technician.')
          : t('Another of your jobs was cancelled.');
    }
    _jobNotices.add(notice);

    if (!hasRingableAssignedJob) {
      // ignore: discarded_futures
      JobNotificationService.instance
          .cancelUrgentJobNotification(markHandled: false);
    }
    _emitLoaded();
    fetchSession();
    _syncLocationTracking();
    _syncSessionPoll();
    fetchHistory();
  }

  /// What the alert needs: which job. It names neither the work nor the
  /// place (see [JobReveal]).
  Map<String, dynamic> _alertData(Map<String, dynamic> job, String id) {
    final location = job['location'];
    return {
      'type': 'job_assigned',
      'job_id': id,
      'location': location is String ? location : '',
      'assigned_at': (job['assigned_at'] ?? '').toString(),
    };
  }

  /// Ring for a job that is waiting to be accepted and is not ringing: one
  /// that arrived while another was being accepted, one whose accept failed,
  /// or one first seen in a refresh because its live event and push were both
  /// missed. Jobs assigned long ago stay quiet.
  void _ringForWaitingJob() {
    final waiting = [
      if (activeJob != null && jobStatus == 'assigned') activeJob!,
      ...pendingAssignedJobs,
    ];
    for (final job in waiting) {
      final id = (job['_id'] ?? job['job_id'])?.toString() ?? '';
      if (id.isEmpty) continue;
      final at = DateTime.tryParse(
        (job['assigned_at'] ?? job['createdAt'] ?? '').toString(),
      );
      if (at != null &&
          DateTime.now().difference(at) > const Duration(hours: 6)) {
        continue;
      }
      // ignore: discarded_futures
      JobNotificationService.instance.showFromRemoteData(_alertData(job, id));
      return;
    }
  }

  void _mergeJobStatus(dynamic data) {
    if (activeJob != null && data is Map) {
      final status = data['status'] ?? data['job_status'];
      if (status != null) {
        activeJob!['job_status'] = status;
        activeJob!['status'] = status;
        if (status.toString() != 'assigned') {
          // ignore: discarded_futures
          JobNotificationService.instance.cancelUrgentJobNotification();
        }
        _upsertHistoryJob(activeJob!);
      }
    }
    isLoadingAction = false;
    _emitLoaded();
    _syncLocationTracking();
  }

  Future<void> fetchSession() async {
    final token = ++_sessionRequestToken;
    sessionLoadFailed = false;
    try {
      final response = await DioHelper.getData(url: EndPoints.technicianSession);
      if (token != _sessionRequestToken || isClosed) return;
      if (response.statusCode == 200) {
        final data = response.data as Map;
        final status = data['technician']?['status']?.toString();
        isOnline = status == 'Online' || status == 'On Job';
        final jobsRaw = data['active_jobs'];
        if (jobsRaw is List) {
          activeJobs = jobsRaw
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        } else {
          activeJobs = [];
        }
        final job = data['active_job'];
        if (!isLoadingAction) {
          // Keep the job the technician opened on screen; only fall back to
          // the server's priority pick when no focused job is active any more.
          final focused = _findQueuedJob(_focusedJobId);
          if (focused != null) {
            activeJob = Map<String, dynamic>.from(focused);
          } else {
            _focusedJobId = null;
            if (job is Map) {
              activeJob = Map<String, dynamic>.from(job);
            } else if (activeJobs.isNotEmpty) {
              activeJob = Map<String, dynamic>.from(activeJobs.first);
            } else {
              activeJob = null;
            }
          }
        }
        sessionLoadFailed = false;
        for (final job in activeJobs) {
          _upsertHistoryJob(job);
        }
      } else if (response.statusCode == 401) {
        await CacheHelper.clear();
        sessionLoadFailed = true;
        DioHelper.onUnauthorized?.call();
      } else {
        sessionLoadFailed = true;
        final err = DioHelper.errorMessage(response);
        if (isClosed) return;
        emit(HomeActionError(err ?? t('Failed to load session')));
      }
    } catch (_) {
      if (token != _sessionRequestToken || isClosed) return;
      sessionLoadFailed = true;
      if (activeJob == null && activeJobs.isEmpty) {
        emit(HomeActionError(t('Failed to load session. Pull to retry.')));
      }
    }
    if (token != _sessionRequestToken || isClosed) return;
    _emitLoaded();
    _syncLocationTracking();
    _syncSessionPoll();
    if (!hasRingableAssignedJob) {
      // Session refresh is authoritative — stop alarm when nothing is waiting.
      // Not recorded as dealt with: this reply may be older than a job that
      // has just been assigned.
      // ignore: discarded_futures
      JobNotificationService.instance
          .cancelUrgentJobNotification(markHandled: false);
    } else {
      _ringForWaitingJob();
    }
    // ignore: discarded_futures
    JobNotificationService.instance.registerTokenWithBackend();
  }

  /// Focus a job from the queue (Activities Continue).
  Future<bool> continueJob(String jobId) async {
    return focusJob(jobId);
  }

  /// Set [activeJob] from the queue or by fetching the job.
  Future<bool> focusJob(String jobId) async {
    if (jobId.isEmpty) return false;
    Map<String, dynamic>? fromQueue;
    for (final j in activeJobs) {
      if ((j['_id'] ?? j['job_id'])?.toString() == jobId) {
        fromQueue = j;
        break;
      }
    }
    if (fromQueue != null) {
      activeJob = Map<String, dynamic>.from(fromQueue);
      _focusedJobId = jobId;
      _emitLoaded();
      return true;
    }
    try {
      final res = await DioHelper.getData(url: EndPoints.jobById(jobId));
      if (res.statusCode == 200) {
        final job = res.data['job'];
        if (job is Map) {
          activeJob = Map<String, dynamic>.from(job);
          _focusedJobId = jobId;
          _emitLoaded();
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  /// The queue entry for [jobId], or null when it is not (or no longer) active.
  Map<String, dynamic>? _findQueuedJob(String? jobId) {
    if (jobId == null || jobId.isEmpty) return null;
    for (final j in activeJobs) {
      if ((j['_id'] ?? j['job_id'])?.toString() == jobId) return j;
    }
    return null;
  }

  /// Parse job lat/lng from locationCoordinates or location string.
  ({double lat, double lng})? jobLatLng([Map<String, dynamic>? job]) {
    final j = job ?? activeJob;
    if (j == null) return null;
    final coords = j['locationCoordinates'];
    if (coords is Map) {
      final c = coords['coordinates'];
      if (c is List && c.length >= 2) {
        final lng = (c[0] as num?)?.toDouble();
        final lat = (c[1] as num?)?.toDouble();
        if (lat != null && lng != null && !(lat == 0 && lng == 0)) {
          return (lat: lat, lng: lng);
        }
      }
    }
    // Only a location that IS a pair of coordinates, and a possible one:
    // "Villa 12, 45 St" is an address, not latitude 12 longitude 45.
    final label = (j['location'] ?? '').toString().trim();
    final m = RegExp(
      r'^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$',
    ).firstMatch(label);
    if (m != null) {
      final lat = double.tryParse(m.group(1)!);
      final lng = double.tryParse(m.group(2)!);
      if (lat != null &&
          lng != null &&
          lat.abs() <= 90 &&
          lng.abs() <= 180 &&
          !(lat == 0 && lng == 0)) {
        return (lat: lat, lng: lng);
      }
    }
    return null;
  }

  /// True when this tech created the active job (GPS start gate skipped).
  bool get isOwnCreatedJob => isOwnCreated(activeJob);

  /// The job whose Accept is with the server. Accept shows "accepted" at
  /// once, but the place and Reveal wait for the server to agree: a refused
  /// accept must not have shown where the customer is.
  String? _acceptPendingId;

  bool _acceptPending(Map<String, dynamic>? job) {
    final pending = _acceptPendingId;
    if (pending == null || job == null) return false;
    return (job['_id'] ?? job['job_id'])?.toString() == pending;
  }

  void _endAcceptPending() {
    if (_acceptPendingId == null) return;
    _acceptPendingId = null;
    if (!isClosed) _emitLoaded();
  }

  /// Whether the customer's place may show for [job] (the active job when
  /// left out): once accepted. See [JobReveal].
  bool locationVisibleFor([Map<String, dynamic>? job]) {
    final j = job ?? activeJob;
    if (_acceptPending(j)) return false;
    return JobReveal.locationVisible(j, ownJob: isOwnCreated(j));
  }

  /// Whether Reveal is offered for the customer's number on [job]: once
  /// accepted, never on a cancelled job.
  bool phoneRevealableFor([Map<String, dynamic>? job]) {
    final j = job ?? activeJob;
    if (_acceptPending(j)) return false;
    return JobReveal.phoneRevealable(j, ownJob: isOwnCreated(j));
  }

  /// Whether the price may show for [job]: once accepted.
  bool priceVisibleFor([Map<String, dynamic>? job]) {
    final j = job ?? activeJob;
    return JobReveal.priceVisible(j, ownJob: isOwnCreated(j));
  }

  /// Whether the job type (the issue) may show for [job]: once accepted.
  bool typeVisibleFor([Map<String, dynamic>? job]) {
    final j = job ?? activeJob;
    return JobReveal.typeVisible(j, ownJob: isOwnCreated(j));
  }

  static const String _ownJobsKey = 'own_created_job_ids';
  Set<String>? _ownJobIdsLoaded;

  /// Jobs this technician added on this phone. The list of active jobs the
  /// server sends does not say who created a job, and without this every
  /// refresh turned the technician's own job into an office job: place and
  /// price hidden, arrival watched by GPS, Start Job held to the pin.
  Set<String> get _ownJobIds {
    final loaded = _ownJobIdsLoaded;
    if (loaded != null) return loaded;
    final ids = <String>{};
    try {
      final saved = CacheHelper.get(_ownJobsKey);
      if (saved is List) ids.addAll(saved.map((e) => e.toString()));
    } catch (_) {
      // Storage not ready (tests): nothing remembered yet.
    }
    return _ownJobIdsLoaded = ids;
  }

  void _rememberOwnJob(String id) {
    if (id.isEmpty || !_ownJobIds.add(id)) return;
    // The newest fifty are plenty: a job leaves the list when it is done.
    final keep = _ownJobIds.toList();
    final trimmed =
        keep.length > 50 ? keep.sublist(keep.length - 50) : keep;
    try {
      // ignore: discarded_futures
      CacheHelper.save(_ownJobsKey, trimmed);
    } catch (_) {}
  }

  @visibleForTesting
  void debugRememberOwnJob(String id) => _ownJobIds.add(id);

  /// True when this tech created [job] themselves (Add job).
  bool isOwnCreated(Map<String, dynamic>? job) {
    if (job == null) return false;
    final id = (job['_id'] ?? job['job_id'])?.toString();
    if (id != null && _ownJobIds.contains(id)) return true;
    final creator = job['created_by_technician'];
    final creatorId = creator is Map
        ? (creator['_id'] ?? creator['id'])?.toString()
        : creator?.toString();
    if (creatorId == null || creatorId.isEmpty) return false;
    final tid = technicianId;
    if (tid.isNotEmpty && creatorId == tid) return true;
    final assigned = job['assignedTechnician'];
    final assignedId = assigned is Map
        ? (assigned['_id'] ?? assigned['id'])?.toString()
        : assigned?.toString();
    return assignedId != null && assignedId == creatorId;
  }

  /// Client hint: tech GPS is within [startMaxMeters] of the job.
  /// Own-created jobs can start at [arrived] without GPS.
  bool get canStartJob {
    if (jobStatus != 'arrived') return false;
    if (isOwnCreatedJob) return true;
    final dest = jobLatLng();
    final lat = lastLatitude;
    final lng = lastLongitude;
    // No reading, or only an old one (readings worse than 50 m are thrown
    // away, so in a covered car park the last kept one can be from the road
    // outside): let the technician tap. Start Job takes a fresh reading and
    // the server still refuses beyond 500 m. Disabled, the button could not
    // be reached at all and only Request hold was left.
    if (dest == null || lat == null || lng == null) return true;
    final fixAt = _lastFixAt;
    if (fixAt == null ||
        DateTime.now().difference(fixAt) > const Duration(seconds: 60)) {
      return true;
    }
    final meters = Geolocator.distanceBetween(
      lat,
      lng,
      dest.lat,
      dest.lng,
    );
    return meters <= startMaxMeters;
  }

  double? get distanceToJobMeters {
    final dest = jobLatLng();
    final lat = lastLatitude;
    final lng = lastLongitude;
    if (dest == null || lat == null || lng == null) return null;
    return Geolocator.distanceBetween(lat, lng, dest.lat, dest.lng);
  }

  /// Activity tab: paginated assigned jobs, newest first.
  /// Returns true only when a page was actually applied to [jobHistory].
  /// Reloads of the list that have not answered yet.
  int _historyReloadsOut = 0;

  Future<bool> fetchHistory({bool reset = true}) async {
    // "Older jobs" waits for a reload that is out. Asked for in the same
    // moment (opening Activity does both) it became the newest request, the
    // reload's answer was thrown away as out of date, and the list kept its
    // old statuses: a job just completed still read "In progress".
    if (!reset && _historyReloadsOut > 0) {
      historyLoadingMore = false;
      return false;
    }
    final token = ++_historyRequestToken;
    if (reset) {
      historyPage = 1;
      _historyReloadsOut++;
      // Keep the last list visible until the new page lands — clearing here
      // made Activity flash empty whenever the tab refreshed. Whether there
      // are older jobs is for the answer to say; saying "yes" here is what
      // set the request for older jobs off.
    }
    var ok = false;
    try {
      final response = await DioHelper.getData(
        url: EndPoints.technicianJobs,
        query: {'page': historyPage, 'limit': 20},
      );
      // A newer load started while this one was in flight — drop the stale page
      // instead of racing it into jobHistory.
      if (token != _historyRequestToken) {
        historyLoadingMore = false;
        return false;
      }
      if (response.statusCode == 200) {
        final jobs = response.data['jobs'];
        if (jobs is List) {
          final pageJobs = jobs
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
          if (reset) {
            jobHistory = pageJobs;
          } else {
            jobHistory = [...jobHistory, ...pageJobs];
          }
          historyHasMore = response.data['has_more'] == true;
          ok = true;
        }
      }
    } catch (_) {
      // History is best-effort
    } finally {
      if (reset) _historyReloadsOut--;
    }
    if (token == _historyRequestToken) historyLoadFailed = !ok;
    historyLoadingMore = false;
    _emitLoaded();
    return ok;
  }

  Future<void> loadMoreHistory() async {
    if (!historyHasMore ||
        historyLoadingMore ||
        _historyReloadsOut > 0 ||
        isClosed) {
      return;
    }
    final previousPage = historyPage;
    final requestedPage = previousPage + 1;
    historyLoadingMore = true;
    historyPage = requestedPage;
    final ok = await fetchHistory(reset: false);
    // Roll the page back if it never landed, otherwise a single failed request
    // silently drops 20 jobs out of the Activity list for the rest of the
    // session. Skip the rollback when a reset load already rewound the cursor.
    if (!ok && historyPage == requestedPage) {
      historyPage = previousPage;
    }
  }

  void _syncSessionPoll() {
    final shouldPoll = isOnline || activeJob != null;
    if (shouldPoll && _sessionPollTimer == null) {
      _sessionPollTimer = Timer.periodic(
        const Duration(seconds: 45),
        (_) {
          // The socket gives up after a long outage; nothing else restarts it
          // while the app stays in the background.
          _socketService.ensureConnected();
          fetchSession();
        },
      );
    } else if (!shouldPoll && _sessionPollTimer != null) {
      _sessionPollTimer?.cancel();
      _sessionPollTimer = null;
    }
  }

  Future<void> toggleOnlineStatus() async {
    // The job guards are about going Offline. An Offline technician who was
    // given a job (dispatch does not check status) must still be able to come
    // Online; the server checks only the Offline direction too.
    if (isOnline && hasIncomingAssignedJob) {
      emit(HomeActionError(
        t('Accept pending job assignments before going Offline'),
      ));
      return;
    }
    if (isOnline && hasBlockingFulfillJob) {
      emit(HomeActionError(
        t('Finish your active job before going Offline'),
      ));
      return;
    }

    final newStatus = isOnline ? 'Offline' : 'Online';
    isLoadingStatus = true;
    _emitLoaded();

    try {
      // Going Online requires location (Always when available).
      if (newStatus == 'Online') {
        final ok = await _ensureLocationPermission(
          request: true,
          requireAlways: true,
        );
        if (!ok) {
          isLoadingStatus = false;
          locationWarning = true;
          if (isClosed) return;
          emit(HomeActionError(
            preciseLocationOff
                ? t('Turn on "Use precise location" for this app, then slide to go Online again.')
                : !kIsWeb && Platform.isIOS
                ? t('On iPhone, location must be set to Always so dispatch can see you on the Live Map when the app is in the background.')
                : !kIsWeb && Platform.isAndroid
                    ? t('On Android, location must be set to Allow all the time so dispatch can see you on the Live Map when the app is in the background.')
                    : t('Location must be allowed to go Online. Enable GPS and set location to Always / Allow all the time.'),
          ));
          _emitLoaded();
          return;
        }
      }

      final response = await DioHelper.patchData(
        url: EndPoints.status,
        data: {'status': newStatus},
      );
      if (response.statusCode == 200) {
        isOnline = newStatus == 'Online';
        locationWarning = false;
        if (isOnline) {
          // Kick off the background stream immediately so Live Map updates right away.
          _syncLocationTracking();
        }
      } else {
        final err = DioHelper.errorMessage(response);
        if (isClosed) return;
        emit(HomeActionError(err ?? t('Failed to update status')));
      }
    } catch (_) {
      if (isClosed) return;
      emit(HomeActionError(t('Failed to update status')));
    }

    isLoadingStatus = false;
    _emitLoaded();
    _syncLocationTracking();
    _syncSessionPoll();
  }

  String? get jobId {
    final id = activeJob?['_id'] ?? activeJob?['job_id'];
    return id?.toString();
  }

  String get jobIdShort {
    final id = jobId ?? '';
    if (id.isEmpty) return '';
    return id.length > 6 ? id.substring(id.length - 6) : id;
  }

  String get jobStatus =>
      (activeJob?['job_status'] ?? activeJob?['status'] ?? '').toString();

  /// True when tech is on fulfill path and must not go Offline or accept overwrites.
  bool get hasBlockingActiveJob => _isFulfillPathStatus(jobStatus);

  bool get hasBlockingFulfillJob {
    if (activeJobs.isEmpty) {
      return hasBlockingActiveJob;
    }
    return activeJobs.any((j) {
      final status = (j['job_status'] ?? j['status'] ?? '').toString();
      return JobFulfillStatus.isBlocking(
        status,
        paymentStatus: j['payment_status']?.toString(),
      );
    });
  }

  bool get hasIncomingAssignedJob {
    if (jobStatus == 'assigned') return true;
    return activeJobs.any((j) {
      final status = (j['job_status'] ?? j['status'] ?? '').toString();
      return status == 'assigned';
    });
  }

  /// Jobs assigned longer ago than this never ring (see [_ringForWaitingJob]).
  static const Duration ringWindow = Duration(hours: 6);

  /// An assigned job that is recent enough to ring.
  static bool isRingableAssignment(Map<String, dynamic> job) {
    final status = (job['job_status'] ?? job['status'] ?? '').toString();
    if (status != 'assigned') return false;
    final at = DateTime.tryParse(
      (job['assigned_at'] ?? job['createdAt'] ?? '').toString(),
    );
    return at == null || DateTime.now().difference(at) <= ringWindow;
  }

  /// A job waiting to be accepted that should keep the alarm going. Months-old
  /// assigned jobs (production has technicians with dozens) used to count, so
  /// the alarm for a job that was then cancelled or reassigned never stopped.
  bool get hasRingableAssignedJob {
    final current = activeJob;
    if (current != null && jobStatus == 'assigned' &&
        isRingableAssignment(current)) {
      return true;
    }
    return activeJobs.any(isRingableAssignment);
  }

  /// Assigned (not yet accepted) jobs waiting in the queue — surfaced on Home
  /// via the pending-assignments banner and in Activity → Accept job.
  List<Map<String, dynamic>> get pendingAssignedJobs => activeJobs
      .where((j) =>
          (j['job_status'] ?? j['status'] ?? '').toString() == 'assigned')
      .toList();

  /// Jobs the technician has taken on and not finished, the one opened last
  /// first. Home offers the way back to them.
  List<Map<String, dynamic>> get jobsInProgress {
    const open = {'accepted', 'en_route', 'arrived', 'in_progress', 'on_hold'};
    String idOf(Map<String, dynamic> j) =>
        (j['_id'] ?? j['job_id'])?.toString() ?? '';
    bool isOpen(Map<String, dynamic> j) =>
        open.contains((j['job_status'] ?? j['status'] ?? '').toString());

    final list = activeJobs.where(isOpen).toList();
    final current = activeJob;
    if (current != null &&
        isOpen(current) &&
        !list.any((j) => idOf(j) == idOf(current))) {
      list.insert(0, current);
    }
    final focused = _focusedJobId ?? jobId;
    final i = list.indexWhere((j) => idOf(j) == focused);
    if (i > 0) list.insert(0, list.removeAt(i));
    return list;
  }

  /// Add job is available whenever the tech is online.
  bool get canShowAddJob => isOnline;

  Map<String, dynamic>? get holdRequest {
    final raw = activeJob?['hold_request'];
    if (raw is Map) return Map<String, dynamic>.from(raw);
    return null;
  }

  String? get holdRequestStatus => holdRequest?['status']?.toString();

  bool get hasPendingHoldRequest => holdRequestStatus == 'pending';

  bool get canRequestHold {
    const holdable = {'accepted', 'en_route', 'arrived', 'in_progress'};
    return holdable.contains(jobStatus) && !hasPendingHoldRequest;
  }

  /// Slide toggle enabled only when no incoming/active fulfill job blocks it.
  bool get canToggleOnlineStatus =>
      !isOnline || (!hasBlockingFulfillJob && !hasIncomingAssignedJob);

  /// Short hint shown under the slider when offline is blocked.
  String? get offlineToggleBlockedReason {
    if (canToggleOnlineStatus) return null;
    if (hasIncomingAssignedJob) {
      return t('Accept pending job assignments before going offline');
    }
    if (hasBlockingFulfillJob) {
      return t('Finish your active job before going offline');
    }
    return null;
  }

  bool _isFulfillPathStatus(String status) {
    return JobFulfillStatus.isBlocking(
      status,
      paymentStatus: activeJob?['payment_status']?.toString(),
    );
  }

  String get customerName {
    final fromClient = activeJob?['clientName']?.toString();
    if (fromClient != null && fromClient.isNotEmpty) return fromClient;

    final customer = activeJob?['customer_id'] ?? activeJob?['customer'];
    if (customer is! Map) return 'Customer';
    if (customer['name'] != null) return customer['name'].toString();
    final first = customer['first_name'] ?? '';
    final last = customer['last_name'] ?? '';
    final name = '$first $last'.trim();
    return name.isEmpty ? 'Customer' : name;
  }

  String get customerPhone {
    final fromClient = activeJob?['clientMobileNumber']?.toString();
    if (fromClient != null && fromClient.isNotEmpty) return fromClient;

    final customer = activeJob?['customer_id'] ?? activeJob?['customer'];
    if (customer is! Map) return '';
    return (customer['phone'] ?? customer['phone_number'] ?? '').toString();
  }

  String get jobIssue {
    final issue = (activeJob?['issue'] ?? '').toString();
    return issue.isEmpty ? 'Roadside assistance' : issue;
  }

  String get jobType {
    final t = (activeJob?['jobType'] ?? activeJob?['job_type'] ?? '').toString();
    return t;
  }

  /// The job's place as words: the address as dispatch or the customer
  /// wrote it, when there is one. The pin's numbers only when there is
  /// nothing else to show. The map and Navigate go by [jobLocation].
  /// The place in words dispatch typed beside the pin (villa, street,
  /// building) or the customer's booking address. The server keeps the pin
  /// as coordinates, so without these words the technician saw only
  /// "25.26, 51.48" (dispatcher QA, 28 Nov 2026). Empty when none.
  String get jobPlaceWords =>
      (activeJob?['location_label'] ?? '').toString().trim();

  /// The customer's or caller's note for the technician (gate code, floor,
  /// landmark). Shown with the place, under the same rule: never before
  /// Start En Route, never in the lock-screen alert. Empty when none.
  String get jobCustomerNote =>
      (activeJob?['customer_note'] ?? '').toString().trim();

  String get jobAddress {
    final words = jobPlaceWords;
    if (words.isNotEmpty) return words;
    final raw = activeJob?['location'];
    if (raw is String) {
      final text = raw.trim();
      final isNumbers = RegExp(
        r'^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$',
      ).hasMatch(text);
      if (text.isNotEmpty && text != 'Location not provided' && !isNumbers) {
        return text;
      }
    }
    return jobLocation;
  }

  String get jobLocation {
    final job = activeJob;
    if (job == null) return 'Location not provided';

    final ll = jobLatLng(job);
    if (ll != null) return '${ll.lat}, ${ll.lng}';

    // Prefer explicit lat/lng fields (SOS payloads often include these).
    final lat = job['latitude'] ??
        job['lat'] ??
        (job['location'] is Map
            ? (job['location']['latitude'] ?? job['location']['lat'])
            : null);
    final lng = job['longitude'] ??
        job['lng'] ??
        (job['location'] is Map
            ? (job['location']['longitude'] ?? job['location']['lng'])
            : null);
    if (lat is num && lng is num) {
      return '${lat.toDouble()}, ${lng.toDouble()}';
    }
    if (lat != null && lng != null) {
      final la = double.tryParse(lat.toString());
      final ln = double.tryParse(lng.toString());
      if (la != null && ln != null) return '$la, $ln';
    }

    final loc = job['location'];
    if (loc is Map) {
      final rawCoords = loc['coordinates'];
      // GeoJSON Point is [lng, lat] — normalize to "lat, lng" for the map.
      if (rawCoords is List && rawCoords.length >= 2) {
        final a = double.tryParse(rawCoords[0].toString());
        final b = double.tryParse(rawCoords[1].toString());
        if (a != null && b != null) {
          // Heuristic: if first value looks like longitude (Qatar ~51), swap.
          if (a.abs() > 90 || (a > 40 && a < 60 && b > 20 && b < 30)) {
            return '$b, $a';
          }
          return '$a, $b';
        }
      }
      final coords = rawCoords?.toString() ?? '';
      if (coords.isNotEmpty) return coords;
    }
    final asString = (loc ?? '').toString().trim();
    return asString.isEmpty ? 'Location not provided' : asString;
  }

  double? get jobPrice {
    final p = activeJob?['price'];
    if (p is num) return p.toDouble();
    return double.tryParse(p?.toString() ?? '');
  }

  Future<bool> acceptJob() async {
    final id = jobId;
    if (id == null) return false;
    // Stop alarm immediately — do not wait for the accept API round-trip.
    // The job is recorded as dealt with only once the server has accepted it;
    // marking it first left a failed accept with no alarm.
    await JobNotificationService.instance
        .cancelUrgentJobNotification(jobId: id, markHandled: false);
    _acceptPendingId = id;
    final ok = await _runJobAction(
      () => DioHelper.postData(url: EndPoints.acceptJob(id), data: {}),
      optimisticStatus: 'accepted',
      onSuccess: () {
        activeJob!['job_status'] = 'accepted';
        activeJob!['status'] = 'accepted';
        // The shell opens this job right after accept — pin it.
        _focusedJobId = id;
        // ignore: discarded_futures
        CacheHelper.remove(kPendingJobIdKey);
        // ignore: discarded_futures
        JobNotificationService.instance.cancelUrgentJobNotification(jobId: id);
        _upsertHistoryJob(activeJob!);
      },
    );
    _endAcceptPending();
    // Another job may still be waiting, or this accept failed.
    _ringForWaitingJob();
    // Accepted before the full job had been read (see onNewJobAssigned).
    if (ok && jobId == id && jobLatLng() == null && !isClosed) fetchSession();
    return ok;
  }

  /// Accept a specific assigned job by id (Activity details / pending banner)
  /// without swapping [activeJob] away from a job mid-fulfill.
  Future<bool> acceptJobById(String jobId) async {
    if (jobId.isEmpty || isLoadingAction) return false;
    await JobNotificationService.instance
        .cancelUrgentJobNotification(jobId: jobId, markHandled: false);
    final touchThisActiveJob = this.jobId == jobId && activeJob != null;
    // Busy on another job: accept this one and stay on the current one. The
    // screen, and the live position the customer sees, must not move to it.
    final busyElsewhere = activeJob != null &&
        this.jobId != jobId &&
        _isFulfillPathStatus(jobStatus);
    _acceptPendingId = jobId;
    final ok = await _runJobAction(
      () => DioHelper.postData(url: EndPoints.acceptJob(jobId), data: {}),
      optimisticStatus: touchThisActiveJob ? 'accepted' : null,
      onSuccess: () {
        // ignore: discarded_futures
        CacheHelper.remove(kPendingJobIdKey);
        final idx = activeJobs.indexWhere(
          (j) => (j['_id'] ?? j['job_id'])?.toString() == jobId,
        );
        if (idx >= 0) {
          activeJobs[idx]['job_status'] = 'accepted';
          activeJobs[idx]['status'] = 'accepted';
        }
        if (touchThisActiveJob) {
          activeJob!['job_status'] = 'accepted';
          activeJob!['status'] = 'accepted';
        }
        if (!busyElsewhere) _focusedJobId = jobId;
        // ignore: discarded_futures
        JobNotificationService.instance.markAlarmHandledForJob(jobId);
        if (!hasRingableAssignedJob) {
          // ignore: discarded_futures
          JobNotificationService.instance
              .cancelUrgentJobNotification(markHandled: false);
        }
        // Sync queue in background — do not block Accept → navigate.
        // ignore: discarded_futures
        fetchSession();
      },
    );
    _endAcceptPending();
    _ringForWaitingJob();
    return ok;
  }

  /// Insert or merge a job payload into [activeJobs] by id.
  void _upsertQueuedJob(Map<String, dynamic> job) {
    final id = (job['_id'] ?? job['job_id'])?.toString();
    if (id == null || id.isEmpty) return;
    final idx = activeJobs.indexWhere(
      (j) => (j['_id'] ?? j['job_id'])?.toString() == id,
    );
    if (idx >= 0) {
      activeJobs[idx] = {...activeJobs[idx], ...job};
    } else {
      activeJobs.add(Map<String, dynamic>.from(job));
    }
    _upsertHistoryJob(job);
  }

  /// Keep Activity in sync with accept / socket updates without waiting for
  /// the next GET /technicians/jobs.
  void _upsertHistoryJob(Map<String, dynamic> job) {
    final id = (job['_id'] ?? job['job_id'])?.toString();
    if (id == null || id.isEmpty) return;
    final idx = jobHistory.indexWhere(
      (j) => (j['_id'] ?? j['job_id'])?.toString() == id,
    );
    if (idx >= 0) {
      jobHistory[idx] = {...jobHistory[idx], ...job};
    } else {
      jobHistory = [Map<String, dynamic>.from(job), ...jobHistory];
    }
  }

  /// REST-first lifecycle. Do **not** also emit startEnRoute/markArrived/startJob:
  /// REST already advances status + notifies the customer; a follow-up socket emit
  /// fails the server's status gate and surfaces a false error toast.
  Future<bool> startEnRoute() async {
    final id = jobId;
    if (id == null) return false;
    return _runJobAction(
      () => DioHelper.patchData(
        url: EndPoints.updateJobStatus(id),
        data: {'job_status': 'en_route'},
      ),
      // Not shown as en route until the server agrees: en route is what
      // brings the customer's place and the map up (see `JobReveal`), and a
      // slow or refused request must not show them.
      onSuccess: () => _setStatusOf(id, 'en_route'),
    );
  }

  /// Writes [status] onto job [id] wherever the app holds it. Never onto
  /// "the job on screen": by the time a request answers, that can be
  /// another job.
  void _setStatusOf(String id, String status) {
    final current = activeJob;
    if (current != null && jobId == id) {
      current['job_status'] = status;
      current['status'] = status;
    }
    for (final job in activeJobs) {
      if ((job['_id'] ?? job['job_id'])?.toString() == id) {
        job['job_status'] = status;
        job['status'] = status;
      }
    }
  }

  /// Marks arrival. [automatic] is true when the app did it because the
  /// phone reached the customer's place (see [_checkArrival]).
  Future<bool> markArrived({bool automatic = false}) async {
    final id = jobId;
    if (id == null) return false;
    final lat = lastLatitude;
    final lng = lastLongitude;
    final ok = await _runJobAction(
      () => DioHelper.postData(
        url: EndPoints.markArrived(id),
        data: {
          if (lat != null) 'latitude': lat,
          if (lng != null) 'longitude': lng,
          if (automatic) 'automatic': true,
        },
      ),
      // Not shown as arrived until the server agrees: arrival is what
      // brings the price up.
      onSuccess: () {
        _setStatusOf(id, 'arrived');
        // Set before the screens are told, so the job screen can say it.
        if (automatic) autoArrivedJobId = id;
      },
      // The app's own attempt: a failure is retried or left to the button,
      // not shown as an error the technician did nothing to cause.
      quiet: automatic,
    );
    return ok;
  }

  // ---- Arrival by GPS ------------------------------------------------------

  /// Within this many metres of the customer's pin counts as there
  /// (owner, 6 Dec 2026: 500 m; the server holds the same limit).
  static const double autoArriveMeters = 500;

  /// A fix must be at least this sure of itself to mark an arrival. The
  /// same limit position tracking uses, so no fix passes one and not the
  /// other.
  static const double autoArriveMaxAccuracyMeters =
      LocationTracking.maxAcceptableAccuracyMeters;

  /// A fix older than this is where the phone was, not where it is.
  static const Duration autoArriveMaxFixAge = Duration(minutes: 2);

  /// After a failed attempt the app waits this long times the number of
  /// failures (two minutes at most) and tries again: there is no button to
  /// fall back on, so it never gives up.
  static const Duration autoArriveRetryGap = Duration(seconds: 30);
  static const Duration autoArriveMaxRetryGap = Duration(minutes: 2);

  /// The job the app marked as arrived by GPS; the job screen says so once
  /// and clears it.
  String? autoArrivedJobId;

  String? _nearJobId;
  DateTime? _nearSince;
  bool _autoArriving = false;
  String? _autoArriveFailedJobId;
  int _autoArriveFailures = 0;
  DateTime? _autoArriveNotBefore;

  /// True when the arrival of [job] (the active job when left out) is the
  /// phone's doing and the technician has no button for it: an office job
  /// with a pin. A job the technician added themselves, or one with no pin,
  /// has nothing to measure against and keeps "I've Arrived".
  bool get arrivalIsAutomatic => !isOwnCreatedJob && jobLatLng() != null;

  /// While en route, marks the arrival as soon as the phone is within
  /// [autoArriveMeters] of the customer's pin (owner, 6 Dec 2026). The
  /// technician cannot mark it themselves; the server refuses an arrival
  /// from further away.
  void _checkArrival(Position position, {DateTime? now}) {
    final id = jobId;
    if (id == null || jobStatus != 'en_route' || isOwnCreatedJob) {
      _nearJobId = null;
      _nearSince = null;
      return;
    }
    if (_autoArriving || isLoadingAction) return;
    final dest = jobLatLng();
    if (dest == null) return;
    final meters = Geolocator.distanceBetween(
      position.latitude,
      position.longitude,
      dest.lat,
      dest.lng,
    );
    // A rough fix still counts when even its worst case is inside the
    // circle.
    if (position.accuracy > autoArriveMaxAccuracyMeters &&
        meters + position.accuracy > autoArriveMeters) {
      return;
    }
    // The clock is the time the fix was MEASURED, not the time it reached
    // this code: the heartbeat hands the phone's remembered fix back in
    // every few seconds, and the same reading twice is still one reading.
    if (now == null &&
        DateTime.now().difference(position.timestamp).abs() >
            autoArriveMaxFixAge) {
      return;
    }
    final at = now ?? position.timestamp;

    if (_autoArriveFailedJobId != id) {
      _autoArriveFailedJobId = null;
      _autoArriveFailures = 0;
      _autoArriveNotBefore = null;
    }
    final notBefore = _autoArriveNotBefore;
    if (notBefore != null && at.isBefore(notBefore)) return;

    if (meters > autoArriveMeters) {
      _nearJobId = null;
      _nearSince = null;
      return;
    }
    final since = _nearSince;
    if (_nearJobId != id || since == null) {
      // The first fix inside the circle is not enough on its own: one
      // reading can jump. The next one settles it.
      _nearJobId = id;
      _nearSince = at;
      return;
    }
    if (!at.isAfter(since)) return; // the same reading again

    _autoArriving = true;
    markArrived(automatic: true).then((ok) {
      if (ok) {
        _autoArriveFailedJobId = null;
        _autoArriveFailures = 0;
        _autoArriveNotBefore = null;
        return;
      }
      _autoArriveFailedJobId = id;
      _autoArriveFailures++;
      final gap = autoArriveRetryGap * _autoArriveFailures;
      _autoArriveNotBefore =
          at.add(gap > autoArriveMaxRetryGap ? autoArriveMaxRetryGap : gap);
      // The server may have recorded the arrival although its answer was
      // lost; the refresh shows the true stage either way.
      if (!isClosed) fetchSession();
    }).whenComplete(() {
      _autoArriving = false;
      _nearJobId = null;
      _nearSince = null;
    });
  }

  /// "Check my location" on the job screen while en route: takes a fresh
  /// reading and marks the arrival if it is within [autoArriveMeters] of
  /// the pin. For a phone whose position has gone quiet or rough; it never
  /// marks an arrival from further away. Returns null when the job is now
  /// arrived, otherwise what to tell the technician.
  Future<String?> checkArrivalNow({Position? reading}) async {
    final id = jobId;
    if (id == null || jobStatus != 'en_route') return null;
    if (isLocating || isLoadingAction || _autoArriving) return null;
    final dest = jobLatLng();
    if (dest == null) return t('Customer location missing on this job');
    Position? pos = reading;
    if (pos == null) {
      isLocating = true;
      _emitLoaded();
      try {
        pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 8),
          ),
        );
      } catch (_) {}
      isLocating = false;
      if (isClosed) return null;
      _emitLoaded();
    }
    if (pos == null) return t('Could not get your GPS position');
    if (jobId != id || jobStatus != 'en_route') return null;
    lastLatitude = pos.latitude;
    lastLongitude = pos.longitude;
    _lastFixAt = pos.timestamp;
    final meters = Geolocator.distanceBetween(
      pos.latitude,
      pos.longitude,
      dest.lat,
      dest.lng,
    );
    if (meters > autoArriveMeters) {
      _emitLoaded();
      return t(
        'You are {away} from the customer. Arrival is marked within {max} m.',
        {'away': distanceLabel(meters), 'max': autoArriveMeters.toInt()},
      );
    }
    _autoArriving = true;
    try {
      final ok = await markArrived(automatic: true);
      if (ok) return null;
      return lastActionError ??
          t('Could not mark the arrival. Check your connection and try again.');
    } finally {
      _autoArriving = false;
    }
  }

  /// "350 m" under a kilometre, "2.4 km" from there on, in the app's digits.
  static String distanceLabel(double meters) {
    if (meters < 1000) {
      return t('{n} m', {'n': localDigits('${(meters / 10).round() * 10}')});
    }
    return t('{n} km', {'n': localDigits((meters / 1000).toStringAsFixed(1))});
  }

  @visibleForTesting
  void debugPosition(Position position, {DateTime? now}) {
    lastLatitude = position.latitude;
    lastLongitude = position.longitude;
    _checkArrival(position, now: now);
  }

  Future<void> startJob() async {
    final id = jobId;
    if (id == null || isLocating || isLoadingAction) return;
    lastActionError = null;
    double? lat = lastLatitude;
    double? lng = lastLongitude;
    if (!isOwnCreatedJob) {
      // The fix can take seconds. Show progress and refuse further taps: the
      // button used to look dead, and each extra tap queued another request.
      isLocating = true;
      _emitLoaded();
      try {
        final pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 8),
          ),
        );
        lat = pos.latitude;
        lng = pos.longitude;
        lastLatitude = lat;
        lastLongitude = lng;
      } catch (_) {}
      isLocating = false;
    }
    await _runJobAction(
      () => DioHelper.postData(
        url: EndPoints.startJob(id),
        data: {
          if (lat != null) 'latitude': lat,
          if (lng != null) 'longitude': lng,
        },
      ),
      optimisticStatus: 'in_progress',
      onSuccess: () {
        activeJob!['job_status'] = 'in_progress';
        activeJob!['status'] = 'in_progress';
      },
    );
  }

  /// The last price save was refused because the customer has an open card
  /// checkout. The way out (cancel the card payment) is in the payment sheet.
  bool priceLockedByCard = false;

  Future<bool> updateJobDetails(Map<String, dynamic> fields) async {
    final id = jobId;
    if (id == null) return false;
    lastActionError = null;
    priceLockedByCard = false;
    isLoadingAction = true;
    _emitLoaded();
    try {
      final res = await DioHelper.patchData(
        url: EndPoints.updateJobDetails(id),
        data: fields,
      );
      if (res.statusCode == 200 || res.statusCode == 201) {
        final job = res.data['job'];
        if (job is Map) {
          activeJob = {...?activeJob, ...Map<String, dynamic>.from(job)};
        } else {
          activeJob = {...?activeJob, ...fields};
        }
        if (res.data['signatureCleared'] == true) {
          signatureClearedBanner = true;
          activeJob?['customerSignatureUrl'] = '';
          activeJob?['customerSignedAt'] = null;
        }
        isLoadingAction = false;
        _emitLoaded();
        return true;
      }
      // Keep the server's reason (price locked by a card payment, already
      // paid, over the limit) so the screen can say why nothing was saved.
      lastActionError = DioHelper.errorMessage(res);
      priceLockedByCard =
          res.data is Map && res.data['code']?.toString() == 'PRICE_LOCKED';
    } catch (_) {}
    isLoadingAction = false;
    _emitLoaded();
    return false;
  }

  Future<bool> uploadCustomerSignatureBytes(Uint8List bytes) async {
    final id = jobId;
    if (id == null) return false;
    try {
      final form = FormData.fromMap({
        'signature': MultipartFile.fromBytes(
          bytes,
          filename: 'signature.png',
          contentType: DioMediaType('image', 'png'),
        ),
      });
      final res = await DioHelper.postData(
        url: EndPoints.uploadSignature(id),
        data: form,
      );
      if (res.statusCode == 200 || res.statusCode == 201) {
        final data = res.data;
        if (data is Map) {
          final url = data['customerSignatureUrl']?.toString() ?? '';
          final signedAt = data['customerSignedAt'];
          if (url.isNotEmpty && signedAt != null) {
            // A refresh sent before the upload may still be on its way back;
            // its copy of the job has no signature and would grey out
            // Complete Job until the next poll.
            _sessionRequestToken++;
            activeJob = {
              ...?activeJob,
              'customerSignatureUrl': url,
              'customerSignedAt': signedAt,
            };
            signatureClearedBanner = false;
            _emitLoaded();
            return true;
          }
        }
        await fetchSession();
        final url = activeJob?['customerSignatureUrl']?.toString() ?? '';
        final signedAt = activeJob?['customerSignedAt'];
        if (url.isEmpty || signedAt == null) {
          debugPrint('[HomeCubit] signature upload OK but session missing signature');
          return false;
        }
        signatureClearedBanner = false;
        _emitLoaded();
        return true;
      }
    } catch (e) {
      debugPrint('[HomeCubit] uploadCustomerSignature failed: $e');
      if (e is DioException && e.response != null) {
        lastActionError = DioHelper.errorMessage(e.response!);
      }
    }
    return false;
  }

  /// Mobile file-path upload (native). Web uses [uploadCustomerSignatureBytes].
  Future<bool> uploadCustomerSignature(String filePath) async {
    if (kIsWeb) return false;
    final id = jobId;
    if (id == null) return false;
    try {
      final form = FormData.fromMap({
        'signature': await MultipartFile.fromFile(
          filePath,
          filename: 'signature.png',
        ),
      });
      final res = await DioHelper.postData(
        url: EndPoints.uploadSignature(id),
        data: form,
      );
      if (res.statusCode == 200 || res.statusCode == 201) {
        final data = res.data;
        if (data is Map) {
          final url = data['customerSignatureUrl']?.toString() ?? '';
          final signedAt = data['customerSignedAt'];
          if (url.isNotEmpty && signedAt != null) {
            // A refresh sent before the upload may still be on its way back;
            // its copy of the job has no signature and would grey out
            // Complete Job until the next poll.
            _sessionRequestToken++;
            activeJob = {
              ...?activeJob,
              'customerSignatureUrl': url,
              'customerSignedAt': signedAt,
            };
            signatureClearedBanner = false;
            _emitLoaded();
            return true;
          }
        }
        await fetchSession();
        final url = activeJob?['customerSignatureUrl']?.toString() ?? '';
        final signedAt = activeJob?['customerSignedAt'];
        if (url.isEmpty || signedAt == null) return false;
        signatureClearedBanner = false;
        _emitLoaded();
        return true;
      }
    } catch (e) {
      debugPrint('[HomeCubit] uploadCustomerSignature failed: $e');
      if (e is DioException && e.response != null) {
        lastActionError = DioHelper.errorMessage(e.response!);
      }
    }
    return false;
  }

  Future<bool> createJobCard(Map<String, dynamic> body) async {
    lastActionError = null;
    final knownIds = {
      for (final j in activeJobs) (j['_id'] ?? j['job_id'])?.toString(),
    };
    try {
      final res = await DioHelper.postData(
        url: EndPoints.createTechnicianJob,
        data: body,
      );
      if (res.statusCode == 200 || res.statusCode == 201) {
        // Add job opens the created job next — pin it so the session refresh
        // does not surface another active job instead.
        final created = res.data is Map ? (res.data as Map)['job'] : null;
        final createdId =
            created is Map ? (created['_id'] ?? created['id'])?.toString() : null;
        if (createdId != null && createdId.isNotEmpty) {
          _focusedJobId = createdId;
          _rememberOwnJob(createdId);
        }
        await fetchSession();
        await fetchHistory();
        _emitLoaded();
        return true;
      }
      lastActionError =
          DioHelper.errorMessage(res) ?? t('Failed to create job');
    } catch (e) {
      var msg = t('Failed to create job');
      if (e is DioException && e.response != null) {
        msg = DioHelper.errorMessage(e.response!) ?? msg;
      } else {
        // No reply reached the phone, but the server may have created the
        // job. Look before reporting failure, or a second tap makes a
        // duplicate the technician cannot remove.
        await fetchSession();
        for (final j in activeJobs) {
          final id = (j['_id'] ?? j['job_id'])?.toString();
          if (id != null && id.isNotEmpty && !knownIds.contains(id)) {
            _focusedJobId = id;
            activeJob = Map<String, dynamic>.from(j);
            await fetchHistory();
            _emitLoaded();
            return true;
          }
        }
      }
      lastActionError = msg;
    }
    return false;
  }

  void _mergeJobFromResponse(dynamic data) {
    if (data is! Map) return;
    final job = data['job'];
    if (job is! Map) return;
    final merged = Map<String, dynamic>.from(job);
    activeJob = merged;
    final id = (merged['_id'] ?? merged['job_id'])?.toString();
    if (id == null || id.isEmpty) return;
    final idx = activeJobs.indexWhere(
      (j) => (j['_id'] ?? j['job_id'])?.toString() == id,
    );
    if (idx >= 0) {
      activeJobs[idx] = merged;
    }
  }

  Future<bool> requestJobHold(String reason) async {
    final id = jobId;
    if (id == null) return false;
    lastActionError = null;
    try {
      final res = await DioHelper.postData(
        url: EndPoints.requestHold(id),
        data: {'reason': reason.trim()},
      );
      if (res.statusCode == 200 || res.statusCode == 201) {
        // An older refresh in flight would bring "Request hold" back.
        _sessionRequestToken++;
        _mergeJobFromResponse(res.data);
        _emitLoaded();
        return true;
      }
      lastActionError =
          DioHelper.errorMessage(res) ?? t('Failed to submit hold request');
    } catch (e) {
      var msg = t('Failed to submit hold request');
      if (e is DioException && e.response != null) {
        msg = DioHelper.errorMessage(e.response!) ?? msg;
      }
      lastActionError = msg;
    }
    return false;
  }

  /// Takes the active job off hold. It returns to the stage it was held
  /// at: a job held while in progress is in progress again.
  Future<bool> resumeHeldJob() async {
    final id = jobId;
    if (id == null || isLoadingAction) return false;
    lastActionError = null;
    isLoadingAction = true;
    _emitLoaded();
    try {
      final res = await DioHelper.postData(url: EndPoints.resumeJob(id), data: {});
      if (res.statusCode == 200 || res.statusCode == 201) {
        // A refresh sent before this may still be on its way back; its
        // answer would show the job on hold again.
        _sessionRequestToken++;
        if (jobId == id) _mergeJobFromResponse(res.data);
        final status = res.data is Map ? res.data['job_status']?.toString() : null;
        if (status != null && status.isNotEmpty) _setStatusOf(id, status);
        return true;
      }
      lastActionError =
          DioHelper.errorMessage(res) ?? t('Could not resume the job');
    } catch (e) {
      var msg =
          t('Could not resume the job. Check your connection and try again.');
      if (e is DioException && e.response != null) {
        msg = DioHelper.errorMessage(e.response!) ?? msg;
      }
      lastActionError = msg;
    } finally {
      isLoadingAction = false;
      _emitLoaded();
    }
    // The job may have moved on (resumed by the office, or this reply lost).
    // ignore: discarded_futures
    if (!isClosed) fetchSession();
    return false;
  }

  Future<bool> cancelHoldRequest() async {
    final id = jobId;
    if (id == null) return false;
    lastActionError = null;
    try {
      final res = await DioHelper.deleteData(url: EndPoints.requestHold(id));
      if (res.statusCode == 200) {
        _sessionRequestToken++;
        _mergeJobFromResponse(res.data);
        _emitLoaded();
        return true;
      }
      lastActionError =
          DioHelper.errorMessage(res) ?? t('Failed to cancel hold request');
    } catch (e) {
      var msg = t('Failed to cancel hold request');
      if (e is DioException && e.response != null) {
        msg = DioHelper.errorMessage(e.response!) ?? msg;
      }
      lastActionError = msg;
    }
    return false;
  }

  Future<bool> createSubscription(Map<String, dynamic> body) async {
    try {
      final res = await DioHelper.postData(
        url: EndPoints.createSubscription,
        data: body,
      );
      return res.statusCode == 200 || res.statusCode == 201;
    } catch (_) {
      return false;
    }
  }

  DioMediaType _heroContentType(String filename, String? mime) {
    final lower = '${mime ?? ''} ${filename.toLowerCase()}';
    if (lower.contains('png')) return DioMediaType('image', 'png');
    if (lower.contains('webp')) return DioMediaType('image', 'webp');
    if (lower.contains('gif')) return DioMediaType('image', 'gif');
    if (lower.contains('heic') || lower.contains('heif')) {
      return DioMediaType('image', 'heic');
    }
    return DioMediaType('image', 'jpeg');
  }

  String _heroFilename(XFile file) {
    final name = file.name.trim();
    if (name.isNotEmpty && name.contains('.')) return name;
    final mime = (file.mimeType ?? '').toLowerCase();
    if (mime.contains('png')) return 'home-hero.png';
    if (mime.contains('webp')) return 'home-hero.webp';
    if (mime.contains('gif')) return 'home-hero.gif';
    return 'home-hero.jpg';
  }

  Future<bool> uploadHomeHero(XFile file) async {
    lastActionError = null;
    try {
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty) {
        lastActionError = t('Selected image is empty');
        return false;
      }
      final filename = _heroFilename(file);
      final form = FormData.fromMap({
        'homeHero': MultipartFile.fromBytes(
          bytes,
          filename: filename,
          contentType: _heroContentType(filename, file.mimeType),
        ),
      });
      final res = await DioHelper.postData(
        url: EndPoints.homeHero,
        data: form,
      );
      if (res.statusCode == 200 || res.statusCode == 201) {
        final url = res.data is Map
            ? res.data['homeHeroUrl']?.toString()
            : null;
        if (url != null && url.isNotEmpty) {
          // data: URLs break if we append ?v=; http(s) needs cache bust after upload.
          if (url.startsWith('data:')) {
            homeHeroUrl = url;
          } else {
            final sep = url.contains('?') ? '&' : '?';
            homeHeroUrl =
                '$url${sep}v=${DateTime.now().millisecondsSinceEpoch}';
          }
        }
        _emitLoaded();
        return true;
      }
      lastActionError = DioHelper.errorMessage(res) ?? t('Upload failed');
    } on DioException catch (e) {
      lastActionError = e.response != null
          ? DioHelper.errorMessage(e.response!)
          : t('Upload failed — check network');
      debugPrint('[HomeCubit] uploadHomeHero failed: $e');
    } catch (e) {
      lastActionError = t('Could not read selected image');
      debugPrint('[HomeCubit] uploadHomeHero failed: $e');
    }
    return false;
  }

  Map<String, dynamic>? jobSnapshot(String id) {
    final active = activeJob;
    if (active != null &&
        (active['_id'] ?? active['job_id'])?.toString() == id) {
      return active;
    }
    for (final job in activeJobs) {
      if ((job['_id'] ?? job['job_id'])?.toString() == id) return job;
    }
    return null;
  }

  Future<bool> completeJob({
    String notes = '',
    required String jobReference,
    String? jobId,
    List<String> photoLabels = const [],
  }) async {
    // Pin the caller's job: the 25s session poll can swap [activeJob] while the
    // complete sheet is open, which would post the typed Job ID to another job.
    final id = jobId ?? this.jobId;
    if (id == null) {
      lastActionError =
          t('Job not found. Go back and reopen it from Activity.');
      return false;
    }
    if (isLoadingAction) {
      lastActionError =
          t('Please wait — another action is still in progress.');
      return false;
    }
    lastActionError = null;
    // Server requires the technician-entered Job ID before it will complete.
    final reference = jobReference.trim();
    if (reference.isEmpty) {
      lastActionError = t('Enter the Job ID before completing.');
      return false;
    }
    if (reference.length > 64) {
      lastActionError = t('Job ID is too long (max 64 characters).');
      return false;
    }
    // Use the local job snapshot. A session refresh here can return a stale
    // cached payload (no signature / paid flag) and block a valid complete.
    final readiness = ActionErrors.completionReadiness(jobSnapshot(id));
    if (readiness != null) {
      lastActionError = readiness;
      return false;
    }
    return _runJobAction(
      () => DioHelper.postData(
        url: EndPoints.completeJob(id),
        data: {
          'completion_notes': notes,
          'job_reference': reference,
          if (photoLabels.isNotEmpty) 'completion_photos': photoLabels,
          // Where the job was finished: it may be far from where it began
          // (taken to a garage, delivered elsewhere). The server keeps both.
          if (lastLatitude != null) 'latitude': lastLatitude,
          if (lastLongitude != null) 'longitude': lastLongitude,
        },
      ),
      optimisticStatus: 'completed',
      onSuccess: () {
        lastCompletedJobId = id;
        activeJob = null;
        _focusedJobId = null;
        fetchHistory();
        fetchHomeMeta(force: true);
      },
    );
  }

  Future<bool> addRepairProcedure({
    required String description,
    required double price,
    int quantity = 1,
    String? name,
    String? notes,
    double? cost,
    String? receiptImageUrl,
  }) async {
    final id = jobId;
    if (id == null) return false;
    try {
      final res = await DioHelper.postData(
        url: EndPoints.addRepair(id),
        data: {
          'description': description,
          'price': price,
          'quantity': quantity,
          if (name != null && name.isNotEmpty) 'name': name,
          if (notes != null && notes.isNotEmpty) 'notes': notes,
          if (cost != null) 'cost': cost,
          if (receiptImageUrl != null && receiptImageUrl.isNotEmpty)
            'receipt_image_url': receiptImageUrl,
        },
      );
      return res.statusCode == 200 || res.statusCode == 201;
    } catch (_) {
      return false;
    }
  }

  Future<double?> fetchJobTotal() async {
    final id = jobId;
    if (id == null) return jobPrice;
    try {
      final res = await DioHelper.getData(url: EndPoints.jobTotal(id));
      if (res.statusCode == 200) {
        final t = res.data['total'];
        if (t is num) return t.toDouble();
        return double.tryParse(t?.toString() ?? '');
      }
    } catch (_) {}
    return jobPrice;
  }

  /// Technician confirms collection. [paymentMethod] is cash, card, wallet
  /// or fawran. [cancelCard] cancels the customer's open SkipCash checkout
  /// first — the API refuses if that card payment already went through.
  Future<void> confirmPayment({
    String paymentMethod = 'cash',
    bool cancelCard = false,
  }) async {
    final id = jobId;
    if (id == null) return;
    dynamic body;
    await _runJobAction(
      () async {
        final res = await DioHelper.postData(
          url: EndPoints.confirmPayment(id),
          data: {
            'payment_method': paymentMethod,
            if (cancelCard) 'cancel_card': true,
          },
        );
        body = res.data;
        return res;
      },
      onSuccess: () {
        // The server answers 200 both for a new payment and for a job that
        // was already paid, and says which method is on record. Showing the
        // method just tapped let a job paid by card look paid by cash.
        final reply = PaymentReply(
          body,
          tapped: paymentMethod,
          statusBefore: jobStatus,
        );
        final method = reply.method;
        if (!reply.alreadyPaid) {
          // Best-effort customer socket notify; stay On Job until Complete.
          _socketService.paymentReceived(id, paymentMethod: method);
        }
        if (activeJob != null) {
          activeJob!['payment_status'] = 'paid';
          activeJob!['payment_method'] = method;
        }
        if (reply.paidAnotherWay) {
          // The method's name is written by PaymentReply; the sentence
          // around it is in the app's language.
          _jobNotices.add(
            t(
              'This job was already paid by {method}. '
              'Do not collect it again.',
              {'method': t(PaymentReply.label(method))},
            ),
          );
        }
        if (reply.jobClosed) {
          // A job the office had already completed: paying it finishes it.
          _jobNotices.add(t('Payment recorded. The job is closed.'));
          activeJob = null;
          _focusedJobId = null;
          fetchHistory();
        }
        fetchHomeMeta(force: true);
      },
    );
  }

  /// "Re-check card payment": the API asks SkipCash now, so a payment whose
  /// webhook was lost still unblocks completion.
  Future<void> recheckCardPayment() async {
    final id = jobId;
    if (id == null) return;
    dynamic body;
    await _runJobAction(
      () async {
        final res = await DioHelper.postData(
          url: '/api/jobs/$id/skipcash/recheck',
          data: const {},
        );
        body = res.data;
        return res;
      },
      onSuccess: () {
        final paid = body is Map && body['payment_status']?.toString() == 'paid';
        if (paid && activeJob != null) {
          activeJob!['payment_status'] = 'paid';
          activeJob!['payment_method'] = body['payment_method'] ?? 'card';
        } else {
          lastActionError = t('Card payment not received yet');
          if (!isClosed) emit(HomeActionError(lastActionError!));
        }
        fetchHomeMeta();
      },
    );
  }

  Future<bool> _runJobAction(
    Future Function() request, {
    required void Function() onSuccess,
    String? optimisticStatus,
    bool quiet = false,
  }) async {
    // Re-entrancy guard: a second tap while a job action is in flight would
    // race the first and surface the server's "already accepted" 400 as an error.
    if (isLoadingAction) return false;
    isLoadingAction = true;
    // An earlier failure must not be shown again after this one succeeds.
    lastActionError = null;
    final actedId = jobId;
    final previousStatus = jobStatus;
    if (optimisticStatus != null && activeJob != null) {
      activeJob!['job_status'] = optimisticStatus;
      activeJob!['status'] = optimisticStatus;
    }
    _emitLoaded();

    var ok = false;
    try {
      final response = await request();
      if (response.statusCode == 200 || response.statusCode == 201) {
        // A refresh sent before this action may still be on its way back;
        // its reply would put the job back a stage.
        _sessionRequestToken++;
        onSuccess();
        _syncQueueAfterAction(actedId);
        ok = true;
      } else {
        if (optimisticStatus != null && activeJob != null && jobId == actedId) {
          activeJob!['job_status'] = previousStatus;
          activeJob!['status'] = previousStatus;
        }
        if (!quiet) {
          lastActionError = DioHelper.errorMessage(response) ??
              t('Action failed, please try again');
          if (!isClosed) emit(HomeActionError(lastActionError!));
        }
      }
    } catch (e) {
      if (optimisticStatus != null && activeJob != null && jobId == actedId) {
        activeJob!['job_status'] = previousStatus;
        activeJob!['status'] = previousStatus;
      }
      if (!quiet) {
        var msg = t('Action failed, please try again');
        if (e is DioException && e.response != null) {
          msg = DioHelper.errorMessage(e.response!) ?? msg;
        }
        lastActionError = msg;
        if (!isClosed) emit(HomeActionError(msg));
      }
    }

    isLoadingAction = false;
    _emitLoaded();
    _syncLocationTracking();
    _syncSessionPoll();
    // A refused or lost step usually means the job moved on (the step did go
    // through, or the office changed the job). Read it again now instead of
    // leaving the old button up until the next poll, up to 45 s later.
    // ignore: discarded_futures
    if (!ok && !isClosed) fetchSession();
    return ok;
  }

  /// Home and Activity read the queue, which only a refresh used to update.
  /// Until the next one (up to 45 s) a finished job still blocked Offline and
  /// an accepted job still showed as waiting.
  void _syncQueueAfterAction(String? actedId) {
    if (actedId == null || actedId.isEmpty) return;
    final idx = activeJobs.indexWhere(
      (j) => (j['_id'] ?? j['job_id'])?.toString() == actedId,
    );
    final current = activeJob;
    if (current != null && jobId == actedId) {
      if (idx >= 0) {
        activeJobs[idx] = {...activeJobs[idx], ...current};
      } else {
        activeJobs.add(Map<String, dynamic>.from(current));
      }
    } else if (current == null && idx >= 0) {
      activeJobs.removeAt(idx);
    }
  }

  // ─── Location stream management ─────────────────────────────────────────────

  /// Last GPS profile applied to the stream. Restart when idle-online coarse
  /// mode and on-job high accuracy need to swap.
  bool _trackingCoarseIdle = false;

  /// Start or stop the GPS stream based on whether the tech should be tracked.
  /// Uses a foreground service notification on Android so the OS cannot suspend
  /// location delivery when the app is in the background.
  void _syncLocationTracking() {
    // Offline, the position is only needed while a job is under way (the
    // customer follows the van; arrival is marked by GPS). Any job in the
    // list used to count, so an Offline technician with a job on hold, or
    // with an old open job, kept high-accuracy GPS, a wake lock and the
    // "you are online" notice running all night.
    const underWay = {'en_route', 'arrived', 'in_progress'};
    final shouldTrack =
        isOnline || (activeJob != null && underWay.contains(jobStatus));
    final coarseIdle =
        DeviceCapability.isLowEnd && isOnline && activeJob == null;
    if (!shouldTrack) {
      if (_locationStream != null) _stopLocationStream();
      _trackingCoarseIdle = false;
      return;
    }
    if (_locationStream != null && coarseIdle != _trackingCoarseIdle) {
      _stopLocationStream();
    }
    _trackingCoarseIdle = coarseIdle;
    if (_locationStream == null) {
      _startLocationStream();
    }
  }

  LocationSettings _buildLocationSettings() {
    final coarseIdle = _trackingCoarseIdle;
    final accuracy =
        coarseIdle ? LocationAccuracy.medium : LocationAccuracy.high;
    // Time-based, not movement-based: a parked van must still wake Dart so
    // the liveness heartbeat can leave the phone. See streamDistanceFilterMeters.
    final distanceFilter = LocationTracking.streamDistanceFilterMeters;
    final interval = coarseIdle
        ? const Duration(seconds: 8)
        : const Duration(seconds: 4);
    if (kIsWeb) {
      return LocationSettings(
        accuracy: accuracy,
        distanceFilter: distanceFilter,
      );
    }
    if (Platform.isAndroid) {
      return AndroidSettings(
        accuracy: accuracy,
        distanceFilter: distanceFilter,
        intervalDuration: interval,
        // Foreground service keeps the process alive when the app is backgrounded.
        foregroundNotificationConfig: ForegroundNotificationConfig(
          notificationTitle: t('Sanad Technician: you are online'),
          notificationText:
              t('Your location is being shared with dispatch.'),
          enableWakeLock: true,
          enableWifiLock: true,
          notificationIcon: const AndroidResource(
            name: 'ic_launcher',
            defType: 'mipmap',
          ),
        ),
      );
    }
    if (Platform.isIOS) {
      return AppleSettings(
        accuracy: accuracy,
        distanceFilter: distanceFilter,
        activityType: ActivityType.automotiveNavigation,
        // These two keep the stream alive when the app goes to the background.
        allowBackgroundLocationUpdates: true,
        pauseLocationUpdatesAutomatically: false,
        showBackgroundLocationIndicator: true,
      );
    }
    return LocationSettings(
      accuracy: accuracy,
      distanceFilter: distanceFilter,
    );
  }

  void _startLocationStream() {
    _locationStream?.cancel();
    _locationStreamStartedAt = DateTime.now();
    _locationStream = Geolocator.getPositionStream(
      locationSettings: _buildLocationSettings(),
    ).listen(
      _onPositionUpdate,
      onError: (_) {
        locationWarning = true;
        if (!_locationErrorReported) {
          _locationErrorReported = true;
          SentryConfig.captureException(
            StateError('Technician location stream error'),
            tags: const {'component': 'location_stream'},
          );
        }
        // After an error (permission missing, GPS off) the plugin delivers
        // nothing more. Drop the dead subscription so the next refresh, or the
        // return from Settings, starts a new one. Keeping it made the pin
        // freeze until the technician went Offline and Online again.
        _locationStream?.cancel();
        _locationStream = null;
        _emitLoaded();
      },
      cancelOnError: false,
    );

    // Immediately push a fix so the admin Live Map shows the correct position
    // right away instead of waiting for the tech to physically move (the stream
    // is distance-filtered and may not emit for a stationary device).
    _sendCurrentPositionNow();

    // Time-based heartbeat: guarantees the server stays fresh even when the
    // technician is parked and the movement stream is silent.
    _locationHeartbeat?.cancel();
    _locationHeartbeat = Timer.periodic(
      LocationTracking.heartbeatInterval,
      (_) => _sendCurrentPositionNow(),
    );
  }

  void _stopLocationStream() {
    _locationStream?.cancel();
    _locationStream = null;
    _locationHeartbeat?.cancel();
    _locationHeartbeat = null;
    _lastDispatchedLat = null;
    _lastDispatchedLng = null;
    _lastDispatchedAccuracy = null;
    _lastFixAt = null;
    _lastHeartbeatSentAt = null;
    _lastRestSentAt = null;
  }

  bool _isAccuracyAcceptable(double accuracy) {
    if (accuracy <= 0) return false;
    return accuracy <= LocationTracking.maxAcceptableAccuracyMeters;
  }

  bool _shouldDispatchNewPosition(double latitude, double longitude) {
    if (_lastDispatchedLat == null || _lastDispatchedLng == null) return true;
    final meters = Geolocator.distanceBetween(
      _lastDispatchedLat!,
      _lastDispatchedLng!,
      latitude,
      longitude,
    );
    return meters >= LocationTracking.minDispatchMoveMeters;
  }

  /// Liveness heartbeat.
  ///
  /// Re-sends the last accepted pin so dispatch knows the app is alive, but
  /// always carries the time that pin was MEASURED. Refreshing that time from
  /// the OS's own last-known fix first is what separates "parked technician,
  /// GPS healthy" from "GPS died and we are replaying a frozen point" — the
  /// admin Live Map used to show both as a confident live marker.
  Future<void> _sendCurrentPositionNow() async {
    // Tracking has run for a while with nothing accurate enough to send:
    // say so, instead of looking Online with a pin that never moves.
    final startedAt = _locationStreamStartedAt;
    if (_lastDispatchedLat == null &&
        startedAt != null &&
        DateTime.now().difference(startedAt) > const Duration(seconds: 45) &&
        !weakGps) {
      weakGps = true;
      locationWarning = true;
      _emitLoaded();
    }
    // Cheap: reads the OS cache, does not pay for an acquisition.
    try {
      final last = await Geolocator.getLastKnownPosition();
      if (last != null && _isAccuracyAcceptable(last.accuracy)) {
        _onPositionUpdate(last);
      }
    } catch (_) {
      // Fall through to whatever we already hold.
    }

    if (_lastDispatchedLat != null && _lastDispatchedLng != null) {
      _dispatchLocation(
        _lastDispatchedLat!,
        _lastDispatchedLng!,
        accuracy: _lastDispatchedAccuracy,
        fixTime: _lastFixAt,
      );
      return;
    }

    // No pin yet — bootstrap is worth a real GPS read.
    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 10),
        ),
      );
      _onPositionUpdate(position);
    } catch (e, st) {
      SentryConfig.captureException(
        StateError('Location heartbeat GPS read failed'),
        stackTrace: st,
        tags: const {'component': 'location_heartbeat'},
      );
    }
  }

  void _onPositionUpdate(Position position) {
    if (!_isAccuracyAcceptable(position.accuracy)) {
      // Native callback still woke us — that is enough to prove the app is
      // alive even if this reading is too noisy to move the pin.
      _dispatchHeartbeatIfDue();
      return;
    }

    final moved = lastLatitude == null ||
        lastLongitude == null ||
        (position.latitude - lastLatitude!).abs() > 0.000025 ||
        (position.longitude - lastLongitude!).abs() > 0.000025;
    lastLatitude = position.latitude;
    lastLongitude = position.longitude;
    _locationErrorReported = false;
    if (weakGps) {
      weakGps = false;
      locationWarning = true; // cleared, with a redraw, just below
    }

    _lastFixAt = position.timestamp;
    _checkArrival(position);

    if (_shouldDispatchNewPosition(position.latitude, position.longitude)) {
      _dispatchLocation(
        position.latitude,
        position.longitude,
        accuracy: position.accuracy,
        fixTime: position.timestamp,
      );
    } else {
      _dispatchHeartbeatIfDue();
    }

    if (locationWarning) {
      locationWarning = false;
      _lastLocationUiEmitAt = DateTime.now();
      _emitLoaded();
    } else if (moved &&
        LocationTracking.shouldRefreshLocationUi(
          DateTime.now(),
          _lastLocationUiEmitAt,
        )) {
      _lastLocationUiEmitAt = DateTime.now();
      if (!isClosed) {
        locationUiTick.value = locationUiTick.value + 1;
      }
    }
  }

  /// Replay the last accepted pin when the OS woke us but the van has not moved.
  void _dispatchHeartbeatIfDue() {
    if (_lastDispatchedLat == null || _lastDispatchedLng == null) return;
    if (!LocationTracking.shouldSendLiveness(
      DateTime.now(),
      _lastHeartbeatSentAt,
    )) {
      return;
    }
    _dispatchLocation(
      _lastDispatchedLat!,
      _lastDispatchedLng!,
      accuracy: _lastDispatchedAccuracy,
      fixTime: _lastFixAt,
    );
  }

  /// Should this fix also go out over REST?
  ///
  /// Sending every fix on both transports doubled the DB writes and the admin
  /// broadcasts for no benefit. But dropping REST entirely while the socket
  /// "looks" connected is unsafe — a socket can go quiet without disconnecting,
  /// and REST is what corrects the map in that case. So: always when the socket
  /// is down, and on a slow interval otherwise.
  bool _shouldSendRest() {
    if (!_socketService.isConnected) return true;
    final last = _lastRestSentAt;
    if (last == null) return true;
    return DateTime.now().difference(last) >=
        LocationTracking.restFallbackInterval;
  }

  /// Send a coordinate over the socket, with REST as fallback / slow corrective.
  void _dispatchLocation(
    double latitude,
    double longitude, {
    double? accuracy,
    DateTime? fixTime,
  }) {
    _lastDispatchedLat = latitude;
    _lastDispatchedLng = longitude;
    _lastDispatchedAccuracy = accuracy;
    _lastHeartbeatSentAt = DateTime.now();
    if (fixTime != null) _lastFixAt = fixTime;

    _socketService.updateLocation(
      technicianId: technicianId,
      latitude: latitude,
      longitude: longitude,
      jobId: jobId,
      accuracy: accuracy,
      fixTime: fixTime ?? _lastFixAt,
    );

    if (_shouldSendRest()) {
      _lastRestSentAt = DateTime.now();
      _sendLocationRest(
        latitude,
        longitude,
        accuracy: accuracy,
        fixTime: fixTime ?? _lastFixAt,
      );
    }
  }

  /// Fire-and-forget REST PATCH /technicians/location.
  void _sendLocationRest(
    double latitude,
    double longitude, {
    double? accuracy,
    DateTime? fixTime,
  }) {
    Future<void> doSend() async {
      try {
        await DioHelper.patchData(
          url: EndPoints.location,
          data: {
            'latitude': latitude,
            'longitude': longitude,
            if (accuracy != null && accuracy > 0) 'accuracy': accuracy,
            if (fixTime != null) 'fix_time': fixTime.toUtc().toIso8601String(),
            if (jobId != null && jobId!.isNotEmpty) 'job_id': jobId,
          },
        );
      } catch (e, st) {
        // No signal, or Android cutting the sleeping app off the network:
        // expected on the road, and the next heartbeat tries again. Only a
        // server refusal (401, 429, 500...) or an app fault is reported,
        // with its reason, and the same reason at most every 15 minutes.
        if (isNetworkFailure(e)) return;
        final reason = requestFailureReason(e);
        if (!_heartbeatReports.shouldReport(reason)) return;
        SentryConfig.captureException(
          StateError('Location REST heartbeat refused ($reason)'),
          stackTrace: st,
          tags: {'component': 'location_rest_heartbeat', 'reason': reason},
        );
      }
    }
    doSend();
  }

  /// Keeps one failing heartbeat reason from flooding the error reports.
  final ReportThrottle _heartbeatReports = ReportThrottle();

  // ─── Permission helpers ──────────────────────────────────────────────────────

  /// Ensures GPS is enabled and location permission is granted.
  /// [requireAlways] requests "Allow all the time" (needed for Android/iOS background).
  /// On iOS and Android, Online is blocked unless Always / all-the-time is granted.
  Future<bool> _ensureLocationPermission({
    bool request = false,
    bool requireAlways = false,
  }) async {
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        locationWarning = true;
        if (request) await Geolocator.openLocationSettings();
        return false;
      }

      var permission = await Geolocator.checkPermission();

      if (permission == LocationPermission.denied && request) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.deniedForever) {
        locationWarning = true;
        if (request) await Geolocator.openAppSettings();
        return false;
      }

      if (permission == LocationPermission.denied ||
          permission == LocationPermission.unableToDetermine) {
        locationWarning = true;
        return false;
      }

      // Try to upgrade to Always so background Live Map updates keep working.
      if (request &&
          requireAlways &&
          permission == LocationPermission.whileInUse) {
        await Geolocator.requestPermission();
        permission = await Geolocator.checkPermission();
      }

      // iOS / Android: background Live Map requires Always — block Online on whileInUse only.
      if (request &&
          requireAlways &&
          !kIsWeb &&
          (Platform.isIOS || Platform.isAndroid) &&
          permission != LocationPermission.always) {
        locationWarning = true;
        if (request && Platform.isAndroid) {
          await Geolocator.openAppSettings();
        }
        return false;
      }

      // Android 12+: with "Use precise location" off every fix is about 2 km
      // wide and is thrown away, so nothing is ever sent and Start Job stays
      // disabled, with no message.
      if (!kIsWeb && Platform.isAndroid) {
        final accuracy = await Geolocator.getLocationAccuracy();
        preciseLocationOff = accuracy == LocationAccuracyStatus.reduced;
        if (preciseLocationOff) {
          locationWarning = true;
          if (request) await Geolocator.openAppSettings();
          return false;
        }
      }

      locationWarning = weakGps;
      return true;
    } catch (_) {
      locationWarning = true;
      return false;
    }
  }

  /// One line for the Home banner saying what is wrong with location.
  String get locationWarningText {
    if (preciseLocationOff) {
      return t(
        'Precise location is off, so dispatch cannot see you. '
        'Tap, open Permissions > Location and turn on "Use precise location".',
      );
    }
    if (weakGps) {
      return t(
        'No accurate GPS position yet. Move to open sky; '
        'dispatch cannot see you until it arrives.',
      );
    }
    return t(
      'Location or alerts need setup — tap to fix permissions '
      '(Allow all the time + notifications).',
    );
  }

  // Called by the home shell's WidgetsBindingObserver when app is resumed.
  void onAppResumed() {
    _reportLifecycle('foreground');
    _socketService.ensureConnected();
    if (isOnline || activeJob != null) {
      _sendCurrentPositionNow();
    }
    // ignore: discarded_futures
    _hydrateFromPendingNotification();
    // The office may have confirmed a payment while the app was away.
    // ignore: discarded_futures
    fetchHomeMeta();
  }

  /// Last chance to ping dispatch before the OS may freeze Dart.
  void onAppBackgrounded() {
    _reportLifecycle('background');
    // A job still waiting to be accepted goes back into the notification
    // list now that the app's own banner is out of sight.
    if (hasIncomingAssignedJob) _ringForWaitingJob();
    if (!isOnline && activeJob == null) return;
    _sendCurrentPositionNow();
  }

  void _reportLifecycle(String state) {
    final goingBackground = state == 'background';
    if (goingBackground == _appInBackground) return;
    _appInBackground = goingBackground;
    _socketService.emitAppLifecycle(state);
    _sendLifecycleRest(state);
  }

  void _sendLifecycleRest(String state) {
    Future<void> doSend() async {
      try {
        await DioHelper.patchData(
          url: EndPoints.lifecycle,
          data: {'state': state},
        );
      } catch (_) {
        // best-effort — socket path is the primary signal
      }
    }
    doSend();
  }

  /// Clear location warning after user returns from Android Settings.
  Future<void> recheckLocationPermission() async {
    final hadWarning = locationWarning;
    final ok = await _ensureLocationPermission(requireAlways: true);
    if (!ok) {
      if (!hadWarning) _emitLoaded();
      return;
    }
    // Restart tracking if it had stopped; the warning goes when a fix arrives.
    _syncLocationTracking();
    if (hadWarning != locationWarning) _emitLoaded();
  }

  // ─── Cleanup ─────────────────────────────────────────────────────────────────

  Future<void> logout() async {
    // A ringing alarm must stop with the sign-out: afterwards nothing on
    // screen controls it and the push address is gone, so no cancel or
    // reassign push could stop it either.
    try {
      await JobNotificationService.instance
          .cancelUrgentJobNotification(markHandled: false);
    } catch (_) {}
    _stopLocationStream();
    _sessionPollTimer?.cancel();
    _sessionPollTimer = null;
    // Tell the server we are gone BEFORE dropping the socket and the token,
    // otherwise the marker lingers on the admin Live Map until a sweep reaps it.
    // Note: the server refuses Offline while a job is still active, so a
    // mid-job logout still falls back to the sweep — and "On Job" is excluded
    // from that sweep. See the On-Job reconciliation gap.
    await _goOfflineOnBackend();
    _socketService.clearHandlers();
    _socketService.disconnect();
    await JobNotificationService.instance.clearTokenOnBackend();
    await CacheHelper.clear();
  }

  /// Best-effort Offline on logout. Never blocks or throws the logout path:
  /// a failure here just falls back to the server-side sweep.
  Future<void> _goOfflineOnBackend() async {
    try {
      await DioHelper.patchData(
        url: EndPoints.status,
        data: const {'status': 'Offline'},
      ).timeout(const Duration(seconds: 3));
    } catch (e, st) {
      SentryConfig.captureException(
        StateError('Failed to set Offline on logout'),
        stackTrace: st,
        tags: const {'component': 'logout_offline'},
      );
    }
  }

  @override
  Future<void> close() {
    _stopLocationStream();
    _sessionPollTimer?.cancel();
    locationUiTick.dispose();
    _socketService.clearHandlers();
    _socketService.disconnect();
    return super.close();
  }
}

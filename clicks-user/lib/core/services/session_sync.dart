import 'package:clicks_user/core/routing/app_motion.dart';
import 'dart:async';

import 'package:clicks_user/core/helper/app_context.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/features/home/rating_bottom_sheet.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/foundation.dart' show kDebugMode, visibleForTesting;
import 'package:flutter/material.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print('[SessionSync] $msg');
  }
}

/// Which session screen is on top right now (tracking for job X, the SOS
/// timer, Home...). Screens register in initState and leave in dispose.
///
/// Used to decide whether a resync must navigate (scenario 58), and whether a
/// foreground push for a job is redundant because that job is on screen (73).
class ActiveSessionScreen {
  ActiveSessionScreen._();

  static String? _route;
  static String? _id;
  static bool Function()? _isCurrent;
  static Object? _owner;

  // Home is the default: whenever no session screen is registered and a Home
  // is mounted, Home is the registered screen. It used to register like the
  // others, and lost its registration two ways: a replacement Home registered
  // first and the old Home's dispose then cleared it, and a session screen
  // popped back to Home never re-registered it. Resync and push taps then
  // stopped working on Home until the app was restarted.
  static Object? _homeOwner;
  static bool Function()? _homeIsCurrent;

  static void enterHome(Object owner, bool Function() isCurrent) {
    _homeOwner = owner;
    _homeIsCurrent = isCurrent;
  }

  /// Only the Home that registered last can unregister.
  static void leaveHome(Object owner) {
    if (identical(_homeOwner, owner)) {
      _homeOwner = null;
      _homeIsCurrent = null;
    }
  }

  static String? get route =>
      _route ?? (_homeOwner != null ? Routes.home : null);
  static String? get id => _id;
  static String? get key {
    final r = route;
    return r == null ? null : SessionTarget.keyFor(r, _id);
  }

  /// False when another route (notifications, checkout...) is pushed over the
  /// registered screen — a resync must not yank the customer off it.
  static bool get isOnTop {
    if (_route != null) return _isCurrent?.call() ?? true;
    return _homeOwner != null && (_homeIsCurrent?.call() ?? true);
  }

  @visibleForTesting
  static void resetForTest() {
    _route = null;
    _id = null;
    _isCurrent = null;
    _owner = null;
    _homeOwner = null;
    _homeIsCurrent = null;
  }

  /// [isCurrent] is usually `() => ModalRoute.of(context)?.isCurrent ?? true`.
  /// [owner] is the screen's State; pass the same object to [leave].
  static void enter(
    String route, [
    String? id,
    bool Function()? isCurrent,
    Object? owner,
  ]) {
    _route = route;
    _id = (id == null || id.isEmpty) ? null : id;
    _isCurrent = isCurrent;
    _owner = owner;
  }

  /// Update the id once the screen learns it (e.g. the SOS id after create).
  static void updateId(String route, String? id) {
    if (_route == route) _id = (id == null || id.isEmpty) ? null : id;
  }

  /// Only clears when the leaving screen is still the registered one (a
  /// replacement route's initState runs before the old one's dispose).
  ///
  /// Route and id are not enough to tell: the same job's screen is re-opened
  /// over itself by a notification tap or a resync. The old copy then cleared
  /// the new copy's registration, and from then on every push for the job on
  /// screen also popped up as a banner. With an owner, only the screen that
  /// registered last can unregister.
  static void leave(String route, [String? id, Object? owner]) {
    if (owner != null && _owner != null) {
      if (!identical(owner, _owner)) return;
    } else {
      final normalized = (id == null || id.isEmpty) ? null : id;
      if (_route != route || _id != normalized) return;
    }
    _route = null;
    _id = null;
    _isCurrent = null;
    _owner = null;
  }

  /// True when the visible screen is about this job or SOS.
  static bool shows({String? jobId, String? sosId}) {
    if (_id == null) return false;
    return (jobId != null && jobId.isNotEmpty && jobId == _id) ||
        (sosId != null && sosId.isNotEmpty && sosId == _id);
  }
}

/// Re-fetches `/api/jobs/customer/session` whenever realtime may have missed
/// something — the socket came back after a drop, or the app returned to the
/// foreground — and routes through [SessionResume] when the screen shown is
/// no longer the right one (scenarios 58, 65). Screens that ARE right get the
/// fresh session through [updates] and refresh themselves.
class SessionSync with WidgetsBindingObserver {
  SessionSync._();
  static final SessionSync instance = SessionSync._();

  final StreamController<Map<String, dynamic>> _updates =
      StreamController<Map<String, dynamic>>.broadcast();

  /// Every fresh session payload fetched by a resync.
  Stream<Map<String, dynamic>> get updates => _updates.stream;

  /// Hands a session to every listener, as a resync would (screenshots and
  /// tests, where there is no server to fetch one from).
  @visibleForTesting
  void pushForTest(Map<String, dynamic> session) => _updates.add(session);

  StreamSubscription<void>? _reconnectSub;
  StreamSubscription<String>? _sessionMoveSub;
  bool _attached = false;
  bool _running = false;
  DateTime _lastRun = DateTime.fromMillisecondsSinceEpoch(0);
  final Set<String> _ratingPromptedThisRun = <String>{};
  String? _lastTargetKey;

  /// Home opened: ask once about a paid, unrated job (no navigation).
  Future<void> promptRatingFromHome() async {
    if (CacheHelper.getAuthToken() == null) return;
    try {
      final session = await SessionService.getCustomerSession();
      _lastTargetKey = SessionResume.resolve(session).key;
      final context = AppContext.navigatorKey.currentContext;
      if (context == null || !context.mounted) return;
      if (ActiveSessionScreen.route != Routes.home || !ActiveSessionScreen.isOnTop) {
        return;
      }
      await promptRatingOnce(context, session);
    } catch (e) {
      _log('home rating check failed: $e');
    }
  }

  static const Duration _minGap = Duration(seconds: 3);

  void attach(CustomerSocketService socket) {
    if (!_attached) {
      _attached = true;
      WidgetsBinding.instance.addObserver(this);
    }
    _reconnectSub ??= socket.reconnects.listen((_) => resync(reason: 'reconnect'));
    // The inspection fee fell due (or was paid, or ran out): the screen on
    // top may be the SOS countdown, which has no idea a job now exists.
    _sessionMoveSub ??= socket.sessionMoves.listen(
      (event) => resync(reason: event, force: true),
    );
  }

  /// How often a screen that only waits on the server re-checks the session.
  static const Duration waitPollEvery = Duration(seconds: 15);

  /// Where a waiting screen's own poll may move the customer: only forward,
  /// to the next live screen. A poll never sends them Home — an answer with
  /// no SOS in it (a request still being saved, a brief server fault) must
  /// not take someone off their emergency screen.
  @visibleForTesting
  static bool pollMayOpen(SessionTarget target, {String? from}) =>
      const {
        Routes.inCall,
        Routes.findingTechnician,
        Routes.technicianTracking,
        Routes.jobInProgress,
      }.contains(target.route) ||
      // The one step back: a dispatcher put the SOS back in the queue. The
      // customer sat on "In call" with nobody on the line.
      (from == Routes.inCall && target.route == Routes.timerSos);

  /// The periodic re-check for the SOS countdown and "in call" screens. A
  /// missed socket event (the fee falling due, a technician assigned) left
  /// them showing "Help is on its way" until the app was reopened.
  Future<void> pollWhileWaiting(String reason) =>
      resync(reason: reason, forwardOnly: true);

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      resync(reason: 'resume');
    }
  }

  /// Screens that only care whether a navigation is due (and session-free
  /// screens such as checkout) are never yanked: a resync navigates only
  /// from a registered session screen or Home.
  ///
  /// [forwardOnly] is for a waiting screen's poll: see [pollMayOpen].
  Future<void> resync({
    String reason = 'manual',
    bool force = false,
    bool forwardOnly = false,
  }) async {
    if (CacheHelper.getAuthToken() == null) return;
    final now = DateTime.now();
    if (_running || (!force && now.difference(_lastRun) < _minGap)) return;
    if (!ActiveSessionScreen.isOnTop) {
      _log('skip ($reason): no session screen on top');
      return;
    }
    _running = true;
    _lastRun = now;
    try {
      final session = await SessionService.getCustomerSession();
      _updates.add(session);
      final target = SessionResume.resolve(session);
      final context = AppContext.navigatorKey.currentContext;
      if (context == null || !context.mounted) return;
      final latest = ActiveSessionScreen.key;
      if (latest == null || !ActiveSessionScreen.isOnTop) return;
      // A parked job (on hold, at the garage) or an unpaid one is shown as a
      // card on Home, which just received this session: nothing to open.
      if (target.overHome && ActiveSessionScreen.route == Routes.home) {
        _lastTargetKey = target.key;
        return;
      }
      // A screen that has not learned its id yet counts as the same screen
      // when the route matches (no re-push loop).
      final sameScreen = target.key == latest ||
          (ActiveSessionScreen.id == null &&
              target.route == ActiveSessionScreen.route);
      // From Home, only a CHANGE pulls the customer in: one who closed the
      // tracking screen on purpose is not bounced back on every resume.
      if (forwardOnly &&
          !pollMayOpen(target, from: ActiveSessionScreen.route)) {
        return;
      }
      final previous = _lastTargetKey;
      _lastTargetKey = target.key;
      final fromHomeUnchanged =
          ActiveSessionScreen.route == Routes.home && previous == target.key;
      if (!sameScreen && !fromHomeUnchanged) {
        _log('$reason: $latest -> ${target.key}');
        await SessionResume.go(context, session, replace: true);
        return;
      }
      if (target.route == Routes.home && target.ratingPromptJobId != null) {
        await promptRatingOnce(context, session);
      }
    } catch (e) {
      // Transient network/DB trouble: keep the current screen (never route
      // to Home on an error — scenario 67).
      _log('$reason failed: $e');
    } finally {
      _running = false;
    }
  }

  /// Scenario 76: on resume, a paid job the customer has not rated is asked
  /// about ONCE — the server records rating_prompted_at before the sheet
  /// opens, so a dismissed prompt is never shown again.
  Future<void> promptRatingOnce(
    BuildContext context,
    Map<String, dynamic> session,
  ) async {
    final job = session['rating_prompt_job'];
    if (job is! Map) return;
    final jobId = job['_id']?.toString() ?? job['id']?.toString() ?? '';
    if (jobId.isEmpty || !_ratingPromptedThisRun.add(jobId)) return;
    await SessionService.markRatingPrompted(jobId);
    if (!context.mounted) return;
    final tech = SessionResume.techInfoFromJob(job);
    final name = (tech['name'] ?? '').toString();
    await showModalBottomSheet<void>(
      sheetAnimationStyle: AppMotion.sheet,
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => RatingBottomSheet(
        technicianName: name.isEmpty ? 'job_progress.technician'.tr() : name,
        technicianPhotoUrl: (tech['photo'] ?? '').toString(),
        jobId: jobId,
        onSubmitted: () => Navigator.of(sheetContext).pop(),
        onSkipped: () => Navigator.of(sheetContext).pop(),
      ),
    );
  }
}

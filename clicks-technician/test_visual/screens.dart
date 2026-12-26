// The screens rendered by screens_test.dart. Each one is reached the way the
// app reaches it: the same routes, the same cubits with their fields set, and
// dialogs and sheets opened by tapping what a technician taps.
// This is test code outside test/: the test-only hooks are meant for it.
// ignore_for_file: invalid_use_of_visible_for_testing_member, invalid_use_of_protected_member
import 'dart:io';

import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/permissions/technician_permissions.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/view/forget_password_screen.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/register/ui/view/register_screen.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/customer_phone.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/incoming_job_top_banner.dart';
import 'package:clicks_technician/features/main/ui/view/main_shell.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_detail_screen.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker/image_picker.dart';

import 'fake_platform.dart';
import 'fake_server.dart';
import 'papers_screens.dart';

typedef Settle = Future<void> Function(WidgetTester tester, {int rounds});

/// What a screen definition can use.
class Shot {
  Shot(this.tester, this.server, this.geo, this.settle);

  final WidgetTester tester;
  final FakeServer server;
  final FakeGeolocator geo;
  final Settle settle;

  /// The Home cubit of this screen; closed when the next screen starts.
  HomeCubit? cubit;

  static int _revision = 1 << 20;

  NavigatorState get nav => AppContext.navigatorKey.currentState!;

  /// Replaces everything on screen with [page], as a new screen.
  Future<void> push(Widget page) async {
    // ignore: unawaited_futures
    nav.pushAndRemoveUntil(
      MaterialPageRoute<void>(builder: (_) => page),
      (_) => false,
    );
    await settle(tester);
  }

  /// Replaces everything on screen with the app's own [route].
  Future<void> pushNamed(String route, {Object? arguments}) async {
    // ignore: unawaited_futures
    nav.pushNamedAndRemoveUntil(route, (_) => false, arguments: arguments);
    await settle(tester);
  }

  /// A Home cubit with no live connection, in the given state.
  HomeCubit home({
    bool online = true,
    Map<String, dynamic>? job,
    List<Map<String, dynamic>> queue = const [],
  }) {
    final c = HomeCubit.detached();
    c.isOnline = online;
    c.socketConnected = true;
    c.balanceQar = Sample.balance.toDouble();
    c.unreadNotifications = 2;
    c.activeJob = job == null ? null : Map<String, dynamic>.from(job);
    c.activeJobs = [for (final j in queue) Map<String, dynamic>.from(j)];
    // Where the phone is: the drive time to a job is worked out from it.
    c.lastLatitude = geo.lat;
    c.lastLongitude = geo.lng;
    server.session = {
      ...FakeServer.emptySession(status: online ? 'Online' : 'Offline'),
      'active_job': job,
      'active_jobs': queue,
    };
    cubit = c;
    redraw();
    return c;
  }

  /// Tells the screens the cubit's fields changed.
  void redraw() {
    cubit!.emit(HomeLoaded(++_revision));
  }

  /// The app after sign-in: the bottom-bar shell on Home.
  Future<void> openShell(HomeCubit c) => push(
        BlocProvider<HomeCubit>.value(value: c, child: const MainShell()),
      );

  /// A job screen, opened as Home, Activity and Accept open it.
  Future<void> openJob(HomeCubit c) async {
    await openShell(c);
    // ignore: unawaited_futures
    openActiveJobScreen(tester.element(find.byType(MainShell)), c);
    await settle(tester);
  }

  Future<void> tap(Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pump();
    await tester.tap(finder, warnIfMissed: false);
    await settle(tester);
  }

  /// The steps below name what to tap by its English words. In the Arabic
  /// app the same thing carries its Arabic words, so each lookup goes
  /// through `t()`; where a word has no Arabic yet, `t()` gives the English.
  Future<void> tapText(String text) => tap(find.text(t(text)).first);

  /// The app's own button with [label] (a title can carry the same words).
  Future<void> tapButton(String label) => tap(
        find
            .ancestor(of: find.text(t(label)), matching: find.byType(AppButton))
            .first,
      );

  T read<T>(Type screen) =>
      tester.element(find.byType(screen).first).read<T>();
}

class ShotScreen {
  const ShotScreen(this.id, this.run);

  final String id;
  final Future<void> Function(Shot s) run;
}

Map<String, dynamic> _job(
  String status, {
  String payment = 'unpaid',
  num? price = 320,
  bool signed = false,
  String? reference,
}) =>
    sampleJob(
      n: 1,
      status: status,
      payment: payment,
      price: price,
      signed: signed,
      reference: reference,
    );

Map<String, dynamic> get _secondJob => sampleJob(
      n: 2,
      status: 'assigned',
      price: 150,
      customer: Sample.customer2,
      phone: Sample.customer2Phone,
      issue: 'Battery',
      place: 'Al Waab, Doha',
    );

/// This month's jobs for Activity, newest first.
List<Map<String, dynamic>> _history() {
  final now = DateTime.now();
  DateTime day(int back, int hour) =>
      DateTime(now.year, now.month, (now.day - back).clamp(1, 31), hour, 20);
  return [
    sampleJob(
      n: 11,
      status: 'completed',
      payment: 'paid',
      paymentMethod: 'cash',
      reference: 'SAN-4821',
      signed: true,
      when: day(0, 9),
    ),
    sampleJob(
      n: 12,
      status: 'completed',
      payment: 'paid',
      paymentMethod: 'card',
      price: 150,
      customer: Sample.customer2,
      phone: Sample.customer2Phone,
      issue: 'Battery',
      reference: 'SAN-4807',
      when: day(1, 16),
    ),
    sampleJob(
      n: 13,
      status: 'cancelled',
      price: 200,
      issue: 'Lock Out',
      when: day(2, 11),
    ),
    sampleJob(
      n: 14,
      status: 'completed',
      payment: 'paid',
      paymentMethod: 'fawran',
      price: 200,
      customer: Sample.customer2,
      phone: Sample.customer2Phone,
      reference: 'SAN-4790',
      when: day(3, 13),
    ),
  ];
}

Future<void> _openSettings(Shot s) async {
  await s.openShell(s.home());
  await s.tapText('Settings');
}

Future<void> _openActivity(Shot s) async {
  s.server.history = _history();
  await s.openShell(s.home());
  await s.tapText('Activity');
}

Future<void> _openCompleteJob(Shot s, Map<String, dynamic> job) async {
  await s.openJob(s.home(job: job, queue: [job]));
  await s.tapButton('Complete Job');
}

Future<void> _signUp(Shot s, {required int step, bool code = false}) async {
  await s.pushNamed(Routes.register);
  final c = s.read<RegisterCubit>(RegisterScreen);
  c.phoneController.text = '5000 0001';
  c.validateStepOne();
  if (code) {
    c.changeOTPview();
    c.otpController.text = '482913';
    c.validateOTP();
  }
  if (step >= 2) {
    c.emailController.text = Sample.techEmail;
    c.validateStepTwo();
  }
  if (step >= 3) {
    c.firstNameController.text = Sample.techFirst;
    c.lastNameController.text = Sample.techLast;
    c.passwordController.text = 'Sanad#2026';
    c.confirmPasswordController.text = 'Sanad#2026';
    c.validateStepThree();
  }
  if (step >= 4) {
    // Named as the phone's camera names them.
    c.profilePicture = _picked('home_hero_tech.png', 'IMG_20261122_101502.jpg');
    c.drivingLicenseFront =
        _picked('login_bg.png', 'IMG_20261122_101547.jpg');
    c.validateStepFour();
  }
  if (step > 1) c.changeStep(step);
  await s.settle(s.tester);
}

/// A photo "picked" for sign-up: an app image copied under a camera name.
XFile _picked(String asset, String name) {
  final dir = Directory('build/screens/_picked')..createSync(recursive: true);
  final file = File('${dir.absolute.path}${Platform.pathSeparator}$name');
  if (!file.existsSync()) {
    File('assets/images/$asset').copySync(file.path);
  }
  return XFile(file.path);
}

Future<void> _status(Shot s, StatusType type) async {
  await CacheHelper.save('technician_phone', Sample.techPhone);
  await s.pushNamed(Routes.status, arguments: type);
}

final List<ShotScreen> screens = [
  // ── Start and account ──────────────────────────────────────────────────
  ShotScreen('welcome', (s) => s.pushNamed(Routes.welcome)),
  ShotScreen('sign-in', (s) => s.pushNamed(Routes.login)),
  ShotScreen('sign-up-phone', (s) => _signUp(s, step: 1)),
  ShotScreen('sign-up-code', (s) => _signUp(s, step: 1, code: true)),
  ShotScreen('sign-up-email', (s) => _signUp(s, step: 2)),
  ShotScreen('sign-up-details', (s) => _signUp(s, step: 3)),
  ShotScreen('sign-up-documents', (s) => _signUp(s, step: 4)),
  ShotScreen('forgot-password', (s) async {
    await s.pushNamed(Routes.forgetPassword);
    final c = s.read<ForgetPasswordCubit>(ForgetPasswordScreen);
    c.phoneController.text = '5000 0001';
    c.validateStepOne();
    await s.settle(s.tester);
  }),
  ShotScreen('new-password', (s) async {
    await s.pushNamed(Routes.forgetPassword);
    final c = s.read<ForgetPasswordCubit>(ForgetPasswordScreen);
    c.phoneController.text = '5000 0001';
    c.passwordController.text = 'Sanad#2026';
    c.confirmPasswordController.text = 'Sanad#2026';
    c.changeStep(2);
    await s.settle(s.tester);
  }),
  ShotScreen('status-pending', (s) async {
    s.server.applicationStatus = 'Pending';
    await _status(s, StatusType.pending);
  }),
  ShotScreen('status-rejected', (s) async {
    s.server.applicationStatus = 'Rejected';
    s.server.rejectionReason =
        'The work permit photo is not readable. Please send a clear photo '
        'of both sides.';
    await _status(s, StatusType.rejected);
  }),
  ShotScreen('setup-sheet', (s) async {
    await CacheHelper.remove('permissions_setup_snoozed_until');
    TechnicianPermissions.debugMissingSteps = () async => const [
          PermissionSetupStep.notifications,
          PermissionSetupStep.locationAlways,
          PermissionSetupStep.doNotDisturb,
          PermissionSetupStep.fullScreenAlerts,
          PermissionSetupStep.battery,
        ];
    await s.openShell(s.home(online: false));
    await s.settle(s.tester);
  }),

  // ── Home ───────────────────────────────────────────────────────────────
  ShotScreen('home', (s) => s.openShell(s.home())),
  ShotScreen('home-offline', (s) => s.openShell(s.home(online: false))),
  ShotScreen('home-new-job', (s) {
    final job = _job('assigned');
    return s.openShell(s.home(job: job, queue: [job, _secondJob]));
  }),
  ShotScreen('incoming-job', (s) async {
    final job = _job('assigned');
    await s.openShell(s.home(job: job, queue: [job, _secondJob]));
    // The banner no longer names the job type before Accept (2 Dec 2026):
    // its hidden-type line is what is tapped.
    await s.tap(find
        .descendant(
          of: find.byType(IncomingJobTopBanner),
          matching: find.text(JobReveal.typeHiddenText),
        )
        .first);
  }),
  ShotScreen('waiting-jobs', (s) async {
    final job = _job('assigned');
    await s.openShell(s.home(job: job, queue: [job, _secondJob]));
    await s.tap(find.text(t('+1 more job waiting · View all')).first);
  }),
  ShotScreen('home-job-in-progress', (s) {
    final job = _job('en_route');
    return s.openShell(s.home(job: job, queue: [job]));
  }),
  ShotScreen('job-cancelled', (s) async {
    final job = _job('en_route');
    final c = s.home(job: job, queue: [job]);
    await s.openShell(c);
    // What the live connection reports when dispatch cancels the job.
    s.server.session = FakeServer.emptySession();
    c.debugJobTakenAway({'job_id': jobIdOf(1)}, reassigned: false);
    await s.settle(s.tester);
  }),
  ShotScreen('add-job', (s) async {
    await s.openShell(s.home());
    await s.tapText('Add job');
  }),
  // 1.2.21: Create job pressed with the model and the location left empty.
  // Each box says what it needs; the message at the foot names them both.
  ShotScreen('add-job-missing', (s) async {
    await s.openShell(s.home());
    await s.tapText('Add job');
    final box = find.byType(TextField);
    await s.tester.enterText(box.at(0), 'Housien');
    await s.tester.enterText(box.at(1), '74000801');
    await s.tester.enterText(box.at(2), 'Toyota');
    await s.tester.enterText(box.at(8), 'Change old tyre');
    await s.tester.enterText(box.at(9), '850');
    await s.settle(s.tester);
    await s.tapButton('Create job');
    await s.tester.pump(const Duration(milliseconds: 400));
    await s.settle(s.tester);
  }),

  // ── A job ──────────────────────────────────────────────────────────────
  ShotScreen('job-accepted', (s) {
    final job = _job('accepted');
    return s.openJob(s.home(job: job, queue: [job]));
  }),
  // Before Accept: no map, no price, the number hidden and no Reveal.
  ShotScreen('job-before-accept', (s) {
    final job = _job('assigned');
    return s.openJob(s.home(job: job, queue: [job]));
  }),
  // After Reveal (owner, 12 Dec 2026): the number to tap and call.
  ShotScreen('job-phone-revealed', (s) {
    final job = _job('accepted');
    PhoneReveals.remember(
        (job['_id'] ?? '').toString(), (job['clientMobileNumber'] ?? '').toString());
    return s.openJob(s.home(job: job, queue: [job]));
  }),
  ShotScreen('job-en-route', (s) {
    final job = _job('en_route');
    final c = s.home(job: job, queue: [job]);
    c.lastLatitude = s.geo.lat;
    c.lastLongitude = s.geo.lng;
    return s.openJob(c);
  }),
  ShotScreen('job-arrived', (s) {
    final job = _job('arrived');
    final c = s.home(job: job, queue: [job]);
    // About 50 m from the customer: Start Job is allowed.
    c.lastLatitude = Sample.placeLat + 0.0003;
    c.lastLongitude = Sample.placeLng + 0.0002;
    return s.openJob(c);
  }),
  ShotScreen('hold-request', (s) async {
    final job = _job('en_route');
    await s.openJob(s.home(job: job, queue: [job]));
    await s.tapButton('Request hold');
    await s.tester.enterText(
      find.byType(TextField).last,
      'Customer asked to come back after 6 pm.',
    );
    await s.settle(s.tester);
  }),
  // Held while the work was under way: the technician resumes it.
  ShotScreen('job-on-hold', (s) {
    final job = {
      ..._job('on_hold'),
      'hold_reason': 'Waiting for a part',
      'status_before_hold': 'in_progress',
      'en_route_at': '2026-11-27T10:00:00.000Z',
      'arrived_at': '2026-11-27T10:20:00.000Z',
    };
    return s.openJob(s.home(job: job, queue: [job]));
  }),
  ShotScreen('job-in-progress', (s) {
    final job = _job('in_progress');
    return s.openJob(s.home(job: job, queue: [job]));
  }),
  ShotScreen('job-details', (s) async {
    final job = _job('in_progress');
    await s.openJob(s.home(job: job, queue: [job]));
    await s.tester.drag(find.text(t('Collect Payment')).first, const Offset(0, -500));
    await s.settle(s.tester);
  }),
  ShotScreen('collect-payment', (s) async {
    final job = _job('in_progress');
    await s.openJob(s.home(job: job, queue: [job]));
    await s.tapButton('Collect Payment');
  }),
  ShotScreen('confirm-payment', (s) async {
    final job = _job('in_progress');
    await s.openJob(s.home(job: job, queue: [job]));
    await s.tapButton('Collect Payment');
    await s.tapText('Cash');
  }),
  ShotScreen('confirm-payment-zero', (s) async {
    final job = _job('in_progress', price: 0);
    s.server.jobTotal = 0;
    await s.openJob(s.home(job: job, queue: [job]));
    await s.tapButton('Collect Payment');
    await s.tapText('Cash');
  }),
  ShotScreen('job-paid', (s) {
    final job = _job('in_progress', payment: 'paid');
    return s.openJob(s.home(job: job, queue: [job]));
  }),
  ShotScreen('complete-job', (s) {
    return _openCompleteJob(s, _job('in_progress', payment: 'paid'));
  }),
  ShotScreen('signature', (s) async {
    await _openCompleteJob(s, _job('in_progress', payment: 'paid'));
    await s.tapText('Collect customer signature');
    final pad = find.byWidgetPredicate(
      (w) =>
          w is CustomPaint &&
          w.painter.runtimeType.toString() == '_SigPainter',
    );
    final box = s.tester.getRect(pad);
    // Three strokes: a name-like scribble.
    Offset at(double x, double y) =>
        Offset(box.left + box.width * x, box.top + box.height * y);
    final strokes = [
      [at(0.12, 0.62), at(0.18, 0.30), at(0.24, 0.66), at(0.30, 0.34), at(0.36, 0.60)],
      [at(0.40, 0.58), at(0.46, 0.40), at(0.54, 0.62), at(0.60, 0.42), at(0.68, 0.56)],
      [at(0.20, 0.78), at(0.45, 0.74), at(0.70, 0.76), at(0.86, 0.70)],
    ];
    for (final stroke in strokes) {
      final g = await s.tester.startGesture(stroke.first);
      for (final p in stroke.skip(1)) {
        await g.moveTo(p);
        await s.tester.pump(const Duration(milliseconds: 16));
      }
      await g.up();
      await s.tester.pump();
    }
    await s.settle(s.tester);
  }),
  ShotScreen('job-completed', (s) async {
    await _openCompleteJob(
      s,
      _job('in_progress', payment: 'paid', signed: true, reference: 'SAN-4822'),
    );
    await s.tapButton('Complete Job');
  }),
  ShotScreen('office-closed-job', (s) {
    final job = _job('completed');
    return s.openJob(s.home(job: job, queue: [job]));
  }),

  // ── More ───────────────────────────────────────────────────────────────
  ShotScreen('activity', _openActivity),
  ShotScreen('activity-details', (s) async {
    await _openActivity(s);
    await s.tapText('view details');
  }),
  ShotScreen('receipt', (s) async {
    await _openActivity(s);
    await s.tapText('view details');
    await s.tapButton('View Receipt');
  }),
  ShotScreen('earnings', (s) async {
    await s.openShell(s.home());
    await s.tapText('Earnings');
  }),
  // ── Money requests (purchase money asked from finance) ────────────────
  ShotScreen('money-form-job', (s) async {
    final job = _job('in_progress');
    await s.openJob(s.home(job: job, queue: [job]));
    await s.tap(find.byKey(const ValueKey('request-money')));
    // Job ID (filled in from the job), amount, shop, note.
    await s.tester.enterText(find.byType(TextField).at(1), '350');
    await s.tester.enterText(find.byType(TextField).at(2), 'Al Attiyah Auto Parts');
    await s.tester.enterText(find.byType(TextField).at(3),
        'Alternator for the Land Cruiser. Customer agreed to the price.');
    FocusManager.instance.primaryFocus?.unfocus();
    await s.settle(s.tester);
  }),
  // From Earnings: parts, with a job ID typed by hand.
  ShotScreen('money-form-typed', (s) async {
    await s.openShell(s.home());
    await s.tapText('Earnings');
    await s.tapText('Request money');
    await s.tapText('Parts');
    await s.tester.enterText(find.byKey(const ValueKey('money-job')), '#c60013');
    await s.tester.enterText(find.byType(TextField).at(1), '85');
    await s.tester.enterText(find.byType(TextField).at(3),
        'Two fuses and a relay for the headlights.');
    FocusManager.instance.primaryFocus?.unfocus();
    await s.settle(s.tester);
  }),
  ShotScreen('money-form-mistakes', (s) async {
    await s.openShell(s.home());
    await s.tapText('Earnings');
    await s.tapText('Request money');
    await s.tapText('Send request');
  }),
  ShotScreen('money-list', (s) async {
    await s.openShell(s.home());
    await s.tapText('Earnings');
    await s.tapText('See all');
  }),
  ShotScreen('money-sent', (s) async {
    await s.push(const MoneyRequestDetailScreen(requestId: 'mr8'));
  }),
  ShotScreen('money-waiting', (s) async {
    await s.push(const MoneyRequestDetailScreen(requestId: 'mr12'));
  }),
  // Battery stock, from Earnings.
  ShotScreen('money-form-battery', (s) async {
    await s.openShell(s.home());
    await s.tapText('Earnings');
    await s.tapText('Request money');
    await s.tapText('Battery stock');
    await s.tester.enterText(find.byType(TextField).at(0), '1200');
    await s.tester.enterText(find.byType(TextField).at(2),
        'Six 70Ah batteries. Two left in the van.');
    FocusManager.instance.primaryFocus?.unfocus();
    await s.settle(s.tester);
  }),
  ShotScreen('money-refused', (s) async {
    await s.push(const MoneyRequestDetailScreen(requestId: 'mr9'));
  }),
  ShotScreen('notifications', (s) async {
    await s.openShell(s.home());
    await s.tap(find.byIcon(Icons.notifications_none_rounded).first);
  }),
  ShotScreen('notifications-page', (s) async {
    await s.openShell(s.home());
    await s.tap(find.byIcon(Icons.notifications_none_rounded).first);
    await s.tapText('See all');
  }),
  ShotScreen('settings', _openSettings),
  ShotScreen('settings-end', (s) async {
    await _openSettings(s);
    await s.tester.drag(find.text(t('General')).first, const Offset(0, -1200));
    await s.settle(s.tester);
  }),
  ShotScreen('edit-profile', (s) async {
    await _openSettings(s);
    await s.tapText('Edit profile');
  }),
  ShotScreen('vehicle', (s) async {
    await _openSettings(s);
    await s.tapText('Viewing Vehicle Details');
  }),
  ShotScreen('language', (s) async {
    await _openSettings(s);
    await s.tapText('Language');
  }),
  ShotScreen('contact', (s) async {
    await _openSettings(s);
    await s.tapText('Contact Us');
  }),
  ShotScreen('delete-account', (s) async {
    await _openSettings(s);
    await s.tapText('Delete Account');
  }),

  ...papersScreens,
];

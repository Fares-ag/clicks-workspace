import 'package:clicks_technician/core/helper/payment_reply.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/continue_job_card.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/waiting_job_strip.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

Map<String, dynamic> job(
  String id,
  String status, {
  String payment = 'unpaid',
  String name = 'Ahmed Mohamed',
}) =>
    {
      '_id': id,
      'job_status': status,
      'payment_status': payment,
      'clientName': name,
      'issue': 'Battery',
      'price': 150,
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late HomeCubit cubit;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    // The ringtone plugin does not await its own stop call, so without a
    // phone behind it the call fails outside anything the app can catch.
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('flutter_ringtone_player'),
      (_) async => null,
    );
    cubit = HomeCubit.detached();
    addTearDown(cubit.close);
  });

  List<String> notices() {
    final out = <String>[];
    for (var n = cubit.takeJobNotice(); n != null; n = cubit.takeJobNotice()) {
      out.add(n);
    }
    return out;
  }

  group('jobs in progress (what Home offers to continue)', () {
    test('accepted through in progress and on hold; not waiting, not finished', () {
      cubit.activeJobs = [
        job('a', 'assigned'),
        job('b', 'accepted'),
        job('c', 'en_route'),
        job('d', 'arrived'),
        job('e', 'in_progress'),
        job('f', 'on_hold'),
        job('g', 'completed'),
      ];
      expect(
        cubit.jobsInProgress.map((j) => j['_id']),
        ['b', 'c', 'd', 'e', 'f'],
      );
    });

    test('the job on screen last comes first', () {
      cubit.activeJobs = [job('b', 'accepted'), job('d', 'arrived')];
      cubit.activeJob = job('d', 'arrived');
      expect(cubit.jobsInProgress.first['_id'], 'd');
    });

    test('a job known only from the live connection is still offered', () {
      cubit.activeJobs = [];
      cubit.activeJob = job('x', 'en_route');
      expect(cubit.jobsInProgress.single['_id'], 'x');
    });

    test('nothing in progress', () {
      cubit.activeJobs = [job('a', 'assigned'), job('g', 'completed')];
      expect(cubit.jobsInProgress, isEmpty);
    });
  });

  group('the office or the customer takes a job away', () {
    test('the job on screen: it is cleared and the technician is told why', () {
      cubit.activeJobs = [job('a', 'en_route'), job('b', 'accepted')];
      cubit.activeJob = job('a', 'en_route');

      cubit.debugJobTakenAway({'job_id': 'a'}, reassigned: true);

      expect(cubit.jobId, isNull);
      expect(cubit.activeJobs.map((j) => j['_id']), ['b']);
      expect(notices(), ['The office gave this job to another technician.']);
    });

    test('cancelled by the customer says so', () {
      cubit.activeJobs = [job('a', 'accepted')];
      cubit.activeJob = job('a', 'accepted');

      cubit.debugJobTakenAway(
        {'job_id': 'a', 'cancelled_by': 'customer'},
        reassigned: false,
      );

      expect(cubit.jobId, isNull);
      expect(notices(), ['The customer cancelled this job.']);
    });

    test('another job: the one on screen stays, with a notice', () {
      cubit.activeJobs = [job('a', 'in_progress'), job('b', 'accepted')];
      cubit.activeJob = job('a', 'in_progress');

      cubit.debugJobTakenAway({'job_id': 'b'}, reassigned: false);

      expect(cubit.jobId, 'a');
      expect(cubit.jobStatus, 'in_progress');
      expect(cubit.activeJobs.map((j) => j['_id']), ['a']);
      expect(notices(), ['Another of your jobs was cancelled.']);
    });
  });

  group('the queue after an action', () {
    test('a completed job leaves it at once, so Offline is not blocked', () {
      cubit.activeJobs = [job('a', 'in_progress', payment: 'paid')];
      cubit.activeJob = null; // completeJob cleared it
      cubit.debugSyncQueueAfterAction('a');
      expect(cubit.activeJobs, isEmpty);
      expect(cubit.hasBlockingFulfillJob, isFalse);
    });

    test('an accepted job is no longer listed as waiting', () {
      cubit.activeJobs = [job('a', 'assigned')];
      cubit.activeJob = job('a', 'accepted');
      cubit.debugSyncQueueAfterAction('a');
      expect(cubit.pendingAssignedJobs, isEmpty);
      expect(cubit.hasIncomingAssignedJob, isFalse);
    });

    test('a job first seen over the live connection is added', () {
      cubit.activeJobs = [];
      cubit.activeJob = job('a', 'accepted');
      cubit.debugSyncQueueAfterAction('a');
      expect(cubit.activeJobs.single['job_status'], 'accepted');
    });
  });

  group('payment reply', () {
    test('a new payment keeps the method the technician chose', () {
      final r = PaymentReply(
        {'message': 'Payment confirmed', 'payment_method': 'cash', 'job_status': 'in_progress'},
        tapped: 'cash',
        statusBefore: 'in_progress',
      );
      expect(r.method, 'cash');
      expect(r.alreadyPaid, isFalse);
      expect(r.paidAnotherWay, isFalse);
      expect(r.jobClosed, isFalse);
    });

    test('already paid by card while the technician tapped Cash', () {
      final r = PaymentReply(
        {'message': 'Payment already confirmed', 'payment_method': 'card', 'job_status': 'in_progress'},
        tapped: 'cash',
        statusBefore: 'in_progress',
      );
      expect(r.method, 'card');
      expect(r.paidAnotherWay, isTrue);
    });

    test('a second tap on the same method is not a warning', () {
      final r = PaymentReply(
        {'message': 'Payment already confirmed', 'payment_method': 'cash'},
        tapped: 'cash',
        statusBefore: 'in_progress',
      );
      expect(r.alreadyPaid, isTrue);
      expect(r.paidAnotherWay, isFalse);
    });

    test('paying a job the office had completed closes it', () {
      final r = PaymentReply(
        {'message': 'Payment confirmed', 'payment_method': 'fawran', 'job_status': 'completed'},
        tapped: 'fawran',
        statusBefore: 'completed',
      );
      expect(r.jobClosed, isTrue);
      expect(PaymentReply.label(r.method), 'Fawran');
    });

    test('an empty or odd reply falls back to what was tapped', () {
      final r = PaymentReply(null, tapped: 'wallet', statusBefore: 'in_progress');
      expect(r.method, 'wallet');
      expect(r.alreadyPaid, isFalse);
      expect(r.jobClosed, isFalse);
    });
  });

  Widget host(Widget child) => ScreenUtilInit(
        designSize: const Size(375, 812),
        builder: (_, __) => MaterialApp(
          home: Scaffold(body: Padding(padding: const EdgeInsets.all(16), child: child)),
        ),
      );

  group('Home: Continue job', () {
    testWidgets('shown with the customer and stage while a job is in progress', (tester) async {
      cubit.activeJobs = [job('d', 'arrived'), job('b', 'accepted', name: 'Sara')];
      cubit.activeJob = job('d', 'arrived');
      await tester.pumpWidget(host(ContinueJobCard(cubit: cubit)));

      expect(find.text('Job in progress'), findsOneWidget);
      expect(
        find.text('Ahmed Mohamed · ${JobDisplay.statusLabel('arrived')}'),
        findsOneWidget,
      );
      expect(find.text('1 more job under Activity'), findsOneWidget);
      expect(find.text('Continue'), findsOneWidget);
    });

    testWidgets('absent when nothing is in progress', (tester) async {
      cubit.activeJobs = [job('a', 'assigned')];
      await tester.pumpWidget(host(ContinueJobCard(cubit: cubit)));
      expect(find.text('Continue'), findsNothing);
    });
  });

  group('job screens: a new job is waiting', () {
    testWidgets('says so while another job is on screen', (tester) async {
      cubit.activeJobs = [job('a', 'in_progress'), job('n', 'assigned')];
      cubit.activeJob = job('a', 'in_progress');
      await tester.pumpWidget(host(WaitingJobStrip(cubit: cubit)));
      expect(find.text('New job waiting for you'), findsOneWidget);
    });

    testWidgets('counts more than one', (tester) async {
      cubit.activeJobs = [job('a', 'in_progress'), job('n', 'assigned'), job('m', 'assigned')];
      cubit.activeJob = job('a', 'in_progress');
      await tester.pumpWidget(host(WaitingJobStrip(cubit: cubit)));
      expect(find.text('2 new jobs waiting for you'), findsOneWidget);
    });

    testWidgets('nothing when the only waiting job is the one on screen', (tester) async {
      cubit.activeJobs = [job('n', 'assigned')];
      cubit.activeJob = job('n', 'assigned');
      await tester.pumpWidget(host(WaitingJobStrip(cubit: cubit)));
      expect(find.textContaining('waiting for you'), findsNothing);
    });
  });
}

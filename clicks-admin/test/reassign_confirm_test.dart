import 'package:clicks_admin/core/api/dio_helper.dart';
import 'package:clicks_admin/core/helper/cache_helper.dart';
import 'package:clicks_admin/features/jobs/job_detail_screen.dart';
import 'package:clicks_admin/features/jobs/reassign_rules.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Moving a job to another technician (server rules of 12 Dec 2026): the
/// window names the job and says where the current technician is; a job whose
/// technician is on the way needs the "Yes, take this job from …" tick; the
/// app always sends the technician it showed, so a job that moved meanwhile
/// is refused and the page shows it as it is now.
void main() {
  setUp(
    () =>
        CacheHelper.debugUserProfile = {
          'id': 'me',
          'role': 'Job Dispatcher',
          'firstName': 'Test',
        },
  );
  tearDown(() => CacheHelper.debugUserProfile = null);

  group('rules', () {
    final now = DateTime.utc(2026, 12, 13, 10, 0);

    test('only en route and arrived count as on the way', () {
      expect(isOnTheWay('en_route'), isTrue);
      expect(isOnTheWay('arrived'), isTrue);
      for (final s in ['assigned', 'accepted', 'in_progress', 'on_hold', '']) {
        expect(isOnTheWay(s), isFalse, reason: s);
      }
    });

    test('how long, in words', () {
      expect(forHowLong(null, now: now), '');
      expect(forHowLong('not a date', now: now), '');
      expect(forHowLong('2026-12-13T09:59:40Z', now: now), 'less than a minute');
      expect(forHowLong('2026-12-13T09:41:00Z', now: now), '19 min');
      expect(forHowLong('2026-12-13T08:55:00Z', now: now), '1 h 5 min');
    });

    test('the step line, and which ones warn', () {
      final base = {'job_status': 'en_route', 'en_route_at': '2026-12-13T09:41:00Z'};
      final enRoute = reassignStep(base, 'Khodor A', now: now)!;
      expect(enRoute.text, 'Khodor A is already on the way to this customer (for 19 min).');
      expect(enRoute.warn, isTrue);

      final arrived = reassignStep(
        {'job_status': 'arrived', 'arrived_at': '2026-12-13T09:55:00Z'},
        'Khodor A',
        now: now,
      )!;
      expect(arrived.text, 'Khodor A is already at the customer (for 5 min).');
      expect(arrived.warn, isTrue);

      final accepted = reassignStep(
        {'job_status': 'accepted', 'accepted_at': '2026-12-13T09:58:00Z'},
        'Khodor A',
        now: now,
      )!;
      expect(accepted.text, 'Khodor A accepted it 2 min ago.');
      expect(accepted.warn, isFalse);

      expect(
        reassignStep({'job_status': 'assigned'}, 'Khodor A', now: now)!.text,
        'Khodor A has not accepted it yet.',
      );
      expect(reassignStep({'job_status': 'in_progress'}, 'X', now: now), isNull);
    });
  });

  group('window', () {
    const jobId = '65a1b2c3d4e5f6a7b8c14cfe';
    Map<String, dynamic> job(String status, {Map<String, dynamic> extra = const {}}) => {
      '_id': jobId,
      'job_reference': '6261',
      'jobType': 'Battery Replacement',
      'subSource': 'Road Pro',
      'job_status': status,
      'clientName': 'Mosaaed Ali',
      'clientMobileNumber': '+97455560001',
      'createdAt': '2026-12-12T13:20:00Z',
      'assigned_at': '2026-12-12T13:21:00Z',
      'payment_status': 'unpaid',
      'source': {'mainSourceName': 'Road Pro'},
      'assignedTechnician': {
        '_id': 'khodor',
        'firstName': 'Khodor',
        'lastName': 'A',
        'currentStatus': 'On Job',
      },
      ...extra,
    };

    const roster = {
      'technicians': [
        {
          '_id': 'ossman',
          'firstName': 'Ossman',
          'lastName': 'Mustafa',
          'currentStatus': 'Online',
          'applicationStatus': 'Approved',
          'expertise': ['Battery Replacement'],
        },
      ],
    };

    /// Every request is answered here; the move's answer is [reassignAnswer].
    List<RequestOptions> fakeServer(
      Map<String, dynamic> Function() currentJob, {
      int reassignStatus = 200,
      Map<String, dynamic> reassignAnswer = const {'message': 'Job reassigned successfully'},
    }) {
      final asked = <RequestOptions>[];
      DioHelper.dio =
          Dio()
            ..interceptors.add(
              InterceptorsWrapper(
                onRequest: (o, h) {
                  asked.add(o);
                  if (o.path.endsWith('/reassign')) {
                    h.resolve(
                      Response(requestOptions: o, statusCode: reassignStatus, data: reassignAnswer),
                    );
                    return;
                  }
                  final data =
                      o.path == '/jobs/$jobId'
                          ? {'job': currentJob()}
                          : o.path.contains('roster')
                          ? roster
                          : <String, dynamic>{};
                  h.resolve(Response(requestOptions: o, statusCode: 200, data: data));
                },
              ),
            );
      return asked;
    }

    Future<void> openWindow(WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        const MaterialApp(home: Scaffold(body: JobDetailScreen(jobId: jobId))),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Change technician'));
      await tester.tap(find.text('Change technician'));
      await tester.pumpAndSettle();
    }

    Future<void> pickOssman(WidgetTester tester) async {
      await tester.tap(
        find.descendant(of: find.byType(AlertDialog), matching: find.text('Unassigned')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('Ossman Mustafa').last);
      await tester.pumpAndSettle();
    }

    Finder inWindow(Finder f) => find.descendant(of: find.byType(AlertDialog), matching: f);

    testWidgets('on the way: names the job, warns, and needs the tick', (tester) async {
      final enRouteAt =
          DateTime.now().toUtc().subtract(const Duration(minutes: 19)).toIso8601String();
      final asked = fakeServer(() => job('en_route', extra: {'en_route_at': enRouteAt}));
      await openWindow(tester);
      expect(tester.takeException(), isNull);

      // The job first: type, Job ID, customer, and who has it now.
      expect(inWindow(find.text('Battery Replacement · Road Pro')), findsOneWidget);
      expect(inWindow(find.text('Job ID 6261 · Mosaaed Ali')), findsOneWidget);
      expect(inWindow(find.text('Now with Khodor A', findRichText: true)), findsOneWidget);
      expect(
        inWindow(
          find.textContaining(
            'Khodor A is already on the way to this customer (for 19 min). '
            'Moving the job takes it away from them.',
          ),
        ),
        findsOneWidget,
      );

      await pickOssman(tester);
      // Without the tick nothing is sent.
      await tester.tap(inWindow(find.widgetWithText(FilledButton, 'Change')));
      await tester.pumpAndSettle();
      expect(inWindow(find.text('Tick the box to take the job from Khodor A')), findsOneWidget);
      expect(asked.where((o) => o.path.endsWith('/reassign')), isEmpty);

      await tester.tap(find.byKey(const ValueKey('reassign-take-confirm')));
      await tester.pumpAndSettle();
      await tester.tap(inWindow(find.widgetWithText(FilledButton, 'Change')));
      await tester.pumpAndSettle();

      final sent = asked.singleWhere((o) => o.path.endsWith('/reassign'));
      expect(sent.data, {
        'technician_id': 'ossman',
        'reason': isNotEmpty,
        'confirm_on_the_way': true,
        'expected_technician_id': 'khodor',
      });
      expect(find.byType(AlertDialog), findsNothing);
      expect(find.text('Technician changed. Both technicians were told.'), findsOneWidget);
    });

    testWidgets('accepted: no tick, still sends the technician it showed', (tester) async {
      final asked = fakeServer(() => job('accepted'));
      await openWindow(tester);
      expect(find.byKey(const ValueKey('reassign-take-confirm')), findsNothing);
      expect(inWindow(find.textContaining('Khodor A accepted it')), findsOneWidget);

      await pickOssman(tester);
      await tester.tap(inWindow(find.widgetWithText(FilledButton, 'Change')));
      await tester.pumpAndSettle();

      final sent = asked.singleWhere((o) => o.path.endsWith('/reassign'));
      expect((sent.data as Map).containsKey('confirm_on_the_way'), isFalse);
      expect((sent.data as Map)['expected_technician_id'], 'khodor');
    });

    testWidgets('moved meanwhile: the server says who has it and the page reloads', (
      tester,
    ) async {
      var current = job('accepted');
      final asked = fakeServer(
        () => current,
        reassignStatus: 409,
        reassignAnswer: {
          'message':
              'This job is now with Ravi Kumar. Close this window and check the job before moving it.',
          'code': 'JOB_CHANGED',
        },
      );
      await openWindow(tester);
      await pickOssman(tester);
      // Another dispatcher moves it while this window is open.
      current = job(
        'assigned',
        extra: {
          'assignedTechnician': {'_id': 'ravi', 'firstName': 'Ravi', 'lastName': 'Kumar'},
        },
      );
      final loadsBefore = asked.where((o) => o.path == '/jobs/$jobId').length;
      await tester.tap(inWindow(find.widgetWithText(FilledButton, 'Change')));
      await tester.pumpAndSettle();

      expect(
        find.text(
          'This job is now with Ravi Kumar. Close this window and check the job before moving it.',
        ),
        findsOneWidget,
      );
      expect(asked.where((o) => o.path == '/jobs/$jobId').length, greaterThan(loadsBefore));
      expect(find.text('Ravi Kumar'), findsWidgets);
      expect(tester.takeException(), isNull);
    });
  });
}

// Owner, 10 Dec 2026: "Request money for this job" shows at every step of a
// job, completed included. Until then it showed only from Arrived until the
// job ended. A cancelled job has none: the server refuses money for it.
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/job_eta.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/activity_details_screen.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_form_screen.dart';
import 'package:clicks_technician/features/money_requests/ui/request_money_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

const _button = ValueKey('request-money');

Map<String, dynamic> _job(String status, {String payment = 'unpaid'}) => {
  '_id': 'job-1',
  'job_reference': 'JOB-1001',
  'clientName': 'Khalid Hassan',
  'clientMobileNumber': '+97455512345',
  'issue': 'Flat tyre',
  'jobType': 'Flat Tire',
  'location': 'Villa 12, Street 840, Al Waab',
  'locationCoordinates': {
    'type': 'Point',
    'coordinates': [51.4419, 25.2632],
  },
  'price': 150,
  'job_status': status,
  'status': status,
  'payment_status': payment,
  if (status == 'completed') 'completed_at': '2026-12-10T09:00:00Z',
};

HomeCubit _cubit(Map<String, dynamic> job) {
  final c = HomeCubit.detached();
  c.isOnline = true;
  c.activeJob = Map<String, dynamic>.from(job);
  c.activeJobs = [c.activeJob!];
  c.lastLatitude = 25.2854;
  c.lastLongitude = 51.5310;
  return c;
}

/// The job sheet builds only the rows in view: pull it up until the button
/// is there, or the sheet's last card is.
Future<void> _toButton(WidgetTester tester) async {
  for (var i = 0; i < 8; i += 1) {
    if (find.byKey(_button).evaluate().isNotEmpty) return;
    await tester.drag(find.byType(ListView).first, const Offset(0, -150));
    await tester.pump(const Duration(milliseconds: 300));
  }
}

void main() {
  setUpAll(loadAppFont);

  late FakeApi api;

  setUp(() async {
    api = FakeApi((request) {
      if (request.path.endsWith('/activity-detail')) {
        final status =
            request.path.contains('cancelled-job') ? 'cancelled' : 'completed';
        return json(200, {
          'job': {
            ..._job(status, payment: 'paid'),
            '_id':
                request.path.contains('cancelled-job')
                    ? 'cancelled-job'
                    : 'job-1',
          },
          'repairs': const [],
        });
      }
      if (request.path.endsWith('/vendors')) {
        return json(200, {'vendors': const []});
      }
      return json(200, {});
    });
    await startFakeApi(api, token: 't');
    mockPhonePlugins();
    JobEta.resetForTests();
    JobEta.debugSeconds = (_, __) async => 700;
    LiveJobMap.debugPlaceholder = (_) => const ColoredBox(color: Colors.grey);
  });

  tearDown(() {
    AppSnackBars.clear();
    JobEta.resetForTests();
  });

  test('shown for every step but cancelled', () {
    for (final status in const [
      'assigned',
      'accepted',
      'en_route',
      'arrived',
      'in_progress',
      'on_hold',
      'completed',
    ]) {
      expect(RequestMoneyButton.shownFor(status), isTrue, reason: status);
    }
    expect(RequestMoneyButton.shownFor('cancelled'), isFalse);
  });

  for (final status in const [
    'accepted',
    'en_route',
    'arrived',
    'in_progress',
    'completed',
  ]) {
    testWidgets('the job screen has it when the job is $status', (
      tester,
    ) async {
      usePhoneScreen(tester);
      final cubit = _cubit(_job(status));
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      await _toButton(tester);

      expect(find.byKey(_button), findsOneWidget, reason: status);
      await tester.pumpWidget(const SizedBox());
      await cubit.close();
    });
  }

  testWidgets('on a completed job it opens the form with its Job ID', (
    tester,
  ) async {
    usePhoneScreen(tester);
    final cubit = _cubit(_job('completed'));
    await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await _toButton(tester);

    // Pressed where it is found: a tap while the pulled sheet is still
    // settling lands on the sheet's drag instead.
    final button = tester.widget<ButtonStyleButton>(
      find.descendant(
        of: find.byKey(_button),
        matching: find.bySubtype<ButtonStyleButton>(),
      ),
    );
    button.onPressed!();
    await routeChange(tester);

    expect(find.byType(MoneyRequestFormScreen), findsOneWidget);
    final box = tester.widget<TextField>(
      find.byKey(const ValueKey('money-job')),
    );
    expect(box.controller!.text, 'JOB-1001');
    await closeMessages(tester);
    await tester.pumpWidget(const SizedBox());
    await cubit.close();
  });

  testWidgets('a completed, paid job opened from Activity has it', (
    tester,
  ) async {
    await open(tester, ActivityDetailsScreen(job: _job('completed')));
    await settle(tester);

    expect(find.byKey(_button), findsOneWidget);
    expect(find.text('View Receipt'), findsOneWidget);

    await tester.tap(find.byKey(_button));
    await routeChange(tester);
    final box = tester.widget<TextField>(
      find.byKey(const ValueKey('money-job')),
    );
    expect(box.controller!.text, 'JOB-1001');
    await closeMessages(tester);
  });

  testWidgets('a cancelled job opened from Activity has none', (tester) async {
    await open(
      tester,
      ActivityDetailsScreen(
        job: {..._job('cancelled'), '_id': 'cancelled-job'},
      ),
    );
    await settle(tester);

    expect(find.byKey(_button), findsNothing);
    await closeMessages(tester);
  });
}

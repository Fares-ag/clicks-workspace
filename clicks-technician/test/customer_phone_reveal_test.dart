// Owner, 12 Dec 2026: "for the customer phone number when it shows it is
// hidden and they have to click reveal to see the number and call and the
// reveal should also show in technician logs so we can see when they had
// revealed a phone number".
//
// The number shows as "•••• ••45". Reveal asks the server (which writes the
// tap to Technician Logs) and only then shows the number to call. Before
// Accept, and on a cancelled job, there is no Reveal.
import 'dart:convert';

import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/job_eta.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/customer_phone.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/incoming_job_modal.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

const _number = '+97455512345';

Map<String, dynamic> _job(String status, {Map<String, dynamic> extra = const {}}) => {
      '_id': 'job-1',
      'clientName': 'Khalid Hassan',
      'clientMobileNumber': _number,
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
      'payment_status': 'unpaid',
      ...extra,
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

Future<void> _openJob(WidgetTester tester, HomeCubit cubit) async {
  usePhoneScreen(tester);
  await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 50));
}

/// The full number anywhere on screen, in a text or in a box.
Finder get _fullNumber => find.byWidgetPredicate((w) {
      if (w is Text) return (w.data ?? '').contains('55512345');
      if (w is EditableText) return w.controller.text.contains('55512345');
      return false;
    });

Finder get _sheetReveal => find.descendant(
      of: find.byKey(const ValueKey('sheet-phone')),
      matching: find.text('Reveal'),
    );

void main() {
  setUpAll(loadAppFont);

  setUp(() async {
    await startFakeApi(FakeApi((_) => json(200, {})), token: 't');
    mockPhonePlugins();
    PhoneReveals.resetForTests();
    JobEta.resetForTests();
    JobEta.debugSeconds = (_, __) async => 700;
    LiveJobMap.debugPlaceholder = (_) => const ColoredBox(color: Colors.grey);
  });

  tearDown(() {
    AppSnackBars.clear();
    PhoneReveals.resetForTests();
    JobEta.resetForTests();
    LiveJobMap.debugPlaceholder = null;
  });

  group('the rule', () {
    test('the number is hidden but for its last two digits', () {
      expect(PhoneReveals.masked(_number), '•••• ••45');
      expect(PhoneReveals.masked('5551 2399'), '•••• ••99');
      expect(PhoneReveals.masked(''), '');
    });

    test('Reveal is offered once the job is accepted, never when cancelled',
        () {
      for (final status in ['', 'pending', 'assigned']) {
        expect(JobReveal.phoneRevealable(_job(status)), isFalse, reason: status);
      }
      for (final status in [
        'accepted',
        'en_route',
        'arrived',
        'in_progress',
        'completed',
      ]) {
        expect(JobReveal.phoneRevealable(_job(status)), isTrue, reason: status);
      }
      expect(
          JobReveal.phoneRevealable(
              _job('cancelled', extra: {'accepted_at': '2026-12-12T08:00:00Z'})),
          isFalse);
      expect(
          JobReveal.phoneRevealable(
              _job('on_hold', extra: {'status_before_hold': 'assigned'})),
          isFalse);
      expect(
          JobReveal.phoneRevealable(
              _job('on_hold', extra: {'status_before_hold': 'en_route'})),
          isTrue);
      expect(JobReveal.phoneRevealable(_job('assigned'), ownJob: true), isTrue);
    });
  });

  group('on the job screen', () {
    testWidgets('accepted: the number is hidden, with Reveal', (tester) async {
      final cubit = _cubit(_job('accepted'));
      await _openJob(tester, cubit);

      expect(_fullNumber, findsNothing);
      expect(find.text('•••• ••45'), findsWidgets);
      expect(_sheetReveal, findsOneWidget);
    });

    testWidgets('Reveal asks the server, then shows the number to call',
        (tester) async {
      final api = FakeApi((request) {
        if (request.path.endsWith('/reveal-phone')) {
          return json(200, {'phone': _number});
        }
        return json(200, {});
      });
      await startFakeApi(api, token: 't');
      final cubit = _cubit(_job('en_route'));
      await _openJob(tester, cubit);

      await tester.tap(_sheetReveal);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      final asked = api.to('/api/technicians/jobs/job-1/reveal-phone');
      expect(asked, hasLength(1));
      final body = asked.single.data is String
          ? jsonDecode(asked.single.data as String)
          : asked.single.data as Map;
      expect(body['screen'], 'job');
      expect(body['latitude'], 25.2854);
      expect(body['longitude'], 51.5310);

      expect(_fullNumber, findsWidgets);
      expect(_sheetReveal, findsNothing);
      expect(find.byKey(const ValueKey('phone-revealed')), findsWidgets);
    });

    testWidgets('a refusal keeps the number hidden and says why',
        (tester) async {
      await startFakeApi(
        FakeApi((request) => request.path.endsWith('/reveal-phone')
            ? json(409, {
                'error': "Accept the job to see the customer's phone.",
                'code': 'PHONE_NOT_AVAILABLE',
              })
            : json(200, {})),
        token: 't',
      );
      final cubit = _cubit(_job('accepted'));
      await _openJob(tester, cubit);

      await tester.tap(_sheetReveal);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      await tester.pump(const Duration(milliseconds: 300));
      expect(_fullNumber, findsNothing);
      expect(_sheetReveal, findsOneWidget);
      expect(find.text("Accept the job to see the customer's phone."),
          findsOneWidget);
    });

    testWidgets('no line: the number stays hidden', (tester) async {
      await startFakeApi(
        FakeApi((_) => throw Exception('offline')),
        token: 't',
      );
      final cubit = _cubit(_job('accepted'));
      await _openJob(tester, cubit);

      await tester.tap(_sheetReveal);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(_fullNumber, findsNothing);
      expect(_sheetReveal, findsOneWidget);
    });

    testWidgets('before Accept: hidden, and no Reveal', (tester) async {
      final cubit = _cubit(_job('assigned'));
      await _openJob(tester, cubit);

      expect(_fullNumber, findsNothing);
      expect(find.text('•••• ••45'), findsWidgets);
      expect(find.text('Reveal'), findsNothing);
    });
  });

  testWidgets('the new-job popup shows the number hidden', (tester) async {
    usePhoneScreen(tester);
    final cubit = _cubit(_job('assigned'));
    await tester.pumpWidget(
      testApp(home: Scaffold(body: IncomingJobModal(cubit: cubit))),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(find.byKey(const ValueKey('incoming-phone-masked')), findsOneWidget);
    expect(_fullNumber, findsNothing);
    expect(find.text('Reveal'), findsNothing);
  });
}

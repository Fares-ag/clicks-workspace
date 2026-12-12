import 'package:clicks_business/core/components/sanad_widgets.dart';
import 'package:clicks_business/core/helper/job_format.dart';
import 'package:clicks_business/features/jobs/job_detail_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Jobs status chips', () {
    Map<String, dynamic> job(String status) => {'job_status': status};

    test('each chip keeps only its statuses; All keeps everything', () {
      final jobs = [
        for (final s in [
          'pending',
          'assigned',
          'accepted',
          'en_route',
          'arrived',
          'in_progress',
          'completed',
          'cancelled',
        ])
          job(s),
      ];
      List<String> pick(JobFilter f) =>
          jobs.where(f.matches).map((j) => j['job_status'] as String).toList();

      expect(pick(JobFilter.all).length, jobs.length);
      expect(pick(JobFilter.pending), ['pending']);
      expect(pick(JobFilter.enRoute), ['assigned', 'accepted', 'en_route']);
      expect(pick(JobFilter.inProgress), ['arrived', 'in_progress']);
      expect(pick(JobFilter.completed), ['completed']);
    });

    test('a job with no status shows under All only', () {
      expect(JobFilter.all.matches({}), isTrue);
      expect(JobFilter.pending.matches({}), isFalse);
    });
  });

  group('Job wording', () {
    test('short id is the last 8 characters in capitals', () {
      expect(JobFormat.shortId('6757a8b9c102a8b9c102'), '#A8B9C102');
      expect(JobFormat.shortId('abc'), '#ABC');
      expect(JobFormat.shortId(''), '');
    });

    test('times read Today / Yesterday / full date', () {
      final now = DateTime(2026, 12, 10, 18);
      expect(
        JobFormat.relative(DateTime(2026, 12, 10, 14, 56), now: now),
        'Today - 2:56 PM',
      );
      expect(
        JobFormat.relative(DateTime(2026, 12, 9, 9, 5), now: now),
        'Yesterday - 9:05 AM',
      );
      expect(
        JobFormat.relative(DateTime(2026, 12, 1, 13, 56), now: now),
        'Dec 1, 2026 - 1:56 PM',
      );
    });

    test('payment words read as a sentence', () {
      expect(JobFormat.sentence('unpaid'), 'Unpaid');
      expect(JobFormat.sentence('partially_paid'), 'Partially paid');
    });

    test('status colours follow the drawing', () {
      expect(StatusPill.toneFor('pending'), SanadTone.amber);
      expect(StatusPill.toneFor('en_route'), SanadTone.blue);
      expect(StatusPill.toneFor('in_progress'), SanadTone.blue);
      expect(StatusPill.toneFor('completed'), SanadTone.green);
      expect(StatusPill.toneFor('cancelled'), SanadTone.danger);
      expect(StatusPill.toneFor('unpaid'), SanadTone.amber);
    });
  });

  group('Status timeline', () {
    Future<void> pump(WidgetTester tester, Map<String, dynamic> job) =>
        tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(child: StatusTimeline(job: job)),
            ),
          ),
        );

    testWidgets('en route: three ticks, then the current ring', (
      tester,
    ) async {
      await pump(tester, {
        'job_status': 'en_route',
        'createdAt': '2026-12-10T10:44:00Z',
        'assigned_at': '2026-12-10T11:02:00Z',
        'accepted_at': '2026-12-10T11:08:00Z',
        'en_route_at': '2026-12-10T11:14:00Z',
      });
      expect(find.byIcon(Icons.check_rounded), findsNWidgets(3));
      for (final label in [
        'Pending',
        'Assigned',
        'Accepted',
        'En route',
        'Arrived',
        'In progress',
        'Completed',
      ]) {
        expect(find.text(label), findsOneWidget);
      }
    });

    testWidgets('completed: every step ticked', (tester) async {
      await pump(tester, {'job_status': 'completed'});
      expect(find.byIcon(Icons.check_rounded), findsNWidgets(7));
    });

    testWidgets('cancelled: one red step', (tester) async {
      await pump(tester, {'job_status': 'cancelled'});
      expect(find.text('Cancelled'), findsOneWidget);
      expect(find.byIcon(Icons.close_rounded), findsOneWidget);
      expect(find.text('Pending'), findsNothing);
    });

    test('an unknown status falls back to the last step with a time', () {
      expect(
        StatusTimeline.currentIndex({
          'job_status': 'on_hold',
          'createdAt': 'x',
          'assigned_at': 'x',
          'accepted_at': 'x',
        }),
        2,
      );
    });
  });

  testWidgets('bottom bar: tapping a tab reports it', (tester) async {
    var picked = -1;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          bottomNavigationBar: SanadBottomBar(
            selectedIndex: 0,
            onSelected: (i) => picked = i,
            items: const [
              SanadNavItem(
                icon: Icons.grid_view_outlined,
                selectedIcon: Icons.grid_view_rounded,
                label: 'Dashboard',
              ),
              SanadNavItem(
                icon: Icons.work_outline,
                selectedIcon: Icons.work,
                label: 'Jobs',
              ),
            ],
          ),
        ),
      ),
    );
    await tester.tap(find.text('Jobs'));
    await tester.pumpAndSettle();
    expect(picked, 1);
  });
}

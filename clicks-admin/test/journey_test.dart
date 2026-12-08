import 'package:clicks_admin/core/components/journey.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('JobJourney', () {
    test('each status reaches its step', () {
      int reached(String s) => JobJourney.of({'job_status': s}).reached;
      expect(reached('pending'), 0);
      expect(reached('assigned'), 1);
      expect(reached('accepted'), 1);
      expect(reached('en_route'), 2);
      expect(reached('arrived'), 3);
      expect(reached('in_progress'), 4);
      expect(reached('completed'), 5);
    });

    test('step text, next step and fill', () {
      final j = JobJourney.of({'job_status': 'assigned'});
      expect(j.stepText, '2 of 6');
      expect(j.next, 2);
      expect(j.filled, 2);
      expect(j.state, JourneyState.active);
      expect(j.label, 'Assigned');

      final done = JobJourney.of({'job_status': 'completed'});
      expect(done.isDone, isTrue);
      expect(done.next, isNull);
      expect(done.filled, 6);
      expect(done.tone, JourneyColors.done);

      final pending = JobJourney.of({'job_status': 'pending'});
      expect(pending.state, JourneyState.pending);
      expect(pending.next, 1);
      expect(pending.tone, JourneyColors.wait);
    });

    test('a held or cancelled job keeps the furthest step it reached', () {
      final held = JobJourney.of({
        'job_status': 'on_hold',
        'assigned_at': '2026-12-05T16:00:00Z',
        'en_route_at': '2026-12-05T16:05:00Z',
        'arrived_at': '2026-12-05T16:20:00Z',
      });
      expect(held.reached, 3);
      expect(held.state, JourneyState.onHold);
      expect(held.next, isNull);
      expect(held.label, 'On hold');

      // Held with no step times: at least Assigned (a technician holds it).
      expect(JobJourney.of({'job_status': 'on_hold'}).reached, 1);

      final cancelled = JobJourney.of({
        'job_status': 'cancelled',
        'assigned_at': '2026-12-05T16:00:00Z',
        'cancelled_at': '2026-12-05T16:30:00Z',
      });
      expect(cancelled.reached, 1);
      expect(cancelled.state, JourneyState.cancelled);
      expect(cancelled.stoppedAt, isNotNull);
      expect(JobJourney.of({'job_status': 'cancelled'}).reached, 0);
    });

    test('step times come from the server fields', () {
      final j = JobJourney.of({
        'job_status': 'in_progress',
        'createdAt': '2026-12-05T16:49:00Z',
        'accepted_at': '2026-12-05T16:51:00Z',
        'started_at': '2026-12-05T17:20:00Z',
      });
      expect(j.times[0], isNotNull);
      // No assigned_at: the Assigned step takes the accepted time.
      expect(j.times[1], j.acceptedAt);
      expect(j.times[2], isNull);
      expect(j.times[4], isNotNull);
    });
  });

  test('CountdownRing.format', () {
    expect(CountdownRing.format(0), '0:00');
    expect(CountdownRing.format(13), '0:13');
    expect(CountdownRing.format(247), '4:07');
    expect(CountdownRing.format(3729), '1:02:09');
    expect(CountdownRing.format(-5), '0:00');
  });

  Widget host(Widget child) =>
      MaterialApp(home: Scaffold(body: SizedBox(width: 360, child: child)));

  testWidgets('the timeline names the technician and what comes next', (
    tester,
  ) async {
    await tester.pumpWidget(
      host(
        JourneyTimeline(
          journey: JobJourney.of({
            'job_status': 'assigned',
            'createdAt': '2026-12-05T16:49:00Z',
            'assigned_at': '2026-12-05T16:51:00Z',
          }),
          technicianName: 'Khalid Hassan',
        ),
      ),
    );
    expect(find.text('Created'), findsOneWidget);
    expect(find.text('Assigned to Khalid Hassan'), findsOneWidget);
    expect(find.text('En route'), findsOneWidget);
    expect(find.text('Waiting for the technician to set off'), findsOneWidget);
    expect(find.text('Completed'), findsOneWidget);
  });

  testWidgets('steps passed with no time are not ticked', (tester) async {
    // Completed straight from Assigned by an admin.
    await tester.pumpWidget(
      host(
        JourneyTimeline(
          journey: JobJourney.of({
            'job_status': 'completed',
            'createdAt': '2026-12-05T16:49:00Z',
            'assigned_at': '2026-12-05T16:51:00Z',
            'completed_at': '2026-12-05T17:30:00Z',
          }),
        ),
      ),
    );
    expect(find.text('No time recorded'), findsNWidgets(3));
    expect(find.text('Completed'), findsOneWidget);
  });

  test('an imported job does not show its import day as Created', () {
    final j = JobJourney.of({
      'job_status': 'completed',
      'createdAt': '2026-11-20T10:00:00Z',
      'completed_at': '2025-03-02T09:00:00Z',
    });
    expect(j.times[0], isNull);
    expect(j.times[5], isNotNull);
  });

  testWidgets('a cancelled job ends its timeline at Cancelled', (tester) async {
    await tester.pumpWidget(
      host(
        JourneyTimeline(
          journey: JobJourney.of({
            'job_status': 'cancelled',
            'cancelled_at': '2026-12-05T16:30:00Z',
          }),
        ),
      ),
    );
    expect(find.text('Created'), findsOneWidget);
    expect(find.text('Cancelled'), findsOneWidget);
    expect(find.text('Assigned'), findsNothing);
    expect(find.text('Completed'), findsNothing);
  });

  testWidgets('the bar, ring, SOS steps and pipeline draw', (tester) async {
    var tapped = '';
    await tester.pumpWidget(
      host(
        Column(
          children: [
            JourneyBar(journey: JobJourney.of({'job_status': 'en_route'})),
            const CountdownRing(seconds: 13),
            const SosSteps(claimed: true, jobCreated: false),
            JobPipeline(
              steps: [
                PipelineStep('Pending', 0, onTap: () => tapped = 'pending'),
                PipelineStep('Assigned', 1, onTap: () => tapped = 'assigned'),
                const PipelineStep('En route', 0),
              ],
            ),
          ],
        ),
      ),
    );
    expect(find.bySemanticsLabel('Step 3 of 6: En route'), findsOneWidget);
    expect(find.bySemanticsLabel('Waiting 0:13'), findsOneWidget);
    expect(find.bySemanticsLabel('SOS: Claimed'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Assigned: 1'));
    expect(tapped, 'assigned');
  });
}

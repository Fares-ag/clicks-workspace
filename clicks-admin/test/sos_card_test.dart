import 'package:clicks_admin/core/components/journey.dart';
import 'package:clicks_admin/core/helper/cache_helper.dart';
import 'package:clicks_admin/core/theme/app_colors.dart';
import 'package:clicks_admin/features/sos/sos_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The SOS card in design version 7 ("Journey"): in the queue a countdown
/// ring and the SOS steps; out of it the id and status on top, as before.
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

  const id = '65a1b2c3d4e5f6a7b8c9d0e1';
  const customer = {'name': 'Ahmed Mohamed', 'phone': '+97455560001'};
  const place = {'latitude': 25.32236, 'longitude': 51.5311};

  Future<void> pumpCard(WidgetTester tester, Map<String, dynamic> item) =>
      tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              // The test font is wider than Roboto: the card gets a little
              // more room than the 358 it has on a 390 phone.
              child: SizedBox(
                width: 400,
                child: SosCard(item: item, reload: () {}),
              ),
            ),
          ),
        ),
      );

  // The card ticks every second while in the queue: take it away so the
  // timer stops before the test ends.
  Future<void> done(WidgetTester tester) => tester.pumpWidget(const SizedBox());

  Finder redEdge() => find.byWidgetPredicate(
    (w) =>
        w is Container &&
        w.foregroundDecoration is BoxDecoration &&
        ((w.foregroundDecoration as BoxDecoration).border as Border?)
                ?.top
                .color ==
            AppColors.primary,
  );

  testWidgets('a pending SOS: ring, phone and id, steps at Received', (
    tester,
  ) async {
    await pumpCard(tester, {
      'sos_id': id,
      'status': 'pending',
      'age_seconds': 13,
      'customer': customer,
      'location': place,
      'service_type': 'Battery',
      'outstanding_balance': 100,
      'vehicle': {
        'year': 2022,
        'color': 'White',
        'make': 'Toyota',
        'model': 'Land Cruiser',
        'plate': '123456',
      },
    });

    expect(find.byType(CountdownRing), findsOneWidget);
    expect(find.bySemanticsLabel('Waiting 0:13'), findsOneWidget);
    expect(find.text('Ahmed Mohamed'), findsOneWidget);
    expect(find.text('+97455560001 · #B8C9D0E1'), findsOneWidget);
    expect(find.bySemanticsLabel('SOS: Received'), findsOneWidget);
    // No top row any more: no id alone, no age or status pill.
    expect(find.text('#B8C9D0E1'), findsNothing);
    expect(find.text('Pending'), findsNothing);
    expect(find.text('0:13'), findsOneWidget);

    // Every line and action is still there.
    expect(
      find.text('Owes QAR 100 from earlier jobs: collect on site'),
      findsOneWidget,
    );
    expect(
      find.text('2022 White Toyota Land Cruiser · 123456'),
      findsOneWidget,
    );
    expect(find.text('Battery'), findsOneWidget);
    expect(find.text('25.32236, 51.53110'), findsOneWidget);
    expect(find.text('Create job'), findsOneWidget);
    expect(find.text('Not a job'), findsOneWidget);
    expect(find.text('Schedule'), findsOneWidget);

    // Call and Map keep their names and 44 px.
    for (final name in ['Call', 'Map']) {
      expect(find.byTooltip(name), findsOneWidget);
      final size = tester.getSize(find.byTooltip(name));
      expect(size.width, greaterThanOrEqualTo(44), reason: name);
      expect(size.height, greaterThanOrEqualTo(44), reason: name);
    }

    // The ring sits at the left of the name.
    expect(
      tester.getCenter(find.byType(CountdownRing)).dx,
      lessThan(tester.getTopLeft(find.text('Ahmed Mohamed')).dx),
    );
    // The steps sit under the name row.
    expect(
      tester.getTopLeft(find.byType(SosSteps)).dy,
      greaterThan(tester.getBottomLeft(find.byType(CountdownRing)).dy),
    );
    expect(redEdge(), findsNothing);
    await done(tester);
  });

  testWidgets('the ring keeps counting every second', (tester) async {
    final created = DateTime.now().subtract(const Duration(seconds: 20));
    await pumpCard(tester, {
      'sos_id': id,
      'status': 'pending',
      'createdAt': created.toIso8601String(),
      'customer': customer,
    });
    final before =
        tester.widget<CountdownRing>(find.byType(CountdownRing)).seconds;
    // The real clock moves on; the card's timer rebuilds it.
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 1100)),
    );
    await tester.pump(const Duration(seconds: 1));
    final after =
        tester.widget<CountdownRing>(find.byType(CountdownRing)).seconds;
    expect(after, greaterThan(before));
    await done(tester);
  });

  testWidgets('an SOS in a call with me: Claimed, With you, Release', (
    tester,
  ) async {
    await pumpCard(tester, {
      'sos_id': id,
      'status': 'in_call',
      'age_seconds': 75,
      'customer': {'name': 'Sara Ali'},
      'claimed_by': {'id': 'me', 'name': 'Test'},
    });

    expect(find.bySemanticsLabel('Waiting 1:15'), findsOneWidget);
    // No phone: the id alone under the name, and no Call button.
    expect(find.text('#B8C9D0E1'), findsOneWidget);
    expect(find.byTooltip('Call'), findsNothing);
    expect(find.bySemanticsLabel('SOS: Claimed'), findsOneWidget);
    expect(find.text('In Call'), findsNothing);
    expect(find.text('With you'), findsOneWidget);
    expect(find.text('Create job'), findsOneWidget);
    expect(find.text('Release'), findsOneWidget);
    await done(tester);
  });

  testWidgets('waiting past 5 minutes: red edge, level line kept', (
    tester,
  ) async {
    await pumpCard(tester, {
      'sos_id': id,
      'status': 'pending',
      'age_seconds': 400,
      'escalation_level': 2,
      'claim_release_count': 1,
      'after_hours': true,
      'customer': customer,
    });

    expect(find.bySemanticsLabel('Waiting 6:40'), findsOneWidget);
    expect(redEdge(), findsOneWidget);
    expect(find.text('Level 2 · on-call paged'), findsOneWidget);
    expect(find.text('Claim released ×1'), findsOneWidget);
    expect(find.text('Raised after hours'), findsOneWidget);
    // The level pill went with the top row.
    expect(find.text('L2'), findsNothing);
    await done(tester);
  });

  testWidgets('a job made from it: top row, no ring, all three steps', (
    tester,
  ) async {
    await pumpCard(tester, {
      'sos_id': id,
      'status': 'accepted',
      'job_id': 'job1',
      'job_status': 'completed',
      'escalation_level': 1,
      'customer': customer,
      'location': place,
    });

    expect(find.byType(CountdownRing), findsNothing);
    expect(find.text('#B8C9D0E1'), findsOneWidget);
    expect(find.text('Completed'), findsOneWidget);
    expect(find.text('L1'), findsOneWidget);
    expect(find.text('+97455560001'), findsOneWidget);
    expect(find.bySemanticsLabel('SOS: Job created'), findsOneWidget);
    expect(find.text('Open job'), findsOneWidget);
    expect(find.text('Create job'), findsNothing);
    // The steps sit under the name row.
    expect(
      tester.getTopLeft(find.byType(SosSteps)).dy,
      greaterThan(tester.getBottomLeft(find.text('+97455560001')).dy),
    );
    expect(redEdge(), findsNothing);
  });

  testWidgets('expired with no job: top row only, View only', (tester) async {
    await pumpCard(tester, {
      'sos_id': id,
      'status': 'expired',
      'age_seconds': 900,
      'customer': customer,
    });

    expect(find.byType(CountdownRing), findsNothing);
    expect(find.byType(SosSteps), findsNothing);
    expect(find.text('#B8C9D0E1'), findsOneWidget);
    expect(find.text('Expired'), findsOneWidget);
    expect(find.text('View only'), findsOneWidget);
    // Out of the queue the wait is not counted, so no red edge.
    expect(redEdge(), findsNothing);
  });
}

import 'package:clicks_admin/core/api/dio_helper.dart';
import 'package:clicks_admin/core/helper/cache_helper.dart';
import 'package:clicks_admin/core/theme/app_colors.dart';
import 'package:clicks_admin/features/jobs/job_detail_screen.dart';
import 'package:clicks_admin/features/jobs/jobs_screen.dart';
import 'package:clicks_admin/features/jobs/snapshot_panel.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The Jobs list and Job details in design version 7 ("Journey"): count
/// chips over the list, a progress bar and stage line on every card, and a
/// Progress timeline and Share on the job's page.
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

  const jobId = '65a1b2c3d4e5f6a7b8c14cfe';
  const assigned = <String, dynamic>{
    '_id': jobId,
    'jobType': 'Jump Start',
    'job_status': 'assigned',
    'clientName': 'Ahmed Mohamed',
    'clientMobileNumber': '+97455560001',
    'dateTime': '2026-12-05T16:49:00Z',
    'createdAt': '2026-12-05T16:49:00Z',
    'assigned_at': '2026-12-05T16:51:00Z',
    'payment_status': 'unpaid',
    'source': {'mainSourceName': 'Customer App'},
    'assignedTechnician': {
      '_id': 't1',
      'firstName': 'Khalid',
      'lastName': 'Hassan',
      'currentStatus': 'Online',
    },
    'vehicleMake': 'Toyota',
    'vehicleModel': 'Land Cruiser',
    'location_label': 'Duhail',
  };

  final opened = <String>[];
  setUp(opened.clear);

  Widget app(Widget body) => MaterialApp(
    onGenerateRoute: (s) {
      opened.add(s.name ?? '');
      return MaterialPageRoute(
        builder: (_) => const Scaffold(body: Text('next page')),
      );
    },
    home: Scaffold(body: body),
  );

  void phone(WidgetTester tester, {double height = 720}) {
    tester.view.physicalSize = Size(360, height);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }

  /// Every request is answered here: nothing leaves the test.
  List<RequestOptions> fakeServer(dynamic Function(RequestOptions o) answer) {
    final asked = <RequestOptions>[];
    DioHelper.dio =
        Dio()
          ..interceptors.add(
            InterceptorsWrapper(
              onRequest: (o, h) {
                asked.add(o);
                h.resolve(
                  Response(requestOptions: o, statusCode: 200, data: answer(o)),
                );
              },
            ),
          );
    return asked;
  }

  Future<void> pumpCard(WidgetTester tester, Map<String, dynamic> job) async {
    phone(tester);
    await tester.pumpWidget(
      app(
        SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: JobCard(job: job),
        ),
      ),
    );
  }

  group('JobCard', () {
    testWidgets('shows the journey: bar, stage and step count', (tester) async {
      await pumpCard(tester, assigned);
      expect(find.textContaining('#c14cfe'), findsOneWidget);
      expect(find.text('Ahmed Mohamed'), findsOneWidget);
      // The phone is on the details page now.
      expect(find.text('+97455560001'), findsNothing);
      // The bar's words join the card's own (the card is one button).
      expect(
        find.bySemanticsLabel(RegExp('Step 2 of 6: Assigned')),
        findsWidgets,
      );
      expect(find.text('Assigned · '), findsOneWidget);
      expect(find.text('Khalid Hassan'), findsOneWidget);
      expect(find.text('2 of 6'), findsOneWidget);
      expect(find.text('Toyota Land Cruiser'), findsOneWidget);
      expect(find.textContaining('Duhail'), findsOneWidget);
      // Footer: payment, source (the time moved to the top) and price.
      expect(find.text('Unpaid'), findsOneWidget);
      expect(find.text('Customer App'), findsOneWidget);
      expect(find.text('—'), findsOneWidget);
      // View / Share / Edit moved off the card.
      expect(find.text('View'), findsNothing);
      expect(find.text('Share'), findsNothing);
      expect(find.text('Edit'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('the technician opens their page; the card opens the job', (
      tester,
    ) async {
      await pumpCard(tester, assigned);
      final link =
          find
              .ancestor(
                of: find.text('Khalid Hassan'),
                matching: find.byType(InkWell),
              )
              .first;
      expect(tester.getSize(link).height, greaterThanOrEqualTo(44));
      expect(tester.getSize(link).width, greaterThanOrEqualTo(44));

      // A tap just above the name (over the bar) still reaches it.
      await tester.tapAt(
        tester.getTopLeft(find.text('Khalid Hassan')) + const Offset(4, -10),
      );
      await tester.pumpAndSettle();
      expect(opened, ['/technicians/t1']);

      tester.state<NavigatorState>(find.byType(Navigator)).pop();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Ahmed Mohamed'));
      await tester.pumpAndSettle();
      expect(opened.last, '/jobs/$jobId');
    });

    testWidgets('no technician: red while open, plain when cancelled', (
      tester,
    ) async {
      await pumpCard(tester, {
        '_id': 'j2',
        'job_status': 'pending',
        'clientName': 'Noor Haddad',
        'payment_status': 'unpaid',
      });
      expect(find.text('Pending · '), findsOneWidget);
      expect(find.text('1 of 6'), findsOneWidget);
      expect(
        tester.widget<Text>(find.text('No Technician')).style?.color,
        AppColors.primary,
      );

      await pumpCard(tester, {
        '_id': 'j3',
        'job_status': 'cancelled',
        'clientName': 'Noor Haddad',
        'payment_status': 'unpaid',
      });
      expect(find.text('Cancelled · '), findsOneWidget);
      expect(find.textContaining(' of 6'), findsNothing);
      expect(
        tester.widget<Text>(find.text('No Technician')).style?.color,
        isNot(AppColors.primary),
      );
      // No payment pill on a cancelled job, as before.
      expect(find.text('Unpaid'), findsNothing);
    });

    testWidgets('a completed job fills the bar', (tester) async {
      await pumpCard(tester, {
        ...assigned,
        'job_status': 'completed',
        'price': 250,
        'payment_status': 'paid',
      });
      expect(find.text('Completed · '), findsOneWidget);
      expect(find.text('6 of 6'), findsOneWidget);
      expect(find.text('Paid'), findsOneWidget);
      expect(find.text('QAR 250'), findsOneWidget);
    });
  });

  group('JobCountChips', () {
    const cards = [
      SnapshotCard(
        kpi: 'createdToday',
        label: 'Created today',
        value: '3',
        hint: 'Opened today by created time (Qatar)',
      ),
      SnapshotCard(kpi: 'unpaid', label: 'Unpaid', value: '0'),
    ];

    testWidgets('All, one chip per card, Clear; the chosen one is red', (
      tester,
    ) async {
      phone(tester);
      final tapped = <String>[];
      var all = 0;
      var cleared = 0;
      await tester.pumpWidget(
        app(
          JobCountChips(
            cards: cards,
            activeKpi: 'unpaid',
            onAll: () => all++,
            onTap: tapped.add,
            onClear: () => cleared++,
          ),
        ),
      );
      await tester.pump();
      expect(find.text('All'), findsOneWidget);
      expect(find.text('Created today 3'), findsOneWidget);
      expect(find.text('Unpaid 0'), findsOneWidget);
      expect(find.text('Clear'), findsOneWidget);
      // Opened on a card: its chip was brought into view.
      expect(
        tester.getRect(find.text('Unpaid 0')).right,
        lessThanOrEqualTo(360),
      );

      Color? fill(String label) => tester
          .widget<TextButton>(find.widgetWithText(TextButton, label))
          .style
          ?.backgroundColor
          ?.resolve({});
      expect(fill('Unpaid 0'), AppColors.primary);
      expect(fill('All'), AppColors.surface);
      expect(
        tester.getSemantics(find.text('Unpaid 0')),
        isSemantics(isSelected: true, isButton: true),
      );

      // 34 to see, at least 44 to touch.
      final chip = find.widgetWithText(TextButton, 'All');
      expect(tester.getSize(chip).height, greaterThanOrEqualTo(44));
      expect(
        tester
            .getSize(
              find.descendant(of: chip, matching: find.byType(Material)).first,
            )
            .height,
        34,
      );

      for (final label in ['Created today 3', 'All', 'Clear']) {
        await tester.ensureVisible(find.text(label));
        await tester.pumpAndSettle();
        await tester.tap(find.text(label));
      }
      expect(tapped, ['createdToday']);
      expect(all, 1);
      expect(cleared, 1);
    });

    testWidgets('while loading: names only, and no Clear without a filter', (
      tester,
    ) async {
      phone(tester);
      await tester.pumpWidget(
        app(
          JobCountChips(
            cards: cards,
            activeKpi: null,
            loading: true,
            onAll: () {},
            onTap: (_) {},
          ),
        ),
      );
      expect(find.text('Created today'), findsOneWidget);
      expect(find.text('Created today 3'), findsNothing);
      expect(find.text('Clear'), findsNothing);
    });
  });

  testWidgets(
    'Jobs: the chips replace the snapshot panel and filter the list',
    (tester) async {
      phone(tester);
      final asked = fakeServer(
        (o) =>
            o.path.endsWith('/stats')
                ? {
                  'jobs': {
                    'createdToday': 3,
                    'completedToday': 2,
                    'cancelledToday': 1,
                    'unpaid': 0,
                    'open': 2,
                    'pending': 0,
                    'assigned': 1,
                  },
                }
                : {
                  'data': [assigned],
                  'total': 1,
                },
      );
      await tester.pumpWidget(app(const JobsScreen()));
      await tester.pumpAndSettle();
      expect(find.text('All'), findsOneWidget);
      expect(find.text('Created today 3'), findsOneWidget);
      expect(find.text('Refresh stats'), findsNothing);
      expect(find.text('Clear'), findsNothing);
      expect(find.text('Ahmed Mohamed'), findsOneWidget);

      await tester.ensureVisible(find.text('Unpaid 0'));
      await tester.tap(find.text('Unpaid 0'));
      await tester.pumpAndSettle();
      final list = asked.lastWhere((o) => o.path == '/jobs');
      expect(list.queryParameters['kpi'], 'unpaid');
      expect(find.text('Clear'), findsOneWidget);

      await tester.ensureVisible(find.text('Clear'));
      await tester.tap(find.text('Clear'));
      await tester.pumpAndSettle();
      expect(find.text('Clear'), findsNothing);
      expect(
        asked.lastWhere((o) => o.path == '/jobs').queryParameters['kpi'],
        isNull,
      );
      expect(tester.takeException(), isNull);
    },
  );

  group('Job details', () {
    Future<void> pumpDetails(
      WidgetTester tester,
      Map<String, dynamic> job,
    ) async {
      phone(tester, height: 2400);
      fakeServer((o) => o.path == '/jobs/$jobId' ? {'job': job} : {});
      await tester.pumpWidget(app(const JobDetailScreen(jobId: jobId)));
      await tester.pumpAndSettle();
    }

    testWidgets('left-aligned top, Progress timeline, Share and Edit', (
      tester,
    ) async {
      await pumpDetails(tester, assigned);
      expect(tester.takeException(), isNull);
      // The name starts at the page's left margin (no initials circle).
      expect(tester.getTopLeft(find.text('Ahmed Mohamed')).dx, 20);
      // "type · date · #id": the short id when no reference was typed.
      expect(
        find.textContaining(RegExp(r'^Jump Start · .+ · #c14cfe$')),
        findsOneWidget,
      );

      expect(find.text('Progress'), findsOneWidget);
      expect(find.text('Assigned to Khalid Hassan'), findsOneWidget);
      expect(
        find.text('Waiting for the technician to set off'),
        findsOneWidget,
      );
      // The job's source at the right of "Progress" (and in Details).
      expect(find.text('Customer App'), findsNWidgets(2));
      // The Progress card sits above the Technician list.
      expect(
        tester.getTopLeft(find.text('Progress')).dy,
        lessThan(tester.getTopLeft(find.text('Khalid Hassan')).dy),
      );

      expect(find.text('Share'), findsOneWidget);
      expect(find.text('Edit job'), findsOneWidget);
    });

    testWidgets('a cancelled job still offers Share', (tester) async {
      await pumpDetails(tester, {
        ...assigned,
        'job_status': 'cancelled',
        'cancellation_reason': 'Customer changed plans',
        'cancelled_at': '2026-12-05T17:30:00Z',
      });
      expect(tester.takeException(), isNull);
      expect(find.text('Progress'), findsOneWidget);
      // The cancelled banner keeps the reason.
      expect(find.textContaining('Customer changed plans'), findsOneWidget);
      expect(find.text('Share'), findsOneWidget);
      expect(find.text('Edit job'), findsNothing);
    });
  });
}

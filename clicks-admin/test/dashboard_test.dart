import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:clicks_admin/features/dashboard/dashboard_data.dart';
import 'package:clicks_admin/features/dashboard/dashboard_widgets.dart';
import 'package:clicks_admin/features/jobs/job_list_query.dart';
import 'package:clicks_admin/features/main/admin_header.dart';
import 'package:clicks_admin/features/performance/paged_loader.dart';
import 'package:clicks_admin/features/technician_logs/technician_log_card.dart';
import 'package:clicks_admin/features/technician_logs/technician_logs_filter_sheet.dart';

void main() {
  group('dashboard', () {
    test('chart labels are short for every timeframe', () {
      expect(shortChartLabel('2026-11'), 'Nov 26');
      expect(shortChartLabel('2026-11-26'), '26 Nov');
      expect(shortChartLabel('2026-12-05 16:00'), '16:00');
      expect(shortChartLabel('odd'), 'odd');
    });

    test('about five axis labels', () {
      expect(labelStep(4), 1);
      expect(labelStep(30), 6);
      expect(labelStep(12), 3);
    });

    test('summary is read like the website', () {
      final s = DashboardSummary.fromJson({
        'currency': 'QAR',
        'jobs': {
          'total': 10,
          'completed': 5,
          'pending': 2,
          'ongoing': 1,
          'onHold': 0,
          'cancelled': 2,
          'pendingList': [
            {'_id': 'a'},
          ],
        },
        'sos': {'open': 3, 'waitingList': []},
        'earnings': {'totalAllTime': 4300},
        'trends': {'completedJobsPct': -20},
        'sources': {
          'top': [
            {'name': 'Historical import', 'count': 9},
            {'name': 'Google', 'count': 4, 'percentage': 40},
          ],
          'subSources': [
            {
              'name': 'Ads',
              'sourceName': 'Google',
              'count': 2,
              'percentage': 20,
            },
          ],
        },
      });
      expect(s.submitted, 10);
      expect(s.sosOpen, 3);
      expect(s.totalEarnings, 4300);
      expect(s.completedTrendPct, -20);
      expect(s.earningsTrendPct, isNull);
      expect(s.sources.map((r) => r.name), ['Google']);
      expect(s.subSources.single.parent, 'Google');
      expect(s.pendingList.length, 1);
      expect(s.statusSlices.map((x) => x.percentage), [50, 20, 10, 0, 20]);
    });

    test('empty summary does not divide by zero', () {
      final s = DashboardSummary.fromJson(null);
      expect(s.statusSlices.every((x) => x.percentage == 0), isTrue);
    });

    test('acceptance rate', () {
      final rows = parseTechPerformance({
        'data': [
          {
            'technicianId': 't',
            'name': 'Faisal',
            'completed': 5,
            'inProgress': 1,
            'cancelled': 2,
            'total': 8,
          },
          {'technicianId': 'u', 'name': 'Zero', 'total': 0},
        ],
      });
      expect(rows.first.acceptanceRate, 75);
      expect(rows.first.stacked, 8);
      expect(rows.last.acceptanceRate, 0);
    });

    test('date button label', () {
      final now = DateTime(2026, 12, 5, 10);
      expect(earningsDateButtonLabel(DateTime(2026, 12, 5), now: now), 'Today');
      expect(
        earningsDateButtonLabel(DateTime(2026, 12, 4), now: now),
        'Yesterday',
      );
      expect(earningsDateButtonLabel(DateTime(2026, 12, 1), now: now), 'Dec 1');
    });

    test('money and trend', () {
      expect(formatMoney(1234.5), 'QAR 1,234.50');
      expect(trendText(12), '+12% vs yesterday');
      expect(trendText(-5), '-5% vs yesterday');
    });
  });

  group('Home, design version 7', () {
    test('"Jobs right now" steps come from the summary', () {
      final s = DashboardSummary.fromJson({
        'jobs': {
          'total': 27,
          'pending': 1,
          'ongoing': 6,
          'enRoute': 1,
          'arrived': 2,
          'inProgress': 1,
        },
      });
      expect(s.arrived, 2);
      expect(s.inProgress, 1);
      // Ongoing less en route, arrived and started: assigned + accepted.
      expect(s.assigned, 2);

      // The cached counts can lag one another: never below 0.
      final lagging = DashboardSummary.fromJson({
        'jobs': {'ongoing': 1, 'enRoute': 2},
      });
      expect(lagging.assigned, 0);
    });

    test('SOS strip reads the oldest waiting SOS', () {
      final s = DashboardSummary.fromJson({
        'sos': {
          'open': 0,
          'waitingList': [
            {
              'customerName': 'Ahmed Mohamed',
              'status': 'in_call',
              'createdAt': '2026-12-05T16:00:00Z',
            },
          ],
        },
      });
      // The list already has one the cached count has not caught up with.
      expect(s.sosWaiting, 1);
      expect(s.firstSos?['customerName'], 'Ahmed Mohamed');
      expect(DashboardSummary.fromJson({}).firstSos, isNull);
      expect(DashboardSummary.fromJson({}).sosWaiting, 0);

      expect(sosWaitingTitle(1), '1 SOS waiting');
      expect(sosWaitingTitle(3), '3 SOS waiting');
      expect(sosWaitingSubtitle('Ahmed', inCall: true), 'Ahmed · In call');
      expect(sosWaitingSubtitle('  ', inCall: false), 'Customer');
    });

    test('live technicians: Online / On Job only, On Job first', () {
      final list = parseLiveTechnicians({
        'technicians': [
          {'_id': 'r', 'firstName': 'Rami', 'currentStatus': 'Online'},
          {
            '_id': 'k',
            'firstName': 'Khalid',
            'lastName': 'Hassan',
            'currentStatus': 'On Job',
          },
          {'_id': 'f', 'firstName': 'Faisal', 'currentStatus': 'Online'},
          {'_id': 'x', 'firstName': 'Gone', 'currentStatus': 'Offline'},
          {'_id': 'n', 'lastName': 'Noname', 'currentStatus': 'Online'},
        ],
      });
      expect(list.map((t) => t.id), ['k', 'f', 'n', 'r']);
      expect(list.first.onJob, isTrue);
      expect(list.first.name, 'Khalid Hassan');
      expect(list.first.firstName, 'Khalid');
      expect(list[2].firstName, 'Noname');
      expect(parseLiveTechnicians(null), isEmpty);
      expect(parseLiveTechnicians({'technicians': 'x'}), isEmpty);
    });

    test("unpaid comes from today's Jobs snapshot", () {
      expect(
        unpaidToday({
          'jobs': {'unpaid': 3, 'pending': 1},
        }),
        3,
      );
      expect(unpaidToday({'jobs': {}}), 0);
      expect(unpaidToday(null), 0);
    });

    test('the Dashboard header carries the date', () {
      // 4 Dec 2026 is a Friday (the drawing's "Friday 5 Dec" is 2025).
      final fri = DateTime(2026, 12, 4, 9, 41);
      expect(
        headerRoleLine('Super Admin', dated: true, now: fri),
        'Super Admin · Friday 4 Dec',
      );
      expect(
        headerRoleLine('Super Admin', dated: false, now: fri),
        'Super Admin',
      );
      expect(AdminLargeHeader.datedPath, '/dashboard');
    });

    Widget host(Widget child) =>
        MaterialApp(home: Scaffold(body: SizedBox(width: 360, child: child)));

    testWidgets('SOS strip: waiting, with the ring; calm when none', (
      tester,
    ) async {
      var taps = 0;
      await tester.pumpWidget(
        host(
          SosStrip(
            count: 1,
            name: 'Ahmed Mohamed',
            since: DateTime.now().subtract(const Duration(seconds: 13)),
            inCall: true,
            onTap: () => taps++,
          ),
        ),
      );
      expect(find.text('1 SOS waiting'), findsOneWidget);
      expect(find.text('Ahmed Mohamed · In call'), findsOneWidget);
      expect(
        find.bySemanticsLabel(
          RegExp(
            r'^1 SOS waiting, Ahmed Mohamed · In call, waiting 0:1\d\. '
            r'Open SOS Inbox$',
          ),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byType(SosStrip));
      expect(taps, 1);
      // It ticks.
      await tester.pump(const Duration(seconds: 1));

      await tester.pumpWidget(
        host(
          SosStrip(
            count: 0,
            name: '',
            since: null,
            inCall: false,
            onTap: () => taps++,
          ),
        ),
      );
      expect(find.text('No open SOS'), findsOneWidget);
      expect(find.byIcon(Icons.check_rounded), findsOneWidget);
      await tester.tap(find.byType(SosStrip));
      expect(taps, 2);
    });

    testWidgets('"Jobs right now": each tile counts only its own span', (
      tester,
    ) async {
      final opened = <String>[];
      // 12,934 jobs completed in all; 9 today, 15 yesterday.
      final s = DashboardSummary.fromJson({
        'jobs': {
          'total': 13500,
          'completed': 12934,
          'completedToday': 9,
          'completedYesterday': 15,
          'pending': 0,
          'ongoing': 1,
          'onHold': 2,
        },
        'fleet': {'clients': 6},
        'trends': {'completedJobsPct': -40},
      });
      const today = JobStats({
        'jobs': {'createdToday': 27, 'completedToday': 9, 'cancelledToday': 3},
      });
      await tester.pumpWidget(
        host(
          JobsRightNowCard(
            summary: s,
            today: today,
            onStatus: opened.add,
            onKpi: (k) => opened.add('kpi:$k'),
          ),
        ),
      );
      expect(find.text('Jobs right now'), findsOneWidget);
      expect(find.text('27 new today'), findsOneWidget);
      // Never the all-time count, nor a percentage of a part-day.
      expect(find.text('12,934'), findsNothing);
      expect(find.textContaining('%'), findsNothing);
      expect(find.text('Yesterday 15'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Pending: 0'));
      await tester.tap(find.bySemanticsLabel('Assigned: 1'));
      await tester.tap(find.bySemanticsLabel('En route: 0'));
      await tester.tap(find.bySemanticsLabel('Arrived: 0'));
      await tester.tap(find.bySemanticsLabel('Started: 0'));
      await tester.tap(
        find.bySemanticsLabel('Completed today: 9, Yesterday 15'),
      );
      await tester.tap(find.bySemanticsLabel('On hold: 2'));
      await tester.tap(find.bySemanticsLabel('Cancelled today: 3'));
      expect(opened, [
        'pending',
        'assigned',
        'en_route',
        'arrived',
        'in_progress',
        'kpi:completedToday',
        'on_hold',
        'kpi:cancelledToday',
      ]);
    });

    testWidgets('"Jobs right now" before the day figures arrive', (
      tester,
    ) async {
      final s = DashboardSummary.fromJson({
        'jobs': {'completed': 12934, 'completedToday': 4},
      });
      await tester.pumpWidget(
        host(
          JobsRightNowCard(
            summary: s,
            today: null,
            onStatus: (_) {},
            onKpi: (_) {},
          ),
        ),
      );
      expect(find.text('4'), findsOneWidget);
      expect(find.text('—'), findsOneWidget);
      expect(find.textContaining('new today'), findsNothing);
    });

    testWidgets('Earnings: the chosen day, the day before, all time', (
      tester,
    ) async {
      var picks = 0;
      await tester.pumpWidget(
        host(
          EarningsCard(
            currency: 'QAR',
            date: DateTime(2026, 12, 5),
            now: DateTime(2026, 12, 5, 21),
            dayTotal: 1250,
            dayJobs: 7,
            dayBefore: 3400,
            allTime: 2500000,
            allTimeAsOf: DateTime(2026, 12, 5, 20, 55),
            loading: false,
            error: null,
            onPickDate: () => picks++,
          ),
        ),
      );
      expect(find.text('Today so far'), findsOneWidget);
      expect(find.text(formatMoney(1250, 'QAR')), findsOneWidget);
      expect(
        find.text('7 completed jobs · job prices, without parts'),
        findsOneWidget,
      );
      expect(find.bySemanticsLabel(RegExp('^Yesterday: ')), findsOneWidget);
      expect(
        find.bySemanticsLabel(RegExp('^All time: .*Updated 8:55 PM')),
        findsOneWidget,
      );
      expect(find.textContaining('%'), findsNothing);
      await tester.tap(find.bySemanticsLabel(RegExp('^Earnings day: Today')));
      expect(picks, 1);
    });

    testWidgets('Team & fleet: totals that open their pages', (tester) async {
      final opened = <String>[];
      final s = DashboardSummary.fromJson({
        'technicians': {'active': 41},
        'fleet': {'clients': 6, 'vehicles': 80, 'insuredVehicles': 12},
      });
      await tester.pumpWidget(host(TeamCard(summary: s, open: opened.add)));
      expect(find.text('Totals'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Active technicians: 41'));
      await tester.tap(find.bySemanticsLabel('Clients: 6'));
      await tester.tap(find.bySemanticsLabel('Vehicles: 80'));
      expect(find.bySemanticsLabel('Insured vehicles: 12'), findsOneWidget);
      expect(opened, ['/technicians', '/clients', '/vehicles']);
    });

    testWidgets('Technicians: faces open a technician, the title the map', (
      tester,
    ) async {
      final opened = <String>[];
      final techs = parseLiveTechnicians({
        'technicians': [
          {'_id': 'f', 'firstName': 'Faisal', 'currentStatus': 'Online'},
          {
            '_id': 'k',
            'firstName': 'Khalid',
            'lastName': 'Hassan',
            'currentStatus': 'On Job',
          },
        ],
      });
      await tester.pumpWidget(
        host(
          TechniciansCard(
            online: 2,
            onJob: 1,
            technicians: techs,
            failed: false,
            onOpenMap: () => opened.add('map'),
            onOpenTechnician: opened.add,
          ),
        ),
      );
      expect(find.text('2 online · 1 on job'), findsOneWidget);
      expect(find.text('Khalid'), findsOneWidget);
      expect(find.text('KH'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Khalid Hassan, On Job'));
      await tester.tap(find.bySemanticsLabel('Faisal, Online'));
      await tester.tap(
        find.bySemanticsLabel(
          'Technicians, 2 online · 1 on job. Open Live Map',
        ),
      );
      expect(opened, ['k', 'f', 'map']);

      await tester.pumpWidget(
        host(
          TechniciansCard(
            online: 0,
            onJob: 0,
            technicians: const [],
            failed: false,
            onOpenMap: () {},
            onOpenTechnician: (_) {},
          ),
        ),
      );
      expect(find.text('No technicians online'), findsOneWidget);
    });

    testWidgets('unpaid row opens the Unpaid list', (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        host(UnpaidTodayRow(count: 3, onTap: () => taps++)),
      );
      expect(find.text('3 unpaid today'), findsOneWidget);
      expect(find.text('Not paid yet (not cancelled)'), findsOneWidget);
      await tester.tap(find.byType(UnpaidTodayRow));
      expect(taps, 1);
    });
  });

  group('performance list', () {
    test('reads rows under its own key and the total', () {
      final loader = PagedLoader(
        endpoint: '/performance',
        listKey: 'performance',
      );
      final r = loader.parse({
        'performance': [
          {'_id': '1'},
        ],
        'total': 6,
      });
      expect(r.rows.length, 1);
      expect(r.total, 6);
      final logs = PagedLoader(endpoint: '/x', listKey: 'logs').parse({
        'logs': [],
        'pagination': {'total': 13},
      });
      expect(logs.total, 13);
      loader.dispose();
    });
  });

  group('technician logs', () {
    test('failures and blocks read as problems', () {
      expect(logTone('info', 'failure'), 'alert');
      expect(logTone('info', 'blocked'), 'warn');
      expect(logTone('warn', 'success'), 'warn');
      expect(logTone(null, 'success'), 'info');
    });

    test('details line', () {
      expect(
        logMetaSummary({
          'job_reference': 'J-1',
          'coordinates': {'latitude': 25.3, 'longitude': 51.45},
          'ip': '127.0.0.1',
          'app_version': '1.2.8',
        }),
        'Job ID J-1 · 25.30000, 51.45000 · 127.0.0.1 · v1.2.8',
      );
      expect(logMetaSummary({}), '');
      expect(logDevice({'user_agent': 'a' * 40}).length, 28);
      expect(logDevice({}), '—');
    });

    test('events follow the category; filter count', () {
      const events = [
        LogOption('auth.logout', 'Logged out', 'auth'),
        LogOption('job.accepted', 'Accepted job', 'job'),
      ];
      expect(eventsForCategory(events, ''), events);
      expect(eventsForCategory(events, 'job').single.value, 'job.accepted');
      expect(const LogFilters().count, 0);
      expect(LogFilters(category: 'auth', from: DateTime(2026)).count, 2);
    });
  });
}

import 'dart:convert';

import 'package:clicks_admin/core/api/dio_helper.dart';
import 'package:clicks_admin/features/data_analysis/data_analysis_charts.dart';
import 'package:fl_chart/fl_chart.dart';
import 'package:clicks_admin/features/data_analysis/data_analysis_logic.dart';
import 'package:clicks_admin/features/data_analysis/data_analysis_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('date presets give calendar days, all time gives none', () {
    final now = DateTime(2026, 12, 5, 9);
    expect(rangeFromPreset('30d', now: now), (
      from: '2026-11-05',
      to: '2026-12-05',
    ));
    expect(rangeFromPreset('12m', now: now), (
      from: '2025-12-05',
      to: '2026-12-05',
    ));
    expect(rangeFromPreset('all', now: now), (from: '', to: ''));
  });

  test('query leaves out empty values and keeps false', () {
    final q = cleanQuery({
      'from': '',
      'jobStatus': 'completed',
      'sourceId': '',
      'excludeHistoricalImport': false,
      'page': 1,
    });
    expect(q, {
      'jobStatus': 'completed',
      'excludeHistoricalImport': 'false',
      'page': 1,
    });
  });

  test('money and numbers read like the website', () {
    expect(formatMoney(1234.5), 'QAR 1,235');
    expect(money(1234.5), 'QAR 1,234.5');
    expect(formatNumber(14.8), '14.8');
    expect(formatMinutes(75), '1 h 15 min');
    expect(formatMinutes(null), '—');
    expect(compactNumber(4500), '4.5k');
    expect(paymentLabel('pay_later'), 'Pay later');
    expect(paymentLabel('unknown'), 'Not recorded');
    expect(coverageLabel('hasCoords'), 'has coords');
  });

  test('shares add up to the total', () {
    final rows = withShare([
      {'count': 3},
      {'count': 1},
    ]);
    expect(rows.map((r) => r['share']), [75.0, 25.0]);
  });

  test('highlights come from the numbers', () {
    final lines = buildHighlights({
      'jobs': 27,
      'avgTicket': 100,
      'repeatCustomers': 5,
      'repeatRate': 100,
      'repeatRevenueShare': 100,
      'time': {
        'busiest': {'weekday': 7, 'hour': 18, 'count': 4},
      },
      'topIssues': [
        {'id': 'towing', 'label': 'Towing', 'share': 14.8, 'revenue': 550},
      ],
      'services': [
        {'jobType': 'Battery Replacement', 'share': 14.8, 'avgTicket': 225},
      ],
    });
    expect(lines.map((l) => l.title), [
      'Busiest time',
      'Most common issue',
      'Highest average ticket',
      'Repeat customers',
    ]);
    expect(lines.first.text, startsWith('Saturday around 18:00'));
  });

  test('issue x make grid keeps the busiest rows and columns', () {
    final m = prepareMatrix({
      'rows': [
        {'key': 'a', 'label': 'Towing'},
        {'key': 'b', 'label': 'Lock out'},
      ],
      'cols': [
        {'key': 'kia', 'label': 'Kia'},
      ],
      'cells': [
        {'rowKey': 'a', 'colKey': 'kia', 'count': 2},
        {'rowKey': 'b', 'colKey': 'kia', 'count': 5},
      ],
    });
    expect(m.rows.first.label, 'Lock out');
    expect(m.max, 5);
    expect(m.at('a', 'kia'), 2);
    expect(heatShade(0, 5), kHeatEmpty);
    expect(heatShade(5, 5), kHeatSteps.last);
  });

  test('suggested text picks the first filled value', () {
    expect(suggestedText({'issue': 'Puncture repair'}), 'Puncture repair');
    expect(
      suggestedText({'vehicleMake': 'Kia', 'vehicleModel': 'Sportage'}),
      'Kia Sportage',
    );
    expect(suggestedText({}), '—');
  });

  testWidgets('every chart draws on a phone and shows a tapped value', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 9000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final board = jsonDecode(_dashboard) as Map;
    final cross = jsonDecode(_crosstabs) as Map;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                KpiTile(
                  label: 'Jobs',
                  value: formatNumber(board['jobs']),
                  change: 12.5,
                  spark: const [1, 3, 2, 5],
                ),
                HighlightsCard(data: board),
                TrendCard(trend: board['trend'] as Map),
                BarList(
                  rows: mapList(board['topIssues']),
                  labelKey: 'label',
                  subKey: 'jobType',
                  columns: [shareColumn, revenueColumn],
                ),
                HourCard(hours: (board['time'] as Map)['hours']),
                WeekdayCard(weekdays: (board['time'] as Map)['weekdays']),
                BusyTimesCard(time: board['time'] as Map),
                MatrixCard(title: 'Issue × make', subtitle: '', data: cross),
                SpeedCard(
                  durations: board['durations'] as Map,
                  statuses: board['statuses'] as Map,
                ),
                RatingsCard(ratings: board['ratings'] as Map),
                CustomersCard(data: board),
                TechniciansCard(technicians: board['technicians']),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Jobs and revenue over time'), findsOneWidget);

    // Tap a weekday bar: its number shows under the chart.
    expect(find.text('Tap a bar to see its numbers.'), findsNWidgets(2));
    final weekdayChart = find.byType(BarChart).last;
    final box = tester.getRect(weekdayChart);
    // Bar 4 of 7 (Wednesday), after the 34px number column.
    final x = box.left + 34 + (box.width - 34) * 3.5 / 7;
    await tester.tapAt(Offset(x, box.bottom - 40));
    await tester.pumpAndSettle();
    expect(find.text('Tap a bar to see its numbers.'), findsOneWidget);
    expect(find.text('Wednesday'), findsOneWidget);
    expect(tester.takeException(), isNull);

    // Tap the busy-times grid.
    expect(find.text('Tap a square to see its number.'), findsOneWidget);
    final grid = find.descendant(
      of: find.byType(BusyTimesCard),
      matching: find.byType(GestureDetector),
    );
    await tester.tapAt(tester.getTopLeft(grid.first) + const Offset(40, 22));
    await tester.pump();
    expect(find.text('Tap a square to see its number.'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the whole page opens every tab on a phone without errors', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final asked = <String>[];
    // Every request is answered here: nothing leaves the test.
    DioHelper.dio =
        Dio()
          ..interceptors.add(
            InterceptorsWrapper(
              onRequest: (o, h) {
                asked.add(o.path);
                h.resolve(
                  Response(
                    requestOptions: o,
                    statusCode: 200,
                    data: _fixture(o.path),
                  ),
                );
              },
            ),
          );
    await tester.pumpWidget(
      const MaterialApp(home: Scaffold(body: DataAnalysisScreen())),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(asked, containsAll(['/data-analysis/dashboard', '/sources']));
    expect(find.text('What stands out'), findsOneWidget);

    for (final t in kDaTabs.skip(1)) {
      final chip = find.widgetWithText(ChoiceChip, t.label);
      await tester.ensureVisible(chip);
      await tester.pumpAndSettle();
      await tester.tap(chip);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: t.label);
    }
    expect(asked, contains('/data-analysis/time'));
    expect(asked, contains('/data-analysis/crosstabs'));
    expect(find.text('Jobs behind this filter'), findsOneWidget);
  });
}

dynamic _fixture(String path) {
  switch (path) {
    case '/data-analysis/dashboard':
      return jsonDecode(_dashboard);
    case '/data-analysis/crosstabs':
      return jsonDecode(_crosstabs);
    case '/data-analysis/time':
      return (jsonDecode(_dashboard) as Map)['time'];
    case '/sources':
      return {
        'sources': [
          {'_id': 's1', 'mainSourceName': 'Customer App'},
          {'_id': 's2', 'mainSourceName': 'Historical import'},
        ],
      };
    case '/data-analysis/catalogs':
      return {
        'issues': [
          {'id': 'towing', 'label': 'Towing', 'jobType': 'Towing'},
        ],
      };
    case '/data-analysis/issues':
      return {
        'items': [
          {
            'id': 'towing',
            'label': 'Towing',
            'jobType': 'Towing',
            'count': 4,
            'revenue': 550,
            'percentage': 14.8,
            'topMake': 'Kia',
            'topArea': 'Doha',
            'rawValues': [
              {'raw': 'Towing', 'count': 4},
            ],
          },
        ],
      };
    case '/data-analysis/vehicles':
      return {
        'makes': [
          {'make': 'Kia', 'count': 2, 'revenue': 200},
        ],
        'models': [
          {
            'make': 'Kia',
            'model': 'Sportage',
            'count': 2,
            'topIssue': 'Tire change',
            'rawValues': [
              {'raw': 'Kia Sportage', 'count': 2},
            ],
          },
        ],
      };
    case '/data-analysis/customers':
      return {
        'items': [
          {
            'displayName': 'John Smith',
            'phoneKey': '55560003',
            'jobs': 7,
            'revenue': 1000,
            'topIssue': 'Tire change',
            'topMake': 'Kia',
            'nameVariantCount': 1,
          },
        ],
        'total': 25,
        'page': 1,
        'limit': 20,
      };
    case '/data-analysis/services':
      return {
        'items': [
          {
            'jobType': 'Jump Start',
            'count': 5,
            'revenue': 850,
            'issues': [
              {'label': 'Jump start', 'count': 5},
            ],
          },
        ],
      };
    case '/data-analysis/sources':
      return {
        'items': [
          {
            'name': 'Customer App',
            'count': 15,
            'revenue': 2550,
            'topIssue': 'Car wash',
          },
        ],
      };
    case '/data-analysis/locations':
      return {
        'items': [
          {'areaLabel': 'Al Rayyan', 'method': 'coords', 'count': 6},
        ],
      };
    case '/data-analysis/quality':
      return {
        'field': 'issue',
        'items': [
          {
            'raw': {'issue': 'Oil Change'},
            'suggested': {'issueId': 'tire_change', 'issue': 'Tire change'},
            'jobCount': 1,
            'confidence': 0.7,
          },
        ],
        'total': 1,
        'page': 1,
        'limit': 20,
      };
    case '/data-analysis/jobs':
      return {
        'items': [
          {
            'id': '6b1431ac061fa27ee6c128d8',
            'jobReference': 'QA-7001',
            'clientName': 'John Smith',
            'rawIssue': 'Oil Change',
            'canonicalIssue': 'Tire change',
            'rawVehicle': 'Kia Sportage',
            'canonicalVehicle': 'Kia Sportage',
            'price': 200,
          },
        ],
        'total': 27,
        'page': 1,
        'limit': 20,
      };
  }
  return <String, dynamic>{};
}

const _dashboard =
    r'''{"generatedAt": "2026-12-05T16:20:03.798Z", "sampled": false, "jobs": 27, "revenue": 4500, "avgTicket": 166.67, "uniqueCustomers": 5, "repeatCustomers": 5, "repeatRate": 100, "repeatRevenueShare": 100, "coverage": {"issueMatched": 96.3, "vehicleMatched": 11.1, "hasPlate": 11.1, "hasCoords": 100}, "previous": null, "changes": null, "trend": {"grain": "day", "items": [{"key": "2026-11-26", "label": "26 Nov", "jobs": 2, "revenue": 600, "avgTicket": 300}, {"key": "2026-11-27", "label": "27 Nov", "jobs": 2, "revenue": 500, "avgTicket": 250}, {"key": "2026-11-28", "label": "28 Nov", "jobs": 2, "revenue": 200, "avgTicket": 100}, {"key": "2026-11-29", "label": "29 Nov", "jobs": 2, "revenue": 300, "avgTicket": 150}, {"key": "2026-11-30", "label": "30 Nov", "jobs": 2, "revenue": 200, "avgTicket": 100}, {"key": "2026-12-01", "label": "1 Dec", "jobs": 2, "revenue": 600, "avgTicket": 300}, {"key": "2026-12-02", "label": "2 Dec", "jobs": 3, "revenue": 500, "avgTicket": 166.67}, {"key": "2026-12-03", "label": "3 Dec", "jobs": 3, "revenue": 600, "avgTicket": 200}, {"key": "2026-12-04", "label": "4 Dec", "jobs": 3, "revenue": 450, "avgTicket": 150}, {"key": "2026-12-05", "label": "5 Dec", "jobs": 5, "revenue": 350, "avgTicket": 70}, {"key": "2026-12-06", "label": "6 Dec", "jobs": 1, "revenue": 200, "avgTicket": 200}]}, "topIssues": [{"id": "battery_replacement", "label": "Battery replacement", "jobType": "Battery Replacement", "count": 4, "revenue": 900, "avgTicket": 225, "share": 14.8}, {"id": "jump_start", "label": "Jump start", "jobType": "Jump Start", "count": 4, "revenue": 850, "avgTicket": 212.5, "share": 14.8}, {"id": "puncture_repair", "label": "Puncture repair", "jobType": "Flat Tire", "count": 4, "revenue": 700, "avgTicket": 175, "share": 14.8}, {"id": "car_wash", "label": "Car wash", "jobType": "Car Wash", "count": 4, "revenue": 650, "avgTicket": 162.5, "share": 14.8}, {"id": "towing", "label": "Towing", "jobType": "Towing", "count": 4, "revenue": 550, "avgTicket": 137.5, "share": 14.8}, {"id": "lock_out", "label": "Lock out", "jobType": "Lock Out", "count": 4, "revenue": 500, "avgTicket": 125, "share": 14.8}, {"id": "tire_change", "label": "Tire change", "jobType": "Tire Change", "count": 1, "revenue": 200, "avgTicket": 200, "share": 3.7}, {"id": "no_start", "label": "No start", "jobType": "No Start", "count": 1, "revenue": 150, "avgTicket": 150, "share": 3.7}], "services": [{"jobType": "Jump Start", "count": 5, "revenue": 850, "avgTicket": 170, "share": 18.5}, {"jobType": "Battery Replacement", "count": 4, "revenue": 900, "avgTicket": 225, "share": 14.8}, {"jobType": "Flat Tire", "count": 4, "revenue": 700, "avgTicket": 175, "share": 14.8}, {"jobType": "Car Wash", "count": 4, "revenue": 650, "avgTicket": 162.5, "share": 14.8}, {"jobType": "Towing", "count": 4, "revenue": 550, "avgTicket": 137.5, "share": 14.8}, {"jobType": "Lock Out", "count": 4, "revenue": 500, "avgTicket": 125, "share": 14.8}, {"jobType": "Oil Change", "count": 1, "revenue": 200, "avgTicket": 200, "share": 3.7}, {"jobType": "No Start", "count": 1, "revenue": 150, "avgTicket": 150, "share": 3.7}], "sources": [{"sourceId": "6b142f98061fa27ee6c122ac", "name": "Customer App", "count": 15, "revenue": 2550, "avgTicket": 170, "share": 55.6}, {"sourceId": "6b142f98061fa27ee6c122af", "name": "Phone Call", "count": 12, "revenue": 1950, "avgTicket": 162.5, "share": 44.4}], "topAreas": [{"areaId": "al_rayyan", "areaLabel": "Al Rayyan", "count": 6, "revenue": 1000, "avgTicket": 166.67, "share": 22.2}, {"areaId": "doha", "areaLabel": "Doha", "count": 5, "revenue": 650, "avgTicket": 130, "share": 18.5}, {"areaId": "the_pearl", "areaLabel": "The Pearl", "count": 4, "revenue": 650, "avgTicket": 162.5, "share": 14.8}, {"areaId": "hamad_airport", "areaLabel": "Hamad Airport", "count": 3, "revenue": 650, "avgTicket": 216.67, "share": 11.1}, {"areaId": "lusail", "areaLabel": "Lusail", "count": 3, "revenue": 600, "avgTicket": 200, "share": 11.1}, {"areaId": "al_wakrah", "areaLabel": "Al Wakrah", "count": 3, "revenue": 500, "avgTicket": 166.67, "share": 11.1}, {"areaId": "west_bay", "areaLabel": "West Bay", "count": 3, "revenue": 450, "avgTicket": 150, "share": 11.1}], "topMakes": [{"make": "Unmapped", "count": 24, "revenue": 4150, "avgTicket": 172.92, "share": 88.9}, {"make": "Kia", "count": 2, "revenue": 200, "avgTicket": 100, "share": 7.4}, {"make": "Toyota", "count": 1, "revenue": 150, "avgTicket": 150, "share": 3.7}], "payments": [{"method": "cash", "count": 21, "revenue": 4150, "avgTicket": 197.62, "share": 77.8}, {"method": "unknown", "count": 5, "revenue": 200, "avgTicket": 40, "share": 18.5}, {"method": "pay_later", "count": 1, "revenue": 150, "avgTicket": 150, "share": 3.7}], "time": {"hours": [{"hour": 0, "count": 0, "revenue": 0}, {"hour": 1, "count": 0, "revenue": 0}, {"hour": 2, "count": 0, "revenue": 0}, {"hour": 3, "count": 0, "revenue": 0}, {"hour": 4, "count": 0, "revenue": 0}, {"hour": 5, "count": 0, "revenue": 0}, {"hour": 6, "count": 0, "revenue": 0}, {"hour": 7, "count": 0, "revenue": 0}, {"hour": 8, "count": 1, "revenue": 150}, {"hour": 9, "count": 2, "revenue": 400}, {"hour": 10, "count": 1, "revenue": 250}, {"hour": 11, "count": 2, "revenue": 350}, {"hour": 12, "count": 1, "revenue": 0}, {"hour": 13, "count": 2, "revenue": 550}, {"hour": 14, "count": 3, "revenue": 600}, {"hour": 15, "count": 3, "revenue": 450}, {"hour": 16, "count": 4, "revenue": 700}, {"hour": 17, "count": 3, "revenue": 600}, {"hour": 18, "count": 4, "revenue": 250}, {"hour": 19, "count": 0, "revenue": 0}, {"hour": 20, "count": 1, "revenue": 200}, {"hour": 21, "count": 0, "revenue": 0}, {"hour": 22, "count": 0, "revenue": 0}, {"hour": 23, "count": 0, "revenue": 0}], "weekdays": [{"weekday": 1, "label": "Sun", "count": 3, "revenue": 500}, {"weekday": 2, "label": "Mon", "count": 2, "revenue": 200}, {"weekday": 3, "label": "Tue", "count": 2, "revenue": 600}, {"weekday": 4, "label": "Wed", "count": 3, "revenue": 500}, {"weekday": 5, "label": "Thu", "count": 5, "revenue": 1200}, {"weekday": 6, "label": "Fri", "count": 5, "revenue": 950}, {"weekday": 7, "label": "Sat", "count": 7, "revenue": 550}], "matrix": [[0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 4, 0, 0, 0, 0, 0]], "busiest": {"weekday": 7, "label": "Sat", "hour": 18, "count": 4}}, "ratings": {"rated": 0, "average": null, "ratedShare": 0, "distribution": [{"stars": 1, "count": 0, "share": 0}, {"stars": 2, "count": 0, "share": 0}, {"stars": 3, "count": 0, "share": 0}, {"stars": 4, "count": 0, "share": 0}, {"stars": 5, "count": 0, "share": 0}]}, "durations": {"arrival": {"jobs": 0, "median": null, "average": null}, "onSite": {"jobs": 0, "median": null, "average": null}}, "technicians": [{"technicianId": "6b142f98061fa27ee6c122e3", "name": "Faisal Ali", "count": 8, "revenue": 1200, "rating": null, "rated": 0, "arrivalMinutes": null}, {"technicianId": "6b142f98061fa27ee6c122dd", "name": "Khalid Hassan", "count": 7, "revenue": 1250, "rating": null, "rated": 0, "arrivalMinutes": null}, {"technicianId": "6b142f98061fa27ee6c122df", "name": "Omar Saeed", "count": 6, "revenue": 950, "rating": null, "rated": 0, "arrivalMinutes": null}, {"technicianId": "6b142f98061fa27ee6c122e1", "name": "Rami Nasser", "count": 6, "revenue": 1100, "rating": null, "rated": 0, "arrivalMinutes": null}], "customerSplit": null, "statuses": {"total": 27, "cancelled": 4, "cancelRate": 14.8, "items": [{"status": "completed", "count": 22, "share": 81.5}, {"status": "cancelled", "count": 4, "share": 14.8}, {"status": "assigned", "count": 1, "share": 3.7}]}}''';

const _crosstabs =
    r'''{"rowsAxis": "issue", "colsAxis": "make", "rows": [{"key": "puncture_repair", "label": "Puncture repair"}, {"key": "battery_replacement", "label": "Battery replacement"}, {"key": "jump_start", "label": "Jump start"}, {"key": "towing", "label": "Towing"}, {"key": "car_wash", "label": "Car wash"}, {"key": "lock_out", "label": "Lock out"}, {"key": "no_start", "label": "No start"}, {"key": "tire_change", "label": "Tire change"}], "cols": [{"key": "unmapped", "label": "Unmapped"}, {"key": "Toyota", "label": "Toyota"}, {"key": "Kia", "label": "Kia"}], "cells": [{"rowKey": "puncture_repair", "colKey": "unmapped", "count": 4, "revenue": 700}, {"rowKey": "battery_replacement", "colKey": "unmapped", "count": 4, "revenue": 900}, {"rowKey": "jump_start", "colKey": "unmapped", "count": 4, "revenue": 850}, {"rowKey": "towing", "colKey": "unmapped", "count": 4, "revenue": 550}, {"rowKey": "car_wash", "colKey": "unmapped", "count": 4, "revenue": 650}, {"rowKey": "lock_out", "colKey": "unmapped", "count": 4, "revenue": 500}, {"rowKey": "no_start", "colKey": "Toyota", "count": 1, "revenue": 150}, {"rowKey": "tire_change", "colKey": "Kia", "count": 1, "revenue": 200}, {"rowKey": "jump_start", "colKey": "Kia", "count": 1, "revenue": 0}], "sampled": 27}''';

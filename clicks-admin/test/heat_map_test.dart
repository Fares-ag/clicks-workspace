import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_admin/core/api/dio_helper.dart';
import 'package:clicks_admin/features/heat_map/heat_map_canvas.dart';
import 'package:clicks_admin/features/heat_map/heat_map_logic.dart';
import 'package:clicks_admin/features/heat_map/heat_map_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('date and time filters (as the website)', () {
    test('all time sends nothing', () {
      expect(resolveHeatDateRange('all', null, null), isEmpty);
    });

    test('last 7 days starts at midnight 7 days back and ends now', () {
      final now = DateTime(2026, 12, 5, 14, 30);
      final r = resolveHeatDateRange('7d', null, null, now: now);
      expect(DateTime.parse(r['from']!).toLocal(), DateTime(2026, 11, 28));
      expect(DateTime.parse(r['to']!).toLocal(), now);
      expect(r['from']!.endsWith('Z'), isTrue);
    });

    test('custom covers the whole last day', () {
      final r = resolveHeatDateRange(
        'custom',
        DateTime(2026, 12, 1),
        DateTime(2026, 12, 3),
      );
      expect(DateTime.parse(r['from']!).toLocal(), DateTime(2026, 12, 1));
      expect(
        DateTime.parse(r['to']!).toLocal(),
        DateTime(2026, 12, 3, 23, 59, 59, 999),
      );
    });

    test('time presets and labels', () {
      expect(resolveHeatTimeRange('business', null, null), {
        'hourFrom': 8,
        'hourTo': 18,
      });
      expect(resolveHeatTimeRange('night', null, null), {
        'hourFrom': 0,
        'hourTo': 5,
      });
      expect(resolveHeatTimeRange('custom', 9, 17), {
        'hourFrom': 9,
        'hourTo': 17,
      });
      expect(resolveHeatTimeRange('all', null, null), isEmpty);
      expect(
        formatTimeRangeLabel({'hourFrom': 0, 'hourTo': 12}),
        '12am – 12pm (Qatar)',
      );
      expect(formatHourLabel(18), '6pm');
    });

    test('filter lists carry the website labels', () {
      expect(heatStatusOptions().first.label, 'All statuses');
      expect(heatStatusOptions().map((o) => o.label), contains('En route'));
      final types = heatJobTypeOptions();
      expect(types.first.label, 'All types');
      expect(
        types.firstWhere((o) => o.id == 'Gearbox').label,
        'Gear Box (legacy)',
      );
    });
  });

  group('heat', () {
    test('points are packed and counted', () {
      final p = packHeatPoints([
        {'lat': 25.28, 'lng': 51.5, 'weight': 5},
        {'lat': 25.37, 'lng': 51.55, 'weight': 4},
        {'lat': 'x', 'lng': 51.55},
      ]);
      expect(p.length, 6);
      expect(jobsInView(p), 9);
      final box = heatExtent(p)!;
      expect(box.north, 25.37);
      expect(box.west, 51.5);
    });

    test('the busiest cell is red and empty cells are see-through', () {
      final points = Float64List.fromList([25.3, 51.5, 10, 25.2, 51.6, 1]);
      const box = GeoBox(north: 25.4, south: 25.1, east: 51.7, west: 51.4);
      final px = buildHeatPixels(
        HeatGridRequest(
          points: Float64List(0),
          box: box,
          cols: 2,
          rows: 2,
          radiusCells: 4,
        ),
      );
      expect(px.every((b) => b == 0), isTrue);
      final hot = buildHeatPixels(
        HeatGridRequest(
          points: points,
          box: box,
          cols: 30,
          rows: 30,
          radiusCells: 4,
        ),
      );
      var maxAlpha = 0;
      for (var i = 3; i < hot.length; i += 4) {
        if (hot[i] > maxAlpha) maxAlpha = hot[i];
      }
      expect(maxAlpha, (0.93 * 255).round());
      expect(hot[3], 0); // far corner
    });

    test('the drawn box fills the screen without distortion', () {
      final box = fitHeatBox(
        const GeoBox(north: 25.4, south: 25.2, east: 51.6, west: 51.4),
        400,
        600,
      );
      expect(box.north > 25.4 && box.south < 25.2, isTrue);
      const k = 0.9056; // cos(25.3°)
      expect(box.latSpan / (box.lngSpan * k), closeTo(1.5, 0.01));
    });

    test('nearest dot and nearest place', () {
      final dots = <Map>[
        {'_id': 'a', 'lat': 25.2858, 'lng': 51.5007},
        {'_id': 'b', 'lat': 25.3, 'lng': 51.6},
      ];
      expect(findNearestDot(dots, 25.2859, 51.5008, 50)?['_id'], 'a');
      expect(findNearestDot(dots, 25.0, 51.0, 50), isNull);
      expect(nearestPlace(25.1659, 51.6038)?.name, 'Al Wakrah');
      expect(hotspotLabel({'name': null}, 2), 'Area 3');
      expect(hotspotLabel({'name': 'Al Sadd'}, 0), 'Al Sadd');
    });
  });

  testWidgets('the drawn map shows the heat and lists nearby on tap', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final data = jsonDecode(_heat) as Map;
    final points = packHeatPoints(data['points']);
    final hotspots = (data['hotspots'] as List).cast<Map>();
    (double, double)? tapped;
    int? spot;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: DrawnHeatMap(
            points: points,
            extent: heatExtent(points),
            gridSize: 0.004,
            dots: (data['dots'] as List).cast<Map>(),
            hotspots: hotspots,
            onTapPlace: (lat, lng) => tapped = (lat, lng),
            onHotspot: (i) => spot = i,
            onDot: (_) {},
          ),
        ),
      ),
    );
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 500)),
    );
    await tester.pump();
    expect(tester.takeException(), isNull);
    await tester.tapAt(const Offset(10, 600));
    await tester.pump(const Duration(milliseconds: 400));
    expect(tapped, isNotNull);
    expect(tapped!.$1 < 25.6 && tapped!.$1 > 24.8, isTrue);
    expect(spot, isNull);
    await tester.tap(find.byTooltip('Zoom in'));
    await tester.pump();
    expect(tester.takeException(), isNull);
  });

  testWidgets('the page loads, filters and opens the jobs nearby', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final asked = <RequestOptions>[];
    // Every request is answered here: nothing leaves the test.
    DioHelper.dio =
        Dio()
          ..interceptors.add(
            InterceptorsWrapper(
              onRequest: (o, h) {
                asked.add(o);
                final data =
                    o.path == jobsNearbyEndpoint
                        ? {
                          'jobs': [
                            {
                              '_id': 'j1',
                              'clientName': 'John Smith',
                              'issue': 'Battery dead',
                              'dateTime': '2026-12-05T15:56:27.966Z',
                              'jobType': 'Jump Start',
                              'job_status': 'assigned',
                            },
                          ],
                          'total': 1,
                        }
                        : jsonDecode(_heat);
                h.resolve(
                  Response(requestOptions: o, statusCode: 200, data: data),
                );
              },
            ),
          );
    await tester.pumpWidget(
      const MaterialApp(home: Scaffold(body: HeatMapScreen())),
    );
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 500)),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(asked.first.path, heatMapEndpoint);
    expect(asked.first.queryParameters['zoom'], 11);
    expect(find.textContaining('jobs on the map'), findsOneWidget);
    expect(find.text('Busiest areas'), findsNothing); // inside a Text.rich
    expect(find.text('Area 1'), findsOneWidget);

    // A busy area opens the jobs nearby.
    await tester.tap(find.text('Area 1'));
    await tester.pumpAndSettle();
    expect(find.text('Jobs nearby'), findsOneWidget);
    expect(find.text('John Smith'), findsOneWidget);
    expect(asked.last.path, jobsNearbyEndpoint);
    expect(asked.last.queryParameters['radiusKm'], 1.0);
    expect(tester.takeException(), isNull);
    await tester.tap(find.byTooltip('Close panel'));
    await tester.pumpAndSettle();

    // A filter reloads with its value.
    await tester.ensureVisible(find.text('All statuses'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('All statuses'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Completed'));
    await tester.pumpAndSettle();
    expect(asked.last.path, heatMapEndpoint);
    expect(asked.last.queryParameters['status'], 'completed');
    expect(tester.takeException(), isNull);
  });
}

const _heat =
    r'''{"points": [{"lat": 25.2858, "lng": 51.50070000000001, "weight": 5}, {"lat": 25.3702, "lng": 51.551, "weight": 4}, {"lat": 25.3223, "lng": 51.5311, "weight": 3}, {"lat": 25.3426, "lng": 51.4672, "weight": 3}, {"lat": 25.165900000000004, "lng": 51.6038, "weight": 3}, {"lat": 25.42, "lng": 51.49, "weight": 3}, {"lat": 25.2611, "lng": 51.6138, "weight": 3}, {"lat": 25.2614, "lng": 51.463, "weight": 3}], "dots": [{"_id": "6b142f98061fa27ee6c122ea", "lat": 25.2858, "lng": 51.5007, "clientName": "Ahmed Mohamed", "issue": "Flat Tire", "dateTime": "2026-12-05T15:36:56.704Z", "job_status": "completed", "jobType": "Flat Tire"}, {"_id": "6b142f98061fa27ee6c122ec", "lat": 25.3223, "lng": 51.5311, "clientName": "Fatima Al-Kuwari", "issue": "Battery Replacement", "dateTime": "2026-12-04T14:59:56.710Z", "job_status": "completed", "jobType": "Battery Replacement"}, {"_id": "6b142f98061fa27ee6c122ee", "lat": 25.2614, "lng": 51.463, "clientName": "John Smith", "issue": "Jump Start", "dateTime": "2026-12-03T14:22:56.712Z", "job_status": "completed", "jobType": "Jump Start"}, {"_id": "6b142f98061fa27ee6c122f0", "lat": 25.3702, "lng": 51.551, "clientName": "Noor Haddad", "issue": "Towing", "dateTime": "2026-12-02T13:45:56.715Z", "job_status": "cancelled", "jobType": "Towing"}, {"_id": "6b142f98061fa27ee6c122f2", "lat": 25.42, "lng": 51.49, "clientName": "Hamad Al-Marri", "issue": "Car Wash", "dateTime": "2026-12-01T13:08:56.718Z", "job_status": "completed", "jobType": "Car Wash"}, {"_id": "6b142f98061fa27ee6c122f4", "lat": 25.1659, "lng": 51.6038, "clientName": "Ahmed Mohamed", "issue": "Lock Out", "dateTime": "2026-11-30T12:31:56.720Z", "job_status": "completed", "jobType": "Lock Out"}, {"_id": "6b142f98061fa27ee6c122f6", "lat": 25.2611, "lng": 51.6138, "clientName": "Fatima Al-Kuwari", "issue": "Flat Tire", "dateTime": "2026-11-29T11:54:56.724Z", "job_status": "completed", "jobType": "Flat Tire"}, {"_id": "6b142f98061fa27ee6c122f8", "lat": 25.3426, "lng": 51.4672, "clientName": "John Smith", "issue": "Battery Replacement", "dateTime": "2026-11-28T11:17:56.728Z", "job_status": "completed", "jobType": "Battery Replacement"}, {"_id": "6b142f98061fa27ee6c122fa", "lat": 25.2858, "lng": 51.5007, "clientName": "Noor Haddad", "issue": "Jump Start", "dateTime": "2026-11-27T10:40:56.731Z", "job_status": "completed", "jobType": "Jump Start"}, {"_id": "6b142f98061fa27ee6c122fc", "lat": 25.3223, "lng": 51.5311, "clientName": "Hamad Al-Marri", "issue": "Towing", "dateTime": "2026-11-26T10:03:56.736Z", "job_status": "completed", "jobType": "Towing"}], "hotspots": [{"lat": 25.2858, "lng": 51.50070000000001, "count": 5, "name": null, "bounds": {"south": 25.28, "west": 51.5, "north": 25.3, "east": 51.52}}, {"lat": 25.3702, "lng": 51.551, "count": 4, "name": null, "bounds": {"south": 25.36, "west": 51.54, "north": 25.38, "east": 51.56}}, {"lat": 25.2614, "lng": 51.463, "count": 3, "name": null, "bounds": {"south": 25.26, "west": 51.46, "north": 25.28, "east": 51.480000000000004}}, {"lat": 25.42, "lng": 51.49, "count": 3, "name": null, "bounds": {"south": 25.42, "west": 51.480000000000004, "north": 25.44, "east": 51.50000000000001}}, {"lat": 25.165900000000004, "lng": 51.6038, "count": 3, "name": null, "bounds": {"south": 25.16, "west": 51.6, "north": 25.18, "east": 51.620000000000005}}], "stats": {"totalMatched": 27, "plotted": 27, "missingCoordinates": 0, "visibleCells": 8, "inView": 27, "visibleDots": 27, "gridSize": 0.004, "dateMin": "2026-11-26T10:03:56.736Z", "dateMax": "2026-12-06T17:00:00.000Z", "hourFrom": null, "hourTo": null, "timezone": "Asia/Qatar"}}''';

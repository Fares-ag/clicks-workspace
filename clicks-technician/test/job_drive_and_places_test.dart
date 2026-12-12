// Owner's requests of 27 November 2026:
//
//  - Start En Route stays in the app: its own map comes up, and no other
//    app opens by itself (the owner's correction the same evening);
//  - arrival is marked by GPS when the phone reaches the customer's place;
//  - the place a job is completed at is recorded, as well as where it began.
import 'dart:convert';

import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/job_eta.dart';
import 'package:clicks_technician/core/helper/maps_launcher.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

const _pin = (lat: 25.2632, lng: 51.4419);

Map<String, dynamic> _job(String status, {Map<String, dynamic> extra = const {}}) => {
      '_id': 'job-1',
      'job_reference': 'JOB-1001',
      'clientName': 'Khalid Hassan',
      'issue': 'Flat tyre',
      'location': 'Villa 12, Street 840, Al Waab',
      'locationCoordinates': {
        'type': 'Point',
        'coordinates': [_pin.lng, _pin.lat],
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

/// A GPS reading. [north] metres north of the customer's pin. A satellite
/// fix says how sure it is of its speed; [speedAccuracy] 0 is a fix with no
/// speed reading at all (its speed then reads 0 whatever the phone is doing).
Position _fix({
  required double north,
  double speed = 0,
  double accuracy = 10,
  double speedAccuracy = 0.5,
}) =>
    Position(
      latitude: _pin.lat + north / 111320,
      longitude: _pin.lng,
      timestamp: DateTime(2026, 11, 27, 10),
      accuracy: accuracy,
      altitude: 0,
      altitudeAccuracy: 0,
      heading: 0,
      headingAccuracy: 0,
      speed: speed,
      speedAccuracy: speedAccuracy,
    );

Object? _body(RequestOptions request) {
  final data = request.data;
  if (data is String && data.isNotEmpty) return jsonDecode(data);
  return data;
}

/// Lets a request reach the scripted server and its answer come back.
Future<void> _settle() async {
  for (var i = 0; i < 30; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

void main() {
  setUpAll(loadAppFont);

  late FakeApi api;

  setUp(() async {
    api = FakeApi((request) {
      if (request.path.endsWith('/arrive')) {
        return json(200, {'message': 'Technician arrived', 'job_status': 'arrived'});
      }
      if (request.path.endsWith('/complete')) {
        return json(200, {'job_status': 'completed', 'payment_status': 'paid'});
      }
      return json(200, {'job_status': 'en_route'});
    });
    await startFakeApi(api, token: 't');
    mockPhonePlugins();
    JobEta.resetForTests();
    JobEta.debugSeconds = (_, __) async => 700;
    LiveJobMap.debugPlaceholder = (_) => const ColoredBox(color: Colors.grey);
    debugMapsOpened.clear();
    debugMapsLauncher = (_) async => true;
  });

  tearDown(() {
    AppSnackBars.clear();
    JobEta.resetForTests();
    LiveJobMap.debugPlaceholder = null;
    debugMapsLauncher = null;
    debugMapsOpened.clear();
  });

  group('Start En Route stays in the app', () {
    Future<void> tapStart(WidgetTester tester, HomeCubit cubit) async {
      usePhoneScreen(tester);
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
      await tester.pump();
      await tester.tap(find.text('Start En Route'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));
    }

    Future<void> leave(WidgetTester tester, HomeCubit cubit) async {
      // While the screen is still up: a message left "showing" would hold
      // back the next test's message.
      AppSnackBars.clear();
      await tester.pumpWidget(const SizedBox());
      await cubit.close();
      await tester.pump(const Duration(seconds: 30));
    }

    // Owner, 12 Dec 2026: the map shows once the job is accepted (from
    // 27 Nov until then, only from Start En Route).
    testWidgets('before Accept there is no map; once accepted it is there',
        (tester) async {
      final waiting = _cubit(_job('assigned'));
      usePhoneScreen(tester);
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: waiting)));
      await tester.pump();
      expect(find.byType(LiveJobMap), findsNothing);
      expect(find.byKey(const ValueKey('map-hidden')), findsOneWidget);
      await leave(tester, waiting);

      final accepted = _cubit(_job('accepted'));
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: accepted)));
      await tester.pump();
      expect(find.byType(LiveJobMap), findsOneWidget);
      expect(find.byKey(const ValueKey('map-hidden')), findsNothing);
      expect(debugMapsOpened, isEmpty);
      await leave(tester, accepted);
    });

    testWidgets('one tap: the job is en route, the map comes up, no other app opens',
        (tester) async {
      final cubit = _cubit(_job('accepted'));
      await tapStart(tester, cubit);

      expect(cubit.jobStatus, 'en_route');
      expect(find.byType(LiveJobMap), findsOneWidget);
      expect(find.byKey(const ValueKey('map-hidden')), findsNothing);
      expect(debugMapsOpened, isEmpty);
      await leave(tester, cubit);
    });

    testWidgets('if the server refuses, the job stays accepted and no other '
        'app opens', (tester) async {
      api.answer = (_) => json(400, {'error': 'Cannot start en route'});
      final cubit = _cubit(_job('accepted'));
      await tapStart(tester, cubit);

      expect(cubit.jobStatus, 'accepted');
      // The map was already there from Accept.
      expect(find.byType(LiveJobMap), findsOneWidget);
      expect(debugMapsOpened, isEmpty);
      await leave(tester, cubit);
    });

    testWidgets('Navigate, the technician\'s own tap, is what opens a maps app',
        (tester) async {
      final cubit = _cubit(_job('en_route'));
      usePhoneScreen(tester);
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
      await tester.pump();
      expect(debugMapsOpened, isEmpty);

      await tester.dragUntilVisible(
        find.text('Navigate'),
        find.byType(ListView),
        const Offset(0, -150),
      );
      await tester.pump(const Duration(milliseconds: 400));
      // Pressed directly: a tap while the sheet is still settling from the
      // drag trips an assertion inside the test framework's scrolling.
      final navigate = tester.widget<TextButton>(find.ancestor(
        of: find.text('Navigate'),
        matching: find.byWidgetPredicate((w) => w is TextButton),
      ));
      navigate.onPressed!();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(debugMapsOpened, hasLength(1));
      final opened = debugMapsOpened.single;
      expect(opened.scheme, 'geo');
      expect(opened.toString(), contains('25.2632,51.4419'));
      await leave(tester, cubit);
    });

    testWidgets('a job the office held before anyone accepted it has no map',
        (tester) async {
      final cubit =
          _cubit(_job('on_hold', extra: {'status_before_hold': 'assigned'}));
      usePhoneScreen(tester);
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
      await tester.pump();

      expect(find.byType(LiveJobMap), findsNothing);
      expect(find.byKey(const ValueKey('map-hidden')), findsOneWidget);
      await leave(tester, cubit);
    });
  });

  group('arrival is marked by GPS', () {
    final t0 = DateTime(2026, 11, 27, 10);

    test('within 500 m of the customer: marked, with where the phone is',
        () async {
      final cubit = _cubit(_job('en_route'));
      // Driving in: 800 m away, then 520 m.
      cubit.debugPosition(_fix(north: 800, speed: 14), now: t0);
      cubit.debugPosition(_fix(north: 520, speed: 14),
          now: t0.add(const Duration(seconds: 4)));
      await _settle();
      expect(api.to('/arrive'), isEmpty);

      // Inside the circle: the first reading is noted, the next settles it.
      // Still driving; nobody has to stop.
      cubit.debugPosition(_fix(north: 460, speed: 14),
          now: t0.add(const Duration(seconds: 8)));
      await _settle();
      expect(api.to('/arrive'), isEmpty);
      cubit.debugPosition(_fix(north: 400, speed: 14),
          now: t0.add(const Duration(seconds: 12)));
      await _settle();

      final sent = api.to('/api/jobs/job-1/arrive');
      expect(sent, hasLength(1));
      final body = _body(sent.single) as Map;
      expect(body['automatic'], true);
      expect((body['latitude'] as num).toDouble(), closeTo(_pin.lat, 0.005));
      expect((body['longitude'] as num).toDouble(), closeTo(_pin.lng, 0.001));
      expect(cubit.jobStatus, 'arrived');
      expect(cubit.autoArrivedJobId, 'job-1');
      await cubit.close();
    });

    test('more than 500 m away is not there, however long they stay',
        () async {
      final cubit = _cubit(_job('en_route'));
      for (var i = 0; i < 6; i++) {
        cubit.debugPosition(_fix(north: 560, speed: 0),
            now: t0.add(Duration(seconds: i * 10)));
      }
      await _settle();

      expect(api.to('/arrive'), isEmpty);
      expect(cubit.jobStatus, 'en_route');
      await cubit.close();
    });

    test('one reading that jumps inside and out again does not mark it',
        () async {
      final cubit = _cubit(_job('en_route'));
      cubit.debugPosition(_fix(north: 900, speed: 14), now: t0);
      cubit.debugPosition(_fix(north: 300, speed: 14),
          now: t0.add(const Duration(seconds: 3)));
      cubit.debugPosition(_fix(north: 880, speed: 14),
          now: t0.add(const Duration(seconds: 6)));
      await _settle();

      expect(api.to('/arrive'), isEmpty);
      expect(cubit.jobStatus, 'en_route');
      await cubit.close();
    });

    test('a rough reading counts only when its worst case is inside 500 m',
        () async {
      // 450 m away, give or take 150 m: could be 600 m. Not trusted.
      final unsure = _cubit(_job('en_route'));
      unsure.debugPosition(_fix(north: 450, accuracy: 150), now: t0);
      unsure.debugPosition(_fix(north: 450, accuracy: 150),
          now: t0.add(const Duration(seconds: 30)));
      await _settle();
      expect(api.to('/arrive'), isEmpty);
      await unsure.close();

      // 100 m away, give or take 150 m: inside either way.
      final sure = _cubit(_job('en_route'));
      sure.debugPosition(_fix(north: 100, accuracy: 150), now: t0);
      sure.debugPosition(_fix(north: 100, accuracy: 150),
          now: t0.add(const Duration(seconds: 5)));
      await _settle();
      expect(api.to('/arrive'), hasLength(1));
      await sure.close();
    });

    test('only while en route', () async {
      for (final status in ['accepted', 'arrived', 'in_progress', 'on_hold']) {
        api.requests.clear();
        final cubit = _cubit(_job(status));
        cubit.debugPosition(_fix(north: 10), now: t0);
        cubit.debugPosition(_fix(north: 10),
            now: t0.add(const Duration(seconds: 30)));
        await _settle();
        expect(api.to('/arrive'), isEmpty, reason: status);
        await cubit.close();
      }
    });

    test('is asked once, not on every reading', () async {
      final cubit = _cubit(_job('en_route'));
      for (var i = 0; i < 5; i++) {
        cubit.debugPosition(_fix(north: 10),
            now: t0.add(Duration(seconds: i * 2)));
      }
      await _settle();

      expect(api.to('/arrive'), hasLength(1));
      await cubit.close();
    });

    testWidgets('the job screen says the arrival was marked by GPS',
        (tester) async {
      usePhoneScreen(tester);
      final cubit = _cubit(_job('en_route'));
      await tester.pumpWidget(testApp(home: ActiveJobScreen(cubit: cubit)));
      await tester.pump();
      // No button for it: the screen says the phone will do it, and how far.
      expect(find.text("I've Arrived"), findsNothing);
      expect(find.text('You will be marked as arrived automatically'),
          findsOneWidget);
      expect(find.text('Check my location'), findsOneWidget);

      cubit.debugPosition(_fix(north: 30, speed: 6), now: t0);
      cubit.debugPosition(_fix(north: 15),
          now: t0.add(const Duration(seconds: 5)));
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }

      expect(cubit.jobStatus, 'arrived');
      expect(find.text("You've arrived. Marked by GPS."), findsOneWidget);
      expect(cubit.autoArrivedJobId, isNull);
      expect(find.text('Start Job'), findsOneWidget);

      AppSnackBars.clear();
      await tester.pumpWidget(const SizedBox());
      await cubit.close();
      await tester.pump(const Duration(seconds: 30));
    });

    test('Check my location: arrives inside 500 m, says how far outside it',
        () async {
      final cubit = _cubit(_job('en_route'));
      final far = await cubit.checkArrivalNow(reading: _fix(north: 1240));
      expect(far, contains('1.2 km'));
      expect(far, contains('500 m'));
      expect(api.to('/arrive'), isEmpty);
      expect(cubit.jobStatus, 'en_route');

      expect(await cubit.checkArrivalNow(reading: _fix(north: 350)), isNull);
      final body = _body(api.to('/arrive').single) as Map;
      expect(body['automatic'], true);
      expect(cubit.jobStatus, 'arrived');
      await cubit.close();
    });

    test('a job with no pin, or one the technician added, keeps the button',
        () async {
      final noPin = _cubit(_job('en_route')
        ..remove('locationCoordinates')
        ..['location'] = 'Villa 25, 51 Street, Al Waab');
      expect(noPin.arrivalIsAutomatic, isFalse);
      await noPin.close();

      final own = _cubit(_job('en_route'))..debugRememberOwnJob('job-1');
      expect(own.arrivalIsAutomatic, isFalse);
      await own.close();

      final office = _cubit(_job('en_route'));
      expect(office.arrivalIsAutomatic, isTrue);
      await office.close();
    });

    test('the same reading handed in again is still one reading', () async {
      final cubit = _cubit(_job('en_route'));
      // The heartbeat replays the phone's remembered fix every few seconds.
      for (var i = 0; i < 6; i++) {
        cubit.debugPosition(_fix(north: 20), now: t0);
      }
      await _settle();

      expect(api.to('/arrive'), isEmpty);
      expect(cubit.jobStatus, 'en_route');
      await cubit.close();
    });

    test('an address that only contains numbers is not taken for a pin',
        () async {
      final job = _job('en_route')
        ..remove('locationCoordinates')
        ..['location'] = 'Villa 25, 51 Street, Al Waab';
      final cubit = _cubit(job);
      expect(cubit.jobLatLng(), isNull);

      cubit.debugPosition(_fix(north: 10), now: t0);
      cubit.debugPosition(_fix(north: 10),
          now: t0.add(const Duration(seconds: 20)));
      await _settle();
      expect(api.to('/arrive'), isEmpty);
      await cubit.close();
    });

    test('a failed attempt waits before the next, keeps trying, and shows '
        'no error', () async {
      api.answer = (request) {
        if (request.path.endsWith('/arrive')) {
          return json(503, {'error': 'Service unavailable'});
        }
        if (request.path.endsWith('/session')) {
          return json(200, {
            'technician': {'status': 'On Job'},
            'active_jobs': [_job('en_route')],
            'active_job': _job('en_route'),
          });
        }
        return json(200, {});
      };
      final cubit = _cubit(_job('en_route'));
      final errors = <HomeState>[];
      final sub = cubit.stream.listen((s) {
        if (s is HomeActionError) errors.add(s);
      });

      // Parked at the customer's place with no signal: a reading every four
      // seconds for ten minutes.
      for (var s = 0; s <= 600; s += 4) {
        cubit.debugPosition(_fix(north: 10), now: t0.add(Duration(seconds: s)));
        await _settle();
        // Never shown as arrived while the server has not agreed.
        expect(cubit.jobStatus, 'en_route');
      }

      // 30 s, 60 s, 90 s, then every two minutes: not on every reading,
      // and it never gives up (there is no button to fall back on).
      expect(api.to('/arrive').length, inInclusiveRange(5, 8));
      expect(errors, isEmpty);
      expect(cubit.autoArrivedJobId, isNull);

      // The signal is back: the next readings mark it.
      api.answer = (_) => json(200, {'job_status': 'arrived'});
      for (var s = 604; s <= 900 && cubit.jobStatus != 'arrived'; s += 4) {
        cubit.debugPosition(_fix(north: 10), now: t0.add(Duration(seconds: s)));
        await _settle();
      }
      expect(cubit.jobStatus, 'arrived');
      expect(cubit.autoArrivedJobId, 'job-1');
      await sub.cancel();
      await cubit.close();
    });

    test('an answer for one job is not written onto another', () async {
      final a = _job('en_route');
      final b = _job('accepted')..['_id'] = 'job-2';
      final cubit = _cubit(a);
      cubit.activeJobs = [cubit.activeJob!, Map<String, dynamic>.from(b)];

      // Arrival for job-1 is on its way; the technician opens job-2.
      final pending = cubit.markArrived();
      await cubit.focusJob('job-2');
      expect(await pending, isTrue);

      expect(cubit.jobId, 'job-2');
      expect(cubit.jobStatus, 'accepted');
      final first = cubit.activeJobs.firstWhere((j) => j['_id'] == 'job-1');
      expect(first['job_status'], 'arrived');
      await cubit.close();
    });

    test('by hand (own job or no pin) it says it was by hand', () async {
      final cubit = _cubit(_job('en_route'));
      expect(await cubit.markArrived(), isTrue);

      final body = _body(api.to('/arrive').single) as Map;
      expect(body.containsKey('automatic'), isFalse);
      expect(body['latitude'], 25.2854);
      expect(cubit.autoArrivedJobId, isNull);
      await cubit.close();
    });
  });

  group('where the job was completed', () {
    test('Complete sends where the phone is', () async {
      final cubit = _cubit(_job('in_progress', extra: {
        'payment_status': 'paid',
        'customerSignatureUrl': 'https://example.invalid/sig.png',
        'customerSignedAt': '2026-11-27T11:00:00.000Z',
      }));
      // Delivered in Al Khor, far from where the job began.
      cubit.lastLatitude = 25.6839;
      cubit.lastLongitude = 51.5058;

      final ok = await cubit.completeJob(jobReference: 'JOB-1001');
      expect(ok, isTrue);

      final body = _body(api.to('/api/jobs/job-1/complete').single) as Map;
      expect(body['job_reference'], 'JOB-1001');
      expect(body['latitude'], 25.6839);
      expect(body['longitude'], 51.5058);
      await cubit.close();
    });

    test('with no position known the job still completes', () async {
      final cubit = _cubit(_job('in_progress', extra: {
        'payment_status': 'paid',
        'customerSignatureUrl': 'https://example.invalid/sig.png',
        'customerSignedAt': '2026-11-27T11:00:00.000Z',
      }));
      cubit.lastLatitude = null;
      cubit.lastLongitude = null;

      expect(await cubit.completeJob(jobReference: 'JOB-1001'), isTrue);
      final body = _body(api.to('/complete').single) as Map;
      expect(body.containsKey('latitude'), isFalse);
      expect(body.containsKey('longitude'), isFalse);
      await cubit.close();
    });
  });
}

// Owner's rules of 27 November 2026 for a job a technician is given:
//
//  - the price is not shown until they arrive;
//  - the place is not shown until they tap Start En Route. Before that the
//    app shows only how long the drive is (the ETA);
//  - a job on hold is taken off hold by the technician, and is in progress
//    again.
import 'dart:async';
import 'dart:typed_data';

import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/job_eta.dart';
import 'package:clicks_technician/core/helper/maps_launcher.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/incoming_job_modal.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/incoming_job_top_banner.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/pending_assignments_banner.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_price_field.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

const _address = 'Villa 12, Street 840, Al Waab';
const _pin = (lat: 25.2632, lng: 51.4419);

/// A job as dispatch assigns it: a place, a pin and a price.
Map<String, dynamic> _job(String status, {Map<String, dynamic> extra = const {}}) => {
      '_id': 'job-1',
      'job_reference': 'JOB-1001',
      'clientName': 'Khalid Hassan',
      'clientMobileNumber': '+97455512345',
      'issue': 'Flat tyre',
      'jobType': 'Flat Tire',
      'location': _address,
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

/// A server that does not answer until [gate] is completed: a slow line.
class _HeldApi extends FakeApi {
  _HeldApi(super.answer);

  final Completer<void> gate = Completer<void>();

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    await gate.future;
    return answer(options);
  }
}

HomeCubit _cubit(Map<String, dynamic> job) {
  final c = HomeCubit.detached();
  c.isOnline = true;
  c.activeJob = Map<String, dynamic>.from(job);
  c.activeJobs = [c.activeJob!];
  // Doha, a few kilometres from the job.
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

/// Pulls the job sheet up until its last card, Location, is on screen. The
/// sheet builds only the rows in view.
Future<void> _toLocationCard(WidgetTester tester) async {
  await tester.dragUntilVisible(
    find.text('Location'),
    find.byType(ListView),
    const Offset(0, -150),
  );
  await tester.pump(const Duration(milliseconds: 400));
}

/// Text anywhere on screen that gives the place away.
Finder get _anyPlace => find.byWidgetPredicate((w) {
      if (w is! Text) return false;
      final t = w.data ?? '';
      return t.contains('Al Waab') ||
          t.contains('Street 840') ||
          t.contains('25.2632') ||
          t.contains('51.4419');
    });

/// Text anywhere on screen that says what the job is.
Finder get _anyType => find.byWidgetPredicate((w) {
      if (w is! Text) return false;
      final t = w.data ?? '';
      return t.contains('Flat tyre') || t.contains('Flat Tire');
    });

Finder get _anyPrice => find.byWidgetPredicate((w) {
      if (w is Text) return (w.data ?? '').contains('150');
      if (w is EditableText) return w.controller.text.contains('150');
      return false;
    });

void main() {
  setUpAll(loadAppFont);

  setUp(() async {
    await startFakeApi(FakeApi((_) => json(200, {})), token: 't');
    mockPhonePlugins();
    JobEta.resetForTests();
    // Twelve minutes of driving, as the directions service would say.
    JobEta.debugSeconds = (_, __) async => 700;
    LiveJobMap.debugPlaceholder = (_) => const ColoredBox(color: Colors.grey);
    // No other app is opened in a test.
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

  group('the rule', () {
    // Owner, 12 Dec 2026: "once the techncian accepts a job then the map can
    // show to them also" (from 27 Nov until then: from Start En Route).
    test('the place shows once the job is accepted', () {
      for (final status in ['', 'pending', 'assigned']) {
        expect(JobReveal.locationVisible(_job(status)), isFalse, reason: status);
      }
      for (final status in [
        'accepted',
        'en_route',
        'arrived',
        'in_progress',
        'completed',
      ]) {
        expect(JobReveal.locationVisible(_job(status)), isTrue, reason: status);
      }
    });

    test('a job given on after another technician set off waits for Accept',
        () {
      final job = _job('assigned', extra: {
        'accepted_at': '2026-12-12T08:00:00Z',
        'en_route_at': '2026-12-12T08:05:00Z',
      });
      expect(JobReveal.locationVisible(job), isFalse);
    });

    test('the price shows once the job is accepted', () {
      for (final status in ['pending', 'assigned']) {
        expect(JobReveal.priceVisible(_job(status)), isFalse, reason: status);
      }
      for (final status in [
        'accepted',
        'en_route',
        'arrived',
        'in_progress',
        'completed',
      ]) {
        expect(JobReveal.priceVisible(_job(status)), isTrue, reason: status);
      }
    });

    test('a job on hold keeps showing what had already been shown', () {
      // Held by the office before anyone accepted it: still unseen.
      final heldUnaccepted =
          _job('on_hold', extra: {'status_before_hold': 'assigned'});
      expect(JobReveal.locationVisible(heldUnaccepted), isFalse);
      expect(JobReveal.priceVisible(heldUnaccepted), isFalse);

      final heldEarly =
          _job('on_hold', extra: {'status_before_hold': 'accepted'});
      expect(JobReveal.locationVisible(heldEarly), isTrue);
      expect(JobReveal.priceVisible(heldEarly), isTrue);

      final heldOnTheWay = _job('on_hold', extra: {
        'en_route_at': '2026-11-27T10:00:00.000Z',
      });
      expect(JobReveal.locationVisible(heldOnTheWay), isTrue);
      expect(JobReveal.priceVisible(heldOnTheWay), isTrue);

      final heldAtWork = _job('on_hold', extra: {
        'en_route_at': '2026-11-27T10:00:00.000Z',
        'arrived_at': '2026-11-27T10:20:00.000Z',
      });
      expect(JobReveal.locationVisible(heldAtWork), isTrue);
      expect(JobReveal.priceVisible(heldAtWork), isTrue);
    });

    test('a job the technician added themselves hides nothing', () {
      expect(JobReveal.locationVisible(_job('accepted'), ownJob: true), isTrue);
      expect(JobReveal.priceVisible(_job('accepted'), ownJob: true), isTrue);
    });

    test('no job, nothing to show', () {
      expect(JobReveal.locationVisible(null), isFalse);
      expect(JobReveal.priceVisible(null), isFalse);
    });
  });

  group('the drive time', () {
    test('is whole minutes, rounded up', () {
      expect(JobEta.roundUp(700), 12);
      expect(JobEta.roundUp(60), 1);
      expect(JobEta.roundUp(61), 2);
      expect(JobEta.label(12), '12 min');
      expect(JobEta.label(60), '1 hr');
      expect(JobEta.label(65), '1 hr 5 min');
    });

    test('comes from the directions service, asked with the pin', () async {
      String? askedFrom, askedTo;
      JobEta.debugSeconds = (origin, destination) async {
        askedFrom = origin;
        askedTo = destination;
        return 700;
      };
      final minutes = await JobEta.minutes(
        jobId: 'job-1',
        techLat: 25.2854,
        techLng: 51.531,
        pin: _pin,
        address: _address,
      );
      expect(minutes, 12);
      expect(askedFrom, '25.2854,51.531');
      expect(askedTo, '25.2632,51.4419');
    });

    test('a job with an address and no pin is asked by its address', () async {
      String? askedTo;
      JobEta.debugSeconds = (_, destination) async {
        askedTo = destination;
        return 300;
      };
      final minutes = await JobEta.minutes(
        jobId: 'job-2',
        techLat: 25.2854,
        techLng: 51.531,
        address: _address,
      );
      expect(minutes, 5);
      expect(askedTo, _address);
    });

    test('is worked out from the distance when the service cannot be reached',
        () async {
      JobEta.debugSeconds = (_, __) async => throw Exception('offline');
      final minutes = await JobEta.minutes(
        jobId: 'job-3',
        techLat: 25.2854,
        techLng: 51.531,
        pin: _pin,
      );
      // About 9.3 km in a straight line: a quarter of an hour or so by road.
      expect(minutes, inInclusiveRange(15, 30));
    });

    test('is not asked again while the technician has not moved', () async {
      var asked = 0;
      JobEta.debugSeconds = (_, __) async {
        asked++;
        return 700;
      };
      Future<int?> ask(double lat) => JobEta.minutes(
            jobId: 'job-4',
            techLat: lat,
            techLng: 51.531,
            pin: _pin,
          );
      await ask(25.2854);
      await ask(25.2855);
      expect(asked, 1);
      // Two kilometres on: ask again.
      await ask(25.3054);
      expect(asked, 2);
    });

    test('cannot be told without the phone knowing where it is', () async {
      final minutes = await JobEta.minutes(
        jobId: 'job-5',
        techLat: null,
        techLng: null,
        pin: _pin,
      );
      expect(minutes, isNull);
    });
  });

  group('a new job on the phone', () {
    testWidgets('the popup shows the drive time: no place and no price',
        (tester) async {
      usePhoneScreen(tester);
      final cubit = _cubit(_job('assigned'));
      await tester.pumpWidget(
        testApp(home: Scaffold(body: IncomingJobModal(cubit: cubit))),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.text('ETA'), findsOneWidget);
      expect(find.text('12 min'), findsOneWidget);
      // What the job is waits for Accept too (owner, 2 Dec 2026).
      expect(find.text(JobReveal.typeHiddenText), findsOneWidget);
      expect(_anyType, findsNothing);
      expect(find.text('Khalid Hassan'), findsOneWidget);
      expect(find.text('Location'), findsNothing);
      expect(find.text('Price'), findsNothing);
      expect(_anyPlace, findsNothing);
      expect(_anyPrice, findsNothing);
    });
  });

  // Owner, 2 Dec 2026: "techncians shouldnt be able to see the job type
  // until they accept the job".
  group('the job type', () {
    test('hidden until the technician accepts', () {
      for (final status in ['pending', 'assigned', '']) {
        expect(JobReveal.typeVisible(_job(status)), isFalse, reason: status);
      }
      for (final status in [
        'accepted', 'en_route', 'arrived', 'in_progress', 'completed',
      ]) {
        expect(JobReveal.typeVisible(_job(status)), isTrue, reason: status);
      }
      expect(JobReveal.typeVisible(null), isFalse);
    });

    test('a job given on after someone else accepted it waits for this one',
        () {
      final job = _job('assigned', extra: {'accepted_at': '2026-12-02T08:00:00Z'});
      expect(JobReveal.typeVisible(job), isFalse);
    });

    test('a hold keeps what was shown; a cancelled job never accepted hides it',
        () {
      expect(
          JobReveal.typeVisible(
              _job('on_hold', extra: {'status_before_hold': 'en_route'})),
          isTrue);
      expect(JobReveal.typeVisible(_job('on_hold')), isTrue);
      expect(
          JobReveal.typeVisible(
              _job('on_hold', extra: {'status_before_hold': 'assigned'})),
          isFalse);
      expect(JobReveal.typeVisible(_job('cancelled')), isFalse);
      expect(
          JobReveal.typeVisible(
              _job('cancelled', extra: {'accepted_at': '2026-12-02T08:00:00Z'})),
          isTrue);
    });

    test("the technician's own job shows it from the start", () {
      expect(JobReveal.typeVisible(_job('assigned'), ownJob: true), isTrue);
    });

    test('with no car known, the vehicle line does not fall back to the work',
        () {
      expect(JobDisplay.vehicleLine(_job('assigned')),
          'Vehicle details unavailable');
      expect(JobDisplay.vehicleLine(_job('accepted')), contains('Flat tyre'));
    });

    testWidgets('the top banner does not say what the job is', (tester) async {
      usePhoneScreen(tester);
      final cubit = _cubit(_job('assigned'));
      await tester.pumpWidget(testApp(
        home: Scaffold(
          body: IncomingJobTopBanner(cubit: cubit, onExpand: () {}),
        ),
      ));
      await tester.pump();
      expect(find.text(JobReveal.typeHiddenText), findsOneWidget);
      expect(_anyType, findsNothing);
    });

    testWidgets('the list of jobs waiting does not say what they are',
        (tester) async {
      usePhoneScreen(tester);
      final cubit = _cubit(_job('assigned'));
      cubit.activeJobs = [
        cubit.activeJob!,
        _job('assigned', extra: {'_id': 'job-2', 'clientName': 'Sara Ali'}),
      ];
      await tester.pumpWidget(testApp(
        home: Scaffold(body: PendingAssignmentsBanner(cubit: cubit)),
      ));
      await tester.pump();
      await tester.tap(find.byType(PendingAssignmentsBanner));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.text('Sara Ali'), findsOneWidget);
      expect(find.text(JobReveal.typeHiddenText), findsWidgets);
      expect(_anyType, findsNothing);
    });

    testWidgets('once accepted, the job screen says what the job is',
        (tester) async {
      final cubit = _cubit(_job('accepted'));
      await _openJob(tester, cubit);
      // First card under Job details.
      await tester.dragUntilVisible(
        find.byKey(const ValueKey('job-issue')),
        find.byType(ListView),
        const Offset(0, -150),
      );
      await tester.pump(const Duration(milliseconds: 400));
      final issue = tester.widget<Text>(find.byKey(const ValueKey('job-issue')));
      expect(issue.data, 'Flat Tire · Flat tyre');
    });

    testWidgets('before Accept, the job screen card keeps it hidden',
        (tester) async {
      final cubit = _cubit(_job('assigned'));
      await _openJob(tester, cubit);
      await tester.dragUntilVisible(
        find.byKey(const ValueKey('job-issue')),
        find.byType(ListView),
        const Offset(0, -150),
      );
      await tester.pump(const Duration(milliseconds: 400));
      final issue = tester.widget<Text>(find.byKey(const ValueKey('job-issue')));
      expect(issue.data, JobReveal.typeHiddenText);
      expect(_anyType, findsNothing);
    });

    test('the work line does not repeat the type the issue already names', () {
      expect(
          JobDisplay.workLine({'issue': 'Jump Start needed', 'jobType': 'Jump Start'}),
          'Jump Start needed');
      expect(JobDisplay.workLine({'jobType': 'Jump Start'}), 'Jump Start');
      expect(JobDisplay.workLine(const {}), '');
    });
  });

  // Dispatcher QA, 28 Nov 2026: the server keeps the pin as coordinates, so
  // the words dispatch typed (villa, building) and the customer's note (gate
  // code) now come as location_label / customer_note. They are part of the
  // place: hidden until Start En Route, never in the new-job popup.
  group("the dispatcher's words and the customer's note", () {
    const words = 'Tower 12, The Pearl';
    const note = 'Basement B2 slot 45, gate code 1234';
    Map<String, dynamic> withWords(String status) => _job(status, extra: {
          'location': '${_pin.lat}, ${_pin.lng}',
          'location_label': words,
          'customer_note': note,
        });
    Finder anyWords() => find.byWidgetPredicate((w) {
          if (w is! Text) return false;
          final t = w.data ?? '';
          return t.contains('Tower 12') || t.contains('gate code');
        });

    testWidgets('the new-job popup shows neither', (tester) async {
      usePhoneScreen(tester);
      final cubit = _cubit(withWords('assigned'));
      await tester.pumpWidget(
        testApp(home: Scaffold(body: IncomingJobModal(cubit: cubit))),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(anyWords(), findsNothing);
    });

    testWidgets('before Accept: the job screen shows neither', (tester) async {
      final cubit = _cubit(withWords('assigned'));
      await _openJob(tester, cubit);
      await _toLocationCard(tester);
      expect(find.byKey(const ValueKey('location-hidden')), findsOneWidget);
      expect(anyWords(), findsNothing);
      expect(find.byKey(const ValueKey('location-note')), findsNothing);
    });

    testWidgets('accepted: the words and the note show', (tester) async {
      final cubit = _cubit(withWords('accepted'));
      await _openJob(tester, cubit);
      await _toLocationCard(tester);
      expect(find.byKey(const ValueKey('location-hidden')), findsNothing);
      expect(find.text(words), findsOneWidget);
      expect(find.text('Note: $note'), findsOneWidget);
    });

    testWidgets('en route: the words, the pin under them and the note show',
        (tester) async {
      final cubit = _cubit(withWords('en_route'));
      await _openJob(tester, cubit);
      await _toLocationCard(tester);
      expect(find.text(words), findsOneWidget);
      expect(find.byKey(const ValueKey('location-pin')), findsOneWidget);
      expect(find.text('Note: $note'), findsOneWidget);
      expect(find.text('Navigate'), findsOneWidget);
    });

    testWidgets('a job with no words still shows its place as before',
        (tester) async {
      final cubit = _cubit(_job('en_route'));
      await _openJob(tester, cubit);
      await _toLocationCard(tester);
      expect(find.text(_address), findsOneWidget);
      expect(find.byKey(const ValueKey('location-pin')), findsNothing);
      expect(find.byKey(const ValueKey('location-note')), findsNothing);
    });

    test('the cubit reads both fields, trimmed', () {
      final cubit = _cubit(withWords('en_route'));
      expect(cubit.jobPlaceWords, words);
      expect(cubit.jobCustomerNote, note);
      expect(cubit.jobAddress, words);
    });
  });

  group('the job screen', () {
    testWidgets('before Accept: drive time only, no place, no map',
        (tester) async {
      final cubit = _cubit(_job('assigned'));
      await _openJob(tester, cubit);

      expect(find.text('ETA 12 min'), findsOneWidget);
      expect(find.byKey(const ValueKey('price-hidden')), findsOneWidget);
      expect(find.text('Accept Job'), findsOneWidget);
      expect(_anyPlace, findsNothing);
      expect(_anyPrice, findsNothing);

      await _toLocationCard(tester);
      expect(find.byKey(const ValueKey('location-hidden')), findsOneWidget);
      expect(find.text('Navigate'), findsNothing);
      expect(_anyPlace, findsNothing);

      // There is no map at all yet.
      expect(find.byType(LiveJobMap), findsNothing);
      expect(find.byKey(const ValueKey('map-hidden')), findsOneWidget);
      expect(find.text('The map shows when you accept the job.'),
          findsOneWidget);
    });

    testWidgets('accepted: the map, the place, Navigate and the price show',
        (tester) async {
      final cubit = _cubit(_job('accepted'));
      await _openJob(tester, cubit);

      final map = tester.widget<LiveJobMap>(find.byType(LiveJobMap));
      expect(map.locationLabel, isNotEmpty);
      expect(find.byKey(const ValueKey('map-hidden')), findsNothing);
      // The price is there to read, not yet to change.
      expect(find.byKey(const ValueKey('price-hidden')), findsNothing);
      expect(find.byKey(const ValueKey('price-line')), findsOneWidget);
      expect(find.byType(JobPriceField), findsNothing);
      expect(find.text('Start En Route'), findsOneWidget);
      expect(_anyPrice, findsWidgets);

      await _toLocationCard(tester);
      expect(find.byKey(const ValueKey('location-hidden')), findsNothing);
      expect(find.text('Navigate'), findsOneWidget);
      expect(_anyPlace, findsWidgets);
    });

    testWidgets('en route: the place, Navigate and the price show',
        (tester) async {
      final cubit = _cubit(_job('en_route'));
      await _openJob(tester, cubit);

      final map = tester.widget<LiveJobMap>(find.byType(LiveJobMap));
      expect(map.locationLabel, isNotEmpty);
      expect(find.byKey(const ValueKey('map-hidden')), findsNothing);
      expect(find.text('ETA 12 min'), findsNothing);
      expect(find.byKey(const ValueKey('price-hidden')), findsNothing);
      expect(find.byKey(const ValueKey('price-line')), findsOneWidget);
      expect(find.byType(JobPriceField), findsNothing);
      expect(_anyPrice, findsWidgets);
      // No button to say "I've arrived": the phone's position does it.
      expect(find.text("I've Arrived"), findsNothing);
      expect(find.byKey(const ValueKey('arrival-by-gps')), findsOneWidget);

      await _toLocationCard(tester);
      expect(find.byKey(const ValueKey('location-hidden')), findsNothing);
      expect(find.text('Navigate'), findsOneWidget);
      expect(_anyPlace, findsWidgets);
    });

    testWidgets('arrived: the price shows', (tester) async {
      final cubit = _cubit(_job('arrived'));
      await _openJob(tester, cubit);

      expect(find.byKey(const ValueKey('price-hidden')), findsNothing);
      expect(find.byType(JobPriceField), findsOneWidget);
      expect(_anyPrice, findsWidgets);

      await _toLocationCard(tester);
      expect(find.text('Navigate'), findsOneWidget);
    });

    testWidgets('tapping Accept is what brings the place up', (tester) async {
      final api = FakeApi((_) => json(200, {'job_status': 'accepted'}));
      await startFakeApi(api, token: 't');
      final cubit = _cubit(_job('assigned'));
      await _openJob(tester, cubit);
      expect(_anyPlace, findsNothing);

      await tester.tap(find.text('Accept Job'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));

      expect(api.to('/api/technicians/jobs/job-1/accept'), hasLength(1));
      expect(cubit.jobStatus, 'accepted');
      expect(find.byType(LiveJobMap), findsOneWidget);
      expect(find.byKey(const ValueKey('map-hidden')), findsNothing);

      await _toLocationCard(tester);
      expect(find.text('Navigate'), findsOneWidget);
      expect(_anyPlace, findsWidgets);

      // The action leaves short follow-up work behind; let it finish.
      await tester.pumpWidget(const SizedBox());
      await cubit.close();
      await tester.pump(const Duration(seconds: 30));
    });
  });

  group('nothing shows before the server has agreed', () {
    testWidgets('Accept on a slow line: no map, no place and no Reveal while '
        'the request is out', (tester) async {
      final api = _HeldApi((_) => json(200, {'job_status': 'accepted'}));
      await startFakeApi(api, token: 't');
      final cubit = _cubit(_job('assigned'));
      await _openJob(tester, cubit);

      await tester.tap(find.text('Accept Job'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 5));

      expect(api.to('/api/technicians/jobs/job-1/accept'), hasLength(1));
      // The step shows at once; the place waits for the server.
      expect(cubit.jobStatus, 'accepted');
      expect(find.byType(LiveJobMap), findsNothing);
      expect(find.byKey(const ValueKey('map-hidden')), findsOneWidget);
      expect(_anyPlace, findsNothing);
      expect(find.text('Reveal'), findsNothing);

      api.gate.complete();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));
      expect(cubit.jobStatus, 'accepted');
      expect(find.byType(LiveJobMap), findsOneWidget);
      expect(find.text('Reveal'), findsWidgets);

      await tester.pumpWidget(const SizedBox());
      await cubit.close();
      await tester.pump(const Duration(seconds: 30));
    });

    testWidgets('arriving on a slow line: the price box waits for the '
        'server to agree', (tester) async {
      final api = _HeldApi((_) => json(200, {'job_status': 'arrived'}));
      await startFakeApi(api, token: 't');
      final cubit = _cubit(_job('en_route'));
      await _openJob(tester, cubit);

      // ignore: unawaited_futures
      cubit.markArrived(automatic: true);
      await tester.pump();
      await tester.pump(const Duration(seconds: 5));

      expect(cubit.jobStatus, 'en_route');
      expect(find.byType(JobPriceField), findsNothing);
      expect(find.byKey(const ValueKey('price-line')), findsOneWidget);

      api.gate.complete();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));
      expect(cubit.jobStatus, 'arrived');
      expect(find.byType(JobPriceField), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      await cubit.close();
      await tester.pump(const Duration(seconds: 30));
    });
  });

  group('a job the technician added themselves', () {
    test('stays their own after a refresh that does not say who made it',
        () async {
      // What the server's list of active jobs carries: no creator.
      final listed = _job('accepted')..['_id'] = 'job-9';
      final api = FakeApi((request) {
        if (request.path.endsWith('/session')) {
          return json(200, {
            'technician': {'status': 'On Job'},
            'active_jobs': [listed],
            'active_job': listed,
          });
        }
        if (request.method == 'POST') {
          return json(201, {
            'job': {...listed, 'created_by_technician': 'tech-1'},
          });
        }
        return json(200, {});
      });
      await startFakeApi(api, token: 't');
      final cubit = HomeCubit.detached()..isOnline = true;

      expect(await cubit.createJobCard({'clientName': 'Khalid Hassan'}), isTrue);

      expect(cubit.jobId, 'job-9');
      expect(cubit.activeJob!.containsKey('created_by_technician'), isFalse);
      expect(cubit.isOwnCreatedJob, isTrue);
      expect(cubit.locationVisibleFor(), isTrue);
      expect(cubit.priceVisibleFor(), isTrue);

      // And after the app is closed and opened again.
      final later = HomeCubit.detached()
        ..activeJob = Map<String, dynamic>.from(listed);
      expect(later.isOwnCreatedJob, isTrue);
      // An office job on the same phone is still an office job.
      expect(later.isOwnCreated(_job('accepted')), isFalse);
      await cubit.close();
      await later.close();
    });
  });

  group('a job on hold', () {
    Map<String, dynamic> held() => _job('on_hold', extra: {
          'hold_reason': 'Waiting for a part',
          'status_before_hold': 'in_progress',
          'en_route_at': '2026-11-27T10:00:00.000Z',
          'arrived_at': '2026-11-27T10:20:00.000Z',
        });

    testWidgets('offers Resume Job, and says why it is held', (tester) async {
      final cubit = _cubit(held());
      await _openJob(tester, cubit);

      expect(find.byKey(const ValueKey('resume-job')), findsOneWidget);
      expect(find.text('Resume Job'), findsOneWidget);
      expect(find.text('On hold: Waiting for a part'), findsOneWidget);
      expect(find.textContaining('contact dispatch to resume'), findsNothing);
      expect(find.textContaining('Contact dispatch to resume'), findsNothing);
    });

    testWidgets('Resume Job puts it in progress again', (tester) async {
      final api = FakeApi((request) {
        if (request.path.endsWith('/api/jobs/job-1/resume')) {
          return json(200, {
            'message': 'Job resumed',
            'job_status': 'in_progress',
            'job': {...held(), 'job_status': 'in_progress', 'status': 'in_progress'},
          });
        }
        return json(200, {});
      });
      await startFakeApi(api, token: 't');
      final cubit = _cubit(held());
      await _openJob(tester, cubit);

      await tester.tap(find.byKey(const ValueKey('resume-job')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));

      final sent = api.to('/api/jobs/job-1/resume');
      expect(sent, hasLength(1));
      expect(sent.single.method, 'POST');
      expect(cubit.jobStatus, 'in_progress');
      expect(find.byKey(const ValueKey('resume-job')), findsNothing);
      expect(find.text('Collect Payment'), findsWidgets);
    });

    testWidgets('a refusal is shown and the job stays on hold', (tester) async {
      final api = FakeApi((request) {
        if (request.path.endsWith('/resume')) {
          return json(409, {
            'error': 'Finish job JOB-1002 first, then resume this one',
            'code': 'TECHNICIAN_BUSY',
          });
        }
        // After a refusal the app reads the job again; the server still
        // has it on hold.
        if (request.path.endsWith('/technician/session')) {
          return json(200, {'active_job': held(), 'active_jobs': [held()]});
        }
        return json(200, {});
      });
      await startFakeApi(api, token: 't');
      final cubit = _cubit(held());
      await _openJob(tester, cubit);

      await tester.tap(find.byKey(const ValueKey('resume-job')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));

      expect(cubit.jobStatus, 'on_hold');
      expect(cubit.lastActionError, 'Finish job JOB-1002 first, then resume this one');
      expect(find.byKey(const ValueKey('resume-job')), findsOneWidget);
      // The refusal made the app read the job again, which starts the
      // 45-second refresh; stop it before the test ends.
      await tester.pumpWidget(const SizedBox());
      await cubit.close();
    });
  });
}

// What the phone test of 22 November 2026 found in the free inspection:
// a free job that read "Price not set yet", a location lookup that gave up
// while the phone was still asking "Allow location?", a "Change time" button
// that only sends a request, and refusals shown away from the sheet.
import 'dart:async';

import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/job_in_progress_screen.dart';
import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/features/inspection/free_inspection_api.dart';
import 'package:clicks_user/features/inspection/free_inspection_card.dart';
import 'package:clicks_user/features/inspection/free_inspection_sheet.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/services/booking_locator.dart';
import 'package:clicks_user/features/services/booking_refusal_note.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';

Future<void> _phone(WidgetTester tester) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
}

Widget _app(Widget home) => ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MultiBlocProvider(
        providers: [
          BlocProvider(create: (_) => MembershipCubit()),
          BlocProvider(create: (_) => MyCarsCubit()),
          BlocProvider(create: (_) => SosCubit(CustomerSocketService())),
        ],
        child: MaterialApp(home: home),
      ),
    );

const _jobId = '6af6fea823056263b0d66d9d';

/// The job as the session sends it once a technician is working on it.
Map<String, dynamic> _job({
  String jobType = 'Inspection',
  num? price = 0,
  num total = 0,
}) =>
    {
      '_id': _jobId,
      'jobType': jobType,
      'job_status': 'in_progress',
      if (price != null) 'price': price,
      'pricing': {'total': total, 'currency': 'QAR'},
    };

Widget _inProgress({bool? freeOfCharge, num? price}) => _app(
      JobInProgressScreen(
        args: JobProgressArgs(
          userName: 'Ahmed',
          bannerTitle: 'Job is in progress',
          bannerBody: '',
          jobId: _jobId,
          statusPillText: 'In progress',
          technicianName: 'Khalid Hassan',
          technicianPhone: '',
          technicianAvatarUrl: '',
          vehicleName: 'Toyota Camry',
          vehicleCode: '',
          price: price,
          freeOfCharge: freeOfCharge,
          onCallDispatch: () {},
          onCallTechnician: () {},
        ),
      ),
    );

Position _at(double lat, double lng) => Position(
      latitude: lat,
      longitude: lng,
      timestamp: DateTime.utc(2030),
      accuracy: 5,
      altitude: 0,
      altitudeAccuracy: 0,
      heading: 0,
      headingAccuracy: 0,
      speed: 0,
      speedAccuracy: 0,
    );

Map<String, dynamic> _offer({String status = 'proposed'}) => {
      'id': 'insp1',
      'status': status,
      'proposed_for': '2030-01-10T07:00:00.000Z',
      'time_passed': false,
      'note': '',
      'vehicle': null,
      'requested_for': null,
    };

/// Opens the job screen and lets its technician photo fail to load: tests
/// have no network, and that failure is not what is being checked.
Future<void> _open(WidgetTester tester, Widget screen) async {
  await tester.pumpWidget(screen);
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 100));
  tester.takeException();
}

void main() {
  group('a free inspection is free, not "price not set yet"', () {
    test('an Inspection our team priced at zero is free', () {
      expect(jobIsFreeInspection(_job()), isTrue);
      expect(jobIsFreeInspection(_job(price: 0.0)), isTrue);
    });

    test('a job whose price is not set yet is not called free', () {
      expect(jobIsFreeInspection(_job(price: null)), isFalse);
      expect(jobIsFreeInspection({'jobType': 'Inspection', 'price': null}), isFalse);
      expect(jobIsFreeInspection({'jobType': 'Inspection'}), isFalse);
    });

    test('a zero on another kind of job is not called free', () {
      expect(jobIsFreeInspection(_job(jobType: 'Battery Change')), isFalse);
      expect(jobIsFreeInspection(_job(jobType: 'SOS')), isFalse);
    });

    test('an inspection with something to pay is not free', () {
      expect(jobIsFreeInspection(_job(price: 100, total: 100)), isFalse);
      // Parts added during a free inspection are still to be paid.
      expect(jobIsFreeInspection(_job(price: 0, total: 45)), isFalse);
    });

    testWidgets('the job screen says the inspection is free', (tester) async {
      await _phone(tester);
      await _open(tester, _inProgress(freeOfCharge: true, price: 0));
      expect(find.text('home.free_inspection_title'), findsOneWidget);
      expect(find.text('home.free_inspection_body'), findsOneWidget);
      expect(find.text('home.price_pending_title'), findsNothing);
      expect(find.text('home.price_pending_body'), findsNothing);
      expect(find.text('home.pay_job_title'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('a job with no price yet still says so', (tester) async {
      await _phone(tester);
      await _open(tester, _inProgress(freeOfCharge: false));
      expect(find.text('home.price_pending_title'), findsOneWidget);
      expect(find.text('home.free_inspection_title'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('opened from a live event, it learns from the session',
        (tester) async {
      await _phone(tester);
      // The technician's "job started" event carries no price or type.
      await _open(tester, _inProgress());
      expect(find.text('home.price_pending_title'), findsOneWidget);

      SessionSync.instance.pushForTest({'live_job': _job()});
      await tester.pump();
      await tester.pump();
      expect(find.text('home.free_inspection_title'), findsOneWidget);
      expect(find.text('home.price_pending_title'), findsNothing);

      // Parts added: now there is something to pay, and it is shown.
      SessionSync.instance.pushForTest({'live_job': _job(total: 45)});
      await tester.pump();
      await tester.pump();
      expect(find.text('home.free_inspection_title'), findsNothing);
      expect(find.text('home.pay_job_title'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('finding the phone for "Where should we come?"', () {
    test('the wait starts after the customer answers "Allow location?"',
        () async {
      // The customer reads the question for longer than the whole wait.
      final found = await findPhonePosition(
        ensureAllowed: () => Future<void>.delayed(const Duration(milliseconds: 120)),
        currentFix: () async => _at(25.28, 51.53),
        lastKnown: () async => null,
        wait: const Duration(milliseconds: 40),
      );
      expect(found?.latitude, 25.28);
    });

    test('a first fix that takes too long is tried again', () async {
      var tries = 0;
      final found = await findPhonePosition(
        ensureAllowed: () async {},
        currentFix: () {
          tries += 1;
          // The first try never answers; the second one does.
          return tries == 1
              ? Completer<Position>().future
              : Future.value(_at(25.3, 51.5));
        },
        lastKnown: () async => null,
        wait: const Duration(milliseconds: 30),
      );
      expect(tries, 2);
      expect(found?.longitude, 51.5);
    });

    test('with no fix in time, the place the phone last knew is used',
        () async {
      final found = await findPhonePosition(
        ensureAllowed: () async {},
        currentFix: () => Completer<Position>().future,
        lastKnown: () async => _at(25.26, 51.48),
        wait: const Duration(milliseconds: 30),
      );
      expect(found?.latitude, 25.26);
    });

    test('nothing found after every try: the customer places the pin',
        () async {
      var tries = 0;
      final found = await findPhonePosition(
        ensureAllowed: () async {},
        currentFix: () {
          tries += 1;
          return Completer<Position>().future;
        },
        lastKnown: () async => null,
        wait: const Duration(milliseconds: 20),
      );
      expect(found, isNull);
      expect(tries, 2);
    });

    test('location refused or off: no waiting at all', () async {
      var asked = false;
      final found = await findPhonePosition(
        ensureAllowed: () => Future<void>.error('Location permissions are denied'),
        currentFix: () async {
          asked = true;
          return _at(1, 1);
        },
        lastKnown: () async => _at(2, 2),
      );
      expect(found, isNull);
      expect(asked, isFalse);
    });
  });

  group('asking for another time is a request', () {
    testWidgets('the time sheet says "ask", not "change time"', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(
        _app(Scaffold(body: FreeInspectionCard(session: {'free_inspection': _offer()}))),
      );
      await tester.tap(find.text('inspection.ask_other_time'));
      await tester.pump(const Duration(milliseconds: 600));

      expect(find.text('inspection.ask_time_title'), findsOneWidget);
      expect(find.text('inspection.ask_time_send'), findsOneWidget);
      expect(find.text('services.change_time_title'), findsNothing);
      expect(find.text('services.change_time_confirm'), findsNothing);
    });
  });

  group('a refusal is shown in the sheet', () {
    tearDown(AppSnackBars.clear);

    testWidgets('free inspection: above the buttons, and it stays',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(
        _app(
          Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => openFreeInspectionSheet(
                  context,
                  FreeInspectionOffer.fromJson(_offer())!,
                ),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await tester.pump(const Duration(milliseconds: 600));
      // The phone's place cannot be found here: nothing is chosen yet.
      await tester.pump(const Duration(seconds: 30));
      expect(find.byType(BookingRefusalNote), findsNothing);

      await tester.tap(find.text('inspection.confirm_time'));
      await tester.pump();

      final note = find.byType(BookingRefusalNote);
      expect(note, findsOneWidget);
      expect(
        find.descendant(of: note, matching: find.text('services.location_required')),
        findsOneWidget,
      );
      // Inside the sheet, right above its buttons.
      final noteBox = tester.getRect(note);
      final button = tester.getRect(find.text('inspection.confirm_time'));
      expect(noteBox.bottom, lessThanOrEqualTo(button.top));
      expect(noteBox.top, greaterThan(844 / 2));
      // Not the banner at the top of the screen.
      expect(AppSnackBars.showing, isNull);

      // Still there long after a banner would have gone.
      await tester.pump(const Duration(seconds: 10));
      expect(find.byType(BookingRefusalNote), findsOneWidget);
    });

    testWidgets('a normal booking: the same place', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(
        _app(
          Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => openServiceRequestBottomSheet(
                  context,
                  serviceType: 'Battery Change',
                ),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(seconds: 30));

      await tester.tap(find.text('services.confirm_and_request'));
      await tester.pump();
      expect(find.byType(BookingRefusalNote), findsOneWidget);
      expect(AppSnackBars.showing, isNull);
    });
  });
}

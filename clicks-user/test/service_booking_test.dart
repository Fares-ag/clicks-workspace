// Booking a service: the times offered, what the server may switch off, and
// what the booking sheet asks for.
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/services/booking_time_picker.dart';
import 'package:clicks_user/features/services/service_location_sheet.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:clicks_user/features/services/services_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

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

/// A screen with one button that opens the booking sheet for [serviceType].
Widget _opener(String serviceType, {Set<DateTime>? fullSlots}) => _app(
      Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => openServiceRequestBottomSheet(
              context,
              serviceType: serviceType,
              initialPlace: const BookingPlace(
                latitude: 25.2769,
                longitude: 51.4840,
                address: 'Street 840, Al Waab',
              ),
              fullSlots: fullSlots,
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );

void main() {
  tearDown(PublicConfig.resetServiceBookingForTests);

  group('the times offered', () {
    test('every half hour from 07:00 to 21:00', () {
      final day = DateTime(2030, 1, 10);
      final slots =
          BookingSlots.forDay(day, now: DateTime(2030, 1, 9, 12));
      expect(slots.first, DateTime(2030, 1, 10, 7));
      expect(slots.last, DateTime(2030, 1, 10, 21));
      expect(slots, hasLength(29));
    });

    test('today starts an hour from now, on the next half hour', () {
      final now = DateTime(2030, 1, 10, 13, 10);
      final slots = BookingSlots.forDay(now, now: now);
      expect(slots.first, DateTime(2030, 1, 10, 14, 30));
    });

    test('nothing is left late in the evening', () {
      final now = DateTime(2030, 1, 10, 20, 31);
      expect(BookingSlots.forDay(now, now: now), isEmpty);
    });
  });

  group('what the server may change', () {
    test('until it says otherwise: everything on, two services by time only',
        () {
      expect(PublicConfig.serviceEnabled('Oil Change'), isTrue);
      expect(PublicConfig.serviceAllowsNow('Battery Change'), isTrue);
      expect(PublicConfig.serviceAllowsNow('Car Tinting'), isFalse);
      expect(PublicConfig.serviceAllowsNow('Full Service'), isFalse);
      expect(PublicConfig.slotCapacity, 0);
    });

    test('its answer wins', () {
      PublicConfig.applyServiceBooking({
        'services': [
          {'type': 'Oil Change', 'enabled': false, 'allow_now': true},
          {'type': 'Car Tinting', 'enabled': true, 'allow_now': true},
          {'type': 'Battery Change', 'enabled': true, 'allow_now': false},
        ],
        'slot_capacity': 3,
      });
      expect(PublicConfig.serviceEnabled('Oil Change'), isFalse);
      expect(PublicConfig.serviceAllowsNow('Car Tinting'), isTrue);
      expect(PublicConfig.serviceAllowsNow('Battery Change'), isFalse);
      expect(PublicConfig.slotCapacity, 3);
    });

    testWidgets('a service switched off is not on the Services tab',
        (tester) async {
      await _phone(tester);
      PublicConfig.applyServiceBooking({
        'services': [
          {'type': 'Car Tinting', 'enabled': false},
          {'type': 'Breakdown Vehicle', 'enabled': false},
          {'type': 'Battery Change', 'enabled': true},
        ],
      });
      await tester.pumpWidget(_app(const ServicesScreen()));
      await tester.pump();
      expect(
        find.byKey(const ValueKey<String>('service-Car Tinting')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey<String>('service-Battery Change')),
        findsOneWidget,
      );
      // Both "other" services are off, so that filter goes too.
      expect(find.text('services.filter_other'), findsNothing);
    });
  });

  group('the booking sheet', () {
    testWidgets('offers now or a time, the place and a note; no photos yet',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_opener('Battery Change'));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('services.timing_now'), findsOneWidget);
      expect(find.text('services.timing_schedule'), findsOneWidget);
      expect(find.text('services.location_current'), findsOneWidget);
      expect(find.text('Street 840, Al Waab'), findsOneWidget);
      expect(find.text('services.note_label'), findsOneWidget);
      expect(find.text('services.photo_add'), findsNothing);
      expect(find.text('services.confirm_and_request'), findsOneWidget);
    });

    testWidgets('offers photos once the server switches them on',
        (tester) async {
      await _phone(tester);
      PublicConfig.applyServiceBooking({'photos': true});
      await tester.pumpWidget(_opener('Battery Change'));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('services.photo_add'), findsOneWidget);
    });

    test('an older server, or one that says nothing, means no photos', () {
      PublicConfig.applyServiceBooking({'slot_capacity': 2});
      expect(PublicConfig.bookingPhotos, isFalse);
      PublicConfig.applyServiceBooking({'photos': 'true'});
      expect(PublicConfig.bookingPhotos, isFalse);
    });

    testWidgets('a service booked by time only has no "now"', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_opener('Car Tinting'));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('services.timing_now'), findsNothing);
      expect(find.text('services.schedule_only_hint'), findsOneWidget);
      expect(find.text('services.pick_time'), findsOneWidget);
    });
  });

  group('the time picker', () {
    testWidgets('a full time cannot be chosen, and is skipped as the default',
        (tester) async {
      await _phone(tester);
      final tomorrow = DateTime.now().add(const Duration(days: 1));
      DateTime at(int hour, [int minute = 0]) =>
          DateTime(tomorrow.year, tomorrow.month, tomorrow.day, hour, minute);
      DateTime? chosen = at(10);
      final picked = <DateTime>[];

      await tester.pumpWidget(
        _app(
          Scaffold(
            body: SingleChildScrollView(
              child: StatefulBuilder(
                builder: (context, setState) => BookingTimePicker(
                  value: chosen,
                  fullSlots: {at(7), at(10, 30)},
                  onChanged: (when) {
                    picked.add(when);
                    setState(() => chosen = when);
                  },
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('services.slot_full'), findsNWidgets(2));
      final full = tester
          .widgetList<BookingChip>(find.byType(BookingChip))
          .where((chip) => chip.caption != null);
      expect(full.every((chip) => chip.onTap == null), isTrue);

      // Tapping a full time does nothing.
      await tester.tap(find.text('services.slot_full').first);
      await tester.pump();
      expect(picked, isEmpty);
    });
  });

  test('the confirmation screen shows the address the customer gave', () {
    final args = ServiceWaitingArgs.fromBooking({
      '_id': 'sr1',
      'service_type': 'Battery Change',
      'timing': 'scheduled',
      'scheduled_for': '2030-01-10T07:00:00.000Z',
      'location': {'address': 'Villa 12, Street 840'},
    });
    expect(args.address, 'Villa 12, Street 840');
    expect(
      ServiceWaitingArgs.fromBooking({'_id': 'sr2', 'location': {}}).address,
      isNull,
    );
  });
}

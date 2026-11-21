// The free inspection our team offers a customer: what Home shows for each
// state of the offer, and what the confirm sheet asks for.
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/inspection/free_inspection_api.dart';
import 'package:clicks_user/features/inspection/free_inspection_card.dart';
import 'package:clicks_user/features/inspection/free_inspection_sheet.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:clicks_user/features/services/service_location_sheet.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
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

/// The offer as the server sends it on the Home session.
Map<String, dynamic> _offer({
  String status = 'proposed',
  bool timePassed = false,
  String? requestedFor,
  Map<String, dynamic>? vehicle,
  String note = '',
}) =>
    {
      'id': 'insp1',
      'status': status,
      'proposed_for': '2030-01-10T07:00:00.000Z',
      'time_passed': timePassed,
      'note': note,
      'vehicle': vehicle,
      'requested_for': requestedFor,
    };

Widget _home(Map<String, dynamic> session) => _app(
      Scaffold(body: FreeInspectionCard(session: session)),
    );

const _place = BookingPlace(
  latitude: 25.2769,
  longitude: 51.4840,
  address: 'Street 840, Al Waab',
);

Widget _opener(Map<String, dynamic> offer) => _app(
      Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => openFreeInspectionSheet(
              context,
              FreeInspectionOffer.fromJson(offer)!,
              initialPlace: _place,
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );

CarResponseModel _car(String id, String make, String model) =>
    CarResponseModel.fromJson({
      '_id': id,
      'vehicle_make': {'_id': 'm$id', 'makeName': make},
      'vehicle_model': {'_id': 'mo$id', 'modelName': model},
      'year': 2021,
      'plate_number': '12345$id',
    });

void main() {
  group('what the server sends', () {
    test('an open offer is read with its time, note and car', () {
      final offer = FreeInspectionOffer.fromJson(
        _offer(
          note: ' Bring the keys. ',
          vehicle: {'id': 'car1', 'make': 'Toyota', 'model': 'Prado', 'plate': '5521'},
        ),
      )!;
      expect(offer.status, 'proposed');
      expect(offer.awaitingTeam, isFalse);
      expect(offer.proposedFor!.toUtc(), DateTime.utc(2030, 1, 10, 7));
      expect(offer.note, 'Bring the keys.');
      expect(offer.vehicleId, 'car1');
      expect(offer.vehicleName, 'Toyota Prado');
      expect(offer.vehiclePlate, '5521');
    });

    test('the time the customer asked for travels with it', () {
      final offer = FreeInspectionOffer.fromJson(
        _offer(status: 'time_requested', requestedFor: '2030-01-12T14:00:00.000Z'),
      )!;
      expect(offer.awaitingTeam, isTrue);
      expect(offer.requestedFor!.toUtc(), DateTime.utc(2030, 1, 12, 14));
    });

    test('anything that is not an open offer is not shown', () {
      expect(FreeInspectionOffer.fromJson(null), isNull);
      expect(FreeInspectionOffer.fromJson('x'), isNull);
      expect(FreeInspectionOffer.fromJson(_offer(status: 'confirmed')), isNull);
      expect(FreeInspectionOffer.fromJson(_offer(status: 'cancelled')), isNull);
      expect(FreeInspectionOffer.fromSession(const {}), isNull);
      expect(FreeInspectionOffer.fromSession({'free_inspection': null}), isNull);
    });
  });

  group('the card on Home', () {
    testWidgets('no offer, no card', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_home(const {}));
      expect(find.text('inspection.card_title'), findsNothing);
      expect(find.byType(ElevatedButton), findsNothing);
    });

    testWidgets('an offer asks to confirm or to ask for another time',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_home({'free_inspection': _offer()}));
      expect(find.text('inspection.card_title'), findsOneWidget);
      expect(find.text('inspection.confirm'), findsOneWidget);
      expect(find.text('inspection.ask_other_time'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('after asking for another time it waits for the team',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(
        _home({
          'free_inspection': _offer(
            status: 'time_requested',
            requestedFor: '2030-01-12T14:00:00.000Z',
          ),
        }),
      );
      expect(find.text('inspection.requested_title'), findsOneWidget);
      expect(find.text('inspection.change_time'), findsOneWidget);
      // Nothing to confirm until the team offers a time again.
      expect(find.text('inspection.confirm'), findsNothing);
    });

    testWidgets('a time that has passed can only be changed', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_home({'free_inspection': _offer(timePassed: true)}));
      expect(find.text('inspection.passed_body'), findsOneWidget);
      expect(find.text('inspection.ask_other_time'), findsOneWidget);
      expect(find.text('inspection.confirm'), findsNothing);
    });

    testWidgets('Confirm opens the sheet', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_home({'free_inspection': _offer()}));
      await tester.tap(find.text('inspection.confirm'));
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text('inspection.sheet_title'), findsOneWidget);
      expect(find.text('inspection.confirm_time'), findsOneWidget);
      // Let the sheet's wait for the phone's position run out.
      await tester.pump(const Duration(seconds: 13));
    });
  });

  group('the confirm sheet', () {
    testWidgets('shows the time, the note and asks where to come',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_opener(_offer(note: 'Bring the keys.')));
      await tester.tap(find.text('open'));
      await tester.pump(const Duration(milliseconds: 600));

      expect(find.text('inspection.when_label'), findsOneWidget);
      expect(find.text('Bring the keys.'), findsOneWidget);
      expect(find.text('services.where'), findsOneWidget);
      expect(find.byType(BookingPlaceCard), findsOneWidget);
      expect(find.text('Street 840, Al Waab'), findsOneWidget);
      expect(find.text('inspection.confirm_time'), findsOneWidget);
      expect(find.text('inspection.ask_other_time'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('with one car there is nothing to choose', (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_opener(_offer()));
      await tester.tap(find.text('open'));
      await tester.pump(const Duration(milliseconds: 600));
      final cubit = tester.element(find.text('open')).read<MyCarsCubit>();
      cubit.cars = [_car('1', 'Toyota', 'Prado')];
      // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
      cubit.emit(SuccessGetMyCarsState());
      await tester.pump();
      expect(find.text('inspection.which_car'), findsNothing);
      expect(find.byType(BookingVehicleTile), findsNothing);
    });

    testWidgets('with several cars the one our team chose is selected',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(
        _opener(_offer(vehicle: {'id': '2', 'make': 'Nissan', 'model': 'Patrol'})),
      );
      await tester.tap(find.text('open'));
      await tester.pump(const Duration(milliseconds: 600));
      final cubit = tester.element(find.text('open')).read<MyCarsCubit>();
      cubit.cars = [_car('1', 'Toyota', 'Prado'), _car('2', 'Nissan', 'Patrol')];
      // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
      cubit.emit(SuccessGetMyCarsState());
      await tester.pump();

      expect(find.text('inspection.which_car'), findsOneWidget);
      final tiles = tester.widgetList<BookingVehicleTile>(find.byType(BookingVehicleTile)).toList();
      expect(tiles, hasLength(2));
      expect(tiles[0].selected, isFalse);
      expect(tiles[1].selected, isTrue);

      // The customer may choose the other one.
      tiles[0].onTap();
      await tester.pump();
      final after = tester.widgetList<BookingVehicleTile>(find.byType(BookingVehicleTile)).toList();
      expect(after[0].selected, isTrue);
      expect(after[1].selected, isFalse);
    });

    testWidgets('a time that has passed offers only another time',
        (tester) async {
      await _phone(tester);
      await tester.pumpWidget(_opener(_offer(timePassed: true)));
      await tester.tap(find.text('open'));
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text('inspection.passed_hint'), findsOneWidget);
      expect(find.text('inspection.ask_other_time'), findsOneWidget);
      expect(find.text('inspection.confirm_time'), findsNothing);
      expect(find.text('services.where'), findsNothing);
    });
  });
}

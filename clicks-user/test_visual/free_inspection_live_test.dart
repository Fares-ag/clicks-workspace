// The app's own network code for the free inspection, run against a real
// (local) customer API. A tool, like the screenshot harness: it lives outside
// test/ so `flutter test` does not run it, and it does nothing unless the
// environment names a server and two customers with an open offer:
//
//   LIVE_API       the customer API, e.g. http://127.0.0.1:5087
//   LIVE_TOKEN_A   app token of a customer who will ask for another time
//   LIVE_TOKEN_B   app token of a customer who will confirm the offer
//
//   flutter test test_visual/free_inspection_live_test.dart
import 'dart:io';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/services/notification_permission.dart';
import 'package:clicks_user/features/home/upcoming_booking_card.dart';
import 'package:clicks_user/features/inspection/free_inspection_api.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

final _api = Platform.environment['LIVE_API'] ?? '';
final _tokenA = Platform.environment['LIVE_TOKEN_A'] ?? '';
final _tokenB = Platform.environment['LIVE_TOKEN_B'] ?? '';

/// Signs the app's HTTP helper in as one customer.
void _signIn(String token) {
  DioHelper.dio = Dio(
    BaseOptions(
      baseUrl: _api,
      validateStatus: (_) => true,
      headers: {'Authorization': 'Bearer $token'},
    ),
  );
}

Future<Map<String, dynamic>> _session() async {
  final response = await DioHelper.getData(url: '/api/jobs/customer/session');
  expect(response.statusCode, 200);
  return Map<String, dynamic>.from(response.data as Map);
}

void main() {
  final ready = _api.isNotEmpty && _tokenA.isNotEmpty && _tokenB.isNotEmpty;

  setUpAll(() {
    // Real requests: flutter test otherwise answers every one with a 400.
    HttpOverrides.global = null;
    NotificationPermission.request = () async {};
  });

  test('the offer arrives on the Home session as the app reads it', () async {
    _signIn(_tokenA);
    final offer = FreeInspectionOffer.fromSession(await _session());
    expect(offer, isNotNull);
    expect(offer!.status, 'proposed');
    expect(offer.timePassed, isFalse);
    expect(offer.proposedFor!.isAfter(DateTime.now()), isTrue);
    expect(offer.note, isNotEmpty);
    expect(offer.vehicleId, isNotEmpty);
    expect(offer.vehicleName, isNotEmpty);
    // ignore: avoid_print
    print('A sees: ${offer.proposedFor} · ${offer.vehicleName} · "${offer.note}"');
  }, skip: !ready);

  test('asking for another time is accepted and shown back', () async {
    _signIn(_tokenA);
    final day = DateTime.now().add(const Duration(days: 5));
    final preferred = DateTime(day.year, day.month, day.day, 17, 30);
    await FreeInspectionApi.requestAnotherTime(preferred);

    final offer = FreeInspectionOffer.fromSession(await _session())!;
    expect(offer.awaitingTeam, isTrue);
    expect(offer.requestedFor, preferred);

    // A time outside working hours comes back as a message, not a crash.
    await expectLater(
      FreeInspectionApi.requestAnotherTime(
        DateTime(day.year, day.month, day.day, 2),
      ),
      throwsA(isA<Exception>()),
    );
  }, skip: !ready);

  test('confirming creates the booking the app then lists as upcoming',
      () async {
    _signIn(_tokenB);
    final before = FreeInspectionOffer.fromSession(await _session())!;

    final booking = await FreeInspectionApi.confirm(
      latitude: 25.2769,
      longitude: 51.4840,
      address: 'Villa 12, Street 840, Al Waab',
      pinned: true,
    );
    final args = ServiceWaitingArgs.fromBooking(booking);
    expect(args.requestId, isNotEmpty);
    expect(args.serviceType, 'Free Inspection');
    expect(args.timing, 'scheduled');
    expect(args.scheduledFor, before.proposedFor);
    expect(args.address, 'Villa 12, Street 840, Al Waab');

    final session = await _session();
    expect(FreeInspectionOffer.fromSession(session), isNull);
    final upcoming = UpcomingBookingCard.bookingsOf(session);
    expect(upcoming, hasLength(1));
    expect(upcoming.first['service_type'], 'Free Inspection');

    // A second tap gives the same booking back.
    final again = await FreeInspectionApi.confirm(
      latitude: 25.2769,
      longitude: 51.4840,
    );
    expect(ServiceWaitingArgs.fromBooking(again).requestId, args.requestId);
    // ignore: avoid_print
    print('B booked: ${args.scheduledFor} at ${args.address} (${args.requestId})');
  }, skip: !ready);
}

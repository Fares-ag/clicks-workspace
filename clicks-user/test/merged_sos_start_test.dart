// Where the iPhone work and the fixes of 26 Dec 2026 meet: an SOS started
// from the Control Center button or the Lock Screen widget still says so when
// it goes over plain HTTP, and "Use my location" on the map whose pin stays in
// the middle is not the customer placing the pin by hand.
import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/confirm_location_sheet.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _sos = '/api/sos';

/// Answers the SOS route and nothing else; any other path is a dead
/// connection.
class _Server implements HttpClientAdapter {
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    if (options.path != _sos) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'no route to host',
      );
    }
    return ResponseBody.fromString(
      jsonEncode({'ok': true, 'sos_id': 'sos-7'}),
      201,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}

  Map get sosBody => requests.singleWhere((r) => r.path == _sos).data as Map;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('an SOS over plain HTTP', () {
    late SosCubit cubit;
    late _Server server;

    setUp(() async {
      FlutterSecureStorage.setMockInitialValues({});
      SharedPreferences.setMockInitialValues(<String, Object>{});
      await CacheHelper.init();
      server = _Server();
      DioHelper.dio = Dio(
        BaseOptions(
          baseUrl: 'https://example.invalid',
          validateStatus: (s) => s != null && s < 600,
        ),
      )..httpClientAdapter = server;
      cubit = SosCubit(CustomerSocketService());
    });
    tearDown(() => cubit.close());

    Future<void> send() => cubit.submitSOS(
          latitude: 25.3,
          longitude: 51.5,
          accuracyM: 12,
          fixTime: DateTime.utc(2026, 12, 26, 9),
          pinMoved: false,
        );

    test('says where it was started', () async {
      cubit.pendingSource = 'lock_widget';
      await send();
      expect(server.sosBody['source'], 'lock_widget');
      expect(cubit.sosId, 'sos-7');
    });

    test('started in the app: no source is sent', () async {
      await send();
      expect(server.sosBody.containsKey('source'), isFalse);
    });
  });

  group('the map stopping after "Use my location"', () {
    const fix = LatLng(25.2854, 51.5310);

    test('where it was sent is not the customer moving the pin', () {
      expect(isOwnMapMove(fix, fix), isTrue);
      // The map gives its middle back a hair off.
      expect(isOwnMapMove(fix, const LatLng(25.285405, 51.531004)), isTrue);
    });

    test('somewhere else is the customer moving the pin', () {
      // About 55 m north.
      expect(isOwnMapMove(fix, const LatLng(25.2859, 51.5310)), isFalse);
    });

    test('a pan with no "Use my location" before it always counts', () {
      expect(isOwnMapMove(null, fix), isFalse);
    });
  });
}

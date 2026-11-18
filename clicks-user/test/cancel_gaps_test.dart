import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/cancel_feedback.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

/// Answers every request with a fixed status and JSON body, or fails like a
/// dead connection, and remembers what was asked.
class _FakeServer implements HttpClientAdapter {
  _FakeServer({this.status = 200, this.body = const {}, this.offline = false});

  final int status;
  final Map<String, dynamic> body;
  final bool offline;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    if (offline) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'no route to host',
      );
    }
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

_FakeServer _serve({
  int status = 200,
  Map<String, dynamic> body = const {},
  bool offline = false,
}) {
  final server = _FakeServer(status: status, body: body, offline: offline);
  DioHelper.dio = Dio(
    BaseOptions(
      baseUrl: 'https://example.invalid',
      validateStatus: (s) => s != null && s < 600,
    ),
  )..httpClientAdapter = server;
  return server;
}

/// The socket is not connected in these tests, so every cancel goes the
/// HTTP way: the path a customer on a bad connection takes.
Future<(bool, List<SosState>)> _cancel(SosCubit cubit) async {
  final states = <SosState>[];
  final sub = cubit.stream.listen(states.add);
  final answered = await cubit.cancelSOS(reason: 'no_longer_needed');
  await Future<void>.delayed(Duration.zero);
  await sub.cancel();
  return (answered, states);
}

void main() {
  group('SOS cancel when the socket is down', () {
    late SosCubit cubit;

    setUp(() {
      cubit = SosCubit(CustomerSocketService())..sosId = 'sos-1';
    });

    tearDown(() => cubit.close());

    test('goes over HTTP and reports the SOS cancelled', () async {
      final server = _serve(body: {'ok': true, 'sos_id': 'sos-1', 'status': 'cancelled'});
      final (answered, states) = await _cancel(cubit);

      expect(answered, isTrue);
      expect(server.requests.single.path, '/api/sos/sos-1/cancel');
      expect(server.requests.single.data, {'reason': 'no_longer_needed'});
      expect(states.single, isA<SosCancelled>());
      expect((states.single as SosCancelled).sosId, 'sos-1');
    });

    test('a refusal reaches the screen with its reason code', () async {
      _serve(status: 409, body: {
        'code': 'SOS_JOB_CREATED',
        'message': 'A technician has already been dispatched for this SOS',
        'job_id': 'job-9',
      });
      final (answered, states) = await _cancel(cubit);

      expect(answered, isTrue, reason: 'the customer has been told why');
      expect(states.single, isA<SosError>());
      expect((states.single as SosError).code, 'SOS_JOB_CREATED');
    });

    test('"already cancelled" counts as cancelled, not as a refusal', () async {
      // The socket attempt got through and only its answer was lost.
      _serve(status: 409, body: {
        'code': 'SOS_NOT_CANCELLABLE',
        'status': 'cancelled',
        'sos_id': 'sos-1',
      });
      final (answered, states) = await _cancel(cubit);

      expect(answered, isTrue);
      expect(states.single, isA<SosCancelled>());
    });

    test('an older server without the route is "could not cancel"', () async {
      _serve(status: 404, body: {'error': 'Not found'});
      final (answered, states) = await _cancel(cubit);

      expect(answered, isFalse);
      expect(states, isEmpty);
    });

    test('no connection at all is "could not cancel"', () async {
      _serve(offline: true);
      final (answered, states) = await _cancel(cubit);

      expect(answered, isFalse);
      expect(states, isEmpty);
    });

    test('nothing is sent without a reason', () async {
      final server = _serve();
      final answered = await cubit.cancelSOS(reason: '  ');
      expect(answered, isFalse);
      expect(server.requests, isEmpty);
    });
  });

  group('what the customer is told', () {
    test('a refusal keeps its message and code', () {
      const refused = CancelRefused('Work has already started.', code: 'JOB_NOT_CANCELLABLE');
      expect(bookingThrownMessage(refused), 'Work has already started.');
      expect(refused.code, 'JOB_NOT_CANCELLABLE');
    });

    test('"Call us" is offered unless the app has a better next step', () {
      expect(cancelProblemOffersCall('JOB_NOT_CANCELLABLE'), isTrue);
      expect(cancelProblemOffersCall('JOB_ON_HOLD_CONTACT_SUPPORT'), isTrue);
      expect(cancelProblemOffersCall('JOB_PAID'), isTrue);
      expect(cancelProblemOffersCall('SOS_NOT_CANCELLABLE'), isTrue);
      expect(cancelProblemOffersCall(null), isTrue);
      // The job screen opens, or a reason just needs picking.
      expect(cancelProblemOffersCall('SOS_JOB_CREATED'), isFalse);
      expect(cancelProblemOffersCall('SOS_CANCEL_REASON_REQUIRED'), isFalse);
    });
  });
}

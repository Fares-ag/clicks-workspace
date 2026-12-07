import 'dart:async';
import 'dart:io';

import 'package:clicks_technician/core/monitoring/request_failures.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

DioException _dio(DioExceptionType type, {int? status, Object? error}) {
  final request = RequestOptions(path: '/api/technicians/location');
  return DioException(
    requestOptions: request,
    type: type,
    error: error,
    response:
        status == null
            ? null
            : Response(requestOptions: request, statusCode: status),
  );
}

void main() {
  test('no signal or a cut-off network is not a fault worth reporting', () {
    expect(
      isNetworkFailure(const SocketException('Failed host lookup')),
      isTrue,
    );
    expect(isNetworkFailure(TimeoutException('slow')), isTrue);
    expect(isNetworkFailure(const HandshakeException('reset')), isTrue);
    expect(isNetworkFailure(_dio(DioExceptionType.connectionError)), isTrue);
    expect(isNetworkFailure(_dio(DioExceptionType.connectionTimeout)), isTrue);
    expect(isNetworkFailure(_dio(DioExceptionType.receiveTimeout)), isTrue);
    expect(isNetworkFailure(_dio(DioExceptionType.sendTimeout)), isTrue);
    expect(
      isNetworkFailure(
        _dio(
          DioExceptionType.unknown,
          error: const SocketException('Connection reset by peer'),
        ),
      ),
      isTrue,
    );
  });

  test('the server saying no, or an app fault, is reported', () {
    expect(
      isNetworkFailure(_dio(DioExceptionType.badResponse, status: 401)),
      isFalse,
    );
    expect(
      isNetworkFailure(_dio(DioExceptionType.badResponse, status: 500)),
      isFalse,
    );
    expect(isNetworkFailure(_dio(DioExceptionType.unknown)), isFalse);
    expect(isNetworkFailure(StateError('bug')), isFalse);
    expect(isNetworkFailure(const FormatException('bad json')), isFalse);
  });

  test('the reason says what the server answered, with no personal data', () {
    expect(
      requestFailureReason(_dio(DioExceptionType.badResponse, status: 429)),
      'HTTP 429',
    );
    expect(requestFailureReason(_dio(DioExceptionType.unknown)), 'dio unknown');
    expect(requestFailureReason(const FormatException('x')), 'FormatException');
  });

  test('a socket refusal from the server is told apart from no signal', () {
    expect(socketRefusalReason({'message': 'Unauthorized'}), 'Unauthorized');
    expect(socketRefusalReason({'message': 'TOKEN_REVOKED'}), 'TOKEN_REVOKED');
    expect(socketRefusalReason(<String, dynamic>{}), 'refused');
    expect(socketRefusalReason('websocket error'), isNull);
    expect(
      socketRefusalReason(const SocketException('Network is unreachable')),
      isNull,
    );
    expect(socketRefusalReason(null), isNull);
  });

  test('the same reason is reported at most once in 15 minutes', () {
    var now = DateTime(2026, 12, 7, 18);
    final throttle = ReportThrottle(now: () => now);
    expect(throttle.shouldReport('HTTP 500'), isTrue);
    expect(throttle.shouldReport('HTTP 500'), isFalse);
    expect(throttle.shouldReport('HTTP 401'), isTrue);
    now = now.add(const Duration(minutes: 14));
    expect(throttle.shouldReport('HTTP 500'), isFalse);
    now = now.add(const Duration(minutes: 2));
    expect(throttle.shouldReport('HTTP 500'), isTrue);
  });
}

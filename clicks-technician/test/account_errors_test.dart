import 'package:clicks_technician/core/helper/account_errors.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

Response<dynamic> answer(int status, [dynamic data]) {
  return Response(
    requestOptions: RequestOptions(path: '/x'),
    statusCode: status,
    data: data,
  );
}

DioException failure(DioExceptionType type) {
  return DioException(requestOptions: RequestOptions(path: '/x'), type: type);
}

/// The words shown when a request on the account screens goes wrong.
void main() {
  group('what the server answered', () {
    test('a reason the technician can act on is shown as the server wrote it', () {
      expect(
        AccountErrors.fromResponse(
          answer(429, {'error': 'Too many codes requested. Try again in an hour.'}),
          fallback: 'x',
        ),
        'Too many codes requested. Try again in an hour.',
      );
      expect(
        AccountErrors.fromResponse(
          answer(403, {'error': 'This account has been deactivated'}),
          fallback: 'x',
        ),
        'This account has been deactivated',
      );
    });

    test('a server fault never shows its internal detail', () {
      for (final body in [
        {'error': 'Login failed', 'details': 'MongoServerError: pool destroyed'},
        {'error': 'Auth not configured'},
        {'error': 'Internal server error', 'requestId': 'abc'},
        '<html><body>502 Bad Gateway</body></html>',
        null,
      ]) {
        expect(
          AccountErrors.fromResponse(answer(502, body), fallback: 'x'),
          AccountErrors.serverProblem,
        );
      }
    });

    test('the shared sign-in limit is explained without "IP"', () {
      expect(
        AccountErrors.fromResponse(
          answer(429, {
            'error': 'Too many attempts from this IP. Please try again after 15 minutes.',
            'code': 'RATE_LIMITED',
          }),
          fallback: 'x',
        ),
        AccountErrors.tooManyTries,
      );
    });

    test('a refused code says what to do about it', () {
      final refused = answer(400, {'error': 'Invalid or expired code'});
      expect(AccountErrors.fromResponse(refused, fallback: 'x'), AccountErrors.wrongCode);
      expect(AccountErrors.isCodeRefused(refused), isTrue);
      expect(
        AccountErrors.isCodeRefused(
          answer(429, {'error': 'Too many incorrect attempts. Please request a new code.'}),
        ),
        isTrue,
      );
      expect(AccountErrors.isCodeRefused(answer(400, {'error': 'Passwords do not match'})), isFalse);
    });

    test('an answer with no reason falls back to the screen\'s own words', () {
      expect(AccountErrors.fromResponse(answer(400, 'oops'), fallback: 'Could not sign in.'), 'Could not sign in.');
      expect(AccountErrors.fromResponse(answer(400, {}), fallback: 'Could not sign in.'), 'Could not sign in.');
    });
  });

  group('no answer at all', () {
    test('no connection', () {
      expect(AccountErrors.fromException(failure(DioExceptionType.connectionError)), AccountErrors.noConnection);
      expect(AccountErrors.fromException(failure(DioExceptionType.unknown)), AccountErrors.noConnection);
    });

    test('a connection that is too slow', () {
      expect(AccountErrors.fromException(failure(DioExceptionType.connectionTimeout)), AccountErrors.slowConnection);
      expect(AccountErrors.fromException(failure(DioExceptionType.receiveTimeout)), AccountErrors.slowConnection);
    });

    test('anything else', () {
      expect(AccountErrors.fromException(StateError('boom')), AccountErrors.unknown);
    });

    test('no message names a setting or a service', () {
      for (final message in [
        AccountErrors.noConnection,
        AccountErrors.slowConnection,
        AccountErrors.serverProblem,
        AccountErrors.tooManyTries,
        AccountErrors.unknown,
        AccountErrors.wrongCode,
      ]) {
        expect(message, isNot(contains(RegExp(r'API|URL|Azure|\bIP\b'))));
      }
    });
  });
}

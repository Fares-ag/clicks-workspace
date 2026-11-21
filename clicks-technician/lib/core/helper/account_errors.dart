import 'package:dio/dio.dart';

/// Plain words for what went wrong on the sign-in, sign-up, password and
/// application screens. Nothing here names a server, a setting or a code.
class AccountErrors {
  AccountErrors._();

  static const noConnection =
      'No internet connection. Check your network and try again.';
  static const slowConnection = 'The connection is too slow. Try again.';
  static const serverProblem = 'Server problem. Try again in a few minutes.';
  static const tooManyTries = 'Too many tries. Wait 15 minutes and try again.';
  static const unknown = 'Something went wrong. Try again.';
  static const wrongCode =
      'Wrong or expired code. Check it, or tap Send again.';

  /// For a request that failed before the server answered.
  static String fromException(Object error) {
    if (error is! DioException) return unknown;
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return slowConnection;
      case DioExceptionType.connectionError:
      case DioExceptionType.unknown:
        return noConnection;
      default:
        return unknown;
    }
  }

  /// For an answer that was not a success. The server's own reason is shown
  /// when it is one the technician can act on; [fallback] when it gave none.
  static String fromResponse(
    Response<dynamic> response, {
    required String fallback,
  }) {
    final status = response.statusCode ?? 0;
    // A 5xx body is either a gateway page or the server's internal detail.
    if (status >= 500) return serverProblem;
    final data = response.data;
    if (data is Map) {
      if (data['code'] == 'RATE_LIMITED') return tooManyTries;
      final text = (data['error'] ?? data['message'])?.toString().trim() ?? '';
      if (text.toLowerCase() == 'invalid or expired code') return wrongCode;
      if (text.isNotEmpty) return text;
    }
    if (status == 429) return tooManyTries;
    return fallback;
  }

  /// True when the server turned a one-time code down as wrong or expired.
  static bool isCodeRefused(Response<dynamic> response) {
    final data = response.data;
    if (data is! Map) return false;
    final text = data['error']?.toString().toLowerCase() ?? '';
    return text == 'invalid or expired code' ||
        text.startsWith('too many incorrect attempts');
  }
}

import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';

/// Whether [error] only means the phone could not reach the server: no
/// signal, Android cutting a sleeping app off the network, a dropped or
/// timed-out connection. On the road these happen all day and say nothing
/// about the app or the account, so they are not reported.
bool isNetworkFailure(Object error) {
  if (error is SocketException ||
      error is HttpException ||
      error is HandshakeException ||
      error is TimeoutException) {
    return true;
  }
  if (error is DioException) {
    const lostConnection = {
      DioExceptionType.connectionError,
      DioExceptionType.connectionTimeout,
      DioExceptionType.sendTimeout,
      DioExceptionType.receiveTimeout,
    };
    if (lostConnection.contains(error.type)) return true;
    if (error.type == DioExceptionType.unknown) {
      final inner = error.error;
      return inner != null && isNetworkFailure(inner);
    }
    // A server answer (badResponse), a bad certificate, a cancel, a reply
    // the app could not read: worth knowing about.
    return false;
  }
  return false;
}

/// A short reason for a failed request that carries no personal data:
/// "HTTP 401" when the server answered, else the kind of error.
String requestFailureReason(Object error) {
  if (error is DioException) {
    final status = error.response?.statusCode;
    if (status != null) return 'HTTP $status';
    return 'dio ${error.type.name}';
  }
  return error.runtimeType.toString();
}

/// The server's reason for refusing a socket connection ("Unauthorized",
/// "TOKEN_REVOKED", "rate_limited"...), or null when the connection failed
/// before the server answered (no signal, network cut off).
///
/// socket_io_client passes the server's refusal as a map with a message and
/// a transport failure as a string or an exception.
String? socketRefusalReason(Object? error) {
  if (error is Map) {
    final message = error['message'];
    if (message is String && message.trim().isNotEmpty) {
      final text = message.trim();
      return text.length > 60 ? text.substring(0, 60) : text;
    }
    return 'refused';
  }
  return null;
}

/// Lets the same reason be reported at most once per [quiet] period, so a
/// request repeated every few seconds cannot flood the error reports.
class ReportThrottle {
  ReportThrottle({
    this.quiet = const Duration(minutes: 15),
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  final Duration quiet;
  final DateTime Function() _now;
  final Map<String, DateTime> _last = {};

  bool shouldReport(String reason) {
    final now = _now();
    final last = _last[reason];
    if (last != null && now.difference(last) < quiet) return false;
    _last[reason] = now;
    return true;
  }
}

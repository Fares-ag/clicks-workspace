import 'dart:async';

import 'package:dio/dio.dart';

import 'config.dart';
import 'json.dart';

/// A refusal or failure from the server. [message] is the server's own words
/// (English); the screens turn known [code]s and a missing connection into
/// the person's language (see Words.error).
class ApiError implements Exception {
  ApiError(this.message, {this.status, this.code, this.timedOut = false});
  final String message;
  final int? status;
  final String? code;
  final bool timedOut;

  bool get offline => status == null;

  @override
  String toString() => message;
}

typedef TokenRead = String? Function();

/// true = renewed; false = the server refused (sign out); null = could not
/// reach it (keep the session, try later).
typedef TokenRefresh = Future<bool?> Function();

/// The finance API's answers that mean the sign-in itself is over, as the
/// finance website reads them (403 with one of these messages, or any 401).
/// Anything else that is refused (a role, a rule) is not a reason to renew.
const sessionEndedMessages = {'Invalid token', 'Finance access required', 'Finance user inactive or not found'};

bool signInIsOver(int? status, Object? data) {
  if (status == 401) return true;
  if (status != 403) return false;
  final message = data is Map ? '${data['message'] ?? ''}' : '';
  return sessionEndedMessages.contains(message);
}

/// The server's answer when the country sent with a request (X-Country) is
/// not one the person works in (taken off their login by head office).
const countryNotAllowed = 'COUNTRY_NOT_ALLOWED';

/// One connection to the admin API. Adds the sign-in, tells the server the
/// request came from this app and which country it is for, and renews an
/// ended sign-in once before giving up.
class Api {
  Api({Dio? dio, String? base})
    : _dio =
          dio ??
          Dio(
            BaseOptions(
              baseUrl: base ?? Config.apiBase,
              connectTimeout: const Duration(seconds: 12),
              receiveTimeout: const Duration(seconds: 25),
              headers: {'X-Client': 'sanad-finance', 'Accept': 'application/json'},
            ),
          );

  final Dio _dio;
  TokenRead token = () => null;
  TokenRefresh refresh = () async => false;
  void Function()? onSignedOut;

  /// The country chosen on this phone (a login with several), sent as
  /// X-Country with every signed-in request. Null: the server uses the
  /// person's home country.
  String? Function() country = () => null;

  /// The server refused the country sent ([countryNotAllowed]): the code
  /// that was sent, so the person is asked again.
  void Function(String sent)? onCountryRefused;

  Future<bool?>? _refreshing;

  Future<Object?> get(String path, {Json? query}) => _send('GET', path, query: query);
  Future<Object?> post(String path, [Object? body]) => _send('POST', path, body: body);
  Future<Object?> patch(String path, [Object? body]) => _send('PATCH', path, body: body);
  Future<Object?> delete(String path) => _send('DELETE', path);

  /// A request made before any sign-in exists (the sign-in and the renewal).
  Future<Object?> open(String method, String path, Object? body) => _send(method, path, body: body, auth: false);

  Map<String, String> _headers(bool auth, String? country) {
    final t = token();
    return {
      if (auth && t != null) 'Authorization': 'Bearer $t',
      if (auth && country != null && country.isNotEmpty) 'X-Country': country,
    };
  }

  /// A refusal of the country sent: tell the session, which asks again.
  void _countryCheck(DioException e, String? sent) {
    final data = e.response?.data;
    if (sent != null && e.response?.statusCode == 403 && data is Map && countryNotAllowed == data['code']) {
      onCountryRefused?.call(sent);
    }
  }

  Future<Object?> _send(String method, String path, {Json? query, Object? body, bool auth = true}) async {
    final sentCountry = auth ? country() : null;
    Future<Response<Object?>> call() => _dio.request<Object?>(
      path,
      data: body,
      queryParameters: query == null ? null : (Map.of(query)..removeWhere((_, v) => v == null)),
      options: Options(method: method, headers: _headers(auth, sentCountry)),
    );
    final sentWith = token();
    try {
      return (await call()).data;
    } on DioException catch (e) {
      _countryCheck(e, sentCountry);
      final current = token();
      if (!auth || sentWith == null || current == null || !signInIsOver(e.response?.statusCode, e.response?.data)) throw explain(e);
      // Renew once, one renewal at a time, then try again once. When
      // another request renewed the sign-in while this one was out (Home
      // reads five things at once), just try again with the new one.
      final renewed = current != sentWith ? true : await (_refreshing ??= refresh().whenComplete(() => _refreshing = null));
      if (renewed == true) {
        try {
          return (await call()).data;
        } on DioException catch (again) {
          _countryCheck(again, sentCountry);
          if (signInIsOver(again.response?.statusCode, again.response?.data)) onSignedOut?.call();
          throw explain(again);
        }
      }
      if (renewed == false) onSignedOut?.call();
      throw explain(e);
    }
  }

  static ApiError explain(DioException e) {
    final res = e.response;
    if (res == null) {
      final slow = e.type == DioExceptionType.connectionTimeout || e.type == DioExceptionType.receiveTimeout;
      return ApiError(slow ? 'The server took too long to answer.' : 'No connection. Check the phone is online.', timedOut: slow);
    }
    final data = res.data;
    String? message;
    String? code;
    if (data is Map) {
      message = (data['message'] ?? data['error'])?.toString();
      code = data['code']?.toString();
    }
    final status = res.statusCode;
    message ??= switch (status) {
      401 => 'Please sign in again.',
      403 => 'Your account cannot do this.',
      404 => 'That was not found.',
      409 => 'Someone changed this a moment ago. Look again.',
      429 => 'Too many tries. Wait a minute and try again.',
      _ => 'The server could not do that (${status ?? 'no answer'}).',
    };
    return ApiError(message, status: status, code: code);
  }
}

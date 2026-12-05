import 'dart:async';

import 'package:dio/dio.dart';

import 'config.dart';
import 'format.dart';

/// A refusal or failure from the server, in words a person can read.
class ApiError implements Exception {
  ApiError(this.message, {this.status, this.step});
  final String message;
  final int? status;

  /// For sign-in: which step the server asks for next (two_step, new_password).
  final String? step;

  bool get offline => status == null;
  bool get signedOut => status == 401;

  @override
  String toString() => message;
}

typedef TokenRead = String? Function();

/// true = renewed; false = the server refused (sign out); null = could not
/// reach it (keep the session, try later).
typedef TokenRefresh = Future<bool?> Function();

/// One connection to the admin API. Adds the sign-in, tells the server the
/// request came from this app, and renews an expired sign-in once before
/// giving up.
class Api {
  Api({Dio? dio, String? base})
    : _dio =
          dio ??
          Dio(
            BaseOptions(
              baseUrl: base ?? Config.apiBase,
              connectTimeout: const Duration(seconds: 12),
              receiveTimeout: const Duration(seconds: 25),
              headers: {'X-Client': 'qtree-hq', 'Accept': 'application/json'},
            ),
          );

  final Dio _dio;
  TokenRead token = () => null;
  TokenRefresh refresh = () async => false;
  void Function()? onSignedOut;

  Future<bool?>? _refreshing;

  Future<Object?> get(String path, {Json? query, String? country}) => _send('GET', path, query: query, country: country);

  Future<Object?> post(String path, [Object? body]) => _send('POST', path, body: body);
  Future<Object?> put(String path, [Object? body]) => _send('PUT', path, body: body);
  Future<Object?> patch(String path, [Object? body]) => _send('PATCH', path, body: body);
  Future<Object?> delete(String path) => _send('DELETE', path);

  /// A request made before any sign-in exists (the sign-in itself).
  Future<Object?> open(String method, String path, Object? body) => _send(method, path, body: body, auth: false);

  Future<List<int>> bytes(String path, {Json? query}) async {
    final res = await _attempt(
      () => _dio.get<List<int>>(
        path,
        queryParameters: query,
        options: Options(responseType: ResponseType.bytes, headers: _headers(null, true)),
      ),
    );
    return res.data ?? const [];
  }

  Map<String, String> _headers(String? country, bool auth) {
    final h = <String, String>{};
    final t = token();
    if (auth && t != null) h['Authorization'] = 'Bearer $t';
    if (country != null) h['X-Country'] = country;
    return h;
  }

  Future<Object?> _send(String method, String path, {Json? query, Object? body, String? country, bool auth = true}) async {
    final res = await _attempt(
      () => _dio.request(
        path,
        data: body,
        queryParameters: query == null ? null : (Map.of(query)..removeWhere((_, v) => v == null)),
        options: Options(method: method, headers: _headers(country, auth)),
      ),
      auth: auth,
    );
    return res.data;
  }

  Future<Response<T>> _attempt<T>(Future<Response<T>> Function() call, {bool auth = true}) async {
    try {
      return await call();
    } on DioException catch (e) {
      // The server's rule (as the website does it): an expired sign-in comes
      // back as 401, or as 403 "Invalid token" without a code. Renew once,
      // one renewal at a time, then try again once.
      final status = e.response?.statusCode;
      final data = e.response?.data;
      final hasCode = data is Map && data['code'] != null;
      if (auth && token() != null && (status == 401 || (status == 403 && !hasCode))) {
        final renewed = await (_refreshing ??= refresh().whenComplete(() => _refreshing = null));
        if (renewed == true) {
          try {
            return await call();
          } on DioException catch (again) {
            final s2 = again.response?.statusCode;
            if (s2 == 401) onSignedOut?.call();
            throw _explain(again);
          }
        }
        if (renewed == false) onSignedOut?.call();
      }
      throw _explain(e);
    }
  }

  static ApiError _explain(DioException e) {
    final res = e.response;
    if (res == null) {
      return ApiError(
        e.type == DioExceptionType.connectionTimeout || e.type == DioExceptionType.receiveTimeout
            ? 'The server took too long to answer.'
            : 'No connection. Check the phone is online.',
      );
    }
    final data = res.data;
    String? message;
    String? step;
    if (data is Map) {
      message = (data['message'] ?? data['error'])?.toString();
      step = data['step']?.toString();
    }
    final status = res.statusCode;
    message ??= switch (status) {
      401 => 'Please sign in again.',
      403 => 'Only Super Admins can do this.',
      404 => 'That was not found.',
      409 => 'Someone changed this a moment ago. Look again.',
      429 => 'Too many tries. Wait a minute and try again.',
      _ => 'The server could not do that (${status ?? 'no answer'}).',
    };
    return ApiError(message, status: status, step: step);
  }
}

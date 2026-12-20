import 'dart:async';

import 'package:dio/dio.dart';

import '../auth/staff_countries.dart';
import '../helper/cache_helper.dart';
import 'end_points.dart';

typedef UnauthorizedCallback = void Function();

/// HTTP client for the admin API.
///
/// Sign-in rules (the 21 Nov QA found the old client signed dispatchers out
/// every 8 hours, because it wiped the session before the renewal step ran):
/// - An expired access token (401, or a 403 without a rule `code`) is renewed
///   once with the refresh token and the request is sent again.
/// - Only a refusal of the refresh token itself signs the dispatcher out.
///   A network blip, a deploy or a 5xx during renewal never does.
/// - Several requests that expire together share one renewal.
///
/// Network failures never throw: they come back as a [Response] with
/// status 0 and a readable message, so every screen can show
/// [errorMessage] instead of failing silently.
///
/// Countries: a login that works in several countries sends the chosen one
/// as `X-Country` on every signed-in request. When the server answers 403
/// `COUNTRY_NOT_ALLOWED` (the country was taken off the login), the choice
/// is forgotten and [onCountryNotAllowed] asks again.
class DioHelper {
  static late Dio dio;
  static UnauthorizedCallback? onUnauthorized;

  /// The chosen country is no longer this login's: ask "Which country?".
  static UnauthorizedCallback? onCountryNotAllowed;
  static Future<_RefreshOutcome>? _refreshInFlight;

  static const offlineMessage =
      'No connection to the server. Check the network and try again.';

  static void init() {
    dio = Dio(
      BaseOptions(
        baseUrl: EndPoints.baseUrl,
        receiveDataWhenStatusError: true,
        connectTimeout: const Duration(seconds: 20),
        receiveTimeout: const Duration(seconds: 30),
        sendTimeout: const Duration(seconds: 30),
        validateStatus: (status) => status != null && status < 600,
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
      ),
    );
  }

  /// A 403 that carries a machine `code` (WAIVE_ADMIN_ONLY, SOS_CLAIMED, ...)
  /// is a rule refusal on a live session, not a dead token: show the
  /// message, don't renew or sign out.
  static bool isBusinessRefusal(Response response) {
    if (response.statusCode != 403) return false;
    final data = response.data;
    return data is Map &&
        data['code'] != null &&
        data['code'].toString().isNotEmpty;
  }

  /// 403 `COUNTRY_NOT_ALLOWED`: this login does not work in the country it
  /// asked for (X-Country).
  static bool isCountryRefusal(Response response) {
    if (response.statusCode != 403) return false;
    final data = response.data;
    return data is Map && data['code']?.toString() == 'COUNTRY_NOT_ALLOWED';
  }

  /// The server (or the live connection) refused the chosen country:
  /// forget it and let the app ask again. True when there was a choice to
  /// forget (several refusals at once ask only once).
  static bool countryNotAllowed() {
    if (CacheHelper.getChosenCountry() == null) return false;
    // The memory value changes at once; the stored one follows.
    unawaited(StaffCountries.forget());
    onCountryNotAllowed?.call();
    return true;
  }

  static bool _needsRefresh(Response response) {
    final status = response.statusCode;
    if (status == 401) return true;
    if (status == 403) return !isBusinessRefusal(response);
    return false;
  }

  static bool _isAuthPath(String path) {
    return path.contains('/auth/login') ||
        path.contains('/auth/refresh-token') ||
        path.contains('/auth/forgot-password');
  }

  /// Renews the access token once for every caller waiting on it.
  static Future<_RefreshOutcome> _refresh() {
    return _refreshInFlight ??= _doRefresh().whenComplete(() {
      _refreshInFlight = null;
    });
  }

  static Future<_RefreshOutcome> _doRefresh() async {
    final refresh = CacheHelper.getRefreshToken();
    if (refresh == null || refresh.isEmpty) return _RefreshOutcome.refused;
    try {
      final res = await dio.post(
        EndPoints.refreshToken,
        data: {'refreshToken': refresh},
        options: Options(headers: {}),
      );
      final status = res.statusCode ?? 0;
      if (status == 200 && res.data is Map) {
        final data = res.data as Map;
        final token = data['accessToken']?.toString();
        if (token != null && token.isNotEmpty) {
          await CacheHelper.secureWrite(CacheHelper.authTokenKey, token);
          final rotated = data['refreshToken']?.toString();
          if (rotated != null && rotated.isNotEmpty) {
            await CacheHelper.secureWrite(CacheHelper.refreshTokenKey, rotated);
          }
          return _RefreshOutcome.renewed;
        }
        return _RefreshOutcome.failed;
      }
      // The server looked at the refresh token and said no.
      if (status == 400 || status == 401 || status == 403) {
        return _RefreshOutcome.refused;
      }
      return _RefreshOutcome.failed;
    } on DioException {
      return _RefreshOutcome.failed;
    }
  }

  static Options _authOptions(bool auth, {ResponseType? responseType}) {
    final options = Options(responseType: responseType);
    if (auth) {
      final headers = <String, dynamic>{};
      final token = CacheHelper.getAuthToken();
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
      final country = StaffCountries.requestCode();
      if (country != null) headers['X-Country'] = country;
      if (headers.isNotEmpty) options.headers = headers;
    }
    return options;
  }

  /// A refused country: forget it. GET /auth/me is then read again in the
  /// home country, so its answer lists where this login works now.
  static Future<Response<T>> _countryRefused<T>(
    String path,
    Response<T> res,
    Future<Response<T>> Function(Options options) call, {
    ResponseType? responseType,
  }) async {
    countryNotAllowed();
    if (path != EndPoints.me || StaffCountries.requestCode() != null) {
      return res;
    }
    try {
      return await call(_authOptions(true, responseType: responseType));
    } on DioException catch (e) {
      return _offline<T>(path, e);
    }
  }

  static Response<T> _offline<T>(String path, DioException e) {
    final timedOut =
        e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout;
    final Object body = <String, dynamic>{
      'message':
          timedOut
              ? 'The server took too long to answer. Check the network and try again.'
              : offlineMessage,
    };
    return Response<T>(
      requestOptions: e.requestOptions,
      statusCode: 0,
      data: body is T ? body as T : null,
    );
  }

  /// Sends a request; on an expired token renews once and retries.
  static Future<Response<T>> _send<T>(
    String path,
    Future<Response<T>> Function(Options options) call, {
    required bool auth,
    ResponseType? responseType,
  }) async {
    Response<T> res;
    try {
      res = await call(_authOptions(auth, responseType: responseType));
    } on DioException catch (e) {
      return _offline<T>(path, e);
    }
    if (auth && isCountryRefusal(res)) {
      return _countryRefused<T>(path, res, call, responseType: responseType);
    }
    if (!auth || _isAuthPath(path) || !_needsRefresh(res)) return res;

    final outcome = await _refresh();
    if (outcome == _RefreshOutcome.renewed) {
      try {
        final retried = await call(
          _authOptions(auth, responseType: responseType),
        );
        if (retried.statusCode == 401) _signOut();
        if (isCountryRefusal(retried)) {
          return _countryRefused<T>(
            path,
            retried,
            call,
            responseType: responseType,
          );
        }
        return retried;
      } on DioException catch (e) {
        return _offline<T>(path, e);
      }
    }
    if (outcome == _RefreshOutcome.refused) _signOut();
    return res;
  }

  static bool _signingOut = false;

  static Future<void> _signOut() async {
    if (_signingOut) return;
    _signingOut = true;
    try {
      await CacheHelper.clear();
      onUnauthorized?.call();
    } finally {
      _signingOut = false;
    }
  }

  static String? errorMessage(Response response) {
    final data = response.data;
    if (data is Map) {
      final msg = data['message'] ?? data['error'] ?? data['details'];
      if (msg != null && msg.toString().trim().isNotEmpty) {
        return msg.toString();
      }
    }
    final status = response.statusCode ?? 0;
    if (status == 0) return offlineMessage;
    if (status >= 500) return 'The server had a problem ($status). Try again.';
    if (status == 403) return 'Your role cannot do this.';
    if (status == 404) return 'Not found. It may have been removed.';
    return null;
  }

  static bool isOk(Response response) {
    final s = response.statusCode ?? 0;
    return s >= 200 && s < 300;
  }

  // --- Read memory --------------------------------------------------------
  // Speed: every successful read is kept for this session, so a screen
  // opened again shows its last data at once and refreshes in place.
  // Cleared on sign-out (CacheHelper.clear calls clearMemory) and on a
  // change of country; each answer is also kept under its country, so one
  // that arrives after a switch never shows in the other country.

  static const _memoryLimit = 150;
  static final _memory = <String, Response>{};

  static String _memoryKey(String url, Map<String, dynamic>? query) {
    final country = StaffCountries.requestCode();
    final base = country == null ? url : '$country:$url';
    if (query == null || query.isEmpty) return base;
    final keys = query.keys.toList()..sort();
    return '$base?${keys.map((k) => '$k=${query[k]}').join('&')}';
  }

  /// The last successful answer to this read, if any; never waits.
  static Response? remembered(String url, {Map<String, dynamic>? query}) =>
      _memory[_memoryKey(url, query)];

  static void clearMemory() => _memory.clear();

  /// For detail pages: [onData] runs at once with what this session last
  /// saw for this read (if anything), then again with the fresh answer.
  /// Returns the fresh response so the caller can show an error.
  static Future<Response> getWithMemory({
    required String url,
    Map<String, dynamic>? query,
    required void Function(dynamic data) onData,
  }) async {
    final seen = remembered(url, query: query);
    if (seen != null) onData(seen.data);
    final res = await getData(url: url, query: query);
    if (isOk(res)) onData(res.data);
    return res;
  }

  static Future<Response> getData({
    required String url,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    // Taken before the request: the country it was sent for.
    final key = _memoryKey(url, query);
    final res = await _send(
      url,
      (o) => dio.get(url, queryParameters: query, options: o),
      auth: auth,
    );
    if (auth && isOk(res)) {
      _memory.remove(key);
      _memory[key] = res;
      if (_memory.length > _memoryLimit) _memory.remove(_memory.keys.first);
    }
    return res;
  }

  static Future<Response<List<int>>> getBytes({
    required String url,
    Map<String, dynamic>? query,
    bool auth = true,
  }) {
    return _send<List<int>>(
      url,
      (o) => dio.get<List<int>>(url, queryParameters: query, options: o),
      auth: auth,
      responseType: ResponseType.bytes,
    );
  }

  static Future<Response> postData({
    required String url,
    dynamic data,
    bool auth = true,
  }) {
    return _send(url, (o) => dio.post(url, data: data, options: o), auth: auth);
  }

  static Future<Response> putData({
    required String url,
    dynamic data,
    bool auth = true,
  }) {
    return _send(url, (o) => dio.put(url, data: data, options: o), auth: auth);
  }

  static Future<Response> patchData({
    required String url,
    dynamic data,
    bool auth = true,
  }) {
    return _send(
      url,
      (o) => dio.patch(url, data: data, options: o),
      auth: auth,
    );
  }

  static Future<Response> deleteData({
    required String url,
    dynamic data,
    bool auth = true,
  }) {
    return _send(
      url,
      (o) => dio.delete(url, data: data, options: o),
      auth: auth,
    );
  }
}

enum _RefreshOutcome { renewed, refused, failed }

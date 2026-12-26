import 'dart:io' show Platform;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;

import '../config/app_config.dart';
import '../helper/action_errors.dart';
import '../helper/cache_helper.dart';
import '../l10n/app_lang.dart';
import 'end_points/end_points.dart';

typedef UnauthorizedCallback = void Function();

class DioHelper {
  static late Dio dio;
  static UnauthorizedCallback? onUnauthorized;

  static void init() {
    dio = Dio(
      BaseOptions(
        baseUrl: EndPoints.baseUrl,
        receiveDataWhenStatusError: true,
        connectTimeout: const Duration(seconds: 30),
        receiveTimeout: const Duration(seconds: 30),
        validateStatus: (status) => status != null && status < 600,
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          // Recorded against every action in the admin Technician Logs tab, so
          // dispatch can tell which build and platform an event came from.
          'x-app-version': AppConfig.appVersion,
          'x-app-platform': _platformName(),
        },
      ),
    );

    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          // The office writes to the technician in the app's language.
          options.headers['x-app-language'] = appIsArabic ? 'ar' : 'en';
          handler.next(options);
        },
        onResponse: (response, handler) async {
          await _keepRefreshedToken(response);
          if (isSessionExpired(
            response.statusCode,
            response.requestOptions,
            response.data,
          )) {
            await CacheHelper.clear();
            onUnauthorized?.call();
          }
          return handler.next(response);
        },
        onError: (error, handler) async {
          if (isSessionExpired(
            error.response?.statusCode,
            error.requestOptions,
            error.response?.data,
          )) {
            await CacheHelper.clear();
            onUnauthorized?.call();
          }
          return handler.next(error);
        },
      ),
    );
  }

  /// A 401 ends the session only when the request carried a sign-in token.
  /// Sign-in, one-time codes, password reset and sign-up are sent without
  /// one; there a 401 is a wrong answer (such as a wrong password), and
  /// signing out would wipe the form the technician is filling in.
  ///
  /// A 403 "account deactivated" ends it too: the office switched the
  /// technician off, and staying signed in kept the location service, the
  /// 45-second refresh and the "you are online" notice running. Other 403s
  /// (an application still being reviewed) are not a sign-out.
  static bool isSessionExpired(
    int? statusCode,
    RequestOptions request, [
    Object? data,
  ]) {
    if (request.headers['Authorization'] == null) return false;
    if (statusCode == 401) return true;
    if (statusCode == 403 && data is Map) {
      final code = (data['code'] ?? '').toString();
      final error = (data['error'] ?? '').toString().toLowerCase();
      return code == 'ACCOUNT_DEACTIVATED' || error.contains('deactivated');
    }
    return false;
  }

  /// The server renews a sign-in more than a day old on any request and
  /// sends the new one in X-Refreshed-Token. Without this every technician
  /// was signed out once a week, mid-shift, with the app in the background.
  static Future<void> _keepRefreshedToken(Response response) async {
    final fresh = response.headers.value('x-refreshed-token')?.trim() ?? '';
    if (fresh.isEmpty) return;
    // Only a reply to a signed request can renew it; never resurrect a
    // session that was signed out while the request was on its way.
    if (response.requestOptions.headers['Authorization'] == null) return;
    if ((CacheHelper.getAuthToken() ?? '').isEmpty) return;
    try {
      await CacheHelper.secureWrite(CacheHelper.authTokenKey, fresh);
    } catch (_) {}
  }

  static String _platformName() {
    if (kIsWeb) return 'web';
    if (Platform.isAndroid) return 'android';
    if (Platform.isIOS) return 'ios';
    return Platform.operatingSystem;
  }

  static Options _authOptions(bool auth, {String? contentType}) {
    final options = Options(contentType: contentType);
    if (auth) {
      final token = CacheHelper.getAuthToken();
      if (token != null && token.toString().isNotEmpty) {
        options.headers = {
          'Authorization': 'Bearer $token',
        };
      }
    }
    return options;
  }

  static String? errorMessage(Response response) {
    return ActionErrors.fromResponse(response);
  }

  static Future<Response> getData({
    required String url,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    return dio.get(url, queryParameters: query, options: _authOptions(auth));
  }

  /// A picture behind sign-in: its bytes.
  static Future<Response> getBytes({required String url}) {
    final options = _authOptions(true)..responseType = ResponseType.bytes;
    return dio.get(url, options: options);
  }

  static Future<Response> postData({
    required String url,
    dynamic data,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    final options = _authOptions(
      auth,
      contentType: data is FormData ? 'multipart/form-data' : 'application/json',
    );
    return dio.post(url, data: data, queryParameters: query, options: options);
  }

  static Future<Response> putData({
    required String url,
    required dynamic data,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    final options = _authOptions(
      auth,
      contentType: data is FormData ? 'multipart/form-data' : 'application/json',
    );
    return dio.put(url, data: data, queryParameters: query, options: options);
  }

  static Future<Response> patchData({
    required String url,
    required dynamic data,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    return dio.patch(
      url,
      data: data,
      queryParameters: query,
      options: _authOptions(auth, contentType: 'application/json'),
    );
  }

  static Future<Response> deleteData({
    required String url,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    return dio.delete(url, queryParameters: query, options: _authOptions(auth));
  }
}

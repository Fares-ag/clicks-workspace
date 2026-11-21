import 'dart:io' show Platform;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;

import '../config/app_config.dart';
import '../helper/action_errors.dart';
import '../helper/cache_helper.dart';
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
        onResponse: (response, handler) async {
          if (isSessionExpired(response.statusCode, response.requestOptions)) {
            await CacheHelper.clear();
            onUnauthorized?.call();
          }
          return handler.next(response);
        },
        onError: (error, handler) async {
          if (isSessionExpired(
            error.response?.statusCode,
            error.requestOptions,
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
  static bool isSessionExpired(int? statusCode, RequestOptions request) {
    return statusCode == 401 && request.headers['Authorization'] != null;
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

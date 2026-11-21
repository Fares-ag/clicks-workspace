import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Stands in for the server: records every request and answers from [answer].
class FakeApi implements HttpClientAdapter {
  FakeApi(this.answer);

  ResponseBody Function(RequestOptions request) answer;
  final List<RequestOptions> requests = [];

  /// The requests sent to a path ending in [path].
  List<RequestOptions> to(String path) =>
      requests.where((r) => r.path.endsWith(path)).toList();

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return answer(options);
  }

  @override
  void close({bool force = false}) {}
}

/// A JSON answer, as the API sends them.
ResponseBody json(int status, Object body) {
  return ResponseBody.fromString(
    jsonEncode(body),
    status,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}

/// A gateway error page: not JSON, as a 502 from the hosting layer is.
ResponseBody htmlPage(int status) {
  return ResponseBody.fromString(
    '<html><body><h1>$status Bad Gateway</h1></body></html>',
    status,
    headers: {
      Headers.contentTypeHeader: ['text/html'],
    },
  );
}

/// Sets up the app's storage and API client against [api]. [prefs] is what
/// the phone has saved; [token] signs the technician in.
Future<void> startFakeApi(
  FakeApi api, {
  Map<String, Object> prefs = const {},
  String? token,
}) async {
  SharedPreferences.setMockInitialValues(prefs);
  FlutterSecureStorage.setMockInitialValues({
    if (token != null) CacheHelper.authTokenKey: token,
  });
  await CacheHelper.init();
  DioHelper.init();
  DioHelper.dio.httpClientAdapter = api;
  DioHelper.onUnauthorized = null;
}

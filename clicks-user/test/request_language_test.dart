// Every request tells the server which language the app is showing, so the
// text message with a code is written in it (it was English only).
import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';

class _Recorder implements HttpClientAdapter {
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return ResponseBody.fromString(jsonEncode(const {'ok': true}), 200, headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    });
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  tearDown(() => Intl.defaultLocale = null);

  test('the language is sent with each request and follows the app', () async {
    DioHelper.init();
    final server = _Recorder();
    DioHelper.dio.httpClientAdapter = server;

    Intl.defaultLocale = 'ar';
    await DioHelper.postData(
      url: '/api/customers/login/otp/send',
      auth: false,
      data: {'phone_number': '+97455512345'},
    );
    // The customer switches language while the app is open.
    Intl.defaultLocale = 'en';
    await DioHelper.getData(url: '/api/config/public', auth: false);

    expect(server.requests[0].headers['Accept-Language'], 'ar');
    expect(server.requests[1].headers['Accept-Language'], 'en');
  });
}

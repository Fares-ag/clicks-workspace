import 'dart:convert';

import 'package:clicks_user/core/api/auth_session.dart';
import 'package:clicks_user/core/sos_services/once_per_connection.dart';
import 'package:flutter_test/flutter_test.dart';

String _jwt(Map<String, dynamic> payload) {
  String part(Object o) => base64Url.encode(utf8.encode(jsonEncode(o))).replaceAll('=', '');
  return '${part({'alg': 'HS256', 'typ': 'JWT'})}.${part(payload)}.signature';
}

void main() {
  group('OncePerConnection (P1-i: one register per reconnect)', () {
    test('onConnect + onReconnect for the same socket id run once', () {
      final once = OncePerConnection();
      expect(once.first('sock-1'), isTrue); // onConnect
      expect(once.first('sock-1'), isFalse); // onReconnect, same connection
    });

    test('a new connection (new socket id) runs again', () {
      final once = OncePerConnection();
      expect(once.first('sock-1'), isTrue);
      expect(once.first('sock-2'), isTrue);
      expect(once.first('sock-2'), isFalse);
    });

    test('reset() after rebuilding the socket allows the same id again', () {
      final once = OncePerConnection();
      expect(once.first('sock-1'), isTrue);
      once.reset();
      expect(once.first('sock-1'), isTrue);
    });

    test('a missing id never blocks the action', () {
      final once = OncePerConnection();
      expect(once.first(null), isTrue);
      expect(once.first(null), isTrue);
    });
  });

  group('AuthSession.tokenUserId (P1-i: cold-start socket connect)', () {
    test('reads the id claim the server signs', () {
      final token = _jwt({'id': '64f0c0ffee', 'role': 'customer', 'exp': 4102444800});
      expect(AuthSession.tokenUserId(token), '64f0c0ffee');
    });

    test('null for a missing, malformed or id-less token', () {
      expect(AuthSession.tokenUserId(null), isNull);
      expect(AuthSession.tokenUserId(''), isNull);
      expect(AuthSession.tokenUserId('not-a-jwt'), isNull);
      expect(AuthSession.tokenUserId(_jwt({'role': 'customer'})), isNull);
    });

    test('tokenExpiry still works after the payload refactor', () {
      final token = _jwt({'id': 'x', 'exp': 4102444800});
      expect(AuthSession.tokenExpiry(token)!.toUtc().year, 2100);
    });
  });
}

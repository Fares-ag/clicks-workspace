import 'package:clicks_technician/core/sos_services/once_per_connection.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('OncePerConnection (P1-j: one register per reconnect)', () {
    test('onConnect + onReconnect for one connection run the ready work once', () {
      final once = OncePerConnection();
      expect(once.first('sock-1'), isTrue);
      expect(once.first('sock-1'), isFalse);
    });

    test('the next connection (new socket id) runs it again', () {
      final once = OncePerConnection();
      expect(once.first('sock-1'), isTrue);
      expect(once.first('sock-2'), isTrue);
    });

    test('reset() on socket rebuild and a null id never block it', () {
      final once = OncePerConnection();
      expect(once.first('sock-1'), isTrue);
      once.reset();
      expect(once.first('sock-1'), isTrue);
      expect(once.first(null), isTrue);
    });
  });
}

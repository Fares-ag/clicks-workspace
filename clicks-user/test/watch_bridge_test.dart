import 'package:clicks_user/core/services/watch_bridge.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  const base = 'https://api.example.test';

  test(
    'a signed-in customer hands token, base_url and language to the watch',
    () {
      expect(
        WatchBridge.sessionArgs(token: 'tok', baseUrl: base, arabic: false),
        {'token': 'tok', 'base_url': base, 'language': 'en'},
      );
    },
  );

  test('the watch follows the app language, not the phone language', () {
    expect(
      WatchBridge.sessionArgs(
        token: 'tok',
        baseUrl: base,
        arabic: true,
      )?['language'],
      'ar',
    );
  });

  test('no token means clearSession', () {
    expect(
      WatchBridge.sessionArgs(token: null, baseUrl: base, arabic: false),
      isNull,
    );
    expect(
      WatchBridge.sessionArgs(token: '', baseUrl: base, arabic: false),
      isNull,
    );
  });
}

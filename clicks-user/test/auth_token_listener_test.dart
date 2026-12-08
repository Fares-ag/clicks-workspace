import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The watch and the car follow the sign-in through
/// [CacheHelper.onAuthTokenChanged] (one hook for Wear OS, Apple Watch and
/// CarPlay).
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final told = <String?>[];

  setUp(() async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await CacheHelper.init();
    told.clear();
    CacheHelper.onAuthTokenChanged = told.add;
  });

  tearDown(() {
    CacheHelper.onAuthTokenChanged = null;
    CacheHelper.authTokenUnreadable = false;
  });

  test('sign-in, renewal and sign-out are told once each', () async {
    await CacheHelper.secureWrite(CacheHelper.authTokenKey, 'a');
    await CacheHelper.secureWrite(CacheHelper.authTokenKey, 'a');
    await CacheHelper.secureWrite(CacheHelper.authTokenKey, 'b');
    await CacheHelper.clear();
    expect(told, ['a', 'b', null]);
  });

  test('a sign-out after a start with the phone locked is still told', () async {
    // The token could not be read at start: nothing cached, not signed out.
    CacheHelper.authTokenUnreadable = true;
    await CacheHelper.secureDelete(CacheHelper.authTokenKey);
    expect(told, [null]);
    expect(CacheHelper.authTokenUnreadable, isFalse);
  });

  test('reading nothing after a locked start is not a sign-out', () async {
    CacheHelper.authTokenUnreadable = true;
    await CacheHelper.secureRead(CacheHelper.authTokenKey);
    expect(told, isEmpty);
  });
}

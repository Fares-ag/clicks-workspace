import 'package:flutter_test/flutter_test.dart';

import 'package:clicks_admin/core/auth/staff_countries.dart';
import 'package:clicks_admin/core/helper/cache_helper.dart';
import 'package:clicks_admin/core/helper/phone_utils.dart';

void main() {
  test('a stored Qatar number opens as +974 and 8 local digits', () {
    expect(countryCodeFromPhone('+97455123456'), '+974');
    expect(toLocalDigits('+97455123456', '+974'), '55123456');
    expect(toE164('55123456', '+974'), '+97455123456');
  });

  test('a local number with no prefix stays on the default prefix', () {
    expect(countryCodeFromPhone('55123456'), '+974');
  });

  test('Gulf prefixes are recognised', () {
    expect(countryCodeFromPhone('+971501234567'), '+971');
    expect(countryCodeFromPhone('00966501234567'), '+966');
  });

  test('a foreign number opens as Other and keeps all its digits', () {
    expect(countryCodeFromPhone('+447700900123'), otherCountryCode);
    final entry = parsePhoneEntry('+44 7700 900123');
    expect(entry.countryCode, otherCountryCode);
    expect(entry.local, '447700900123');
    expect(toE164(entry.local, entry.countryCode), '+447700900123');
  });

  test('pasting a full Qatar number splits prefix and local part', () {
    final entry = parsePhoneEntry('+974 5512 3456', '+971');
    expect(entry.countryCode, '+974');
    expect(entry.local, '55123456');
  });

  test('a new phone box starts on the chosen country\'s code', () {
    addTearDown(() {
      CacheHelper.debugUserProfile = null;
      CacheHelper.debugChosenCountry = null;
    });
    expect(phoneDefaultCode(), '+974');
    CacheHelper.debugUserProfile = {
      StaffCountries.profileKey: [
        {'code': 'QA', 'role': 'Admin'},
        {'code': 'EG', 'role': 'Job Dispatcher'},
        {'code': 'JO', 'role': 'Admin'},
      ],
    };
    CacheHelper.debugChosenCountry = 'EG';
    expect(phoneDefaultCode(), '+20');
    // A country the phone boxes do not know yet keeps +974.
    CacheHelper.debugChosenCountry = 'JO';
    expect(phoneDefaultCode(), '+974');
  });

  test('validation follows the length of each country', () {
    expect(isValidLocalPhone('55123456', '+974'), isTrue);
    expect(isValidLocalPhone('5512345', '+974'), isFalse);
    expect(isValidLocalPhone('551234567', '+974'), isFalse);
    expect(isValidLocalPhone('55a23456', '+974'), isFalse);
    expect(isValidLocalPhone('447700900123', otherCountryCode), isTrue);
    expect(isValidLocalPhone('047700900123', otherCountryCode), isFalse);
  });
}

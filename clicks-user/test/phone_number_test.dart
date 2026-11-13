import 'package:clicks_user/core/helper/phone_number.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('composePhone', () {
    test('Qatar local number with the default country', () {
      expect(composePhone('55512345', '+974'), '+97455512345');
      expect(composePhone(' 5551 2345 ', '+974'), '+97455512345');
    });

    test('Qatar number typed with its country code is not doubled', () {
      expect(composePhone('97455512345', '+974'), '+97455512345');
      expect(composePhone('+974 5551 2345', '+974'), '+97455512345');
      expect(composePhone('0097455512345', '+974'), '+97455512345');
    });

    test('international number with the picked country; a leading 0 is dropped', () {
      expect(composePhone('7700 900123', '+44'), '+447700900123');
      expect(composePhone('07700 900123', '+44'), '+447700900123');
      expect(composePhone('(300) 123-4567', '+92'), '+923001234567');
    });

    test('a number typed with + or 00 ignores the picker', () {
      expect(composePhone('+44 7700 900123', '+974'), '+447700900123');
      expect(composePhone('0044 7700 900123', '+974'), '+447700900123');
    });

    test('empty input stays empty', () {
      expect(composePhone('', '+974'), '');
      expect(composePhone('   ', '+44'), '');
    });
  });

  group('isValidPhone', () {
    test('Qatar numbers are exactly 8 digits', () {
      expect(isValidPhone('+97455512345'), isTrue);
      expect(isValidPhone('+9745551234'), isFalse);
      expect(isValidPhone('+974555123456'), isFalse);
    });

    test('other countries: 8 to 15 digits, no leading zero', () {
      expect(isValidPhone('+447700900123'), isTrue);
      expect(isValidPhone('+12025550123'), isTrue);
      expect(isValidPhone('+4477'), isFalse);
      expect(isValidPhone('+0447700900123'), isFalse);
      expect(isValidPhone('447700900123'), isFalse);
      expect(isValidPhone('+1234567890123456'), isFalse);
    });
  });

  group('PhoneCountry', () {
    test('parses the server entry and builds a flag', () {
      final c = PhoneCountry.fromJson({'dial_code': '+44', 'iso': 'gb', 'name': 'United Kingdom'})!;
      expect(c.dialCode, '+44');
      expect(c.iso, 'GB');
      expect(c.name, 'United Kingdom');
      expect(c.flag, '🇬🇧');
      expect(PhoneCountry.qatar.flag, '🇶🇦');
    });

    test('rejects entries without a usable dial code', () {
      expect(PhoneCountry.fromJson(null), isNull);
      expect(PhoneCountry.fromJson({'name': 'Nowhere'}), isNull);
      expect(PhoneCountry.fromJson({'dial_code': '44'}), isNull);
      expect(PhoneCountry.fromJson({'dial_code': '+'}), isNull);
    });

    test('an entry without an ISO code has no flag', () {
      expect(PhoneCountry.fromJson({'dial_code': '+999', 'iso': '', 'name': 'x'})!.flag, '');
    });
  });

  group('lists', () {
    const countries = [
      PhoneCountry.qatar,
      PhoneCountry(dialCode: '+44', iso: 'GB', name: 'United Kingdom'),
      PhoneCountry(dialCode: '+971', iso: 'AE', name: 'United Arab Emirates'),
      PhoneCountry(dialCode: '+1', iso: 'US', name: 'United States / Canada'),
    ];

    test('search by name, ISO code or dial code', () {
      expect(filterPhoneCountries(countries, 'united').map((c) => c.iso), ['GB', 'AE', 'US']);
      expect(filterPhoneCountries(countries, 'ae').map((c) => c.iso), ['AE']);
      expect(filterPhoneCountries(countries, '+97').map((c) => c.iso), ['QA', 'AE']);
      expect(filterPhoneCountries(countries, '').length, 4);
    });

    test('finds the country of a full number', () {
      expect(countryOfPhone('+97455512345', countries)?.iso, 'QA');
      expect(countryOfPhone('+971501234567', countries)?.iso, 'AE');
      expect(countryOfPhone('+12025550123', countries)?.iso, 'US');
      expect(countryOfPhone('+33612345678', countries), isNull);
    });
  });
}

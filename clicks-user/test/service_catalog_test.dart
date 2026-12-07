// The admin's list of services (App Settings) as the app reads it from the
// public config, and the names it gives other screens.
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/config/service_catalog.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  tearDown(PublicConfig.resetServiceBookingForTests);

  group('ServiceCatalogEntry.fromJson', () {
    test('reads names, short lines, group and switches', () {
      final entry =
          ServiceCatalogEntry.fromJson({
            'type': 'Engine Detailing',
            'enabled': true,
            'allow_now': false,
            'group': 'wash',
            'name_en': 'Engine Detailing',
            'name_ar': 'تنظيف المحرك',
            'desc_en': 'A clean engine bay',
            'desc_ar': 'تنظيف حجرة المحرك',
            'photo_url': null,
            'custom': true,
          }, apiBase: 'https://api.test')!;
      expect(entry.allowNow, isFalse);
      expect(entry.group, 'wash');
      expect(entry.name(arabic: true), 'تنظيف المحرك');
      expect(entry.name(arabic: false), 'Engine Detailing');
      expect(entry.description(arabic: true), 'تنظيف حجرة المحرك');
      expect(entry.photoUrl, isNull);
      expect(entry.custom, isTrue);
    });

    test('joins a photo path to the server address', () {
      ServiceCatalogEntry? photo(String url, String base) =>
          ServiceCatalogEntry.fromJson({
            'type': 'Oil Change',
            'name_en': 'Oil',
            'photo_url': url,
          }, apiBase: base);
      expect(
        photo('/api/config/service-photos/abc', 'https://api.test')!.photoUrl,
        'https://api.test/api/config/service-photos/abc',
      );
      expect(
        photo('/api/config/service-photos/abc', 'https://api.test/')!.photoUrl,
        'https://api.test/api/config/service-photos/abc',
      );
      expect(
        photo('https://cdn.test/a.jpg', 'x')!.photoUrl,
        'https://cdn.test/a.jpg',
      );
      expect(photo('nonsense', 'x')!.photoUrl, isNull);
    });

    test('a name missing in one language falls back to the other', () {
      final entry =
          ServiceCatalogEntry.fromJson({
            'type': 'Valet',
            'name_en': 'Valet',
          }, apiBase: 'x')!;
      expect(entry.name(arabic: true), 'Valet');
    });

    test('an older server (no names) gives no entry', () {
      expect(
        ServiceCatalogEntry.fromJson({
          'type': 'Oil Change',
          'enabled': true,
        }, apiBase: 'x'),
        isNull,
      );
    });
  });

  test('an older server leaves the list empty; a newer one fills it', () {
    PublicConfig.applyServiceBooking({
      'services': [
        {'type': 'Oil Change', 'enabled': false, 'allow_now': true},
      ],
    });
    expect(PublicConfig.serviceCatalog, isEmpty);
    expect(PublicConfig.serviceEnabled('Oil Change'), isFalse);

    PublicConfig.applyServiceBooking({
      'services': [
        {'type': 'Oil Change', 'name_en': 'Oil Service', 'enabled': true},
      ],
    });
    expect(PublicConfig.serviceCatalog, hasLength(1));
    expect(PublicConfig.serviceEntry('oil change')?.nameEn, 'Oil Service');
  });

  test("other screens use the admin's name for a service", () {
    PublicConfig.applyServiceBooking({
      'services': [
        {
          'type': 'Engine Detailing',
          'name_en': 'Engine Detailing',
          'name_ar': 'تنظيف المحرك',
        },
      ],
    });
    // The tests run in English.
    expect(serviceTypeLabel('Engine Detailing'), 'Engine Detailing');
    expect(serviceTypeLabel('engine detailing'), 'Engine Detailing');
  });
}

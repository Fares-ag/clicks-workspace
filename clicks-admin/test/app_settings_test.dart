import 'package:clicks_admin/features/app_settings/settings_form.dart';
import 'package:flutter_test/flutter_test.dart';

AreaRow _row({
  String id = 'qa',
  String name = 'Qatar',
  String country = 'QA',
  bool sos = true,
  bool services = true,
  Map<String, String>? bounds,
}) => AreaRow(
  id: id,
  name: name,
  country: country,
  sos: sos,
  services: services,
  bounds:
      bounds ??
      {'minLat': '24.4', 'maxLat': '26.4', 'minLng': '50.6', 'maxLng': '51.75'},
);

void main() {
  group('phone countries', () {
    test('mode of a policy', () {
      expect(phoneModeOf({'mode': 'all'}), 'all');
      expect(
        phoneModeOf({
          'mode': 'list',
          'codes': ['+974'],
        }),
        'qatar',
      );
      expect(
        phoneModeOf({
          'mode': 'list',
          'codes': ['+974', '+91'],
        }),
        'list',
      );
    });

    test('payloads', () {
      expect(phonePolicyPayload('all', ['+91']), {'mode': 'all'});
      expect(phonePolicyPayload('qatar', ['+91']), {
        'mode': 'list',
        'codes': ['+974'],
      });
      expect(phonePolicyPayload('list', ['+91', '+91', '+44']), {
        'mode': 'list',
        'codes': ['+91', '+44'],
      });
      expect(validatePhonePolicy('list', []), isNotEmpty);
    });

    test('search by name, iso and code', () {
      const countries = [
        DialCountry('+974', 'QA', 'Qatar'),
        DialCountry('+91', 'IN', 'India'),
      ];
      expect(filterCountries(countries, 'ind').single.iso, 'IN');
      expect(filterCountries(countries, 'qa').single.iso, 'QA');
      expect(filterCountries(countries, '+97').single.iso, 'QA');
      expect(filterCountries(countries, ''), hasLength(2));
    });
  });

  group('service areas', () {
    test('validation matches the server', () {
      expect(validateAreas([]), isNotEmpty);
      expect(validateAreas([_row()]), isEmpty);
      expect(
        validateAreas([
          _row(
            bounds: {
              'minLat': '26',
              'maxLat': '25',
              'minLng': '50',
              'maxLng': '51',
            },
          ),
        ]).single,
        contains('south must be below north'),
      );
      expect(
        validateAreas([_row(country: 'QAT')]).single,
        contains('2-letter'),
      );
      expect(validateAreas([_row(), _row()]).single, contains('share the id'));
      expect(
        validateAreas([
          _row(
            bounds: {'minLat': '', 'maxLat': '1', 'minLng': '1', 'maxLng': '2'},
          ),
        ]).single,
        contains('four boundaries'),
      );
    });

    test('new areas get unique ids and start switched off', () {
      final rows = [_row()];
      final added = newAreaRow({
        'id': 'qa',
        'name': 'Qatar',
        'country': 'QA',
      }, rows);
      expect(added.id, 'qa-2');
      expect(added.sos, isFalse);
      expect(added.services, isFalse);
      expect(newAreaRow(null, rows).id, 'area');
    });

    test('payload numbers and change summary', () {
      final before = [
        {
          'id': 'qa',
          'name': 'Qatar',
          'country': 'QA',
          'sos': true,
          'services': true,
          'bounds': {
            'minLat': 24.4,
            'maxLat': 26.4,
            'minLng': 50.6,
            'maxLng': 51.75,
          },
        },
      ];
      final unchanged = areasPayload([_row()]);
      expect(unchanged.single['bounds'], {
        'minLat': 24.4,
        'maxLat': 26.4,
        'minLng': 50.6,
        'maxLng': 51.75,
      });
      expect(describeAreaChanges(before, unchanged), isEmpty);

      final changed = areasPayload([
        _row(sos: false),
        _row(
          id: 'sa',
          name: 'Saudi Arabia',
          country: 'sa',
          sos: false,
          services: false,
        ),
      ]);
      expect(changed[1]['country'], 'SA');
      final lines = describeAreaChanges(before, changed);
      expect(lines, contains('Qatar: SOS on → off'));
      expect(lines.any((l) => l.startsWith('Add area "Saudi Arabia"')), isTrue);
      expect(describeAreaChanges(before, []), ['Remove area "Qatar"']);
      expect(sosOffEverywhere([_row(sos: false)]), isTrue);
    });

    test('map link points at the middle', () {
      expect(
        areaMapUrl(_row()),
        'https://www.google.com/maps/@25.4000,51.1750,9z',
      );
      expect(
        areaMapUrl(
          _row(
            bounds: {'minLat': '', 'maxLat': '', 'minLng': '', 'maxLng': ''},
          ),
        ),
        isNull,
      );
    });
  });

  group('support numbers', () {
    test('tidy and parse', () {
      expect(tidyPhone('7091 9191'), '+97470919191');
      expect(tidyPhone('00447700900123'), '+447700900123');
      expect(parsePhoneLines('70919191\n+974 7091 9191, +44 7700 900123'), [
        '+97470919191',
        '+447700900123',
      ]);
      expect(validateSupportNumbers('123', ''), isNotEmpty);
      expect(validateSupportNumbers('', '70919191'), isEmpty);
    });

    test('blank clears; summary says what changes', () {
      final body = supportNumbersPayload('', '');
      expect(body, {'support_phone': null, 'oncall_phones': null});
      final support = {'value': '+97470090118', 'source': 'admin'};
      final oncall = {'value': <String>[], 'source': 'none'};
      expect(
        describeNumberChanges(support, oncall, body).single,
        startsWith('Support number: remove'),
      );
      final same = supportNumbersPayload('+974 7009 0118', '');
      expect(describeNumberChanges(support, oncall, same), isEmpty);
    });
  });

  group('service bookings', () {
    final value = {
      'services': [
        {'type': 'Oil Change', 'enabled': true, 'allow_now': true},
        {'type': 'Car Tinting', 'enabled': true, 'allow_now': false},
      ],
      'slot_capacity': 0,
      'unanswered_minutes': 10,
      'reminder_minutes': 60,
    };

    test('round trip and checks', () {
      final form = bookingToForm(value);
      expect(validateBooking(form), isEmpty);
      expect(bookingPayload(form), value);
      expect(describeBookingChanges(value, bookingPayload(form)), isEmpty);

      form.services.first.enabled = false;
      form.numbers['reminder_minutes'] = '2000';
      expect(validateBooking(form).single, contains('reminder'));
      form.numbers['reminder_minutes'] = '30';
      final lines = describeBookingChanges(value, bookingPayload(form));
      expect(lines, contains('Oil Change: offered in the app on → off'));
      expect(lines, contains('Minutes before the reminder: 60 → 30'));

      for (final s in form.services) {
        s.enabled = false;
      }
      expect(
        validateBooking(form),
        contains('At least one service must stay on'),
      );
    });
  });
}

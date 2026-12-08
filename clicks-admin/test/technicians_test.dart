import 'package:clicks_admin/features/technicians/technician_api.dart';
import 'package:clicks_admin/features/vehicles/vehicle_api.dart';
import 'package:clicks_admin/features/vehicles/vehicle_makes_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('names and vehicle labels', () {
    expect(
      techName({'firstName': 'Khalid', 'lastName': 'Hassan'}),
      'Khalid Hassan',
    );
    expect(techName({}), 'Technician');
    expect(
      vehicleLabel({
        'plateNumber': '12345',
        'model': {'modelName': 'Camry'},
      }),
      'Camry - 12345',
    );
    expect(
      vehicleTitle({
        'make': {'makeName': 'Toyota'},
        'model': {'modelName': 'Hilux'},
      }),
      'Toyota Hilux',
    );
  });

  test('expiry days and validity', () {
    expect(dayOf('2026-12-31T00:00:00.000Z'), '2026-12-31');
    expect(dayOf(null), '');
    final now = DateTime(2026, 12, 5, 15);
    expect(stillValid('2026-12-05T00:00:00.000Z', now: now), isTrue);
    expect(stillValid('2026-12-04T00:00:00.000Z', now: now), isFalse);
    expect(stillValid(null, now: now), isFalse);
  });

  test('money', () {
    expect(qr(1250), 'QR 1,250');
    expect(qr(12.5), 'QR 12.5');
    expect(amountOf('QR -200'), -200);
    expect(amountOf('EGP 1,200'), 1200);
    expect(amountOf(null), isNull);
  });

  test('password rule as the website', () {
    expect(strongPassword('Sanad@2026'), isTrue);
    expect(strongPassword('short1!'), isFalse);
    expect(strongPassword('nodigits!!'), isFalse);
    expect(strongPassword('nospecial12'), isFalse);
  });

  test('makes joined with their models', () {
    final rows = combineMakesAndModels(
      [
        {'_id': 'm1', 'makeName': 'Toyota'},
        {'_id': 'm2', 'makeName': 'Kia'},
      ],
      [
        {'_id': 'a', 'makeId': 'm1', 'modelName': 'Camry'},
        {'_id': 'b', 'makeId': 'm1', 'modelName': 'Hilux'},
      ],
    );
    expect(rows.map((r) => '${r.make}/${r.model}').toList(), [
      'Toyota/Camry',
      'Toyota/Hilux',
      'Kia/',
    ]);
    expect(rows.last.modelId, isNull);
  });
}

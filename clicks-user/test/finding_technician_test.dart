import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/finding_technician_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('elapsed time stays readable past a minute', () {
    expect(formatFindingElapsed(Duration.zero), '0:00');
    expect(formatFindingElapsed(const Duration(seconds: 9)), '0:09');
    expect(formatFindingElapsed(const Duration(seconds: 84)), '1:24');
  });

  test('the still-connecting prompt appears after the wait or in high demand', () {
    expect(
      showFindingCallPrimary(waitedLongEnough: false, highDemand: false),
      isFalse,
    );
    expect(
      showFindingCallPrimary(waitedLongEnough: true, highDemand: false),
      isTrue,
    );
    expect(
      showFindingCallPrimary(waitedLongEnough: false, highDemand: true),
      isTrue,
    );
    expect(
      SosCubit.contactCountdownSeconds,
      60,
    );
  });

  test('job context prefers a plate and a real address over raw coordinates', () {
    expect(
      vehicleLineFromJob({
        'vehicleMake': 'Toyota',
        'vehicleModel': 'Land Cruiser',
        'licensePlate': '123456',
      }),
      'Toyota Land Cruiser · 123456',
    );
    expect(
      vehicleLineFromJob({
        'customer_vehicle_id': {
          'vehicle_make': {'makeName': 'Nissan'},
          'vehicle_model': {'modelName': 'Patrol'},
          'year': 2021,
          'plate_number': '55555',
        },
      }),
      'Nissan Patrol 2021 · 55555',
    );
  });
}

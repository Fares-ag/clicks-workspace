import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/services/car_bridge.dart';
import 'package:clicks_user/core/services/sos_live_activity.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('CarBridge on an iPhone', () {
    const channel = MethodChannel('sanad/car');
    final calls = <String>[];
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;

    setUp(() {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      calls.clear();
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call.method);
        return null;
      });
    });

    tearDown(() {
      messenger.setMockMethodCallHandler(channel, null);
      CacheHelper.authTokenUnreadable = false;
      debugDefaultTargetPlatformOverride = null;
    });

    test('a token the locked phone would not hand over keeps the car in, '
        'a real sign-out still clears it', () async {
      // App started while the phone was locked: no token, but not signed out.
      CacheHelper.authTokenUnreadable = true;
      CarBridge.instance.sync(force: true);
      await Future<void>.delayed(Duration.zero);
      expect(calls, isNot(contains('clear')));

      CacheHelper.authTokenUnreadable = false;
      CarBridge.instance.sync(force: true);
      await Future<void>.delayed(Duration.zero);
      expect(calls, contains('clear'));
    });
  });

  group('CarBridge', () {
    test('a car is its model and plate', () {
      final car = CarResponseModel(
        sId: 'c1',
        vehicleMake: VehicleMake(makeName: 'Toyota'),
        vehicleModel: VehicleModel(modelName: 'Land Cruiser'),
        plateNumber: ' 123456 ',
      );
      expect(CarBridge.carArgs(car, isDefault: true), {
        'id': 'c1',
        'name': 'Land Cruiser',
        'plate': '123456',
        'default': true,
      });
    });

    test('without a model the make is used', () {
      final car = CarResponseModel(
        sId: 'c2',
        vehicleMake: VehicleMake(makeName: 'Nissan'),
      );
      expect(CarBridge.carArgs(car, isDefault: false)['name'], 'Nissan');
    });

    test('signed out sends nothing to share', () {
      expect(
        CarBridge.stateArgs(
          token: null,
          baseUrl: 'https://x',
          arabic: false,
          supportPhone: '',
          cars: const [],
        ),
        isNull,
      );
    });

    test('signed in shares token, address, language, phone and cars', () {
      final args = CarBridge.stateArgs(
        token: 't',
        baseUrl: 'https://x',
        arabic: true,
        supportPhone: '+97412345678',
        cars: const [
          {'id': 'c1', 'name': 'Patrol', 'plate': '1', 'default': true},
        ],
      )!;
      expect(args['token'], 't');
      expect(args['base_url'], 'https://x');
      expect(args['language'], 'ar');
      expect(args['support_phone'], '+97412345678');
      expect((args['cars'] as List).length, 1);
    });
  });

  group('SosLiveActivity', () {
    test('cubit states map to the server stages', () {
      expect(SosLiveActivity.stageFor(SosCreated('s')), 'finding');
      expect(SosLiveActivity.stageFor(JobReassigning('j')), 'finding');
      expect(SosLiveActivity.stageFor(TechnicianAssigned({}, 'j')), 'onTheWay');
      expect(
        SosLiveActivity.stageFor(TechnicianEnRoute('j', '', {})),
        'onTheWay',
      );
      expect(SosLiveActivity.stageFor(TechnicianArrived('j', '')), 'arrived');
      expect(SosLiveActivity.stageFor(JobStarted('j', '')), 'arrived');
      expect(
        SosLiveActivity.stageFor(JobCompleted('j', 0, null, null)),
        'done',
      );
      expect(SosLiveActivity.stageFor(SosCancelled()), 'cancelled');
      expect(SosLiveActivity.stageFor(JobCancelled('j')), 'cancelled');
      expect(SosLiveActivity.stageFor(SosClosed('s')), 'closed');
      expect(SosLiveActivity.stageFor(SosLoading()), isNull);
      expect(SosLiveActivity.stageFor(SosInitial()), isNull);
    });

    test('first name is the first word', () {
      expect(SosLiveActivity.firstNameOf({'name': 'Ahmed Ali'}), 'Ahmed');
      expect(SosLiveActivity.firstNameOf({'firstName': 'Sara'}), 'Sara');
      expect(SosLiveActivity.firstNameOf({}), isNull);
      expect(SosLiveActivity.firstNameOf(null), isNull);
    });

    test('ETA is straight line at 40 km/h, at least one minute', () {
      expect(SosLiveActivity.etaMinutes(25.0, 51.0, 25.0, 51.0), 1);
      // About 11.1 km north: 17 minutes at 40 km/h.
      expect(SosLiveActivity.etaMinutes(25.0, 51.0, 25.1, 51.0), 17);
    });
  });
}

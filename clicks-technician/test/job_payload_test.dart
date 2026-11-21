import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:flutter_test/flutter_test.dart';

/// How the app reads a job as the server sends it: from a refresh, and from
/// the live "new job" event, which uses different field names.
void main() {
  late HomeCubit cubit;

  setUp(() {
    cubit = HomeCubit.detached();
    addTearDown(cubit.close);
  });

  group('price', () {
    test('a number, a numeric string, or nothing', () {
      cubit.activeJob = {'_id': 'a', 'price': 150};
      expect(cubit.jobPrice, 150);
      cubit.activeJob = {'_id': 'a', 'price': '149.5'};
      expect(cubit.jobPrice, 149.5);
      cubit.activeJob = {'_id': 'a'};
      expect(cubit.jobPrice, isNull);
      cubit.activeJob = {'_id': 'a', 'price': 0};
      expect(cubit.jobPrice, 0);
    });
  });

  group('job id and stage', () {
    test('a refresh uses _id and job_status', () {
      cubit.activeJob = {'_id': 'abc', 'job_status': 'arrived'};
      expect(cubit.jobId, 'abc');
      expect(cubit.jobStatus, 'arrived');
    });

    test('the live event uses job_id and status', () {
      cubit.activeJob = {'job_id': 'xyz', 'status': 'assigned'};
      expect(cubit.jobId, 'xyz');
      expect(cubit.jobStatus, 'assigned');
    });
  });

  group('customer', () {
    test('the name and number typed on the job come first', () {
      cubit.activeJob = {
        'clientName': 'Ahmed Mohamed',
        'clientMobileNumber': '+97450000001',
        'customer_id': {'first_name': 'Other', 'phone_number': '+97455555555'},
      };
      expect(cubit.customerName, 'Ahmed Mohamed');
      expect(cubit.customerPhone, '+97450000001');
    });

    test('otherwise the customer account, then the live event shape', () {
      cubit.activeJob = {
        'customer_id': {
          'first_name': 'Sara',
          'last_name': 'Al-Kuwari',
          'phone_number': '+97455555555',
        },
      };
      expect(cubit.customerName, 'Sara Al-Kuwari');
      expect(cubit.customerPhone, '+97455555555');

      cubit.activeJob = {
        'customer': {'name': 'Khalid Hassan', 'phone': '+97466666666'},
      };
      expect(cubit.customerName, 'Khalid Hassan');
      expect(cubit.customerPhone, '+97466666666');
    });

    test('a job with no customer details still has a label', () {
      cubit.activeJob = {'_id': 'a'};
      expect(cubit.customerName, 'Customer');
      expect(cubit.customerPhone, '');
    });
  });

  group('location', () {
    test('map coordinates are stored longitude first', () {
      cubit.activeJob = {
        'locationCoordinates': {
          'type': 'Point',
          'coordinates': [51.531, 25.2854],
        },
      };
      final point = cubit.jobLatLng();
      expect(point?.lat, 25.2854);
      expect(point?.lng, 51.531);
    });

    test('a "lat, lng" text is read when there are no coordinates', () {
      cubit.activeJob = {'location': '25.2854, 51.531'};
      final point = cubit.jobLatLng();
      expect(point?.lat, 25.2854);
      expect(point?.lng, 51.531);
    });

    test('0,0 coordinates and a plain address give no point', () {
      cubit.activeJob = {
        'location': 'Al Sadd, Doha',
        'locationCoordinates': {
          'coordinates': [0, 0],
        },
      };
      expect(cubit.jobLatLng(), isNull);
      expect(cubit.jobLocation, 'Al Sadd, Doha');
    });

    test('no job', () {
      cubit.activeJob = null;
      expect(cubit.jobLatLng(), isNull);
      expect(cubit.jobLocation, 'Location not provided');
    });
  });

  test('an issue left empty reads as a general request', () {
    cubit.activeJob = {'_id': 'a', 'issue': ''};
    expect(cubit.jobIssue, isNotEmpty);
    cubit.activeJob = {'_id': 'a', 'issue': 'Flat tire'};
    expect(cubit.jobIssue, 'Flat tire');
  });
}

import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/date_labels.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/job_in_progress_screen.dart';
import 'package:clicks_user/features/settings/ui/view/settings_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('profileDisplayName (Settings showed "null null")', () {
    test('no profile yet gives an empty name, never "null"', () {
      expect(profileDisplayName(null, null), '');
    });

    test('joins what is known', () {
      expect(profileDisplayName('Sara', 'Ali'), 'Sara Ali');
      expect(profileDisplayName('Sara', null), 'Sara');
      expect(profileDisplayName(null, ' Ali '), 'Ali');
    });
  });

  group('welcomeWithoutName ("Welcome," with nothing after it)', () {
    test('drops a trailing Latin or Arabic comma', () {
      expect(welcomeWithoutName('Welcome,'), 'Welcome');
      expect(welcomeWithoutName('مرحباً،'), 'مرحباً');
      expect(welcomeWithoutName('Welcome'), 'Welcome');
    });
  });

  group('messageForThrown (no raw exception text on screen)', () {
    test('a network failure is never printed as a DioException', () {
      final error = DioException(
        requestOptions: RequestOptions(path: '/api/jobs'),
        type: DioExceptionType.connectionError,
        message: 'SocketException: Failed host lookup',
      );
      final shown = messageForThrown(error);
      expect(shown, isNot(contains('DioException')));
      expect(shown, isNot(contains('SocketException')));
    });

    test('a message our own code threw is shown as is', () {
      expect(messageForThrown('Please describe the issue.'),
          'Please describe the issue.');
    });

    test('anything else falls back to app copy, not toString()', () {
      final shown = messageForThrown(StateError('bad state: null check'));
      expect(shown, isNot(contains('bad state')));
    });
  });

  group('bookingThrownMessage', () {
    test('keeps the localized message of Exception(message)', () {
      expect(bookingThrownMessage(Exception('Outside our service area')),
          'Outside our service area');
    });

    test('translates a network failure instead of printing it', () {
      final error = DioException(
        requestOptions: RequestOptions(path: '/api/service-requests'),
        type: DioExceptionType.connectionTimeout,
      );
      expect(bookingThrownMessage(error), isNot(contains('DioException')));
    });
  });

  test('shortMonthName never throws and covers every month', () {
    for (var m = 1; m <= 12; m++) {
      expect(shortMonthName(m), isNotEmpty);
    }
    expect(shortMonthName(0), isNotEmpty);
    expect(shortMonthName(13), isNotEmpty);
  });

  test('SosConfirmLocation carries why the phone gave no location', () {
    final state = SosConfirmLocation(
      latitude: 25.2854,
      longitude: 51.5310,
      reliable: false,
      locationProblem: 'permission',
    );
    expect(state.locationProblem, 'permission');
    expect(
      SosConfirmLocation(latitude: 1, longitude: 2, reliable: true)
          .locationProblem,
      isNull,
    );
  });
}

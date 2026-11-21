import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:clicks_technician/features/status/ui/view/status_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

/// An applicant who was waiting or turned down was locked on this screen:
/// no way to sign out, the reason cut to one line, and a failed check looked
/// like "Pending" for good.
void main() {
  const saved = <String, Object>{
    'technician_phone': '+97455123456',
    'technician_name': 'Ali Hassan',
    'technician_email': 'ali@example.com',
    'application_status': 'Pending',
  };
  const longReason =
      'The driving licence photo is blurred and the expiry date cannot be read. '
      'The work permit is for a different employer. Please bring the original '
      'documents to the office so we can check them and open a new application.';

  late FakeApi api;
  late StatusCubit cubit;

  ResponseBody status(String value, {String reason = ''}) =>
      json(200, {'status': value, 'rejectionReason': reason});

  Future<void> openStatus(
    WidgetTester tester, {
    StatusType initial = StatusType.pending,
    Map<String, Object> prefs = saved,
  }) async {
    await startFakeApi(api, prefs: prefs, token: 'applicant-token');
    usePhoneScreen(tester);
    // Tests that leave the 15-second check running close the cubit
    // themselves, as leaving the screen does in the app. The close is not
    // waited for: it finishes only once the screen is gone.
    cubit = StatusCubit(initialStatus: initial);
    addTearDown(() {
      cubit.close();
    });
    await tester.pumpWidget(
      testApp(
        home: BlocProvider.value(value: cubit, child: const StatusScreen()),
        routes: {
          Routes.login: (_) => const Scaffold(body: Text('sign-in screen')),
          Routes.home: (_) => const Scaffold(body: Text('home screen')),
        },
      ),
    );
    await settle(tester);
  }

  int checks() => api.to(EndPoints.applicationStatus).length;

  setUpAll(loadAppFont);

  group('waiting for review', () {
    setUp(() => api = FakeApi((_) => status('Pending')));

    testWidgets('says what happens next and offers Sign out', (tester) async {
      await openStatus(tester);

      expect(find.text('Pending'), findsOneWidget);
      expect(
        find.text('We are reviewing your application. This screen updates by itself.'),
        findsOneWidget,
      );
      expect(find.text('Sign out'), findsOneWidget);
      cubit.close();
    });

    testWidgets('keeps checking every 15 seconds', (tester) async {
      await openStatus(tester);
      expect(checks(), 1);

      await tester.pump(const Duration(seconds: 45));
      expect(checks(), 4);
      cubit.close();
    });

    testWidgets('Sign out forgets the saved session and opens sign-in', (tester) async {
      await openStatus(tester);
      expect(CacheHelper.getAuthToken(), 'applicant-token');

      await tester.tap(find.text('Sign out'));
      // Up to 5 seconds are allowed for telling the server.
      for (var i = 0; i < 6; i += 1) {
        await tester.pump(const Duration(seconds: 1));
      }
      await routeChange(tester);

      expect(find.text('sign-in screen'), findsOneWidget);
      expect(find.text('Your Application'), findsNothing);
      expect(CacheHelper.getAuthToken(), isNull);
      expect(CacheHelper.get('technician_phone'), isNull);
      expect(CacheHelper.get('application_status'), isNull);

      // And nothing is asked of the server after that.
      final before = checks();
      await tester.pump(const Duration(seconds: 60));
      expect(checks(), before);
    });

    testWidgets('an approval opens the app without signing in again', (tester) async {
      await openStatus(tester);

      api.answer = (_) => status('Approved');
      await tester.pump(const Duration(seconds: 15));
      await settle(tester);
      await routeChange(tester);

      expect(find.text('home screen'), findsOneWidget);
      cubit.close();
    });
  });

  group('when the status cannot be read', () {
    testWidgets('an application the server does not know is said so, and checking stops', (tester) async {
      api = FakeApi((_) => json(404, {'error': 'Technician not found'}));
      await openStatus(tester);

      expect(find.text('We could not find your application. Sign out and sign in again.'), findsOneWidget);
      expect(find.textContaining('This screen updates by itself'), findsNothing);
      expect(find.text('Sign out'), findsOneWidget);

      await tester.pump(const Duration(seconds: 60));
      expect(checks(), 1);
    });

    testWidgets('a failed check is said so, and the next one clears it', (tester) async {
      api = FakeApi((_) => htmlPage(502));
      await openStatus(tester);
      expect(find.text("Can't check right now. We will try again shortly."), findsOneWidget);

      api.answer = (request) => throw DioException.connectionError(
            requestOptions: request,
            reason: 'Failed host lookup',
          );
      await tester.pump(const Duration(seconds: 15));
      await settle(tester);
      expect(find.text("Can't check right now. We will try again shortly."), findsOneWidget);

      api.answer = (_) => status('Pending');
      await tester.pump(const Duration(seconds: 15));
      await settle(tester);
      expect(
        find.text('We are reviewing your application. This screen updates by itself.'),
        findsOneWidget,
      );
      cubit.close();
    });

    testWidgets('with no saved number there is nothing to check', (tester) async {
      api = FakeApi((_) => status('Pending'));
      await openStatus(tester, prefs: const {});

      expect(find.text('We could not find your application. Sign out and sign in again.'), findsOneWidget);
      await tester.pump(const Duration(seconds: 60));
      expect(checks(), 0);
    });
  });

  group('turned down', () {
    setUp(() => api = FakeApi((_) => status('Rejected', reason: longReason)));

    testWidgets('the whole reason is shown, with what to do and Sign out', (tester) async {
      await openStatus(tester);

      expect(find.text('Rejected'), findsOneWidget);
      final reason = tester.widget<Text>(find.text(longReason));
      expect(reason.maxLines, isNull);
      final drawn = tester.renderObject<RenderParagraph>(find.text(longReason));
      expect(drawn.didExceedMaxLines, isFalse);
      expect(drawn.size.height, greaterThan(reason.style!.fontSize! * 3));

      expect(find.text('Please contact Sanad RSA support about your application.'), findsOneWidget);
      expect(find.text('Sign out'), findsOneWidget);
      // Reaching the button may need a scroll on a small phone.
      await tester.ensureVisible(find.text('Sign out'));
      await tester.pump();
      expect(tester.getRect(find.text('Sign out')).bottom, lessThanOrEqualTo(812));
    });

    testWidgets('checking stops once the application is rejected', (tester) async {
      await openStatus(tester);
      expect(checks(), 1);

      await tester.pump(const Duration(seconds: 120));
      expect(checks(), 1);
    });

    testWidgets('a rejection known at sign-in is checked once, then left alone', (tester) async {
      await openStatus(tester, initial: StatusType.rejected);

      expect(find.text(longReason), findsOneWidget);
      await tester.pump(const Duration(seconds: 120));
      expect(checks(), 1);
    });

    testWidgets('Sign out works from here too', (tester) async {
      await openStatus(tester);
      await tester.ensureVisible(find.text('Sign out'));
      await tester.pump();

      await tester.tap(find.text('Sign out'));
      for (var i = 0; i < 6; i += 1) {
        await tester.pump(const Duration(seconds: 1));
      }
      await routeChange(tester);

      expect(find.text('sign-in screen'), findsOneWidget);
      expect(CacheHelper.getAuthToken(), isNull);
    });
  });
}

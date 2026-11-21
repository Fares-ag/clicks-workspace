import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/view/forget_password_screen.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/register/ui/view/register_screen.dart';
import 'package:clicks_technician/features/auth/widgets/resend_code_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

/// "55 seconds remaining.." was fixed text and "Send Again." was not a
/// button. Both are real now.
void main() {
  Future<void> wait(WidgetTester tester, int seconds) async {
    for (var i = 0; i < seconds; i += 1) {
      await tester.pump(const Duration(seconds: 1));
    }
  }

  group('the countdown', () {
    late int asked;
    late bool accept;

    Future<void> show(WidgetTester tester) async {
      asked = 0;
      accept = true;
      await tester.pumpWidget(
        testApp(
          home: Scaffold(
            body: ResendCodeView(
              onResend: () async {
                asked += 1;
                return accept;
              },
            ),
          ),
        ),
      );
    }

    testWidgets('counts down a second at a time', (tester) async {
      await show(tester);
      expect(find.text('60 seconds remaining..'), findsOneWidget);

      await wait(tester, 1);
      expect(find.text('59 seconds remaining..'), findsOneWidget);

      await wait(tester, 58);
      expect(find.text('1 second remaining..'), findsOneWidget);

      await wait(tester, 1);
      expect(find.textContaining('remaining'), findsNothing);
    });

    testWidgets('"Send Again." does nothing until the countdown ends', (tester) async {
      await show(tester);

      await tester.tap(find.text('Send Again.'));
      await wait(tester, 30);
      await tester.tap(find.text('Send Again.'));
      await tester.pump();
      expect(asked, 0);

      await wait(tester, 30);
      await tester.tap(find.text('Send Again.'));
      await tester.pump();
      expect(asked, 1);
    });

    testWidgets('a new code restarts the countdown', (tester) async {
      await show(tester);
      await wait(tester, 60);

      await tester.tap(find.text('Send Again.'));
      await tester.pump();
      expect(find.text('60 seconds remaining..'), findsOneWidget);

      // Closed again while it counts.
      await tester.tap(find.text('Send Again.'));
      await tester.pump();
      expect(asked, 1);
    });

    testWidgets('a refusal leaves "Send Again." open to try once more', (tester) async {
      await show(tester);
      accept = false;
      await wait(tester, 60);

      await tester.tap(find.text('Send Again.'));
      await tester.pump();
      expect(find.textContaining('remaining'), findsNothing);

      await tester.tap(find.text('Send Again.'));
      await tester.pump();
      expect(asked, 2);
    });
  });

  group('sign-up', () {
    late FakeApi api;
    late RegisterCubit cubit;

    setUp(() async {
      api = FakeApi((_) => json(200, {'message': 'OTP sent'}));
      await startFakeApi(api);
    });

    Future<void> openCodeScreen(WidgetTester tester) async {
      cubit = RegisterCubit();
      addTearDown(cubit.close);
      await open(tester, BlocProvider.value(value: cubit, child: const RegisterScreen()));
      await tester.enterText(find.byType(TextFormField), '+974 5512 3456');
      await tester.pump();
      await tester.tap(find.text('Send OTP'));
      await settle(tester);
      expect(find.text('Enter OTP'), findsOneWidget);
    }

    testWidgets('"Send Again." asks for a code the same way the first send did', (tester) async {
      await openCodeScreen(tester);
      expect(api.to(EndPoints.sendOtp), hasLength(1));
      cubit.otpController.text = '123';

      await wait(tester, 60);
      await tester.tap(find.text('Send Again.'));
      await settle(tester);

      final sends = api.to(EndPoints.sendOtp);
      expect(sends, hasLength(2));
      expect(sends[0].data, {'phone': '+97455123456'});
      expect(sends[1].data, sends[0].data);
      expect(find.textContaining('seconds remaining..'), findsOneWidget);
      // The old code no longer works, so the half-typed one is cleared.
      expect(cubit.otpController.text, isEmpty);
      await closeMessages(tester);
    });

    testWidgets('the server\'s reason is shown when it refuses a fourth code', (tester) async {
      await openCodeScreen(tester);
      api.answer = (_) => json(429, {'error': 'Too many codes requested. Try again in an hour.'});

      await wait(tester, 60);
      await tester.tap(find.text('Send Again.'));
      await settle(tester);

      expect(find.text('Too many codes requested. Try again in an hour.'), findsOneWidget);
      expect(find.text('Enter OTP'), findsOneWidget);
      await closeMessages(tester);
    });

    testWidgets('a code typed in Arabic digits is sent as Western digits', (tester) async {
      await openCodeScreen(tester);
      cubit.otpController.text = '١٢٣٤٥٦';
      cubit.validateOTP();
      expect(cubit.stepOTPValid, isTrue);

      cubit.verifyOtp();
      await settle(tester);
      expect(api.to(EndPoints.verifyOtp).single.data, {'phone': '+97455123456', 'otp': '123456'});
    });
  });

  group('password reset', () {
    late FakeApi api;
    late ForgetPasswordCubit cubit;

    setUp(() async {
      api = FakeApi((_) => json(200, {'message': 'ok'}));
      await startFakeApi(api);
    });

    Future<void> openCodeScreen(WidgetTester tester) async {
      cubit = ForgetPasswordCubit();
      addTearDown(cubit.close);
      await open(tester, BlocProvider.value(value: cubit, child: const ForgetPasswordScreen()));
      await tester.enterText(find.byType(TextFormField), '55123456');
      await tester.pump();
      await tester.tap(find.text('Next'));
      await settle(tester);
      expect(find.text('Enter OTP'), findsOneWidget);
    }

    testWidgets('"Send Again." asks for a new reset code', (tester) async {
      await openCodeScreen(tester);

      await wait(tester, 60);
      await tester.tap(find.text('Send Again.'));
      await settle(tester);

      final sends = api.to(EndPoints.forgotPassword);
      expect(sends, hasLength(2));
      expect(sends[1].data, {'phone': '+97455123456'});
      expect(find.textContaining('seconds remaining..'), findsOneWidget);
      await closeMessages(tester);
    });

    testWidgets('a code that ran out on the new-password step can be replaced', (tester) async {
      await openCodeScreen(tester);
      cubit.otpController.text = '123456';
      cubit.verifyResetOtp();
      await settle(tester);
      expect(find.text('Please enter a new password.'), findsOneWidget);

      await tester.enterText(find.byType(TextFormField).first, 'Passw0rd!');
      await tester.enterText(find.byType(TextFormField).last, 'Passw0rd!');
      await tester.pump();

      // More than 10 minutes later the server no longer knows the code.
      api.answer = (request) => request.path.endsWith(EndPoints.resetPassword)
          ? json(400, {'error': 'Invalid or expired code'})
          : json(200, {'message': 'ok'});
      await tester.tap(find.text('Reset Password'));
      await settle(tester);
      await routeChange(tester);

      expect(find.text('Your code has expired. Send a new code to your phone?'), findsOneWidget);

      await tester.tap(find.text('Send new code'));
      await settle(tester);
      await routeChange(tester);

      expect(api.to(EndPoints.forgotPassword), hasLength(2));
      expect(find.text('Enter OTP'), findsOneWidget);
      expect(cubit.otpController.text, isEmpty);
      // Only the code has to be typed again.
      expect(cubit.passwordController.text, 'Passw0rd!');
      expect(cubit.confirmPasswordController.text, 'Passw0rd!');
      await closeMessages(tester);
    });
  });
}

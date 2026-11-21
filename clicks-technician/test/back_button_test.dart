import 'package:clicks_technician/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/view/forget_password_screen.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/register/ui/view/register_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/test_app.dart';

/// The phone's Back button used to close sign-up or password reset from any
/// step, and everything typed was lost. It now does what the arrow at the top
/// of the screen does.
void main() {
  group('sign-up', () {
    late RegisterCubit cubit;

    Future<void> openSignUp(WidgetTester tester) async {
      cubit = RegisterCubit();
      addTearDown(cubit.close);
      await open(tester, BlocProvider.value(value: cubit, child: const RegisterScreen()));
      expect(find.text('Sign Up'), findsOneWidget);
    }

    testWidgets('Back on a later step goes one step back and keeps what was typed', (tester) async {
      await openSignUp(tester);
      cubit.phoneController.text = '55123456';
      cubit.emailController.text = 'ali@example.com';
      cubit.changeStep(3);
      await tester.pump();
      expect(find.text('Please enter the information below'), findsOneWidget);

      await systemBack(tester);
      expect(cubit.step, 2);
      expect(find.text('Please Enter Your Email'), findsOneWidget);
      expect(find.text('ali@example.com'), findsOneWidget);

      await systemBack(tester);
      expect(cubit.step, 1);
      expect(find.text('Sign Up'), findsOneWidget);
      expect(cubit.phoneController.text, '55123456');
    });

    testWidgets('Back on the code screen returns to the phone number', (tester) async {
      await openSignUp(tester);
      cubit.phoneController.text = '55123456';
      cubit.changeOTPview();
      await tester.pump();
      expect(find.text('Enter OTP'), findsOneWidget);

      await systemBack(tester);
      expect(cubit.showOTPView, isFalse);
      expect(find.text('Sign Up'), findsOneWidget);
      expect(find.text('Enter OTP'), findsNothing);
    });

    testWidgets('Back on the first step asks before throwing a typed number away', (tester) async {
      await openSignUp(tester);
      await tester.enterText(find.byType(TextFormField), '55123456');
      await tester.pump();

      await systemBack(tester);
      expect(find.text("Are you sure you want to leave?\nYour progress won't be saved."), findsOneWidget);

      await tester.tap(find.text('No, Stay'));
      await routeChange(tester);
      expect(find.text('Sign Up'), findsOneWidget);
      expect(cubit.phoneController.text, '55123456');

      await systemBack(tester);
      await tester.tap(find.text('Sure, Exit'));
      await routeChange(tester);
      expect(find.text('Sign Up'), findsNothing);
      expect(find.text(underneath), findsOneWidget);
    });

    testWidgets('Back on the first step with nothing typed just leaves', (tester) async {
      await openSignUp(tester);

      await systemBack(tester);
      expect(find.text('Sign Up'), findsNothing);
      expect(find.text(underneath), findsOneWidget);
    });

    testWidgets('the arrow on screen does the same as Back', (tester) async {
      await openSignUp(tester);
      cubit.changeStep(2);
      await tester.pump();

      await tester.tap(find.byIcon(Icons.arrow_back_ios));
      await tester.pump();
      expect(cubit.step, 1);

      await tester.tap(find.byIcon(Icons.arrow_back_ios));
      await routeChange(tester);
      expect(find.text('Sign Up'), findsNothing);
      expect(find.text(underneath), findsOneWidget);
    });
  });

  group('password reset', () {
    late ForgetPasswordCubit cubit;

    Future<void> openReset(WidgetTester tester) async {
      cubit = ForgetPasswordCubit();
      addTearDown(cubit.close);
      await open(tester, BlocProvider.value(value: cubit, child: const ForgetPasswordScreen()));
      expect(find.text('Forgot Password'), findsOneWidget);
    }

    testWidgets('Back on the new-password step returns to the code, then the number', (tester) async {
      await openReset(tester);
      cubit.phoneController.text = '55123456';
      cubit.changeOTPview();
      cubit.changeStep(2);
      await tester.pump();
      expect(find.text('Please enter a new password.'), findsOneWidget);

      await systemBack(tester);
      expect(cubit.step, 1);
      expect(find.text('Enter OTP'), findsOneWidget);

      await systemBack(tester);
      expect(find.text('Forgot your password?'), findsOneWidget);
      expect(cubit.phoneController.text, '55123456');
    });

    testWidgets('Back on the first step asks before throwing a typed number away', (tester) async {
      await openReset(tester);
      await tester.enterText(find.byType(TextFormField), '55123456');
      await tester.pump();

      await systemBack(tester);
      expect(find.text('No, Stay'), findsOneWidget);
      await tester.tap(find.text('No, Stay'));
      await routeChange(tester);
      expect(find.text('Forgot Password'), findsOneWidget);
    });

    testWidgets('Back on the first step with nothing typed just leaves', (tester) async {
      await openReset(tester);

      await systemBack(tester);
      expect(find.text('Forgot Password'), findsNothing);
      expect(find.text(underneath), findsOneWidget);
    });
  });
}

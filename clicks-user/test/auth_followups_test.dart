import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/components/app_text_field.dart';
import 'package:clicks_user/core/components/auth/auth_screen_styles.dart';
import 'package:clicks_user/core/components/otp_resend_row.dart';
import 'package:clicks_user/core/helper/sent_code.dart';
import 'package:clicks_user/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_user/features/auth/forget_password/ui/view/widgets/forget_password_step_one_view.dart';
import 'package:clicks_user/features/auth/forget_password/ui/view/widgets/forget_password_steps_view.dart';
import 'package:clicks_user/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_user/features/auth/register/ui/view/widgets/register_step_one_view.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// Answers every request with a fixed status and JSON body and remembers
/// what was asked.
class _FakeServer implements HttpClientAdapter {
  int status = 200;
  Map<String, dynamic> body = const {};
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

_FakeServer _serve() {
  final server = _FakeServer();
  DioHelper.dio = Dio(
    BaseOptions(
      baseUrl: 'https://example.invalid',
      validateStatus: (s) => s != null && s < 600,
    ),
  )..httpClientAdapter = server;
  return server;
}

/// A clock the test moves by hand.
class _Clock {
  DateTime time = DateTime(2026, 11, 19, 12);
  DateTime call() => time;
  void pass(Duration d) => time = time.add(d);
}

void main() {
  group('the code already sent', () {
    test('is good for the same number for eight minutes', () {
      final clock = _Clock();
      final code = SentCode(now: clock.call);
      expect(code.stillGoodFor('+97455512345'), isFalse, reason: 'nothing sent yet');

      code.sent('+97455512345');
      expect(code.stillGoodFor('+97455512345'), isTrue);
      expect(code.stillGoodFor('+97455500000'), isFalse, reason: 'another number');

      clock.pass(const Duration(minutes: 7, seconds: 59));
      expect(code.stillGoodFor('+97455512345'), isTrue);
      clock.pass(const Duration(seconds: 1));
      expect(code.stillGoodFor('+97455512345'), isFalse, reason: 'too close to expiry');
    });

    test('is dropped once the server has finished with it', () {
      final code = SentCode()..sent('+97455512345');
      code.forget();
      expect(code.stillGoodFor('+97455512345'), isFalse);
      expect(code.sentAt, isNull);
    });

    test('the wait for "Send again" carries on from when it was sent', () {
      final clock = _Clock();
      final code = SentCode(now: clock.call);
      expect(code.secondsLeftOf(60), 60);
      code.sent('+97455512345');
      clock.pass(const Duration(seconds: 25));
      expect(code.secondsLeftOf(60), 35);
      clock.pass(const Duration(minutes: 3));
      expect(code.secondsLeftOf(60), 0);
    });
  });

  group('sign-up: Back to the phone number and Next again', () {
    late _Clock clock;
    late RegisterCubit cubit;
    late _FakeServer server;

    setUp(() {
      server = _serve();
      clock = _Clock();
      cubit = RegisterCubit(now: clock.call)..phoneController.text = '55512345';
    });

    tearDown(() => cubit.close());

    test('does not send a second SMS for the same number', () async {
      expect(await cubit.sendOtpToPhone(), isTrue);
      expect(cubit.showOTPView, isTrue);

      cubit.changeOTPview(); // Back
      expect(cubit.showOTPView, isFalse);

      expect(await cubit.sendOtpToPhone(), isTrue); // Next
      expect(cubit.showOTPView, isTrue, reason: 'the code boxes are back');
      expect(server.requests, hasLength(1));
    });

    test('keeps the digits already typed', () async {
      await cubit.sendOtpToPhone();
      cubit.otpController.text = '123';
      cubit.changeOTPview();
      await cubit.sendOtpToPhone();
      expect(cubit.otpController.text, '123');
    });

    test('sends again when the number was changed', () async {
      await cubit.sendOtpToPhone();
      cubit.changeOTPview();
      cubit.phoneController.text = '55500000';
      await cubit.sendOtpToPhone();
      expect(server.requests, hasLength(2));
      expect(server.requests.last.data['phone_number'], endsWith('55500000'));
    });

    test('sends again when the first code is about to expire', () async {
      await cubit.sendOtpToPhone();
      cubit.changeOTPview();
      clock.pass(const Duration(minutes: 9));
      await cubit.sendOtpToPhone();
      expect(server.requests, hasLength(2));
    });

    test('"Send again" always sends', () async {
      await cubit.sendOtpToPhone();
      expect(await cubit.sendOtpToPhone(resend: true), isTrue);
      expect(server.requests, hasLength(2));
    });

    test('sends again after too many wrong tries used the code up', () async {
      await cubit.sendOtpToPhone();
      cubit.otpController.text = '000000';
      server
        ..status = 429
        ..body = {'code': 'OTP_TOO_MANY_ATTEMPTS', 'message': 'Too many attempts'};
      await cubit.verifyOtpCode();

      server
        ..status = 200
        ..body = {};
      cubit.changeOTPview();
      await cubit.sendOtpToPhone();
      expect(
        server.requests.where((r) => r.path.contains('send')).length,
        2,
        reason: 'the first code no longer works, so a new one is needed',
      );
    });

    test('a failed send is not remembered as sent', () async {
      server
        ..status = 500
        ..body = {'code': 'OTP_SEND_FAILED', 'message': 'Failed to send OTP'};
      expect(await cubit.sendOtpToPhone(), isFalse);
      server
        ..status = 200
        ..body = {};
      expect(await cubit.sendOtpToPhone(), isTrue);
      expect(server.requests, hasLength(2));
    });
  });

  group('sign-up with a number that already has an account', () {
    late RegisterCubit cubit;
    late _FakeServer server;

    setUp(() {
      server = _serve()
        ..status = 409
        ..body = {
          'code': 'PHONE_ALREADY_REGISTERED',
          'error': 'This phone number is already registered',
        };
      cubit = RegisterCubit()..phoneController.text = '55512345';
    });

    tearDown(() => cubit.close());

    test('stays on the phone number and says so, without an error flash', () async {
      final states = <RegisterState>[];
      final sub = cubit.stream.listen(states.add);
      expect(await cubit.sendOtpToPhone(), isFalse);
      await Future<void>.delayed(Duration.zero);
      await sub.cancel();

      expect(cubit.accountExists, isTrue);
      expect(cubit.showOTPView, isFalse, reason: 'no code boxes: no code was sent');
      expect(states.whereType<ErrorRegisterState>(), isEmpty);
    });

    test('is forgotten as soon as the number is changed', () async {
      await cubit.sendOtpToPhone();
      cubit.phoneController.text = '55500000';
      expect(cubit.accountExists, isFalse);
      cubit.phoneController.text = '55512345';
      expect(cubit.accountExists, isTrue);
    });

    test('an older server that answers "sent" still shows the code boxes', () async {
      server
        ..status = 200
        ..body = {'message': 'OTP sent'};
      expect(await cubit.sendOtpToPhone(), isTrue);
      expect(cubit.accountExists, isFalse);
      expect(cubit.showOTPView, isTrue);
    });

    testWidgets('the phone step shows the notice with Sign in and Reset password', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => BlocProvider.value(
            value: cubit,
            child: const MaterialApp(
              home: Scaffold(
                backgroundColor: Colors.black,
                body: SingleChildScrollView(child: RegisterStepOneView()),
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('auth.number_has_account'), findsNothing);

      await tester.runAsync(() => cubit.sendOtpToPhone());
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      // No translations are loaded in tests, so the keys are what is shown.
      expect(find.text('auth.number_has_account'), findsOneWidget);
      expect(find.text('auth.sign_in'), findsOneWidget);
      expect(find.text('auth.reset_password'), findsOneWidget);
    });
  });

  group('forgot password opened from that notice', () {
    test('starts with the number typed in sign-up', () {
      final cubit = ForgetPasswordCubit()
        ..prefill({'phone': '55512345', 'dialCode': '+974'});
      addTearDown(cubit.close);
      expect(cubit.phoneController.text, '55512345');
      expect(cubit.fullPhone, '+97455512345');
      expect(cubit.stepOneValid, isTrue, reason: 'Next is ready');
    });

    test('opened the usual way starts empty', () {
      for (final args in [null, 'x', <String, String>{}, {'phone': '  '}]) {
        final cubit = ForgetPasswordCubit()..prefill(args);
        expect(cubit.phoneController.text, isEmpty);
        expect(cubit.stepOneValid, isFalse);
        cubit.close();
      }
    });
  });

  group('forgot password: Back to the phone number and Next again', () {
    late _Clock clock;
    late ForgetPasswordCubit cubit;
    late _FakeServer server;

    setUp(() {
      server = _serve();
      clock = _Clock();
      cubit = ForgetPasswordCubit(now: clock.call)
        ..phoneController.text = '55512345';
    });

    tearDown(() => cubit.close());

    test('does not send a second SMS for the same number', () async {
      await cubit.sendResetOtp();
      expect(cubit.showOTPView, isTrue);

      cubit.changeOTPview(); // Back
      await cubit.sendResetOtp(); // Next
      expect(cubit.showOTPView, isTrue, reason: 'the code boxes are back');
      expect(cubit.state, isA<ShowOTPViewForgetPasswordSteps>());
      expect(server.requests, hasLength(1));
    });

    test('sends again when the number was changed', () async {
      await cubit.sendResetOtp();
      cubit.changeOTPview();
      cubit.phoneController.text = '55500000';
      await cubit.sendResetOtp();
      expect(server.requests, hasLength(2));
    });

    test('sends again when the first code is about to expire', () async {
      await cubit.sendResetOtp();
      cubit.changeOTPview();
      clock.pass(const Duration(minutes: 9));
      await cubit.sendResetOtp();
      expect(server.requests, hasLength(2));
    });

    test('"Send again" always sends, and restarts the eight minutes', () async {
      await cubit.sendResetOtp();
      clock.pass(const Duration(minutes: 7));
      expect(await cubit.resendResetOtp(), isTrue);
      expect(server.requests, hasLength(2));

      cubit.changeOTPview();
      clock.pass(const Duration(minutes: 5));
      await cubit.sendResetOtp();
      expect(server.requests, hasLength(2), reason: 'the resent code is 5 minutes old');
    });
  });

  group('"Send again" countdown', () {
    Widget host(Widget child) => ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(home: Scaffold(body: child)),
        );

    testWidgets('carries on from the seconds left', (tester) async {
      await tester.pumpWidget(
        host(OtpResendRow(startAt: 12, onResend: () async => true)),
      );
      await tester.pump();
      // No translations are loaded in tests, so the key is what is shown.
      expect(find.text('auth.seconds_remaining'), findsOneWidget);

      await tester.pump(const Duration(seconds: 13));
      expect(find.text('auth.seconds_remaining'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('is already over when the wait has passed', (tester) async {
      await tester.pumpWidget(
        host(OtpResendRow(startAt: 0, onResend: () async => true)),
      );
      await tester.pump();
      expect(find.text('auth.seconds_remaining'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('forgot password screen', () {
    testWidgets('says "Forgot your password?" once', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.0;
      addTearDown(tester.view.reset);

      final cubit = ForgetPasswordCubit();
      addTearDown(cubit.close);

      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => BlocProvider.value(
            value: cubit,
            child: const MaterialApp(
              home: Scaffold(
                backgroundColor: Colors.black,
                body: SingleChildScrollView(
                  child: Column(
                    children: [
                      ForgetPasswordStepsView(darkHero: true),
                      ForgetPasswordStepOneView(),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('auth.forgot_your_password'), findsOneWidget);
      expect(find.text('auth.reset_password'), findsOneWidget);
    });
  });

  group('dark layer over the background photo', () {
    for (final textAtTop in [true, false]) {
      test('is a valid gradient that ends near black (textAtTop: $textAtTop)', () {
        final gradient = authScrim(textAtTop: textAtTop).gradient! as LinearGradient;
        expect(gradient.stops, hasLength(gradient.colors.length));
        expect(gradient.stops, orderedEquals([...gradient.stops!]..sort()));
        expect(gradient.colors.last.a, 1.0, reason: 'behind the buttons');
      });
    }

    test('is dark where each screen starts its text', () {
      final top = authScrim(textAtTop: true).gradient! as LinearGradient;
      final bottom = authScrim(textAtTop: false).gradient! as LinearGradient;
      // Sign-up and forgot password write over the sky from the first line.
      expect(top.colors.first.a, greaterThanOrEqualTo(0.7));
      // Sign-in leaves the sky alone and darkens from the middle down.
      expect(bottom.colors[1].a, lessThan(0.2));
      expect(bottom.colors[3].a, greaterThanOrEqualTo(0.6));
    });
  });

  group('field errors on the photo background', () {
    testWidgets('use the light error colour, not the theme red', (tester) async {
      final form = GlobalKey<FormState>();
      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(
            home: Scaffold(
              body: Form(
                key: form,
                child: AppTextFormField(
                  hintText: 'Password',
                  type: AppTextFieldType.password,
                  isDefaultValidation: false,
                  errorStyle: authFieldErrorStyle(),
                  validator: (v) => (v == null || v.isEmpty) ? 'Enter your password' : null,
                ),
              ),
            ),
          ),
        ),
      );

      form.currentState!.validate();
      await tester.pump();

      final error = tester.widget<Text>(find.text('Enter your password'));
      expect(error.style?.color, const Color(0xFFFFB4AB));
      expect(error.maxLines, 2, reason: 'a long message wraps');
    });
  });
}

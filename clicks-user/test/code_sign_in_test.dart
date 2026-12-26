// Sign in with a code by text message (owner's decision, 24 Nov 2026): the
// number, then the code. The password stays as the fallback.
import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/features/auth/login/ui/cubit/login_cubit.dart';
import 'package:clicks_user/features/auth/login/ui/view/login_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Answers each path with what the test scripted for it, and remembers what
/// was asked. A scripted `String` body is sent as plain text (what a server
/// that does not know the route answers).
class _Server implements HttpClientAdapter {
  final Map<String, (int, Object)> answers = {};
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    final (status, body) = answers[options.path] ?? (500, const <String, dynamic>{});
    if (body is String) {
      return ResponseBody.fromString(body, status, headers: {
        Headers.contentTypeHeader: ['text/html'],
      });
    }
    return ResponseBody.fromString(jsonEncode(body), status, headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    });
  }

  @override
  void close({bool force = false}) {}

  List<RequestOptions> to(String path) =>
      requests.where((r) => r.path == path).toList();
}

const _send = '/api/customers/login/otp/send';
const _verify = '/api/customers/login/otp/verify';

_Server _serve() {
  final server = _Server();
  DioHelper.dio = Dio(
    BaseOptions(
      baseUrl: 'https://example.invalid',
      validateStatus: (s) => s != null && s < 600,
    ),
  )..httpClientAdapter = server;
  return server;
}

Future<List<LoginState>> _statesOf(
  LoginCubit cubit,
  Future<void> Function() act,
) async {
  final states = <LoginState>[];
  final sub = cubit.stream.listen(states.add);
  await act();
  await Future<void>.delayed(Duration.zero);
  await sub.cancel();
  return states;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await CacheHelper.init();
    PublicConfig.codeSignIn = true;
    PublicConfig.quickSignUp = false;
  });

  group('asking for a code', () {
    test('sends the full number and shows the code boxes', () async {
      final server = _serve()..answers[_send] = (200, {'message': 'Code sent'});
      final cubit = LoginCubit();

      final states = await _statesOf(cubit, () async {
        expect(await cubit.sendCode('5551 2345', dialCode: '+974'), isTrue);
      });

      expect(server.to(_send), hasLength(1));
      expect(server.to(_send).single.data, {'phone_number': '+97455512345'});
      expect(states.last, isA<LoginCodeSent>());
      expect((states.last as LoginCodeSent).phone, '+97455512345');
      expect(cubit.codePhone, '+97455512345');
    });

    test('back to the number and forward again does not send another text',
        () async {
      final server = _serve()..answers[_send] = (200, {'message': 'Code sent'});
      final cubit = LoginCubit();
      await cubit.sendCode('55512345');

      final states = await _statesOf(cubit, () async {
        expect(await cubit.sendCode('55512345'), isTrue);
      });

      expect(server.to(_send), hasLength(1));
      expect(states.last, isA<LoginCodeSent>());
    });

    test('"Send again" always sends', () async {
      final server = _serve()..answers[_send] = (200, {'message': 'Code sent'});
      final cubit = LoginCubit();
      await cubit.sendCode('55512345');
      expect(await cubit.sendCode('55512345', force: true), isTrue);
      expect(server.to(_send), hasLength(2));
    });

    test('a number that cannot be right is refused before anything is sent',
        () async {
      final server = _serve();
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () async {
        expect(await cubit.sendCode('123'), isFalse);
      });
      expect(server.requests, isEmpty);
      expect(states.single, isA<LoginError>());
    });

    test('a number with no account is an error, not a silent wait', () async {
      _serve().answers[_send] = (404, {
        'error': 'There is no account for this number yet.',
        'code': 'ACCOUNT_NOT_FOUND',
      });
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () async {
        expect(await cubit.sendCode('55512345'), isFalse);
      });
      expect(states.last, isA<LoginError>());
      expect(cubit.codePhone, isNull);
    });

    test('codes switched off on the server: the password form is shown',
        () async {
      _serve().answers[_send] = (403, {
        'error': 'Sign in with your password.',
        'code': 'CODE_SIGN_IN_OFF',
      });
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () => cubit.sendCode('55512345'));
      expect(states.last, isA<LoginUsePassword>());
    });

    test('an account that signs in with its password only: the password form',
        () async {
      _serve().answers[_send] = (403, {
        'error': 'Sign in with your password.',
        'code': 'USE_PASSWORD',
      });
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () => cubit.sendCode('55512345'));
      expect(states.last, isA<LoginUsePassword>());
    });

    test('a server that does not know codes yet: the password form is shown',
        () async {
      _serve().answers[_send] = (404, '<pre>Cannot POST /api/customers/login/otp/send</pre>');
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () => cubit.sendCode('55512345'));
      expect(states.last, isA<LoginUsePassword>());
    });

    test('the hourly limit is an error and stays on the number', () async {
      _serve().answers[_send] = (429, {
        'error': 'Too many codes requested for this number. Try again in an hour.',
        'code': 'OTP_SEND_LIMIT',
      });
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () => cubit.sendCode('55512345'));
      expect(states.last, isA<LoginError>());
    });
  });

  group('typing the code', () {
    Future<(LoginCubit, _Server)> ready() async {
      final server = _serve()..answers[_send] = (200, {'message': 'Code sent'});
      final cubit = LoginCubit();
      await cubit.sendCode('55512345');
      return (cubit, server);
    }

    test('the right code signs in and keeps the session', () async {
      final (cubit, server) = await ready();
      server.answers[_verify] = (200, {
        'token': 'session-token-1',
        'customer': {'first_name': 'Ahmed'},
      });

      final states = await _statesOf(cubit, () => cubit.verifyCode('483920'));

      expect(server.to(_verify).single.data,
          {'phone_number': '+97455512345', 'otp': '483920'});
      expect(states.last, isA<LoginSuccess>());
      expect(CacheHelper.getAuthToken(), 'session-token-1');
    });

    test('a wrong code is an error and can be tried again', () async {
      final (cubit, server) = await ready();
      server.answers[_verify] = (400, {
        'error': 'Invalid or expired code',
        'code': 'OTP_INVALID',
      });
      final states = await _statesOf(cubit, () => cubit.verifyCode('111111'));
      expect(states.last, isA<LoginError>());
      // The code already sent is still the one to type: no new text.
      await cubit.sendCode('55512345');
      expect(server.to(_send), hasLength(1));
    });

    test('too many wrong tries: the next "Send code" sends a new one',
        () async {
      final (cubit, server) = await ready();
      server.answers[_verify] = (429, {
        'error': 'Too many incorrect attempts',
        'code': 'OTP_TOO_MANY_ATTEMPTS',
      });
      await cubit.verifyCode('111111');
      await cubit.sendCode('55512345');
      expect(server.to(_send), hasLength(2));
    });

    test('fewer than six digits is not sent', () async {
      final (cubit, server) = await ready();
      final states = await _statesOf(cubit, () => cubit.verifyCode('12345'));
      expect(server.to(_verify), isEmpty);
      expect(states.single, isA<LoginError>());
    });
  });

  group('the sign-in screen', () {
    Future<void> open(WidgetTester tester, LoginCubit cubit) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      // Without the translation files the labels are their long keys, which
      // do not fit: that is the test's doing, not the screen's.
      final previous = FlutterError.onError;
      FlutterError.onError = (details) {
        if (details.exceptionAsString().contains('overflowed')) return;
        previous?.call(details);
      };
      addTearDown(() => FlutterError.onError = previous);
      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(
            home: BlocProvider.value(value: cubit, child: const LoginScreen()),
          ),
        ),
      );
      await tester.pump();
    }

    Future<void> close(WidgetTester tester) async {
      // Disposes the screen, which stops the "send again" countdown.
      await tester.pumpWidget(const SizedBox());
    }

    // Called directly: a long untranslated label can push a link off screen.
    Future<void> press(WidgetTester tester, Finder link) async {
      tester.widget<InkWell>(link).onTap!();
      await tester.pump();
    }

    final sendButton = find.byKey(const ValueKey('login-send-code'));
    final usePassword = find.byKey(const ValueKey('login-use-password'));
    final useCode = find.byKey(const ValueKey('login-use-code'));
    final signIn = find.byKey(const ValueKey('login-sign-in'));
    final boxes = find.byKey(const ValueKey('login-code-boxes'));

    testWidgets('opens on the number, with the password one tap away',
        (tester) async {
      _serve();
      await open(tester, LoginCubit());

      expect(sendButton, findsOneWidget);
      expect(signIn, findsNothing);

      await press(tester, usePassword);
      expect(signIn, findsOneWidget);
      expect(sendButton, findsNothing);

      await press(tester, useCode);
      expect(sendButton, findsOneWidget);
      await close(tester);
    });

    testWidgets('shows the code boxes once a code is sent', (tester) async {
      final server = _serve()..answers[_send] = (200, {'message': 'Code sent'});
      final cubit = LoginCubit();
      await open(tester, cubit);
      expect(boxes, findsNothing);

      await tester.runAsync(() => cubit.sendCode('55512345'));
      await tester.pump();

      expect(server.to(_send), hasLength(1));
      expect(boxes, findsOneWidget);
      expect(find.byKey(const ValueKey('login-change-number')), findsOneWidget);
      expect(usePassword, findsOneWidget);
      await close(tester);
    });

    testWidgets('opens on the password when the server has codes off',
        (tester) async {
      _serve();
      PublicConfig.codeSignIn = false;
      await open(tester, LoginCubit());

      expect(signIn, findsOneWidget);
      expect(sendButton, findsNothing);
      // And does not offer what is switched off.
      expect(useCode, findsNothing);
      await close(tester);
    });
  });
}

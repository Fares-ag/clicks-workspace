import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/account_errors.dart';
import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/features/auth/login/ui/cubit/login_cubit.dart';
import 'package:clicks_technician/features/auth/login/ui/view/login_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';

/// A 401 used to be read as "your session ended" on every request, so a wrong
/// password wiped the phone's saved data and opened a fresh, empty sign-in
/// screen on top of the one being filled in.
void main() {
  late FakeApi api;
  late int signedOut;

  Future<void> start({String? token, Map<String, Object> prefs = const {}}) async {
    await startFakeApi(api, token: token, prefs: prefs);
    signedOut = 0;
    DioHelper.onUnauthorized = () => signedOut += 1;
  }

  setUp(() {
    api = FakeApi((_) => json(401, {'error': 'Invalid credentials'}));
  });

  group('which 401 ends the session', () {
    test('one on a request that carried the sign-in token', () {
      final signedIn = RequestOptions(path: '/api/technicians/profile', headers: {'Authorization': 'Bearer abc'});
      final noToken = RequestOptions(path: EndPoints.login);
      expect(DioHelper.isSessionExpired(401, signedIn), isTrue);
      expect(DioHelper.isSessionExpired(401, noToken), isFalse);
      expect(DioHelper.isSessionExpired(403, signedIn), isFalse);
      expect(DioHelper.isSessionExpired(null, signedIn), isFalse);
    });

    test('sign-in, codes, password reset and sign-up are sent without one', () async {
      await start(token: 'saved-token', prefs: {'technician_phone': '+97455123456'});

      for (final path in [
        EndPoints.login,
        EndPoints.sendOtp,
        EndPoints.verifyOtp,
        EndPoints.forgotPassword,
        EndPoints.verifyResetOtp,
        EndPoints.resetPassword,
        EndPoints.register,
      ]) {
        final res = await DioHelper.postData(url: path, auth: false, data: {'phone': '+97455123456'});
        expect(res.statusCode, 401, reason: path);
      }

      expect(signedOut, 0);
      expect(CacheHelper.getAuthToken(), 'saved-token');
      expect(CacheHelper.get('technician_phone'), '+97455123456');
    });

    test('a signed-in request that gets a 401 still signs the technician out', () async {
      await start(token: 'saved-token', prefs: {'technician_phone': '+97455123456'});

      final res = await DioHelper.getData(url: EndPoints.profile);

      expect(res.statusCode, 401);
      expect(api.requests.single.headers['Authorization'], 'Bearer saved-token');
      expect(signedOut, 1);
      expect(CacheHelper.getAuthToken(), isNull);
      expect(CacheHelper.get('technician_phone'), isNull);
    });
  });

  test('sign-in sends the same number for every way of writing it', () {
    for (final typed in ['55123456', '+974 5512 3456', '0097455123456', '٥٥١٢٣٤٥٦']) {
      expect(
        LoginCubit.loginPayload(typed, 'secret'),
        {'phone': '+97455123456', 'password': 'secret'},
        reason: typed,
      );
    }
    expect(
      LoginCubit.loginPayload(' tech@example.com ', 'secret'),
      {'email': 'tech@example.com', 'password': 'secret'},
    );
  });

  group('the sign-in screen', () {
    Widget screen(LoginCubit cubit) {
      return ScreenUtilInit(
        designSize: const Size(375, 812),
        builder: (_, __) => MaterialApp(
          navigatorKey: AppContext.navigatorKey,
          home: BlocProvider.value(value: cubit, child: LoginScreen()),
        ),
      );
    }

    Future<String> signIn(WidgetTester tester) async {
      final cubit = LoginCubit();
      addTearDown(cubit.close);
      await tester.pumpWidget(screen(cubit));

      await tester.enterText(find.byType(TextFormField).first, '+974 5512 3456');
      await tester.enterText(find.byType(TextFormField).last, 'not-my-password');
      await tester.tap(find.text('Sign In'));
      // The request, its answer and the message that follows.
      for (var i = 0; i < 5; i += 1) {
        await tester.pump(const Duration(milliseconds: 50));
      }

      final state = cubit.state;
      // Let the message finish so no timer outlives the test.
      AppSnackBars.clear();
      await tester.pump(const Duration(seconds: 1));
      return state is LoginError ? state.message : state.toString();
    }

    String phoneBox(WidgetTester tester) =>
        tester.widget<EditableText>(find.byType(EditableText).first).controller.text;

    testWidgets('a wrong password leaves the typed number in the box', (tester) async {
      await start();

      final message = await signIn(tester);

      expect(message, 'Wrong phone number or password.');
      expect(phoneBox(tester), '55123456');
      expect(signedOut, 0);
      expect(api.to(EndPoints.login).single.data, {'phone': '+97455123456', 'password': 'not-my-password'});
    });

    testWidgets('a gateway error page is not reported as a wrong password', (tester) async {
      await start();
      api.answer = (_) => htmlPage(502);

      expect(await signIn(tester), AccountErrors.serverProblem);
      expect(phoneBox(tester), '55123456');
    });

    testWidgets('no connection says so, without naming a setting', (tester) async {
      await start();
      api.answer = (request) => throw DioException.connectionError(
            requestOptions: request,
            reason: 'Failed host lookup',
          );

      expect(await signIn(tester), AccountErrors.noConnection);
    });

    testWidgets('a deactivated account is told so', (tester) async {
      await start();
      api.answer = (_) => json(403, {'error': 'This account has been deactivated'});

      expect(await signIn(tester), 'This account has been deactivated');
    });
  });
}

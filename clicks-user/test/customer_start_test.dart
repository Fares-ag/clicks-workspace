// The fixes of 26 Dec 2026: sign up with only a number and a code, an SOS
// that is sent when the live connection is down, Home showing the SOS that is
// on its way, and a payment page that always closes and says what happened.
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_context.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/auth/login/ui/cubit/login_cubit.dart';
import 'package:clicks_user/features/auth/login/ui/view/login_screen.dart';
import 'package:clicks_user/features/home/home_session_cards.dart';
import 'package:clicks_user/features/home/skipcash_api.dart';
import 'package:clicks_user/features/home/skipcash_checkout_screen.dart';
import 'package:clicks_user/features/membership/membership_api.dart';
import 'package:clicks_user/features/settings/ui/cubit/profile_response_model.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
// ignore: depend_on_referenced_packages
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';

/// Answers each path with what the test scripted; a path with no script is a
/// dead connection.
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
    final answer = answers[options.path];
    if (answer == null) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'no route to host',
      );
    }
    final (status, body) = answer;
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

const _signInSend = '/api/customers/login/otp/send';
const _signInVerify = '/api/customers/login/otp/verify';
const _signUpSend = '/api/customers/otp/send';
const _quick = '/api/customers/register/quick';
const _sos = '/api/sos';
const _session = '/api/jobs/customer/session';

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

Future<List<S>> _statesOf<S>(
  Cubit<S> cubit,
  Future<void> Function() act,
) async {
  final states = <S>[];
  final sub = cubit.stream.listen(states.add);
  await act();
  await Future<void>.delayed(Duration.zero);
  await sub.cancel();
  return states;
}

/// A payment page that is never drawn; the tests only use the X and the
/// "back from SkipCash" address.
class _FakeWebViews extends WebViewPlatform {
  PlatformNavigationDelegate? delegate;

  @override
  PlatformWebViewController createPlatformWebViewController(
    PlatformWebViewControllerCreationParams params,
  ) =>
      _FakeController(params);

  @override
  PlatformNavigationDelegate createPlatformNavigationDelegate(
    PlatformNavigationDelegateCreationParams params,
  ) =>
      _FakeDelegate(params);

  @override
  PlatformWebViewWidget createPlatformWebViewWidget(
    PlatformWebViewWidgetCreationParams params,
  ) =>
      _FakeWidget(params);
}

class _FakeController extends PlatformWebViewController {
  _FakeController(super.params) : super.implementation();
  @override
  Future<void> setJavaScriptMode(JavaScriptMode mode) async {}
  @override
  Future<void> setBackgroundColor(Color color) async {}
  @override
  Future<void> setPlatformNavigationDelegate(
    PlatformNavigationDelegate handler,
  ) async {}
  @override
  Future<void> loadRequest(LoadRequestParams params) async {}
}

class _FakeDelegate extends PlatformNavigationDelegate {
  _FakeDelegate(super.params) : super.implementation();
  @override
  Future<void> setOnNavigationRequest(NavigationRequestCallback cb) async {}
  @override
  Future<void> setOnPageStarted(PageEventCallback cb) async {}
  @override
  Future<void> setOnPageFinished(PageEventCallback cb) async {}
  @override
  Future<void> setOnUrlChange(UrlChangeCallback cb) async {}
}

class _FakeWidget extends PlatformWebViewWidget {
  _FakeWidget(super.params) : super.implementation();
  @override
  Widget build(BuildContext context) => const SizedBox.expand();
}

class _Profile extends SettingsCubit {
  _Profile(ProfileResponseModel? value) {
    profile = value;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await CacheHelper.init();
    PublicConfig.codeSignIn = true;
    PublicConfig.quickSignUp = true;
    AppSnackBars.clear();
  });

  tearDown(() {
    PublicConfig.quickSignUp = false;
    AppSnackBars.clear();
  });

  group('sign up with only a number', () {
    test('a new number gets the sign-up code, and the code makes the account',
        () async {
      final server = _serve()
        ..answers[_signUpSend] = (200, {'message': 'OTP sent'})
        ..answers[_quick] = (201, {
          'token': 'new-1',
          'customer': {'name_pending': true},
        });
      final cubit = LoginCubit(newCustomer: true);
      await cubit.sendCode('55512345');
      final states = await _statesOf(cubit, () => cubit.verifyCode('483920'));

      expect(server.to(_signInSend), isEmpty);
      expect(server.to(_quick).single.data, {
        'phone_number': '+97455512345',
        'otp': '483920',
        'country_code': 'QA',
      });
      expect((states.last as LoginSuccess).newAccount, isTrue);
      expect(CacheHelper.getAuthToken(), 'new-1');
    });

    test('"Sign up" with a number that has an account just signs it in',
        () async {
      final server = _serve()
        ..answers[_signUpSend] = (409, {'code': 'PHONE_ALREADY_REGISTERED'})
        ..answers[_signInSend] = (200, {'message': 'Code sent'})
        ..answers[_signInVerify] = (200, {'token': 'old-1', 'customer': {}});
      final cubit = LoginCubit(newCustomer: true);
      expect(await cubit.sendCode('55512345'), isTrue);
      final states = await _statesOf(cubit, () => cubit.verifyCode('483920'));
      expect(server.to(_quick), isEmpty);
      expect((states.last as LoginSuccess).newAccount, isFalse);
    });

    test('"Sign in" with a new number signs it up', () async {
      final server = _serve()
        ..answers[_signInSend] = (404, {'code': 'ACCOUNT_NOT_FOUND'})
        ..answers[_signUpSend] = (200, {'message': 'OTP sent'})
        ..answers[_quick] = (201, {'token': 'new-2', 'customer': {}});
      final cubit = LoginCubit();
      expect(await cubit.sendCode('55512345'), isTrue);
      await cubit.verifyCode('483920');
      expect(server.to(_quick), hasLength(1));
      expect(CacheHelper.getAuthToken(), 'new-2');
    });

    test('an older server: "no account" stays an error, nothing else is asked',
        () async {
      PublicConfig.quickSignUp = false;
      final server = _serve()
        ..answers[_signInSend] = (404, {'code': 'ACCOUNT_NOT_FOUND'});
      final cubit = LoginCubit();
      final states = await _statesOf(cubit, () => cubit.sendCode('55512345'));
      expect(states.last, isA<LoginError>());
      expect(server.to(_signUpSend), isEmpty);
    });

    test('switched off on the server meanwhile: the long steps are shown',
        () async {
      _serve()
        ..answers[_signUpSend] = (200, {'message': 'OTP sent'})
        ..answers[_quick] = (404, '<pre>Cannot POST</pre>');
      final cubit = LoginCubit(newCustomer: true);
      await cubit.sendCode('55512345');
      final states = await _statesOf(cubit, () => cubit.verifyCode('483920'));
      expect(states.last, isA<LoginNeedsDetails>());
      expect(PublicConfig.quickSignUp, isFalse);
      expect(CacheHelper.getAuthToken(), isNull);
    });

    testWidgets('the sign-up screen offers no password', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      final previous = FlutterError.onError;
      FlutterError.onError = (d) {
        if (d.exceptionAsString().contains('overflowed')) return;
        previous?.call(d);
      };
      addTearDown(() => FlutterError.onError = previous);
      _serve();
      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(
            home: BlocProvider(
              create: (_) => LoginCubit(newCustomer: true),
              child: const LoginScreen(signUp: true),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.byKey(const ValueKey('login-send-code')), findsOneWidget);
      expect(find.byKey(const ValueKey('login-use-password')), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });
  });

  // No socket in these tests: the way of a customer whose live connection is
  // blocked or down.
  group('an SOS without the live connection', () {
    late SosCubit cubit;
    setUp(() => cubit = SosCubit(CustomerSocketService()));
    tearDown(() => cubit.close());

    Future<List<SosState>> send({bool pinMoved = false}) =>
        _statesOf(cubit, () => cubit.submitSOS(
              latitude: 25.3,
              longitude: 51.5,
              accuracyM: 12,
              fixTime: DateTime.utc(2026, 12, 26, 9),
              pinMoved: pinMoved,
            ));

    test('goes over plain HTTP and opens the waiting screen', () async {
      final server = _serve()
        ..answers[_sos] = (201, {'ok': true, 'sos_id': 'sos-7'});
      final states = await send();

      final body = server.to(_sos).single.data as Map;
      expect(body['latitude'], 25.3);
      expect(body['longitude'], 51.5);
      expect(body['accuracy_m'], 12);
      expect(body['fix_time'], '2026-12-26T09:00:00.000Z');
      expect(body['location_source'], 'gps');
      expect(body['client_request_id'], startsWith('sos-'));
      expect((states.last as SosCreated).sosId, 'sos-7');
      expect(cubit.sosId, 'sos-7');
    });

    test('a second try carries the same request id', () async {
      final server = _serve();
      final failed = await send();
      expect(failed.last, isA<SosError>());
      server.answers[_sos] = (200, {'ok': true, 'sos_id': 'sos-7', 'duplicate': true});
      await send();
      final ids = server
          .to(_sos)
          .map((r) => (r.data as Map)['client_request_id'])
          .toSet();
      expect(server.to(_sos), hasLength(2));
      expect(ids, hasLength(1));
    });

    test('a refusal is told by its reason', () async {
      _serve().answers[_sos] = (429, {'ok': false, 'code': 'SOS_THROTTLED'});
      final states = await send();
      expect((states.last as SosError).code, 'SOS_THROTTLED');
    });

    test('already active: the customer is taken to that SOS', () async {
      _serve()
        ..answers[_sos] = (409, {'ok': false, 'code': 'SOS_ALREADY_ACTIVE'})
        ..answers[_session] = (200, {
          'active_sos': {'_id': 'sos-3', 'status': 'in_call'},
        });
      final states = await send();
      expect((states.last as SosInCall).sosId, 'sos-3');
    });

    test('an older server without the route: the old message', () async {
      _serve()
        ..answers[_sos] = (404, '<pre>Cannot POST /api/sos</pre>')
        ..answers[_session] = (200, <String, dynamic>{});
      final states = await send();
      expect((states.last as SosError).message, 'dispatch.connection_failed');
    });
  });

  group('the waiting screens', () {
    SessionTarget of(Map<String, dynamic> s) => SessionResume.resolve(s);
    const released = {
      'active_sos': {'_id': 'sos-1', 'status': 'pending'},
    };

    test('"in call" goes back to waiting when the SOS is released', () {
      expect(
        SessionSync.pollMayOpen(of(released), from: Routes.inCall),
        isTrue,
      );
      // From anywhere else a poll still never goes back.
      expect(
        SessionSync.pollMayOpen(of(released), from: Routes.technicianTracking),
        isFalse,
      );
      expect(SessionSync.pollMayOpen(of(const {}), from: Routes.inCall), isFalse);
    });
  });

  group('Home', () {
    Map<String, dynamic> job(String status, {Map? garage}) => {
          'live_job': {
            '_id': 'job1',
            'job_status': status,
            if (garage != null) 'garage': garage,
          },
        };

    test('shows the SOS or the job that is under way', () {
      String? route(Map<String, dynamic> s) =>
          HomeSessionInfo.activeHelp(s)?.route;
      expect(route({'active_sos': {'_id': 's', 'status': 'pending'}}), Routes.timerSos);
      expect(route({'active_sos': {'_id': 's', 'status': 'in_call'}}), Routes.inCall);
      expect(route(job('pending')), Routes.findingTechnician);
      expect(route(job('en_route')), Routes.technicianTracking);
      expect(route(job('in_progress')), Routes.jobInProgress);
      // These have cards of their own, or nothing to show.
      expect(route(job('on_hold')), isNull);
      expect(route(job('accepted', garage: {'phase': 'returning'})), isNull);
      expect(route({'unpaid_job': {'_id': 'j', 'job_status': 'completed'}}), isNull);
      expect(route(const {}), isNull);
    });

    Future<void> open(WidgetTester tester, Widget card, ProfileResponseModel? p) =>
        tester.pumpWidget(
          ScreenUtilInit(
            designSize: const Size(375, 812),
            builder: (_, __) => BlocProvider<SettingsCubit>.value(
              value: _Profile(p),
              child: MaterialApp(home: Scaffold(body: card)),
            ),
          ),
        );

    testWidgets('asks for the name only while there is none', (tester) async {
      await open(tester, const AddNameCard(), ProfileResponseModel(namePending: true));
      expect(find.text('home.add_name_title'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await open(tester, const AddNameCard(), ProfileResponseModel(firstName: 'Ahmed'));
      expect(find.text('home.add_name_title'), findsNothing);
    });

    testWidgets('the card says which SOS state it is in', (tester) async {
      await open(
        tester,
        const ActiveHelpCard(session: {
          'active_sos': {'_id': 's', 'status': 'pending'},
        }),
        null,
      );
      expect(find.text('home.active_sos_title'), findsOneWidget);
      expect(find.text('home.active_sos_waiting'), findsOneWidget);
    });
  });

  group('the payment page', () {
    late WebViewPlatform? before;
    setUp(() {
      before = WebViewPlatform.instance;
      WebViewPlatform.instance = _FakeWebViews();
    });
    tearDown(() {
      if (before != null) WebViewPlatform.instance = before;
    });

    Future<List<bool?>> open(
      WidgetTester tester,
      Future<bool> Function() checkPaid,
    ) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      final results = <bool?>[];
      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(
            navigatorKey: AppContext.navigatorKey,
            home: Builder(
              builder: (context) => TextButton(
                onPressed: () async => results.add(
                  await Navigator.of(context).push<bool>(
                    MaterialPageRoute(
                      builder: (_) => SkipcashCheckoutScreen(
                        args: SkipcashCheckoutArgs(
                          jobId: 'job1',
                          payUrl: 'https://pay.invalid/1',
                          returnUrl: 'https://back.invalid',
                          checkPaid: checkPaid,
                        ),
                      ),
                    ),
                  ),
                ),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      return results;
    }

    Future<void> settle(WidgetTester tester) async {
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 300));
      }
    }

    testWidgets('the X closes it when the server cannot be reached',
        (tester) async {
      final results = await open(tester, () async => throw StateError('offline'));
      await tester.tap(find.byIcon(Icons.close));
      await settle(tester);
      expect(results, [null]);
      expect(AppSnackBars.showing?.message, 'home.payment_check_failed');
      AppSnackBars.clear();
    });

    testWidgets('the X closes it when the server never answers', (tester) async {
      final results = await open(tester, () => Completer<bool>().future);
      await tester.tap(find.byIcon(Icons.close));
      await tester.pump(const Duration(seconds: 11));
      await settle(tester);
      expect(results, [null]);
      AppSnackBars.clear();
    });

    testWidgets('paid and not paid are told apart', (tester) async {
      final paid = await open(tester, () async => true);
      await tester.tap(find.byIcon(Icons.close));
      await settle(tester);
      expect(paid, [true]);
      final unpaid = await open(tester, () async => false);
      await tester.tap(find.byIcon(Icons.close));
      await settle(tester);
      expect(unpaid, [false]);
    });
  });

  group('what the server says about a payment', () {
    const status = '/api/jobs/job1/skipcash/status';

    test('paid, not paid, and paid after the job was cancelled', () async {
      final server = _serve();
      server.answers[status] = (200, {'payment_status': 'paid'});
      expect(await SkipcashApi.check('job1'), SkipcashCheck.paid);
      server.answers[status] = (200, {'payment_status': 'unpaid'});
      expect(await SkipcashApi.check('job1'), SkipcashCheck.unpaid);
      server.answers[status] =
          (200, {'payment_status': 'unpaid', 'refund_opened': true});
      expect(await SkipcashApi.check('job1'), SkipcashCheck.refunding);
      expect(await SkipcashApi.isPaid('job1'), isFalse);
    });

    test('a server fault is not "not paid"', () async {
      _serve().answers[status] = (502, {'error': 'bad gateway'});
      await expectLater(
        SkipcashApi.check('job1'),
        throwsA(isA<SkipcashException>()),
      );
    });

    test('a package buyer never sees the payment company\'s own words',
        () async {
      _serve().answers['/api/membership/checkout'] = (502, {
        'error': 'Upstream gateway error 0x5F',
        'code': 'SKIPCASH_ERROR',
      });
      await expectLater(
        MembershipApi.checkout(planId: 'p', interval: 'month', vehicleId: 'v'),
        throwsA(
          isA<SkipcashException>().having(
            (e) => e.message,
            'message',
            'errors.card_payment_start_failed',
          ),
        ),
      );
    });
  });
}

// QA of the whole app with a fake server: every screen on small and large
// phones, with bigger text and the keyboard open. A box or text that does not
// fit makes the test fail (Flutter reports it as an overflow error).
import 'dart:convert';

import 'package:clicks_business/app_root.dart';
import 'package:clicks_business/core/api/dio_helper.dart';
import 'package:clicks_business/core/helper/app_navigator.dart';
import 'package:clicks_business/core/helper/cache_helper.dart';
import 'package:clicks_business/core/routing/routes.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class FakeApi implements HttpClientAdapter {
  /// normal, empty (no jobs), error (server fails)
  String mode = 'normal';
  bool loginFails = false;
  bool createFails = false;
  bool longWords = false;
  Map<String, dynamic>? sentJob;

  String _id(int n) => '6757000000000000a8b9c10$n';

  Map<String, dynamic> get _user => {
    'id': 'u1',
    'name': longWords ? 'Mohammed Abdulrahman Al-Khulaifi' : 'Khalid Hassan',
  };
  Map<String, dynamic> get _biz => {
    'id': 'b1',
    'name':
        longWords
            ? 'Al Mana Motors Trading & Contracting Company W.L.L.'
            : 'Al Mana Motors',
    'cutType': 'revenue',
    'cutPercent': 15,
  };

  List<Map<String, dynamic>> get _jobs {
    final base = {
      'businessName': _biz['name'],
      'businessCutPercent': 15,
      'businessCutType': 'revenue',
    };
    final longName = 'Abdulrahman Mohammed Saleh Al-Khulaifi Al-Marri';
    final longType = 'Battery Replacement and Electrical Diagnosis';
    return [
      {
        ...base,
        '_id': _id(1),
        'clientName': longWords ? longName : 'Ahmed Mohamed',
        'clientMobileNumber': '50000002',
        'jobType': longWords ? longType : 'Flat Tire',
        'price': longWords ? 12500.75 : 150,
        'job_status': 'pending',
        'payment_status': 'partially_paid',
        'issue':
            longWords
                ? 'Front left tyre flat on the motorway near the Lusail interchange, customer waiting with two children'
                : 'Front left tyre flat',
        'dateTime': '2026-12-10T11:56:00Z',
        'createdAt': '2026-12-10T11:50:00Z',
      },
      {
        ...base,
        '_id': _id(2),
        'clientName': 'Sara Al Kuwari',
        'clientMobileNumber': '55001234',
        'clientEmail':
            longWords
                ? 'sara.alkuwari.fleet.manager@almana-motors-trading.example.test'
                : 'sara@example.test',
        'jobType': 'Battery Jump Start',
        'price': 120,
        'job_status': 'en_route',
        'payment_status': 'unpaid',
        'issue': 'Car will not start',
        'dateTime': '2026-12-10T10:56:00Z',
        'createdAt': '2026-12-10T10:44:00Z',
        'assigned_at': '2026-12-10T11:02:00Z',
        'accepted_at': '2026-12-10T11:08:00Z',
        'en_route_at': '2026-12-10T11:14:00Z',
        'vehicleMake': 'Lexus',
        'vehicleModel': 'LX 600',
        'vehicleYear': 2022,
        'licensePlate': '123452',
        'vinNumber': 'JTJHY7AX4N4012345',
        'location':
            longWords
                ? 'https://www.google.com/maps/place/Lusail+Marina+Promenade/@25.3756,51.5246,17z/data=!3m1!4b1'
                : 'Lusail Marina',
      },
      {
        ...base,
        '_id': _id(3),
        'clientName': 'Yousef Darwish',
        'jobType': 'Towing',
        'price': 300,
        'job_status': 'in_progress',
        'dateTime': '2026-12-10T08:56:00Z',
      },
      {
        ...base,
        '_id': _id(4),
        'clientName': 'Mariam Hassan',
        'jobType': 'Fuel Delivery',
        'price': 100,
        'job_status': 'completed',
        'payment_status': 'paid',
        'dateTime': '2026-12-09T10:56:00Z',
        'createdAt': '2026-12-09T10:50:00Z',
        'completed_at': '2026-12-09T11:40:00Z',
      },
      {
        ...base,
        '_id': _id(6),
        'clientName': 'Noora Al Thani',
        'jobType': 'Lockout',
        'price': 180,
        'job_status': 'cancelled',
        'dateTime': '2026-12-08T10:56:00Z',
        'cancelled_at': '2026-12-08T11:10:00Z',
      },
    ];
  }

  @override
  Future<ResponseBody> fetch(
    RequestOptions o,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final p = o.uri.path;
    (int, Object) r;
    if (o.method == 'POST' && p == '/api/business/auth/login') {
      r =
          loginFails
              ? (401, {'message': 'Invalid email or password'})
              : (200, {'accessToken': 'fake-token', 'user': _user, 'business': _biz});
    } else if (o.method == 'POST' && p == '/api/business/jobs') {
      sentJob = Map<String, dynamic>.from(o.data as Map);
      r =
          createFails
              ? (400, {'message': 'Location could not be read'})
              : (201, {'job': sentJob});
    } else if (mode == 'error') {
      r = (500, {'message': 'Server error'});
    } else if (mode == 'expired') {
      r = (401, {'message': 'Token expired'});
    } else if (p == '/api/business/me') {
      r = (200, {'user': _user, 'business': _biz});
    } else if (p == '/api/business/dashboard/summary') {
      final empty = mode == 'empty';
      r = (200, {
        'jobs': {
          'total': empty ? 0 : 128,
          'completed': empty ? 0 : 96,
          'ongoing': empty ? 0 : 3,
          'pending': empty ? 0 : 2,
          'cancelled': empty ? 0 : 5,
          'pendingList': empty ? [] : [_jobs[0]],
        },
        'earnings': {'totalAllTime': longWords ? 1234567.89 : (empty ? 0 : 18450)},
        'trends': empty ? {} : {'completedJobsPct': -12.5, 'earningsPct': 8.3},
      });
    } else if (p == '/api/business/jobs') {
      r = (200, {'jobs': mode == 'empty' ? [] : _jobs});
    } else if (p.startsWith('/api/business/jobs/')) {
      final id = p.split('/').last;
      final j = _jobs.where((j) => j['_id'] == id);
      r = j.isEmpty ? (404, {'message': 'Job not found'}) : (200, {'job': j.first});
    } else if (p == '/api/business/vehicle-makes') {
      r = (200, {
        'makes': [
          {'_id': 'm1', 'makeName': 'Lexus'},
          {'_id': 'm2', 'makeName': 'Nissan'},
        ],
      });
    } else if (p.startsWith('/api/business/vehicle-models/by-make/')) {
      r = (200, {
        'models': [
          {'_id': 'x1', 'modelName': 'LX 600'},
          {'_id': 'x2', 'modelName': 'RX 350'},
        ],
      });
    } else {
      r = (404, {'message': 'not faked'});
    }
    return ResponseBody.fromString(
      jsonEncode(r.$2),
      r.$1,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// Starts the whole app on a phone of [size] with [textScale].
Future<FakeApi> boot(
  WidgetTester tester, {
  Size size = const Size(390, 844),
  double textScale = 1,
  bool signedIn = true,
  FakeApi? api,
}) async {
  SharedPreferences.setMockInitialValues({});
  FlutterSecureStorage.setMockInitialValues({
    if (signedIn) CacheHelper.authTokenKey: 'fake-token',
  });
  await CacheHelper.init();
  DioHelper.init();
  // Same as main.dart: a 401 on a signed-in request goes back to sign-in.
  DioHelper.onUnauthorized = () {
    navigatorKey.currentState?.pushNamedAndRemoveUntil(
      Routes.login,
      (_) => false,
    );
  };
  final fake = api ?? FakeApi();
  DioHelper.dio.httpClientAdapter = fake;

  tester.view.devicePixelRatio = 3;
  tester.view.physicalSize = size * 3;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);

  await tester.pumpWidget(const AppRoot());
  await tester.pump(const Duration(milliseconds: 700)); // splash
  await tester.pumpAndSettle();
  return fake;
}

/// Closes the app so its background refresh timers stop.
Future<void> shutDown(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pump();
}

Future<void> tapText(WidgetTester tester, String text) async {
  final f = find.text(text);
  await tester.ensureVisible(f.first);
  await tester.pumpAndSettle();
  await tester.tap(f.first);
  await tester.pumpAndSettle();
}

/// Taps a status chip, scrolling the chip row to it first.
Future<void> tapChip(WidgetTester tester, String label) async {
  final row = find.byWidgetPredicate(
    (w) => w is ListView && w.scrollDirection == Axis.horizontal,
  );
  final chip = find.descendant(of: row, matching: find.text(label));
  await tester.drag(row, const Offset(1000, 0)); // back to the start
  await tester.pumpAndSettle();
  await tester.scrollUntilVisible(
    chip,
    80,
    scrollable: find.descendant(of: row, matching: find.byType(Scrollable)),
  );
  await tester.ensureVisible(chip);
  await tester.pumpAndSettle();
  await tester.tap(chip);
  await tester.pumpAndSettle();
}

Future<void> keyboard(WidgetTester tester, bool open) async {
  tester.view.viewInsets =
      open ? const FakeViewPadding(bottom: 300 * 3) : FakeViewPadding.zero;
  await tester.pumpAndSettle();
}

const phones = [
  ('small phone 320x568', Size(320, 568), 1.0),
  ('Android 360x640, big text', Size(360, 640), 1.3),
  ('iPhone 390x844', Size(390, 844), 1.0),
  ('large 412x915, biggest text', Size(412, 915), 1.5),
];

void main() {
  setUpAll(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    final poppins = FontLoader('Poppins');
    for (final w in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
      poppins.addFont(rootBundle.load('assets/fonts/Poppins-$w.ttf'));
    }
    await poppins.load();
  });

  for (final (name, size, scale) in phones) {
    for (final long in [false, true]) {
      testWidgets('walk every screen: $name${long ? ', long words' : ''}', (
        tester,
      ) async {
        final api = FakeApi()..longWords = long;
        await boot(tester, size: size, textScale: scale, api: api);

        // Dashboard
        expect(
          find.text(long ? 'Welcome Mohammed,' : 'Welcome Khalid,'),
          findsOneWidget,
        );
        expect(find.text('Total Earnings'), findsOneWidget);
        expect(find.text('-12.5% vs yesterday'), findsOneWidget);
        await tester.scrollUntilVisible(
          find.text('Pending Jobs').last,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();

        // Jobs and every chip
        await tapText(tester, 'Jobs');
        expect(find.text('Job Management'), findsOneWidget);
        final first = long
            ? 'Abdulrahman Mohammed Saleh Al-Khulaifi Al-Marri'
            : 'Ahmed Mohamed';
        await tapChip(tester, 'Pending');
        expect(find.text(first), findsOneWidget);
        expect(find.text('Sara Al Kuwari'), findsNothing);
        await tapChip(tester, 'En route');
        expect(find.text('Sara Al Kuwari'), findsOneWidget);
        expect(find.text(first), findsNothing);
        await tapChip(tester, 'In progress');
        expect(find.text('Yousef Darwish'), findsOneWidget);
        await tapChip(tester, 'Completed');
        expect(find.text('Mariam Hassan'), findsOneWidget);
        expect(find.text('Noora Al Thani'), findsNothing);
        await tapChip(tester, 'All');

        // Job details: en route job
        await tapText(tester, 'Sara Al Kuwari');
        expect(find.text('Job Id: #A8B9C102'), findsOneWidget);
        expect(find.text('Unpaid'), findsOneWidget);
        expect(find.text('Lexus LX 600 2022 (Plate No. 123452)'), findsOneWidget);
        await tester.scrollUntilVisible(
          find.text('Completed'),
          200,
          scrollable: find.byType(Scrollable).last,
        );
        await tester.pumpAndSettle();
        expect(find.byIcon(Icons.check_rounded), findsNWidgets(3));
        await tester.tap(find.byTooltip('Refresh'));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Back'));
        await tester.pumpAndSettle();

        // Job details: the first (pending, part paid) job
        await tester.scrollUntilVisible(
          find.text(first),
          -200,
          scrollable: find.byType(Scrollable).last,
        );
        await tapText(tester, first);
        expect(find.text('Partially paid'), findsOneWidget);
        await tester.tap(find.byTooltip('Back'));
        await tester.pumpAndSettle();

        // Job details: cancelled job
        await tester.scrollUntilVisible(
          find.text('Noora Al Thani'),
          200,
          scrollable: find.byType(Scrollable).last,
        );
        await tapText(tester, 'Noora Al Thani');
        await tester.scrollUntilVisible(
          find.byIcon(Icons.close_rounded),
          200,
          scrollable: find.byType(Scrollable).last,
        );
        expect(find.byIcon(Icons.close_rounded), findsOneWidget);
        await tester.tap(find.byTooltip('Back'));
        await tester.pumpAndSettle();

        // New request page, with and without the keyboard
        await tapText(tester, 'New Job');
        expect(find.text('New Request'), findsOneWidget);
        await keyboard(tester, true);
        await keyboard(tester, false);
        await tester.tap(find.byTooltip('Back'));
        await tester.pumpAndSettle();

        // Log out from the Jobs tab
        await tester.tap(find.byTooltip('Log out'));
        await tester.pumpAndSettle();
        expect(find.text('Sign in'), findsOneWidget);
        expect(CacheHelper.getAuthToken(), isNull);
        await shutDown(tester);
      });
    }
  }

  for (final (name, size, scale) in [phones[0], phones[1], phones[3]]) {
    testWidgets('sign in: required, wrong password, keyboard, success: $name', (
      tester,
    ) async {
      final api = await boot(
        tester,
        size: size,
        textScale: scale,
        signedIn: false,
      );
      expect(find.text('Business Portal'), findsOneWidget);

      await tester.tap(find.text('Sign In'));
      await tester.pumpAndSettle();
      expect(find.text('Required'), findsNWidgets(2));

      await keyboard(tester, true);
      await tester.enterText(find.byType(TextFormField).at(0), 'khalid@almana.test');
      await tester.enterText(find.byType(TextFormField).at(1), 'wrong');
      api.loginFails = true;
      await tester.ensureVisible(find.text('Sign In'));
      await tester.tap(find.text('Sign In'));
      await tester.pumpAndSettle();
      expect(find.text('Invalid email or password'), findsOneWidget);
      // The page is not reset: what was typed is still there.
      expect(find.text('khalid@almana.test'), findsOneWidget);

      // Eye button shows and hides the password.
      await tester.tap(find.byTooltip('Show password'));
      await tester.pump();
      expect(find.byTooltip('Hide password'), findsOneWidget);

      // Typing again clears the old message.
      await tester.enterText(find.byType(TextFormField).at(1), 'secret123');
      await tester.pump();
      expect(find.text('Invalid email or password'), findsNothing);

      api.loginFails = false;
      await keyboard(tester, false);
      await tester.tap(find.text('Sign In'));
      await tester.pumpAndSettle();
      expect(find.text('Welcome Khalid,'), findsOneWidget);
      await shutDown(tester);
    });
  }

  testWidgets('a session that ends mid-use goes back to sign-in', (
    tester,
  ) async {
    final api = await boot(tester);
    expect(find.text('Welcome Khalid,'), findsOneWidget);
    await tapText(tester, 'Jobs');
    api.mode = 'expired'; // the server now refuses the saved token
    await tapText(tester, 'Sara Al Kuwari'); // opening a job asks the server
    await tester.pumpAndSettle();
    expect(find.text('Sign in'), findsOneWidget);
    expect(CacheHelper.getAuthToken(), isNull);
    await shutDown(tester);
  });

  for (final (name, size, scale) in [phones[0], phones[1], phones[3]]) {
    testWidgets('new request: checks, server refusal, then sent: $name', (
      tester,
    ) async {
      final api = await boot(tester, size: size, textScale: scale);
      await tapText(tester, 'New Job');

      TextFormField field(String label) => tester.widget<TextFormField>(
        find.widgetWithText(TextFormField, label),
      );
      Future<void> type(String label, String text) async {
        final f = find.widgetWithText(TextFormField, label);
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.enterText(f, text);
        await tester.pumpAndSettle();
      }

      // Nothing filled in.
      await tester.tap(find.text('Submit request'));
      await tester.pumpAndSettle();
      expect(find.text('Date & time is required'), findsOneWidget);
      field('Client Name *');

      // Client, with a too-short phone first.
      await keyboard(tester, true);
      await type('Client Name *', 'Sara Al Kuwari');
      await type('Client Phone Number *', '5500123');
      expect(
        find.text('Enter the 8-digit local number (without +974)'),
        findsOneWidget,
      );
      await type('Client Phone Number *', '55001234');
      expect(
        find.text('Enter the 8-digit local number (without +974)'),
        findsNothing,
      );
      await type('Client Email Address', 'sara@example.test');

      // Vehicle from the catalogue.
      await type('Vehicle Make *', 'Lex');
      await tester.tap(find.text('Lexus').last);
      await tester.pumpAndSettle();
      await type('Vehicle Model *', 'LX');
      await tester.tap(find.text('LX 600').last);
      await tester.pumpAndSettle();
      await type('Vehicle Year', '2022');
      await keyboard(tester, false);

      // Date and time.
      final dateField = find.ancestor(
        of: find.text('Date & Time *'),
        matching: find.byType(InkWell),
      );
      await tester.ensureVisible(dateField.first);
      await tester.pumpAndSettle();
      await tester.tap(dateField.first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();

      // Price 0 and empty location / issue are refused.
      await type('Price *', '0');
      await tester.tap(find.text('Submit request'));
      await tester.pumpAndSettle();
      expect(find.text('Enter a price greater than 0'), findsOneWidget);
      expect(find.text('Required'), findsNWidgets(2));
      expect(api.sentJob, isNull);

      await keyboard(tester, true);
      await type('Location *', 'Lusail Marina');
      await type('Price *', '120');
      await type('Issue *', 'Car will not start');
      await keyboard(tester, false);

      // The server refuses once: the page stays, with its message.
      api.createFails = true;
      await tester.tap(find.text('Submit request'));
      await tester.pumpAndSettle();
      expect(find.text('Location could not be read'), findsOneWidget);
      expect(find.text('New Request'), findsOneWidget);

      // Then it is sent.
      api.createFails = false;
      await tester.tap(find.text('Submit request'));
      await tester.pumpAndSettle();
      expect(api.sentJob!['clientMobileNumber'], '55001234');
      expect(api.sentJob!['vehicleMake'], 'Lexus');
      expect(api.sentJob!['vehicleModel'], 'LX 600');
      expect(api.sentJob!['vehicleYear'], 2022);
      expect(api.sentJob!['jobType'], 'Towing');
      expect(api.sentJob!['price'], 120.0);
      expect(
        find.text(
          'Request submitted. Sanad RSA will review it and assign a technician.',
        ),
        findsOneWidget,
      );
      expect(find.text('Welcome Khalid,'), findsOneWidget);
      await shutDown(tester);
    });
  }

  testWidgets('empty account: friendly empty messages', (tester) async {
    await boot(tester, size: const Size(320, 568), api: FakeApi()..mode = 'empty');
    expect(find.text('0'), findsWidgets);
    await tester.scrollUntilVisible(
      find.text('No pending jobs'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tapText(tester, 'Jobs');
    expect(find.text('No jobs yet. Tap New Job to create one.'), findsOneWidget);
    await tapChip(tester, 'Pending');
    expect(find.text('No pending jobs.'), findsOneWidget);
    await shutDown(tester);
  });

  testWidgets('server down: error, then Retry recovers', (tester) async {
    final api = await boot(
      tester,
      size: const Size(320, 568),
      api: FakeApi()..mode = 'error',
    );
    expect(find.text('Failed to load dashboard'), findsOneWidget);
    api.mode = 'normal';
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    expect(find.text('Total Earnings'), findsOneWidget);

    // A job that no longer exists.
    navigatorKey.currentState!.pushNamed(Routes.jobDetail, arguments: 'gone');
    await tester.pumpAndSettle();
    expect(find.text('Job not found'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
    await shutDown(tester);
  });
}

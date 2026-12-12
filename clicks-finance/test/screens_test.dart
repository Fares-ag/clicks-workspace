// ignore_for_file: invalid_use_of_visible_for_testing_member

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:sanad_finance/app.dart';
import 'package:sanad_finance/core/api.dart';
import 'package:sanad_finance/core/models.dart';
import 'package:sanad_finance/screens/home.dart';
import 'package:sanad_finance/screens/more.dart';
import 'package:sanad_finance/screens/package_sales.dart';
import 'package:sanad_finance/screens/refunds.dart';
import 'package:sanad_finance/screens/request.dart';
import 'package:sanad_finance/screens/requests.dart';
import 'package:sanad_finance/screens/settings.dart';
import 'package:sanad_finance/screens/shell.dart';
import 'package:sanad_finance/screens/sign_in.dart';
import 'package:sanad_finance/widgets/ui.dart' show StatusPill;
import 'package:shared_preferences/shared_preferences.dart';

import 'fixtures.dart';
import 'support.dart';

void main() {
  setUpAll(() => initializeDateFormatting());

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
  });

  group('sign in', () {
    final login = {
      'accessToken': 'a1',
      'refreshToken': 'r1',
      'user': admin.toJson(),
      'market': {
        'code': 'QA',
        'name': {'en': 'Qatar', 'ar': 'قطر'},
        'currency': 'QAR',
      },
    };

    testWidgets('asks the server to keep this phone signed in', (tester) async {
      final rig = Rig(api: FakeApi(posts: {'/finance/auth/login': login}), user: null);
      await open(tester, const SignInScreen(), rig: rig);
      expect(find.text('Finance'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('login')), 'tarek@example.qa');
      await tester.enterText(find.byKey(const ValueKey('password')), 'secret');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/auth/login'], {'password': 'secret', 'keep_signed_in': true, 'email': 'tarek@example.qa'});
      expect(rig.session.signedIn, isTrue);
    });

    testWidgets('a wrong password says so', (tester) async {
      final rig = Rig(api: FakeApi(posts: {'/finance/auth/login': ApiError('Invalid credentials', status: 401)}), user: null);
      await open(tester, const SignInScreen(), rig: rig);
      await tester.enterText(find.byKey(const ValueKey('login')), '5512 3456');
      await tester.enterText(find.byKey(const ValueKey('password')), 'wrong');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await settle(tester);
      expect(find.text('That email, phone or password is not right.'), findsOneWidget);
      expect(rig.session.signedIn, isFalse);
    });

    testWidgets('nothing typed: no call', (tester) async {
      final rig = Rig(user: null);
      await open(tester, const SignInScreen(), rig: rig);
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await settle(tester);
      expect(find.text('Type your email or phone and your password.'), findsOneWidget);
      expect(rig.api.writes, isEmpty);
    });
  });

  group('Home', () {
    testWidgets('where the money requests are and what else waits', (tester) async {
      var opened = -1;
      var sales = 0;
      var refunds = 0;
      await open(
        tester,
        HomeScreen(openRequests: (i) => opened = i, openSales: () => sales++, openRefunds: () => refunds++),
        refresh: true,
      );
      expect(find.text('Finance today'), findsOneWidget);
      expect(find.text('Money requests'), findsOneWidget);
      expect(find.text('12'), findsOneWidget);
      expect(find.text('Waiting for your approval'), findsOneWidget);
      expect(find.text('2 requests · oldest 3\u00A0h'), findsOneWidget);
      // On the red money card, and under the Asked step.
      expect(find.text('QAR 1,550'), findsNWidgets(2));
      expect(find.text('1 package sale to confirm'), findsOneWidget);
      expect(find.text('3 refunds to approve'), findsOneWidget);
      expect(find.text('SAN-4790 · QAR 150'), findsOneWidget);
      expect(find.text('11 of 18'), findsOneWidget);
      expect(find.text('2 need attention'), findsOneWidget);

      await tester.tap(find.text('Approved'));
      expect(opened, 1);
      await tester.tap(find.text('Settled'));
      expect(opened, 2, reason: 'settled requests are under Sent');
      await tester.tap(find.text('1 package sale to confirm'));
      await tester.tap(find.text('3 refunds to approve'));
      expect((sales, refunds), (1, 1));
    });

    testWidgets('in Arabic: Arabic digits and the riyal sign', (tester) async {
      await open(
        tester,
        HomeScreen(openRequests: (_) {}, openSales: () {}, openRefunds: () {}),
        rig: Rig(language: 'ar'),
        refresh: true,
      );
      expect(find.text('المالية اليوم'), findsOneWidget);
      expect(find.text('١٢'), findsOneWidget);
      expect(find.text('١٬٥٥٠ ر.ق'), findsNWidgets(2));
      expect(find.textContaining('الأقدم منذ'), findsOneWidget);
      expect(find.text('١١ من ١٨'), findsOneWidget);
      expect(find.text('٣ استردادات بانتظار الموافقة'), findsOneWidget);
    });

    testWidgets('no connection and nothing read yet', (tester) async {
      final rig = Rig(api: FakeApi(fail: {...fixtures.keys}));
      await open(tester, HomeScreen(openRequests: (_) {}, openSales: () {}, openRefunds: () {}), rig: rig, refresh: true);
      expect(find.text('No connection. Check the phone is online.'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });
  });

  group('Requests', () {
    testWidgets('the four lists', (tester) async {
      final tab = ValueNotifier(0);
      await open(tester, RequestsScreen(tab: tab), refresh: true);
      expect(find.text('Asked 2'), findsOneWidget);
      expect(find.text('Approved 1'), findsOneWidget);
      expect(find.text('Ali Hassan'), findsOneWidget);
      expect(find.text('Rashid Khan'), findsOneWidget);
      expect(find.textContaining('Battery refill · Battery House'), findsOneWidget);

      await tester.tap(find.text('Sent'));
      await settle(tester);
      expect(tab.value, 2);
      expect(find.text('Omar Farouk'), findsOneWidget);
      expect(find.text('Sent in December'), findsOneWidget);
      expect(find.text('QAR 4,210'), findsOneWidget);
      expect(find.text('9 requests · 12 settled this month · 4 still with technicians'), findsOneWidget);

      // The pills scroll sideways when they do not fit.
      await tester.ensureVisible(find.text('Refused'));
      await tester.pump();
      await tester.tap(find.text('Refused'));
      await settle(tester);
      expect(find.descendant(of: find.byType(StatusPill), matching: find.text('Refused')), findsOneWidget);
    });

    testWidgets('a row opens the request', (tester) async {
      await open(tester, RequestsScreen(tab: ValueNotifier(0)));
      await tester.tap(find.text('Ali Hassan'));
      await settle(tester);
      expect(find.text('MR-1042'), findsOneWidget);
      expect(find.text('"Alternator for the Land Cruiser"'), findsOneWidget);
      expect(find.text('Batch number'), findsOneWidget);
    });
  });

  group('one request', () {
    testWidgets('approving needs a batch number', (tester) async {
      final rig = await open(tester, RequestScreen(request: MoneyRequest(waiting1042)));
      expect(find.text('Ali Hassan'), findsOneWidget);
      expect(find.text('SAN-4821'), findsOneWidget);
      expect(find.text('Al Muftah Auto Parts'), findsOneWidget);

      await tester.tap(find.text('Approve QAR 350'));
      await settle(tester);
      expect(find.text('Type the batch number.'), findsOneWidget);
      expect(rig.api.writes, isEmpty);

      await tester.enterText(field('Batch number'), 'B-1210');
      await tester.tap(find.text('Approve QAR 350'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/money-requests/mr1042/approve'], {'amount': 350.0, 'batch_number': 'B-1210', 'note': ''});
      expect(find.text('Approved. The technician has been told.'), findsOneWidget);
      // The same screen now asks how the money was sent.
      expect(find.text('How was it sent?'), findsOneWidget);
      expect(find.text('Mark QAR 350 as sent'), findsOneWidget);
    });

    testWidgets('a smaller amount, typed with Arabic digits', (tester) async {
      final rig = await open(tester, RequestScreen(request: MoneyRequest(waiting1042)));
      await tester.enterText(field('Amount to approve'), '٣٤٠');
      await tester.enterText(field('Batch number'), 'B-1210');
      await tester.enterText(field('Note (optional)'), 'Only the alternator');
      await tester.pump();
      await tester.tap(find.text('Approve QAR 340'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/money-requests/mr1042/approve'], {'amount': 340.0, 'batch_number': 'B-1210', 'note': 'Only the alternator'});
    });

    testWidgets('someone else answered first', (tester) async {
      final rig = Rig(
        api: FakeApi(
          posts: {'/finance/money-requests/mr1042/approve': ApiError('Request is not waiting', status: 409, code: 'NOT_WAITING')},
        ),
      );
      await open(tester, RequestScreen(request: MoneyRequest(waiting1042)), rig: rig);
      await tester.enterText(field('Batch number'), 'B-1210');
      await tester.tap(find.text('Approve QAR 350'));
      await settle(tester);
      expect(find.text('Someone already answered this request.'), findsOneWidget);
      expect(find.text('Batch number'), findsOneWidget, reason: 'the form stays');
    });

    testWidgets('refusing asks why', (tester) async {
      final rig = await open(tester, RequestScreen(request: MoneyRequest(waiting1042)));
      await tester.tap(find.text('Refuse'));
      await settle(tester);
      expect(find.text('Refuse this request?'), findsOneWidget);
      await tester.tap(find.text('Refuse request'));
      await settle(tester);
      expect(find.text('Write a few words.'), findsOneWidget);
      await tester.enterText(sheetField(), 'Bought without asking first');
      await tester.tap(find.text('Refuse request'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/money-requests/mr1042/refuse'], {'reason': 'Bought without asking first'});
      expect(find.text('Refused. The technician has been told.'), findsOneWidget);
      expect(find.textContaining('Refused by Mona Saleh'), findsOneWidget);
    });

    testWidgets('marking an approved request as sent', (tester) async {
      final rig = await open(tester, RequestScreen(request: MoneyRequest(approved1039)));
      expect(find.text('Send to'), findsOneWidget);
      expect(find.text('QNB 0123-456789-001'), findsOneWidget);
      expect(find.descendant(of: find.byType(StatusPill), matching: find.text('Approved')), findsOneWidget);
      expect(find.text('asked for QAR 500'), findsOneWidget);

      await tester.tap(find.text('Bank transfer'));
      await tester.enterText(field('Reference (optional)'), 'TR-5521');
      await tester.pump();
      await tester.tap(find.text('Mark QAR 480 as sent'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/money-requests/mr1039/sent'], {
        'amount': 480.0,
        'method': 'bank_transfer',
        'reference': 'TR-5521',
        'date': today(),
      });
      expect(find.text('Marked as sent. It is on settlement #58.'), findsOneWidget);
      expect(find.text('Settlement #58 · open'), findsOneWidget);
      expect(find.text('Bank transfer · TR-5521'), findsOneWidget);
    });

    testWidgets('a settled request', (tester) async {
      await open(
        tester,
        RequestScreen(
          request: MoneyRequest({
            ...sent1030,
            'settlement': {'id': 's57', 'number': 57, 'status': 'closed'},
          }),
        ),
      );
      expect(find.descendant(of: find.byType(StatusPill), matching: find.text('Settled')), findsOneWidget);
      expect(find.text('Settlement #57 · closed'), findsOneWidget);
      expect(find.text('Fawran · FW88231'), findsOneWidget);
    });
  });

  group('package sales', () {
    testWidgets('the money arrived', (tester) async {
      final rig = await open(tester, const PackageSalesScreen());
      expect(find.text('PKG-2207'), findsOneWidget);
      expect(find.text('QAR 350'), findsOneWidget);
      expect(find.text('Khalid A · Toyota Land Cruiser 2021'), findsOneWidget);
      expect(find.text('14 sold · QAR 4,900'), findsOneWidget);
      expect(find.text('Fawran · 3'), findsOneWidget);

      await tester.enterText(field('Fawran reference (optional)'), 'FW-٧٧١٢');
      await tester.tap(find.text('Money arrived'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/package-sales/ps1/confirm-fawran'], {'reference': 'FW-7712', 'note': ''});
      expect(find.text('Confirmed. The package is on, and the technician has been told.'), findsOneWidget);
    });

    testWidgets('the money did not arrive', (tester) async {
      final rig = await open(tester, const PackageSalesScreen());
      await tester.tap(find.text('Not received'));
      await settle(tester);
      await tester.enterText(sheetField(), 'Nothing in the bank by 6 pm');
      await tester.tap(find.text('Mark as not received'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/package-sales/ps1/reject-fawran'], {'note': 'Nothing in the bank by 6 pm'});
    });
  });

  group('refunds', () {
    Finder inCard(String id, String text) => find.descendant(of: find.byKey(ValueKey(id)), matching: find.text(text));

    testWidgets('a finance admin decides, never the person who asked', (tester) async {
      final rig = await open(tester, const RefundsScreen());
      expect(find.text('To approve 3'), findsOneWidget);
      expect(inCard('rf1', 'SAN-4790 · job'), findsOneWidget);
      expect(inCard('rf1', 'Paid by card'), findsOneWidget);
      expect(inCard('rf1', '"Customer was charged twice"'), findsOneWidget);
      expect(inCard('rf1', 'Approve refund'), findsOneWidget);
      expect(inCard('rf2', 'Approve refund'), findsOneWidget);
      expect(inCard('rf3', 'Approve refund'), findsNothing);
      expect(inCard('rf3', 'You asked for this refund, so another finance admin decides it.'), findsOneWidget);

      await tester.tap(inCard('rf1', 'Approve refund'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/refunds/rf1/approve'], <String, Object?>{});
      expect(find.text('Approved. The refund is on its way.'), findsOneWidget);
    });

    testWidgets('a cash refund needs its reference', (tester) async {
      final rig = await open(tester, const RefundsScreen());
      await tester.tap(inCard('rf2', 'Approve refund'));
      await settle(tester);
      expect(inCard('rf2', 'Type the reference of the refund.'), findsOneWidget);
      expect(rig.api.writes, isEmpty);

      await tester.enterText(find.descendant(of: find.byKey(const ValueKey('rf2')), matching: find.byType(TextField)), 'CASH-0091');
      await tester.tap(inCard('rf2', 'Approve refund'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/refunds/rf2/approve'], {'manual_reference': 'CASH-0091'});
      expect(find.text('Refunded.'), findsOneWidget);
    });

    testWidgets('finance staff see refunds but cannot decide', (tester) async {
      await open(tester, const RefundsScreen(), rig: Rig(user: operator));
      expect(find.text('SAN-4790 · job'), findsWidgets);
      expect(find.text('Approve refund'), findsNothing);
      expect(find.text('Reject'), findsNothing);
    });

    testWidgets('rejecting asks why', (tester) async {
      final rig = await open(tester, const RefundsScreen());
      await tester.tap(inCard('rf1', 'Reject'));
      await settle(tester);
      await tester.enterText(sheetField(), 'Charged once only');
      await tester.tap(find.text('Reject refund'));
      await settle(tester);
      expect(rig.api.bodies['POST /finance/refunds/rf1/reject'], {'reason': 'Charged once only'});
    });

    testWidgets('done refunds show their credit note', (tester) async {
      await open(tester, const RefundsScreen());
      await tester.tap(find.text('Done'));
      await settle(tester);
      expect(find.text('Refunded · CN-0042'), findsOneWidget);
    });
  });

  group('More', () {
    testWidgets('who is signed in, and signing out stops alerts first', (tester) async {
      final rig = Rig();
      rig.push.deviceId = 'd1';
      await open(tester, MoreScreen(openSales: () {}, openRefunds: () {}), rig: rig, refresh: true);
      expect(find.text('Tarek Saleh'), findsOneWidget);
      expect(find.text('Finance admin · Qatar · QAR'), findsOneWidget);
      expect(find.text('1 Fawran sale to confirm'), findsOneWidget);
      expect(find.text('3 to approve'), findsOneWidget);
      expect(find.text('Off'), findsOneWidget, reason: 'alerts are not in this build');

      await tester.tap(find.text('Sign out'));
      await settle(tester);
      expect(find.text('Sign out of Sanad Finance?'), findsOneWidget);
      await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('Sign out')));
      await settle(tester);
      expect(rig.api.writes, contains('DELETE /finance/devices/d1'));
      expect(rig.session.signedIn, isFalse);
      expect(rig.desk.at, isNull);
    });

    testWidgets('alerts: refunds only for finance admins', (tester) async {
      await open(tester, const AlertsScreen());
      expect(find.text('Alerts are not switched on in this copy of the app yet. Everything else works.'), findsOneWidget);
      expect(find.text('A refund to approve'), findsOneWidget);
      await close(tester);

      await open(tester, const AlertsScreen(), rig: Rig(user: operator));
      expect(find.text('A refund to approve'), findsNothing);
      expect(find.text('A Fawran payment to confirm'), findsOneWidget);
    });
  });

  group('the app', () {
    testWidgets('a tapped alert opens its request', (tester) async {
      final rig = Rig();
      rig.push.tap({'type': 'money_request', 'id': 'mr1042'});
      await open(tester, const Shell(), rig: rig);
      expect(find.text('MR-1042'), findsOneWidget);
      expect(find.text('Batch number'), findsOneWidget);
      expect(rig.push.pending, isNull);
      await close(tester);
    });

    testWidgets('the tab bar counts what waits', (tester) async {
      final semantics = tester.ensureSemantics();
      final rig = await open(tester, const Shell());
      expect(find.bySemanticsLabel('Requests, 2'), findsOneWidget);
      expect(find.bySemanticsLabel('More, 4'), findsOneWidget);

      // An alert while the app is open: the figures are read again.
      final before = rig.api.reads.where((r) => r == '/finance/money-requests/journey').length;
      rig.push.arrive({'type': 'money_request', 'id': 'mr1050'});
      await settle(tester);
      expect(rig.api.reads.where((r) => r == '/finance/money-requests/journey').length, before + 1);
      semantics.dispose();
      await close(tester);
    });

    testWidgets('locked: a wrong PIN says how many tries are left, the right one opens', (tester) async {
      final rig = Rig();
      await rig.session.setPin('2580');
      rig.session.lockNow();
      phone(tester);
      await tester.pumpWidget(SanadFinanceApp(session: rig.session, push: rig.push, desk: rig.desk));
      await settle(tester);
      expect(find.text('Sanad Finance is locked'), findsOneWidget);

      Future<void> type(String pin) async {
        for (final d in pin.split('')) {
          await tester.tap(find.byKey(ValueKey('pin-$d')));
          await tester.pump(const Duration(milliseconds: 50));
        }
        await settle(tester);
      }

      await type('1111');
      expect(find.text('That PIN is not right. 4 tries left before this phone is signed out.'), findsOneWidget);
      await type('2580');
      expect(find.text('Sanad Finance is locked'), findsNothing);
      expect(find.text('Finance today'), findsOneWidget);
      await close(tester);
    });

    testWidgets('five wrong PINs sign the phone out', (tester) async {
      final rig = Rig();
      await rig.session.setPin('2580');
      rig.session.lockNow();
      phone(tester);
      await tester.pumpWidget(SanadFinanceApp(session: rig.session, push: rig.push, desk: rig.desk));
      await settle(tester);
      for (var i = 0; i < 5; i++) {
        for (final d in '1111'.split('')) {
          await tester.tap(find.byKey(ValueKey('pin-$d')));
          await tester.pump(const Duration(milliseconds: 50));
        }
        await settle(tester);
      }
      expect(rig.session.signedIn, isFalse);
      expect(find.byType(SignInScreen), findsOneWidget);
      await close(tester);
    });
  });
}

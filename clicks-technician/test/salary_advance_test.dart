import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:clicks_technician/features/job_papers/ui/papers_parts.dart';
import 'package:clicks_technician/features/salary_advance/ui/advance_form_screen.dart';
import 'package:clicks_technician/features/salary_advance/ui/salary_advance_card.dart';
import 'package:clicks_technician/features/salary_advance/ui/salary_advance_screen.dart';
import 'package:clicks_technician/features/salary_advance/ui/signature_box.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_papers.dart';
import 'support/papers_app.dart';
import 'support/test_app.dart';

void main() {
  final phone = PapersPhone();
  setUpAll(loadAppFont);
  setUp(() async {
    await phone.start();
    phone.server.advance = advanceAnswer();
  });
  tearDown(phone.end);

  Future<void> tapText(WidgetTester tester, String text) async {
    await tester.tap(find.text(text).last);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
  }

  Future<void> type(WidgetTester tester, String digits) async {
    for (final key in digits.split('')) {
      await tester.tap(find.descendant(
          of: find.byType(NumberKeys), matching: find.text(key)));
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  Future<void> sign(WidgetTester tester) async {
    await tester.ensureVisible(find.byType(SignatureBox));
    final box = tester.getRect(find.byType(SignatureBox));
    final pen = await tester.startGesture(box.centerLeft + const Offset(40, 0));
    for (var i = 0; i < 30; i++) {
      await pen.moveBy(Offset(6, i.isEven ? -9 : 9));
    }
    await pen.up();
    await tester.pump();
  }

  Future<void> begin(WidgetTester tester, [Widget? screen]) async {
    mockPhonePlugins();
    await open(tester, screen ?? const SalaryAdvanceScreen());
    await settle(tester);
  }

  Future<void> done(WidgetTester tester) async {
    await closeMessages(tester);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));
  }

  bool nextIsOn(WidgetTester tester) => tester
      .widget<BigRedButton>(find.widgetWithText(BigRedButton, 'Next'))
      .onPressed != null;

  testWidgets('how much, sign, send, then it waits for an answer',
      (tester) async {
    await begin(tester);
    expect(find.text('How much do you need?'), findsOneWidget);
    expect(find.text('You can ask for up to QAR 2,600.'), findsOneWidget);
    expect(nextIsOn(tester), isFalse);
    await type(tester, '500');
    await tapText(tester, 'Next');
    expect(find.text('QAR 500'), findsOneWidget);

    // Not without a signature.
    await tapText(tester, 'Sign and send');
    expect(find.text('Sign in the box first.'), findsOneWidget);
    expect(phone.calls('POST'), isEmpty);
    await closeMessages(tester);
    await tester.pump(const Duration(seconds: 1));

    await sign(tester);
    await tapText(tester, 'Sign and send');
    await until(tester, find.text('Sent. Please wait.'));
    expect(find.text('You asked for QAR 500'), findsOneWidget);
    final sent = phone.calls('POST').single.$2 as Map;
    expect(sent['amount'], 500);
    expect(sent['signature'], startsWith('data:image/png;base64,'));
    await done(tester);
  });

  testWidgets('more than the salary allows cannot go on', (tester) async {
    await begin(tester);
    await type(tester, '2601');
    expect(nextIsOn(tester), isFalse);
    await done(tester);
  });

  testWidgets('a cleared signature is no signature', (tester) async {
    await begin(tester);
    await type(tester, '500');
    await tapText(tester, 'Next');
    await sign(tester);
    await tapText(tester, 'Clear');
    await tapText(tester, 'Sign and send');
    expect(find.text('Sign in the box first.'), findsOneWidget);
    expect(phone.calls('POST'), isEmpty);
    await done(tester);
  });

  testWidgets('no internet: said plainly, and nothing typed is lost',
      (tester) async {
    await begin(tester);
    await type(tester, '500');
    await tapText(tester, 'Next');
    await sign(tester);
    phone.server.offline = true;
    await tapText(tester, 'Sign and send');
    await until(tester, find.textContaining('internet'));
    expect(find.text('QAR 500'), findsOneWidget);
    await closeMessages(tester);
    await tester.pump(const Duration(seconds: 1));
    phone.server.offline = false;
    await tapText(tester, 'Sign and send');
    await until(tester, find.text('Sent. Please wait.'));
    await done(tester);
  });

  testWidgets('the server has the last word on the amount', (tester) async {
    await begin(tester);
    await type(tester, '2500');
    await tapText(tester, 'Next');
    await sign(tester);
    phone.server.refuse['POST'] = (400, {'code': 'TOO_MUCH', 'max': 900, 'currency': 'QAR'});
    await tapText(tester, 'Sign and send');
    await until(tester, find.text('You can ask for up to QAR 900.'));
    await done(tester);
  });

  testWidgets('waiting: it can be cancelled, after one question',
      (tester) async {
    phone.server.advance = advanceAnswer(
        canAsk: false, why: 'waiting', current: anAdvance('requested'));
    await begin(tester);
    await tapText(tester, 'Cancel my request');
    await tapText(tester, 'Keep it');
    expect(phone.calls('POST'), isEmpty);
    await tapText(tester, 'Cancel my request');
    await tapText(tester, 'Yes, cancel');
    await until(tester, find.text('Your request is cancelled.'));
    expect(phone.calls('POST').single.$1, endsWith('/a1/cancel'));
    await routeChange(tester);
    expect(find.text(underneath), findsOneWidget);
    await done(tester);
  });

  for (final (name, answer, words) in [
    (
      'approved',
      advanceAnswer(canAsk: false, current: anAdvance('approved')),
      ['QAR 500', 'January', 'QAR 340', 'Finance will send you the money.'],
    ),
    (
      'approved for less',
      advanceAnswer(
          canAsk: false,
          current: anAdvance('approved',
              amount: 1500, approved: 1000, note: 'The most this month.')),
      ['You asked for QAR 1,500. You get', 'QAR 1,000', 'The most this month.'],
    ),
    (
      'money sent',
      advanceAnswer(canAsk: false, current: anAdvance('approved', sent: true)),
      ['We sent you', 'Fawran', 'See my signed form'],
    ),
    (
      'paying back',
      advanceAnswer(
          canAsk: false,
          current: anAdvance('approved', paidBack: 340, sent: true)),
      ['QAR 160', 'QAR 340 of QAR 500 is paid back'],
    ),
    (
      'too early',
      advanceAnswer(canAsk: false, why: 'not_yet', more: {
        'from': '2027-02-14',
        'started': '2026-11-14',
      }),
      ['You can ask from 14 February', '14 Nov 2026'],
    ),
    (
      'no salary on file',
      advanceAnswer(canAsk: false, why: 'no_pay'),
      ['HR has to add your salary first.'],
    ),
  ]) {
    testWidgets('$name: what the page says', (tester) async {
      phone.server.advance = answer;
      await begin(tester);
      for (final text in words) {
        expect(find.textContaining(text), findsWidgets, reason: text);
      }
      expect(find.text('How much do you need?'), findsNothing);
      await done(tester);
    });
  }

  testWidgets('not approved: the reason, and asking again', (tester) async {
    phone.server.advance = advanceAnswer(
        current: anAdvance('refused', note: 'Please ask next month.'));
    await begin(tester);
    expect(find.text('Please ask next month.'), findsOneWidget);
    await tapText(tester, 'Ask again');
    expect(find.text('How much do you need?'), findsOneWidget);
    await systemBack(tester);
    expect(find.text('Please ask next month.'), findsOneWidget);
    await done(tester);
  });

  testWidgets('an answer that comes while the page is open shows by itself',
      (tester) async {
    phone.server.advance = advanceAnswer(
        canAsk: false, why: 'waiting', current: anAdvance('requested'));
    await begin(tester);
    expect(find.text('Sent. Please wait.'), findsOneWidget);
    phone.server.advance =
        advanceAnswer(canAsk: false, current: anAdvance('approved'));
    PapersEvents.receiveAs(PapersEvents.advanceType,
        const {'advance_id': 'a1', 'status': 'approved'});
    await until(tester, find.text('Finance will send you the money.'));
    await done(tester);
  });

  testWidgets('back from the background, the page looks again',
      (tester) async {
    phone.server.advance = advanceAnswer(
        canAsk: false, why: 'waiting', current: anAdvance('requested'));
    await begin(tester);
    phone.server.advance =
        advanceAnswer(canAsk: false, current: anAdvance('approved'));
    for (final state in [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await until(tester, find.text('Finance will send you the money.'));
    await done(tester);
  });

  testWidgets('the signed form opens', (tester) async {
    phone.server
      ..advance = advanceAnswer(canAsk: false, current: anAdvance('approved'))
      ..form = signedForm();
    await begin(tester);
    await tapText(tester, 'See my signed form');
    await until(tester, find.byType(AdvanceFormSheet));
    expect(find.textContaining('SA-QA-2026-0003'), findsOneWidget);
    expect(find.text('Khalid Hassan'), findsWidgets);
    expect(find.textContaining('Noura Al Sayed'), findsWidgets);
    await done(tester);
  });

  testWidgets('the card on Earnings: there only where it is switched on',
      (tester) async {
    await begin(tester, const Scaffold(body: SalaryAdvanceCard()));
    expect(find.text('Salary advance'), findsOneWidget);
    await tapText(tester, 'Ask for an advance');
    await until(tester, find.text('How much do you need?'));
    await done(tester);

    phone.server.advance = null;
    await begin(tester, const Scaffold(body: SalaryAdvanceCard()));
    expect(find.text('Salary advance'), findsNothing);
    await done(tester);
  });
}

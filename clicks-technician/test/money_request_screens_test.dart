import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/home/ui/view/notifications_screen.dart';
import 'package:clicks_technician/features/money_requests/logic/money_request_events.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_detail_screen.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_form_screen.dart';
import 'package:clicks_technician/features/money_requests/ui/money_requests_screen.dart';
import 'package:clicks_technician/features/money_requests/data/money_request.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

Map<String, dynamic> _request(String status) => {
      'id': 'r1',
      'number': 12,
      'label': 'MR-12',
      'purpose': 'job_part',
      'status': status,
      'currency': 'QAR',
      'amount_requested': 350,
      'amount_approved': status == 'waiting' ? null : 300,
      'amount_sent': status == 'sent' ? 300 : null,
      'job': {'id': 'job1', 'reference': 'SAN-4821'},
      'shop': 'Al Attiyah Auto Parts',
      'vendor': {
        'id': 'v1',
        'name': 'Al Attiyah Auto Parts',
        'name_ar': 'العطية لقطع الغيار',
      },
      'note': 'Alternator for the Land Cruiser.',
      'has_photo': false,
      'finance_note': 'Our usual supplier has it for 300.',
      'refused_reason': '',
      'fawran_reference': status == 'sent' ? 'FW-30418827' : '',
      'created_at': '2026-12-01T07:40:00.000Z',
      'approved_at': status == 'waiting' ? null : '2026-12-01T07:52:00.000Z',
      'sent_at': status == 'sent' ? '2026-12-01T08:05:00.000Z' : null,
    };

/// Finance's vendors, as the form's list reads them.
const _vendors = {
  'vendors': [
    {'id': 'v1', 'name': 'Al Attiyah Auto Parts', 'name_ar': 'العطية لقطع الغيار'},
    {'id': 'v2', 'name': 'Al Noor Batteries', 'name_ar': 'بطاريات النور'},
    {'id': 'v3', 'name': 'Zed Tyres', 'name_ar': ''},
  ],
};

void main() {
  setUpAll(loadAppFont);

  late FakeApi api;

  setUp(() async {
    debugSetAppLanguage(null);
    MoneyRequestEvents.debugReset();
    api = FakeApi((request) => request.path.endsWith('/vendors')
        ? json(200, _vendors)
        : json(201, {'request': _request('waiting')}));
    await startFakeApi(api, token: 'token');
  });

  testWidgets('from a job: Parts is chosen and its job ID filled in',
      (tester) async {
    await open(
      tester,
      const MoneyRequestFormScreen(jobId: 'job1', jobReference: 'SAN-4821'),
    );
    // Purchases are parts and battery refills only (owner, 1 Dec 2026; the
    // second was "Battery stock" until 9 Dec 2026).
    expect(find.text('Parts'), findsOneWidget);
    expect(find.text('Battery refill'), findsOneWidget);
    expect(find.text('Battery stock'), findsNothing);
    for (final gone in ['Petrol', 'Tool', 'General purchase', 'Part']) {
      expect(find.text(gone), findsNothing);
    }
    final job = tester.widget<TextField>(find.byKey(const ValueKey('money-job')));
    expect(job.controller!.text, 'SAN-4821');
    // A battery refill names its job too: the box stays, still filled in.
    await tester.tap(find.text('Battery refill'));
    await settle(tester);
    expect(
      tester
          .widget<TextField>(find.byKey(const ValueKey('money-job')))
          .controller!
          .text,
      'SAN-4821',
    );
    expect(find.text('Finance sends approved money to you by Fawran.'),
        findsOneWidget);
    await closeMessages(tester);
  });

  testWidgets('from Earnings: no job choice; mistakes shown on Send',
      (tester) async {
    await open(tester, const MoneyRequestFormScreen());
    expect(find.text('Parts'), findsOneWidget);
    // The job ID box is there from the start, empty.
    expect(
      tester
          .widget<TextField>(find.byKey(const ValueKey('money-job')))
          .controller!
          .text,
      isEmpty,
    );

    await tester.tap(find.text('Send request'));
    await settle(tester);
    expect(find.text('Choose what the money is for.'), findsOneWidget);
    expect(find.text('Enter the amount.'), findsOneWidget);
    // The Job ID may be left empty for now (owner, 10 Dec 2026).
    expect(find.text('Enter the Job ID.'), findsNothing);
    expect(find.text('Job ID (optional)'), findsOneWidget);
    expect(find.text('Choose the vendor.'), findsOneWidget);
    expect(find.text('Write a short note: what you are buying and why.'),
        findsOneWidget);
    // Only the vendor list was read: nothing was sent.
    expect(api.requests.where((r) => r.method == 'POST'), isEmpty);
    // One box for anything else (owner, 9 Dec 2026): no shop box any more.
    expect(find.text('Additional details'), findsOneWidget);
    expect(find.text('Shop'), findsNothing);
    expect(find.byType(TextField), findsNWidgets(3));

    // The box stays whichever purpose is chosen.
    for (final purpose in ['Parts', 'Battery refill']) {
      await tester.tap(find.text(purpose));
      await settle(tester);
      expect(find.byKey(const ValueKey('money-job')), findsOneWidget);
    }
    await closeMessages(tester);
  });

  testWidgets('a sent request opens on its detail, waiting', (tester) async {
    await open(
      tester,
      const MoneyRequestFormScreen(jobId: 'job1', jobReference: 'SAN-4821'),
    );
    // Job ID, amount, additional details.
    await tester.enterText(find.byType(TextField).at(1), '350');
    await tester.enterText(find.byType(TextField).at(2), 'Alternator');

    // The vendor: picked from finance's list, found by either name.
    await tester.tap(find.byKey(const ValueKey('money-vendor')));
    await routeChange(tester);
    await settle(tester);
    expect(find.text('Al Attiyah Auto Parts'), findsOneWidget);
    expect(find.text('Al Noor Batteries'), findsOneWidget);
    expect(find.text('Zed Tyres'), findsOneWidget);
    final search = find.byKey(const ValueKey('money-vendor-search'));
    await tester.enterText(search, 'النور');
    await settle(tester);
    expect(find.text('Al Noor Batteries'), findsOneWidget);
    expect(find.text('Zed Tyres'), findsNothing);
    await tester.enterText(search, 'nothing like this');
    await settle(tester);
    expect(
      find.text(
          'No vendor has this name. Check the spelling, or ask finance to add the vendor.'),
      findsOneWidget,
    );
    await tester.enterText(search, 'ATTIYAH');
    await settle(tester);
    await tester.tap(find.text('Al Attiyah Auto Parts'));
    await routeChange(tester);
    await settle(tester);
    // Back on the form, the box shows the vendor with its other name.
    expect(find.text('Al Attiyah Auto Parts'), findsOneWidget);
    expect(find.text('العطية لقطع الغيار'), findsOneWidget);

    await tester.tap(find.text('Send request'));
    await routeChange(tester);
    await settle(tester);
    final sent = api.requests.singleWhere((r) => r.method == 'POST');
    expect((sent.data as Map)['vendor_id'], 'v1');
    expect(find.byType(MoneyRequestDetailScreen), findsOneWidget);
    expect(find.text('Waiting for finance'), findsOneWidget);
    expect(find.text('Cancel request'), findsOneWidget);
    // The request names its vendor.
    final detail = find.byType(MoneyRequestDetailScreen);
    expect(find.descendant(of: detail, matching: find.text('Vendor')),
        findsOneWidget);
    expect(
      find.descendant(
          of: detail, matching: find.text('Al Attiyah Auto Parts')),
      findsOneWidget,
    );
    await closeMessages(tester);
  });

  testWidgets('a vendor list that did not load offers Retry', (tester) async {
    var fail = true;
    api.answer = (request) => request.path.endsWith('/vendors')
        ? (fail ? json(500, {'message': 'x'}) : json(200, _vendors))
        : json(201, {'request': _request('waiting')});
    await open(tester, const MoneyRequestFormScreen());
    await tester.tap(find.byKey(const ValueKey('money-vendor')));
    await routeChange(tester);
    await settle(tester);
    expect(
      find.text(
          'Could not load the vendors. Check your connection and try again.'),
      findsOneWidget,
    );
    fail = false;
    await tester.tap(find.text('Retry'));
    await settle(tester);
    expect(find.text('Zed Tyres'), findsOneWidget);
    await closeMessages(tester);
  });

  testWidgets('a sent request shows the amount, what was asked and Fawran',
      (tester) async {
    api.answer = (_) => json(200, {'request': _request('sent')});
    await open(
      tester,
      MoneyRequestDetailScreen(
        requestId: 'r1',
        initial: MoneyRequest.tryParse(_request('sent')),
      ),
    );
    await settle(tester);
    expect(find.text('Sent to you by Fawran'), findsOneWidget);
    expect(find.text('QAR 300'), findsOneWidget);
    expect(find.text('You asked for QAR 350'), findsOneWidget);
    // The transfer reference is finance's record, not shown here.
    expect(find.textContaining('FW-30418827'), findsNothing);
    expect(find.text('Parts for job SAN-4821'), findsOneWidget);
    expect(find.text('Our usual supplier has it for 300.'), findsOneWidget);
    // Answered by finance: it can no longer be cancelled.
    expect(find.text('Cancel request'), findsNothing);
  });

  testWidgets('the Earnings card counts what is waiting', (tester) async {
    api.answer = (_) => json(200, {
          'requests': [],
          'page': 1,
          'limit': 1,
          'total': 0,
          'summary': {'waiting': 1, 'approved': 0, 'sent_this_week': 1},
        });
    usePhoneScreen(tester);
    await tester.pumpWidget(testApp(
      home: const Scaffold(
        body: Padding(padding: EdgeInsets.all(16), child: MoneyRequestsCard()),
      ),
    ));
    await settle(tester);
    expect(find.text('Money requests'), findsOneWidget);
    expect(find.text('1 waiting · 1 sent this week'), findsOneWidget);
    expect(find.text('Request money'), findsOneWidget);
  });

  testWidgets('a money row in the inbox opens that request', (tester) async {
    api.answer = (_) => json(200, {'request': _request('approved')});
    usePhoneScreen(tester);
    await tester.pumpWidget(testApp(
      home: Scaffold(
        body: NotificationsCard(showBody: true, items: [
          {
            'title': 'Money request approved',
            'body': 'Finance approved QAR 300 for your request MR-12.',
            'type': 'money_request',
            'data': {'request_id': 'r1', 'status': 'approved'},
            'createdAt': DateTime.now().toUtc().toIso8601String(),
          },
        ]),
      ),
    ));
    await tester.tap(find.text('Money request approved'));
    await routeChange(tester);
    await settle(tester);
    expect(find.byType(MoneyRequestDetailScreen), findsOneWidget);
    expect(find.text('Approved. Finance is sending it.'), findsOneWidget);
  });
}

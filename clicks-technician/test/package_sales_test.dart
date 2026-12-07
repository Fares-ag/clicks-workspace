import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/package_sales/data/package_sale.dart';
import 'package:clicks_technician/features/package_sales/logic/package_sale_events.dart';
import 'package:clicks_technician/features/package_sales/ui/choose_package_screen.dart';
import 'package:clicks_technician/features/package_sales/ui/how_pay_screen.dart';
import 'package:clicks_technician/features/package_sales/ui/my_sales_screen.dart';
import 'package:clicks_technician/features/package_sales/ui/sale_parts.dart';
import 'package:clicks_technician/features/package_sales/ui/sale_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

Map<String, dynamic> _sale(
  String status, {
  String method = 'fawran',
  bool hasApp = true,
  String endedReason = '',
}) => {
  'id': 's1',
  'number': 'PKG-00012',
  'status': status,
  'method': method,
  'plan': {'name': 'Gold Care', 'name_ar': 'العناية الذهبية'},
  'duration_months': 1,
  'price': 149,
  'currency': 'QAR',
  'customer': {
    'name': 'Ahmed Saleh',
    'first_name': 'Ahmed',
    'phone': '+97455123344',
    'has_app': hasApp,
  },
  'vehicle': {'label': 'Toyota Land Cruiser 2022', 'plate': '123456'},
  'ended_reason': endedReason,
  'reference': method == 'card' ? 'RC-8821' : '',
  'finance': {
    'note': status == 'not_received' ? 'Nothing arrived on 6 Dec.' : '',
  },
  'created_at': DateTime.now().toUtc().toIso8601String(),
  'paid_at': status == 'paid' ? DateTime.now().toUtc().toIso8601String() : null,
  'valid_until': status == 'paid' ? '2027-01-06T00:00:00.000Z' : null,
};

SaleOptions _options({bool fawran = true}) => SaleOptions.parse({
  'customer': {'id': 'c1', 'name': 'Ahmed Saleh', 'first_name': 'Ahmed'},
  'vehicle': {'id': 'v1', 'label': 'Toyota Land Cruiser', 'plate': '1'},
  'currency': 'QAR',
  'methods': {'cash': true, 'card': true, 'fawran': fawran},
  'fawran_number': '+97444001122',
  'cash_balance': 350,
});

SalePlan _plan() => SalePlan.parse({
  'id': 'p1',
  'name_en': 'Gold Care',
  'intervals': [
    {'interval': 'month', 'duration_months': 1, 'price': 149},
  ],
});

void main() {
  setUpAll(loadAppFont);

  late FakeApi api;

  setUp(() async {
    debugSetAppLanguage(null);
    PackageSaleEvents.debugReset();
    api = FakeApi((_) => json(200, {'sale': _sale('waiting_finance')}));
    await startFakeApi(api, token: 'token');
  });

  test('a sale reads from the server shape', () {
    final sale = PackageSale.tryParse(_sale('paid', method: 'cash'))!;
    expect(sale.number, 'PKG-00012');
    expect(sale.status, SaleStatus.paid);
    expect(sale.method, SaleMethod.cash);
    expect(sale.planName, 'Gold Care');
    expect(sale.customerFirstName, 'Ahmed');
    expect(sale.validUntil, isNotNull);
    expect(PackageSale.tryParse({'status': 'paid'}), isNull);
    expect(SaleStatus.fromWire('something_new'), SaleStatus.unknown);
  });

  test('the customer pays by cash, card machine or Fawran: no link', () {
    expect(SaleMethod.values.map((m) => m.wire), ['cash', 'card', 'fawran']);
    expect(SaleMethod.fromWire('link'), isNull);

    expect(_options().methods, {
      SaleMethod.cash,
      SaleMethod.card,
      SaleMethod.fawran,
    });
    expect(_options(fawran: false).methods, {SaleMethod.cash, SaleMethod.card});

    // An older server that still offers a link: it is not a choice here.
    final old = SaleOptions.parse({
      'methods': {'link': true, 'cash': true, 'card': true, 'fawran': false},
      'link_hours': 24,
    });
    expect(old.methods, {SaleMethod.cash, SaleMethod.card});

    // The summary no longer counts sales waiting for a link to be paid.
    final summary = SalesSummary.parse({
      'month_count': 2,
      'month_total': 298,
      'waiting_finance': 1,
      'waiting_payment': 3,
    });
    expect(summary.monthCount, 2);
    expect(summary.waitingFinance, 1);
  });

  testWidgets('Choose a package: the first frame, before the packages load, '
      'does not crash (CLICKS-TECHNICIAN-6)', (tester) async {
    api.answer = (r) => r.path.endsWith('/package-sales/plans')
        ? json(200, {
            'customer': {'id': 'c1', 'name': 'Ahmed Saleh'},
            'vehicle': {'id': 'v1', 'label': 'Toyota Land Cruiser'},
            'currency': 'QAR',
            'methods': {'cash': true},
            'plans': [
              {
                'id': 'p2',
                'name_en': 'Silver Wash',
                'blocked': 'on_this_car',
                'intervals': [
                  {'interval': 'month', 'duration_months': 1, 'price': 49},
                ],
              },
              {
                'id': 'p1',
                'name_en': 'Gold Care',
                'intervals': [
                  {'interval': 'month', 'duration_months': 1, 'price': 149},
                ],
              },
            ],
          })
        : json(404, {});
    await open(
      tester,
      ChoosePackageScreen(
        customer: const SaleCustomer(
          id: 'c1',
          name: 'Ahmed Saleh',
          firstName: 'Ahmed',
          phone: '+97455123344',
          hasApp: true,
        ),
        car: const SaleCar(id: 'v1', label: 'Toyota Land Cruiser', plate: '1'),
      ),
    );
    expect(tester.takeException(), isNull);
    await settle(tester);
    expect(tester.takeException(), isNull);
    // Loaded: the one that can be sold comes first.
    final gold = tester.getTopLeft(find.text('Gold Care').first).dy;
    final silver = tester.getTopLeft(find.textContaining('Silver Wash').first).dy;
    expect(gold, lessThan(silver));
  });

  testWidgets('How will they pay: cash first, then card machine and Fawran', (
    tester,
  ) async {
    final plan = _plan();
    await open(
      tester,
      HowPayScreen(
        options: _options(),
        plan: plan,
        interval: plan.intervals.first,
      ),
    );
    expect(find.text('Cash'), findsOneWidget);
    expect(find.text('Card machine'), findsOneWidget);
    expect(find.text('Fawran'), findsOneWidget);
    expect(find.textContaining('link'), findsNothing);
    // Cash is chosen to begin with.
    expect(find.text('Next'), findsOneWidget);

    // Fawran starts the sale and shows what the customer sends.
    await tester.tap(find.text('Fawran'));
    await settle(tester);
    expect(find.text('Customer pays by Fawran'), findsOneWidget);
    await tester.tap(find.text('Customer pays by Fawran'));
    await settle(tester);
    await routeChange(tester);
    final sent = api.to('/package-sales').single.data as Map;
    expect(sent['method'], 'fawran');
    expect(sent.containsKey('phone'), isFalse);
    expect(find.text('Paid by Fawran'), findsOneWidget);
  });

  testWidgets('How will they pay: no Fawran when it is switched off', (
    tester,
  ) async {
    final plan = _plan();
    await open(
      tester,
      HowPayScreen(
        options: _options(fawran: false),
        plan: plan,
        interval: plan.intervals.first,
      ),
    );
    expect(find.text('Cash'), findsOneWidget);
    expect(find.text('Card machine'), findsOneWidget);
    expect(find.text('Fawran'), findsNothing);
  });

  testWidgets('Fawran confirmed: the waiting screen reads again and shows it', (
    tester,
  ) async {
    await open(
      tester,
      SaleScreen(
        sale: PackageSale.tryParse(_sale('waiting_finance'))!,
        fromFlow: true,
        fawranNumber: '+97444001122',
      ),
    );
    expect(find.text('Waiting for finance'), findsOneWidget);
    expect(find.text('Cancel the offer'), findsOneWidget);

    // Finance confirms: the screen reads again and shows it.
    api.answer = (_) => json(200, {'sale': _sale('paid')});
    PackageSaleEvents.receive({
      'sale_id': 's1',
      'event': 'fawran_confirmed',
    }, notice: false);
    await settle(tester);
    expect(find.text('Paid. Gold Care is on.'), findsOneWidget);
    expect(find.text('Waiting for finance'), findsNothing);
    await closeMessages(tester);
  });

  testWidgets('a waiting Fawran offer can be cancelled', (tester) async {
    await open(
      tester,
      SaleScreen(
        sale: PackageSale.tryParse(_sale('waiting_finance'))!,
        fawranNumber: '+97444001122',
      ),
    );
    await tester.tap(find.text('Cancel the offer'));
    await routeChange(tester);
    expect(
      find.text('The offer ends and nothing is switched on.'),
      findsOneWidget,
    );

    api.answer =
        (_) =>
            json(200, {'sale': _sale('not_paid', endedReason: 'technician')});
    await tester.tap(find.widgetWithText(FilledButton, 'Cancel the offer'));
    await routeChange(tester);
    await settle(tester);
    expect(api.to('/s1/cancel'), hasLength(1));
    expect(find.text('Not paid'), findsOneWidget);
    expect(find.textContaining('You cancelled the offer.'), findsOneWidget);
  });

  testWidgets('an old "waiting_payment" sale or "link" method does not crash', (
    tester,
  ) async {
    final old = PackageSale.tryParse(_sale('waiting_payment', method: 'link'))!;
    expect(old.status, SaleStatus.unknown);
    expect(old.status.waiting, isFalse);
    expect(old.method, isNull);

    await open(tester, SaleScreen(sale: old));
    expect(tester.takeException(), isNull);
    expect(find.text('Package sale'), findsOneWidget);
    expect(find.text('Done'), findsOneWidget);
    expect(find.text('Waiting for payment'), findsNothing);

    // Paid by a link before it was taken out: shown as plainly paid.
    final paid = PackageSale.tryParse(_sale('paid', method: 'link'))!;
    expect(saleStatusLabel(paid), 'Paid');
    await open(tester, SaleScreen(sale: paid));
    expect(tester.takeException(), isNull);
    expect(find.text('Paid. Gold Care is on.'), findsOneWidget);
  });

  testWidgets('Fawran: what the customer sends, and nothing in your cash', (
    tester,
  ) async {
    await open(
      tester,
      SaleScreen(
        sale: PackageSale.tryParse(_sale('waiting_finance', method: 'fawran'))!,
        fawranNumber: '+97444001122',
      ),
    );
    expect(find.text('Waiting for finance'), findsOneWidget);
    expect(find.text('Note on the transfer'), findsOneWidget);
    expect(find.textContaining('PKG-00012'), findsWidgets);
    expect(
      find.text(
        'The money goes to Sanad, not to you, so nothing is added to your cash.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('cash sale paid: says it was added to the cash balance', (
    tester,
  ) async {
    await open(
      tester,
      SaleScreen(sale: PackageSale.tryParse(_sale('paid', method: 'cash'))!),
    );
    expect(find.text('Paid. Gold Care is on.'), findsOneWidget);
    expect(
      find.textContaining('was added to your cash balance'),
      findsOneWidget,
    );
  });

  testWidgets('paid for a customer with no app yet: how to see it', (
    tester,
  ) async {
    await open(
      tester,
      SaleScreen(
        sale:
            PackageSale.tryParse(_sale('paid', method: 'card', hasApp: false))!,
      ),
    );
    expect(
      find.textContaining('after signing in to the Sanad RSA app'),
      findsOneWidget,
    );
    expect(find.textContaining('in the Sanad RSA app now'), findsNothing);
  });

  testWidgets('an offer the technician cancelled says so', (tester) async {
    await open(
      tester,
      SaleScreen(
        sale:
            PackageSale.tryParse(_sale('not_paid', endedReason: 'technician'))!,
      ),
    );
    expect(find.text('Not paid'), findsOneWidget);
    expect(find.textContaining('You cancelled the offer.'), findsOneWidget);
  });

  testWidgets('cash: Confirm before the tick says what is missing', (
    tester,
  ) async {
    final plan = _plan();
    await open(
      tester,
      TakePaymentScreen(
        options: _options(),
        plan: plan,
        interval: plan.intervals.first,
        method: SaleMethod.cash,
      ),
    );
    await tester.tap(find.text('Confirm cash received'));
    await settle(tester);
    expect(
      find.text('Tick the box once the customer has paid you the cash.'),
      findsOneWidget,
    );
    expect(api.to('/package-sales'), isEmpty);

    // Ticking clears the message.
    await tester.tap(find.byKey(const ValueKey('sale-cash-tick')));
    await settle(tester);
    expect(
      find.text('Tick the box once the customer has paid you the cash.'),
      findsNothing,
    );

    // The card machine's receipt error goes away as soon as it is typed.
    await tester.tap(find.text('Card machine'));
    await settle(tester);
    await tester.tap(find.text('Confirm card payment'));
    await settle(tester);
    expect(
      find.text('Enter the receipt number from the card machine.'),
      findsOneWidget,
    );
    await tester.enterText(find.byKey(const ValueKey('sale-receipt')), '44');
    await settle(tester);
    expect(
      find.text('Enter the receipt number from the card machine.'),
      findsNothing,
    );
  });

  testWidgets('Fawran not received: finance\'s note is shown', (tester) async {
    await open(
      tester,
      SaleScreen(
        sale: PackageSale.tryParse(_sale('not_received', method: 'fawran'))!,
      ),
    );
    expect(find.text('Not received'), findsOneWidget);
    expect(find.textContaining('Nothing arrived on 6 Dec.'), findsOneWidget);
  });

  testWidgets('My package sales: month tiles, Today heading and status pills', (
    tester,
  ) async {
    api.answer =
        (_) => json(200, {
          'summary': {
            'month_count': 2,
            'month_total': 298,
            'waiting_finance': 1,
            'currency': 'QAR',
          },
          'sales': [
            _sale('paid', method: 'cash'),
            _sale('waiting_finance', method: 'fawran'),
          ],
        });
    await open(tester, const MySalesScreen());
    await settle(tester);
    expect(find.text('Sold this month'), findsOneWidget);
    expect(find.text('1 Fawran sales waiting for finance'), findsOneWidget);
    expect(find.text('TODAY'), findsOneWidget);
    expect(find.text('Fawran, waiting'), findsOneWidget);
    expect(
      find.text(
        '"Not paid" means the offer was cancelled before it was paid. Nothing was switched on.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('Arabic: the sale screen speaks Arabic with سند and فورا', (
    tester,
  ) async {
    debugSetAppLanguage('ar');
    await open(
      tester,
      SaleScreen(
        sale: PackageSale.tryParse(_sale('waiting_finance', method: 'fawran'))!,
        fawranNumber: '+97444001122',
      ),
    );
    expect(find.text('الدفع عبر فورا'), findsOneWidget);
    expect(find.textContaining('سند'), findsWidgets);
    expect(find.text('العناية الذهبية'), findsNothing); // only inside sentences
    debugSetAppLanguage(null);
  });
}

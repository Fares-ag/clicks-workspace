import 'package:clicks_user/core/config/market.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:clicks_user/features/home/inspection_fee.dart';
import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';

/// A job as the server sends it: priced, in the money of its own country.
Map<String, dynamic> job(String id, String? currency, {num total = 300}) => {
      '_id': id,
      'job_reference': 'JOB-$id',
      'jobType': 'Battery',
      'job_status': 'completed',
      'dateTime': '2026-11-26T08:00:00.000Z',
      'price': total,
      'pricing': {
        'total': total,
        if (currency != null) 'currency': currency,
      },
    };

void main() {
  setUp(() {
    PublicConfig.resetMarketsForTests();
    forgetJobCurrencies();
    Intl.defaultLocale = 'en';
  });
  tearDown(() {
    PublicConfig.resetMarketsForTests();
    forgetJobCurrencies();
    Intl.defaultLocale = null;
  });

  test('a job names its own currency, whichever country the app is showing',
      () {
    // The app is in Qatar; the customer also has a job in Cairo.
    expect(PublicConfig.market, Market.qatar);
    final cairo = job('eg1', 'EGP');
    final doha = job('qa1', 'QAR');

    expect(jobCurrencyCode(cairo), 'EGP');
    expect(jobCurrencyCode(doha), 'QAR');
    expect(currencyLabel(jobCurrencyCode(cairo)), 'EGP');

    // Reading the price is enough for the screens that only know the id
    // (job in progress, waiting for payment) to name the currency.
    expect(jobPayableTotal(cairo), 300);
    expect(jobPayableTotal(doha), 300);
    expect(jobCurrencyLabel('eg1'), 'EGP');
    expect(jobCurrencyLabel('qa1'), 'QAR');
  });

  test('in Arabic the currency is written the Arabic way', () {
    Intl.defaultLocale = 'ar';
    jobPayableTotal(job('eg1', 'EGP'));
    jobPayableTotal(job('qa1', 'QAR'));
    expect(jobCurrencyLabel('eg1'), 'ج.م');
    expect(jobCurrencyLabel('qa1'), 'ر.ق');
    // One the app has no short form for is written as its code.
    expect(currencyLabel('KWD'), 'KWD');
  });

  test('the history keeps each job\'s currency', () {
    final cairo = JobDto.fromJson(job('eg1', 'EGP'));
    final old = JobDto.fromJson(job('old1', null));
    expect(cairo.currency, 'EGP');
    expect(cairo.total, 300);
    // An older server sends no currency: the app's own country's is used.
    expect(old.currency, isNull);
  });

  test('the answer to "what is the total" also names the currency', () {
    noteJobCurrencyFor('eg9', 'egp');
    expect(jobCurrencyLabel('eg9'), 'EGP');
    // Nonsense is ignored, not shown.
    noteJobCurrencyFor('eg9', '');
    noteJobCurrencyFor('eg9', 'pounds');
    expect(jobCurrencyLabel('eg9'), 'EGP');
  });

  test('a sentence is rewritten for the money of what it is about', () {
    // In Qatar, about an Egypt job: riyals become pounds.
    expect(
      textInCurrency('Pay QAR 100', 'EGP', market: Market.qatar),
      'Pay EGP 100',
    );
    expect(
      textInCurrency('ادفع 100 ر.ق', 'EGP', market: Market.qatar),
      'ادفع 100 ج.م',
    );
    // The same currency, none, or nonsense: the sentence is left alone.
    expect(textInCurrency('Pay QAR 100', 'QAR', market: Market.qatar), 'Pay QAR 100');
    expect(textInCurrency('Pay QAR 100', null, market: Market.qatar), 'Pay QAR 100');
    expect(textInCurrency('Pay QAR 100', 'pounds', market: Market.qatar), 'Pay QAR 100');
  });

  test('a package and a fee carry their own currency', () {
    final plan = MembershipPlan.fromJson({
      'id': 'p1',
      'code': 'wash',
      'name_en': 'Wash',
      'currency': 'QAR',
      'intervals': [
        {'interval': 'month', 'priceQar': 100, 'durationMonths': 1},
      ],
    });
    expect(plan.currency, 'QAR');
    expect(MembershipPlan.fromJson({'id': 'p2', 'code': 'old'}).currency, isNull);

    final mine = CustomerMembership.fromJson({
      'id': 'm1',
      'status': 'active',
      'interval': 'month',
      'priceQar': 100,
      'currency': 'QAR',
    });
    expect(mine.currency, 'QAR');

    // The fee says its own currency; an older server's fee takes the job's.
    final said = InspectionFee.fromJob({
      'inspection_fee': {'status': 'due', 'amount': 100, 'currency': 'EGP'},
    });
    expect(said?.currency, 'EGP');
    final fromJob = InspectionFee.fromJob({
      'pricing': {'total': 0, 'currency': 'QAR'},
      'inspection_fee': {'status': 'due', 'amount': 100},
    });
    expect(fromJob?.currency, 'QAR');
  });
}

import 'package:clicks_admin/features/memberships/membership_api.dart';
import 'package:clicks_admin/features/memberships/plan_form.dart';
import 'package:flutter_test/flutter_test.dart';

// The same cases as the website's pages/Memberships/planForm.test.js.
const plus = <String, dynamic>{
  'code': 'plus',
  'name_en': 'Plus',
  'name_ar': 'بلس',
  'discountPercent': 15,
  'eligibleServiceTypes': ['Oil Change'],
  'coversEmergency': false,
  'active': true,
  'sortOrder': 2,
  'intervals': [
    {
      'interval': 'month',
      'durationMonths': 1,
      'priceQar': 39,
      'included': [
        {
          'serviceTypes': ['Car Wash - Full'],
          'quota': 1,
          'bucket': 'wash',
        },
      ],
    },
    {'interval': 'year', 'durationMonths': 12, 'priceQar': 299, 'included': []},
  ],
};

void main() {
  test('round-trips an existing plan unchanged', () {
    final form = PlanForm.fromPlan(plus, null);
    expect(form.toPayload(), {
      'code': 'plus',
      'name_en': 'Plus',
      'name_ar': 'بلس',
      'category': 'general',
      'description_en': '',
      'description_ar': '',
      'discountPercent': 15,
      'eligibleServiceTypes': ['Oil Change'],
      'coversEmergency': false,
      'active': true,
      'sortOrder': 2,
      'intervals': [
        {
          'interval': 'month',
          'durationMonths': 1,
          'priceQar': 39,
          'included': [
            {
              'serviceTypes': ['Car Wash - Full'],
              'quota': 1,
              'bucket': 'wash',
              'per': 'period',
            },
          ],
        },
        {
          'interval': 'year',
          'durationMonths': 12,
          'priceQar': 299,
          'included': [],
        },
      ],
    });
    expect(validatePlanForm(form), isEmpty);
  });

  test(
    'a new plan starts monthly-only with the default discounted services',
    () {
      final form = PlanForm.fromPlan(null, {
        'defaultDiscountServiceTypes': ['Oil Change', 'Tyre Change'],
      });
      expect(form.intervals['month']!.enabled, isTrue);
      expect(form.intervals['year']!.enabled, isFalse);
      expect(form.eligibleServiceTypes, ['Oil Change', 'Tyre Change']);
      expect(form.active, isTrue);
    },
  );

  test('a disabled billing option is left out of the payload', () {
    final form = PlanForm.fromPlan(plus, null);
    form.intervals['year']!.enabled = false;
    final rows = form.toPayload()['intervals'] as List;
    expect(rows.map((r) => r['interval']), ['month']);
  });

  test('flags the same problems the API refuses', () {
    final form =
        PlanForm.fromPlan(plus, null)
          ..code = 'Gold Plan'
          ..discountPercent = '150';
    form.intervals['month']!
      ..priceQar = '0'
      ..included.add(IncludedForm(quota: '1.5', bucket: 'wash'));
    final errors = validatePlanForm(form).join('\n');
    expect(errors, contains('Code must be'));
    expect(errors, contains('between 0 and 100'));
    expect(errors, contains('more than 0 QAR'));
    expect(errors, contains('at least one service'));
    expect(errors, contains('whole number, 1-1000'));
    expect(errors, contains('share the counter "wash"'));
  });

  test(
    'an active plan needs a billing option; an inactive one may have none',
    () {
      final form = PlanForm.fromPlan(plus, null);
      form.intervals['month']!.enabled = false;
      form.intervals['year']!.enabled = false;
      expect(
        validatePlanForm(form).join(),
        contains('at least one billing option'),
      );
      form.active = false;
      expect(validatePlanForm(form), isEmpty);
    },
  );

  test('refuses 100 visits a week', () {
    final form = PlanForm.fromPlan(plus, null);
    form.intervals['month']!.included.first
      ..quota = '100'
      ..per = 'week';
    expect(validatePlanForm(form).join(), contains('at most 21 visits a week'));
  });

  test('offers catalog services plus any already on the plan', () {
    final form = PlanForm.fromPlan({
      ...plus,
      'eligibleServiceTypes': ['Legacy Service'],
    }, null);
    final options = serviceOptions({
      'serviceTypes': ['Oil Change'],
    }, form)..sort();
    expect(options, ['Car Wash - Full', 'Legacy Service', 'Oil Change']);
  });

  test('summarises included services compactly', () {
    expect(
      includedSummary({
        'included': [
          {
            'serviceTypes': ['Oil Change'],
            'quota': 2,
            'bucket': 'oil',
          },
          {
            'serviceTypes': ['Car Wash - Full', 'Car Wash - Interior'],
            'quota': 4,
            'bucket': 'wash',
            'per': 'week',
          },
        ],
      }),
      '2× Oil Change, 4× wash (any of 2) a week',
    );
    expect(includedSummary({'included': []}), 'Discount only');
  });

  test('money and usage helpers', () {
    expect(qar(1234.5), 'QAR 1,234.50');
    expect(qar('29'), 'QAR 29.00');
    final sub = {
      'included': [
        {
          'serviceTypes': ['Car Wash - Full'],
          'bucket': '',
        },
        {
          'serviceTypes': ['Oil Change'],
          'bucket': 'oil',
        },
      ],
      'usage': [
        {'bucket': 'oil', 'used': 2},
      ],
    };
    expect(usageBuckets(sub), ['Car Wash - Full', 'oil']);
    expect(usedFor(sub, 'oil'), 2);
    expect(usedFor(sub, 'Car Wash - Full'), 0);
  });
}

// Packages: what the app reads from the server, and what it tells the
// customer their packages do.
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:flutter_test/flutter_test.dart';

CustomerMembership _package({
  String name = 'Weekly Wash',
  String status = 'active',
  num discount = 0,
  List<String> eligible = const [],
  List<MembershipAllowance> allowances = const [],
  List<MembershipIncluded> included = const [],
  List<MembershipUsage> usage = const [],
}) {
  return CustomerMembership(
    id: name,
    status: status,
    interval: 'month',
    planCode: name.toLowerCase(),
    planName: name,
    priceQar: 100,
    discountPercent: discount,
    included: included,
    eligibleServiceTypes: eligible,
    usage: usage,
    allowances: allowances,
  );
}

MembershipAllowance _allowance(String service, {required int remaining, String per = 'week'}) {
  return MembershipAllowance(
    serviceTypes: [service],
    key: service,
    quota: 3,
    per: per,
    used: 3 - remaining,
    remaining: remaining,
  );
}

void main() {
  group('reading a package from the server', () {
    test('category, description and what each quantity is per', () {
      final plan = MembershipPlan.fromJson({
        'id': 'aaaaaaaaaaaaaaaaaaaaaaaa',
        'code': 'wash-weekly',
        'name_en': 'Weekly Wash',
        'name_ar': 'غسيل أسبوعي',
        'category': 'wash',
        'description_en': 'Three washes every week.',
        'discountPercent': 10,
        'intervals': [
          {
            'interval': 'month',
            'durationMonths': 1,
            'priceQar': 120,
            'included': [
              {'serviceTypes': ['Car Wash - Full'], 'quota': 3, 'bucket': 'wash', 'per': 'week'},
              {'serviceTypes': ['Oil Change'], 'quota': 1, 'bucket': 'oil'},
            ],
          },
        ],
      });
      expect(plan.category, 'wash');
      expect(plan.localizedDescription(false), 'Three washes every week.');
      // No Arabic description: the English one is shown instead of nothing.
      expect(plan.localizedDescription(true), 'Three washes every week.');
      final rows = plan.skuFor('month')!.included;
      expect(rows[0].per, 'week');
      expect(rows[1].per, 'period');
    });

    test('a plan from a server without categories is "general"', () {
      final plan = MembershipPlan.fromJson({'id': 'x', 'code': 'basic', 'name_en': 'Basic'});
      expect(plan.category, 'general');
      expect(plan.localizedDescription(false), '');
    });

    test('a package carries its car and what is left of each allowance', () {
      final sub = CustomerMembership.fromJson({
        'id': 's1',
        'status': 'active',
        'planName': 'Weekly Wash',
        'category': 'wash',
        'vehicle': {'id': 'v1', 'make': 'Audi', 'model': 'A6', 'plate': '129874'},
        'allowances': [
          {
            'key': 'wash',
            'serviceTypes': ['Car Wash - Full'],
            'quota': 3,
            'per': 'week',
            'used': 1,
            'reserved': 0,
            'remaining': 2,
            'resets_at': '2026-11-24T21:00:00.000Z',
          },
        ],
      });
      expect(sub.category, 'wash');
      expect(sub.vehicleName, 'Audi A6');
      expect(sub.allowances.single.remaining, 2);
      expect(sub.allowances.single.resetsAt, isNotNull);
    });
  });

  group('what the packages do for a service', () {
    test('a car with two packages: each covers its own service', () {
      final mine = [
        _package(name: 'Weekly Wash', allowances: [_allowance('Car Wash - Full', remaining: 2)]),
        _package(name: 'Care', allowances: [_allowance('Oil Change', remaining: 1, per: 'period')]),
      ];
      final wash = coverForService(serviceType: 'Car Wash - Full', subscriptions: mine);
      final oil = coverForService(serviceType: 'Oil Change', subscriptions: mine);
      expect(wash.kind, MembershipCoverKind.included);
      expect(wash.planName, 'Weekly Wash');
      expect(oil.kind, MembershipCoverKind.included);
      expect(oil.planName, 'Care');
    });

    test('nothing left this week: the discount, not a free visit', () {
      final mine = [
        _package(
          discount: 10,
          eligible: const ['Car Wash - Full'],
          allowances: [_allowance('Car Wash - Full', remaining: 0)],
        ),
      ];
      final cover = coverForService(serviceType: 'Car Wash - Full', subscriptions: mine);
      expect(cover.kind, MembershipCoverKind.discounted);
      expect(cover.discountPercent, 10);
    });

    test('the best discount of several packages is the one shown', () {
      final mine = [
        _package(name: 'A', discount: 10, eligible: const ['Battery Change']),
        _package(name: 'B', discount: 15, eligible: const ['Battery Change']),
      ];
      final cover = coverForService(serviceType: 'Battery Change', subscriptions: mine);
      expect(cover.planName, 'B');
      expect(cover.discountPercent, 15);
    });

    test('an ended package does nothing; emergencies are never covered here', () {
      final mine = [
        _package(status: 'expired', allowances: [_allowance('Car Wash - Full', remaining: 3)]),
      ];
      expect(
        coverForService(serviceType: 'Car Wash - Full', subscriptions: mine).kind,
        MembershipCoverKind.none,
      );
      final live = [
        _package(allowances: [_allowance('Towing', remaining: 3)]),
      ];
      expect(
        coverForService(serviceType: 'Towing', subscriptions: live).kind,
        MembershipCoverKind.none,
      );
    });

    test('a server that does not send allowances: counted from usage, as before', () {
      const row = MembershipIncluded(serviceTypes: ['Oil Change'], quota: 1, bucket: 'oil');
      final fresh = _package(included: const [row]);
      final spent = _package(
        included: const [row],
        usage: const [MembershipUsage(bucket: 'oil', serviceType: '', used: 1)],
      );
      expect(
        coverForService(serviceType: 'Oil Change', subscriptions: [fresh]).kind,
        MembershipCoverKind.included,
      );
      expect(
        coverForService(serviceType: 'Oil Change', subscriptions: [spent]).kind,
        MembershipCoverKind.none,
      );
    });
  });

  test('every live package is listed, not only the first', () {
    final state = MembershipState(
      enabled: true,
      mine: [
        _package(name: 'Weekly Wash'),
        _package(name: 'Old', status: 'expired'),
        _package(name: 'Care'),
      ],
    );
    expect(state.activeList.map((s) => s.planName), ['Weekly Wash', 'Care']);
  });
}

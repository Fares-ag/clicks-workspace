// A customer's own package is named in the app's language. Found on a phone:
// in Arabic, "My packages" showed the English name of the package.
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:flutter_test/flutter_test.dart';

CustomerMembership _held({String? arabicName}) => CustomerMembership.fromJson({
      'id': 'sub-1',
      'status': 'active',
      'planCode': 'wash-weekly',
      'planName': 'Weekly Wash',
      if (arabicName != null) 'planNameAr': arabicName,
      'category': 'wash',
      'discountPercent': 10,
      'eligibleServiceTypes': ['Oil Change'],
    });

void main() {
  test('the Arabic name is used in Arabic, the English one otherwise', () {
    final held = _held(arabicName: 'غسيل أسبوعي');
    expect(held.localizedName(true), 'غسيل أسبوعي');
    expect(held.localizedName(false), 'Weekly Wash');
  });

  test('a package without an Arabic name keeps the name it has', () {
    expect(_held().localizedName(true), 'Weekly Wash');
    expect(_held(arabicName: '  ').localizedName(true), 'Weekly Wash');
  });

  test('the label on a covered service names the package in Arabic too', () {
    final cover = coverForService(
      serviceType: 'Oil Change',
      subscriptions: [_held(arabicName: 'غسيل أسبوعي')],
    );
    expect(cover.kind, MembershipCoverKind.discounted);
    expect(cover.localizedPlanName(true), 'غسيل أسبوعي');
    expect(cover.localizedPlanName(false), 'Weekly Wash');
  });
}

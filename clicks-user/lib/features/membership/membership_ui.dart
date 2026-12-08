import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

bool isRecommendedPlan(MembershipPlan plan) =>
    plan.code.toLowerCase() == 'plus';

/// How many months a package runs. The server sends the real length with
/// every price; without it (an older server) the interval decides.
int packageMonths(String interval, int? months) =>
    (months != null && months > 0) ? months : (interval == 'year' ? 12 : 1);

/// The key for a count of months: Arabic words two, three to ten and eleven
/// or more differently.
String _monthsKey(String base, int months) {
  if (months == 2) return '${base}_two';
  if (months <= 10) return '${base}_few';
  return '${base}_many';
}

/// "QAR 150 / month", "QAR 1200 / year", and for any other length
/// "QAR 150 for 3 months". A three-month package used to read "/ month".
///
/// [currency] is the package's own; without it, the currency of the country
/// the app is showing.
String priceLine(num price, String interval, {int? months, String? currency}) {
  final length = packageMonths(interval, months);
  final String line;
  if (length == 12) {
    line = 'membership.price_year'.tr(namedArgs: {'price': '$price'});
  } else if (length == 1) {
    line = 'membership.price_month'.tr(namedArgs: {'price': '$price'});
  } else {
    line = _monthsKey('membership.price_months', length).tr(
      namedArgs: {'price': '$price', 'months': '$length'},
    );
  }
  return inCurrency(line, currency);
}

/// "1 month", "3 months", "12 months": how long the package is valid.
String packageLengthLabel(String interval, {int? months}) {
  final length = packageMonths(interval, months);
  if (length == 12) return 'membership.review_renews_year'.tr();
  if (length == 1) return 'membership.review_renews_month'.tr();
  return _monthsKey('membership.review_renews_months', length).tr(
    namedArgs: {'months': '$length'},
  );
}

/// "Every month", "Every year", "Every 3 months": how often a package that
/// renews by itself charges the card (once per package length).
String renewsEveryLabel(String interval, {int? months}) {
  final length = packageMonths(interval, months);
  if (length == 12) return 'membership.renews_every_year'.tr();
  if (length == 1) return 'membership.renews_every_month'.tr();
  return _monthsKey('membership.renews_every_months', length).tr(
    namedArgs: {'months': '$length'},
  );
}

/// "QAR 150 is charged to your card every month until you cancel."
String autoRenewChargeLine(
  num price,
  String interval, {
  int? months,
  String? currency,
}) {
  final length = packageMonths(interval, months);
  final String line;
  if (length == 12) {
    line = 'membership.auto_renew_body_year'.tr(namedArgs: {'price': '$price'});
  } else if (length == 1) {
    line = 'membership.auto_renew_body_month'.tr(namedArgs: {'price': '$price'});
  } else {
    line = _monthsKey('membership.auto_renew_body_months', length).tr(
      namedArgs: {'price': '$price', 'months': '$length'},
    );
  }
  return inCurrency(line, currency);
}

/// The kind of package, as the customer calls it: "Car wash", "Maintenance".
/// The tag on an active package showed the plan's internal code instead.
String packageKindLabel(String category) {
  switch (category.trim().toLowerCase()) {
    case 'wash':
      return 'membership.kind_wash'.tr();
    case 'maintenance':
      return 'membership.kind_maintenance'.tr();
    default:
      return 'membership.kind_general'.tr();
  }
}

/// The Services screen's photo of each service, by the name the server uses.
const Map<String, String> _servicePhotos = {
  'Battery Change': 'assets/images/service_battery.jpg',
  'Oil Change': 'assets/images/service_oil.jpg',
  'Tyre Change': 'assets/images/service_tyre.jpg',
  'Punctured Tyre Repair': 'assets/images/service_puncture.jpg',
  'Full Service': 'assets/images/service_full_service.jpg',
  'Car Wash - Interior': 'assets/images/service_wash_interior.jpg',
  'Car Wash - Exterior': 'assets/images/service_wash_exterior.jpg',
  'Car Wash - Full': 'assets/images/service_wash_full.jpg',
  'Car Wash - Full Polish': 'assets/images/service_wash_polish.jpg',
  'Car Tinting': 'assets/images/service_tinting.jpg',
  'Breakdown Vehicle': 'assets/images/service_breakdown.jpg',
};

/// The photo on a package's card. The server keeps no picture of a package,
/// so the card borrows the photo of the first service the package includes,
/// and failing that one for its kind.
String packagePhoto(MembershipPlan plan, MembershipPlanInterval? sku) {
  for (final row in sku?.included ?? const <MembershipIncluded>[]) {
    for (final type in row.serviceTypes) {
      final photo = _servicePhotos[type];
      if (photo != null) return photo;
    }
  }
  return plan.category.trim().toLowerCase() == 'wash'
      ? 'assets/images/service_wash_full.jpg'
      : 'assets/images/service_full_service.jpg';
}

/// Every photo a package card can show (for the test that they all exist).
List<String> get packagePhotos => {
      ..._servicePhotos.values,
      'assets/images/service_wash_full.jpg',
      'assets/images/service_full_service.jpg',
    }.toList();

bool _isWash(MembershipIncluded row) =>
    row.bucket.toLowerCase().contains('wash') ||
    (row.serviceTypes.isNotEmpty &&
        row.serviceTypes.every((t) => t.toLowerCase().contains('wash')));

String includedServiceName(MembershipIncluded row) {
  // Several wash types sharing one count are "car wash"; one type alone
  // keeps its own name ("Car Wash - Full").
  if (row.serviceTypes.length > 1 && _isWash(row)) return 'membership.wash_label'.tr();
  if (row.serviceTypes.isNotEmpty) {
    final type = row.serviceTypes.first;
    final key = serviceTypeKey(type);
    final label = key.tr();
    return label == key ? type : label;
  }
  if (_isWash(row)) return 'membership.wash_label'.tr();
  return row.bucket;
}

/// "3 × Car Wash - Full every week", "1 × Oil Change every month", or for a
/// count over the whole package, "1 Oil Change".
String includedBenefitLabel(MembershipIncluded row) {
  final args = {'count': '${row.quota}', 'service': includedServiceName(row)};
  return switch (row.per) {
    'week' => 'membership.benefit_week'.tr(namedArgs: args),
    'month' => 'membership.benefit_month'.tr(namedArgs: args),
    _ => 'membership.benefit_visit'.tr(namedArgs: args),
  };
}

/// "2 of 3 left this week" for an allowance as the server counts it.
String allowanceLeftLabel(MembershipAllowance allowance) {
  final args = {
    'label': includedServiceName(allowance.asIncluded),
    'left': '${allowance.remaining}',
    'quota': '${allowance.quota}',
  };
  return switch (allowance.per) {
    'week' => 'membership.left_week'.tr(namedArgs: args),
    'month' => 'membership.left_month'.tr(namedArgs: args),
    _ => 'membership.left_total'.tr(namedArgs: args),
  };
}

List<String> planBenefitLines(MembershipPlan plan, MembershipPlanInterval sku) {
  return [
    for (final row in sku.included) includedBenefitLabel(row),
    if (plan.discountPercent > 0)
      'membership.discount_line'.tr(namedArgs: {
        'percent': '${plan.discountPercent}',
      }),
  ];
}

class MembershipSegmentedToggle extends StatelessWidget {
  const MembershipSegmentedToggle({
    super.key,
    required this.interval,
    required this.onChanged,
  });

  final String interval;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.all(4.w),
      decoration: BoxDecoration(
        color: const Color(0xFFF2F2F2),
        borderRadius: BorderRadius.circular(12.r),
      ),
      child: Row(
        children: [
          _seg('month', 'membership.month'.tr()),
          _seg('year', 'membership.year'.tr()),
        ],
      ),
    );
  }

  Widget _seg(String value, String label) {
    final selected = interval == value;
    return Expanded(
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: () => onChanged(value),
          borderRadius: BorderRadius.circular(10.r),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            height: 44.h,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: selected ? Colors.white : Colors.transparent,
              borderRadius: BorderRadius.circular(10.r),
              boxShadow: selected
                  ? [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.06),
                        blurRadius: 8,
                        offset: const Offset(0, 1),
                      ),
                    ]
                  : null,
            ),
            child: Text(
              label,
              style: TextStyles.font14RegularGrey.copyWith(
                color: selected ? ColorsManager.mainColor : Colors.black87,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class MembershipBenefitRow extends StatelessWidget {
  const MembershipBenefitRow({
    super.key,
    required this.label,
    this.emphasized = false,
  });

  final String label;
  final bool emphasized;

  @override
  Widget build(BuildContext context) {
    final color = emphasized ? ColorsManager.mainColor : const Color(0xFF667085);
    return Padding(
      padding: EdgeInsets.only(bottom: 10.h),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.check_rounded, size: 18.sp, color: color),
          SizedBox(width: 10.w),
          Expanded(
            child: Text(
              label,
              style: TextStyles.font14RegularGrey.copyWith(
                color: const Color(0xFF344054),
                height: 1.35,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class MembershipStickyCta extends StatelessWidget {
  const MembershipStickyCta({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
    this.enabled = true,
    this.outlined = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final bool enabled;
  final bool outlined;

  @override
  Widget build(BuildContext context) {
    final canTap = enabled && !loading && onPressed != null;
    return SafeArea(
      top: false,
      child: Container(
        padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 12.h),
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: ColorsManager.cardBorder)),
        ),
        child: SizedBox(
          width: double.infinity,
          height: 52.h,
          child: ElevatedButton(
            onPressed: canTap ? onPressed : null,
            style: ElevatedButton.styleFrom(
              elevation: 0,
              backgroundColor:
                  outlined ? Colors.white : ColorsManager.mainColor,
              foregroundColor:
                  outlined ? ColorsManager.mainColor : Colors.white,
              disabledBackgroundColor: const Color(0xFFE4E7EC),
              disabledForegroundColor: const Color(0xFF98A2B3),
              side: outlined
                  ? const BorderSide(color: ColorsManager.mainColor, width: 1.5)
                  : BorderSide.none,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14.r),
              ),
            ),
            child: loading
                ? SizedBox(
                    width: 22.w,
                    height: 22.w,
                    child: const CircularProgressIndicator(
                      strokeWidth: 2.2,
                      color: Colors.white,
                    ),
                  )
                : Text(
                    label,
                    style: TextStyles.font16Medium.copyWith(
                      fontWeight: FontWeight.w700,
                      color: outlined
                          ? ColorsManager.mainColor
                          : (canTap ? Colors.white : const Color(0xFF98A2B3)),
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

class MembershipSkipcashBanner extends StatelessWidget {
  const MembershipSkipcashBanner({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(14.w, 12.h, 14.w, 12.h),
      decoration: BoxDecoration(
        color: const Color(0xFFF2F4F7),
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: const Color(0xFFD0D5DD)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.credit_card_off_outlined,
              size: 20.sp, color: const Color(0xFF475467)),
          SizedBox(width: 10.w),
          Expanded(
            child: Text(
              'membership.skipcash_disabled_note'.tr(),
              style: TextStyles.font14RegularGrey.copyWith(
                color: const Color(0xFF344054),
                height: 1.4,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Shown before the customer pays for a package that renews by itself: what
/// is charged, how often, and how to stop it. A charge that repeats must be
/// said in plain words next to the Pay button, not left to small print.
class MembershipAutoRenewNotice extends StatelessWidget {
  const MembershipAutoRenewNotice({
    super.key,
    required this.price,
    required this.interval,
    this.months,
    this.currency,
  });

  final num price;
  final String interval;
  final int? months;

  /// The package's own currency; null means the app's country's.
  final String? currency;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(14.w, 12.h, 14.w, 12.h),
      decoration: BoxDecoration(
        color: const Color(0xFFF2F4F7),
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: const Color(0xFFD0D5DD)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.autorenew, size: 20.sp, color: const Color(0xFF344054)),
          SizedBox(width: 10.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'membership.auto_renew_title'.tr(),
                  style: TextStyles.font14RegularGrey.copyWith(
                    color: const Color(0xFF101828),
                    fontWeight: FontWeight.w700,
                    height: 1.4,
                  ),
                ),
                SizedBox(height: 2.h),
                Text(
                  autoRenewChargeLine(
                    price,
                    interval,
                    months: months,
                    currency: currency,
                  ),
                  style: TextStyles.font14RegularGrey.copyWith(
                    color: const Color(0xFF344054),
                    height: 1.4,
                  ),
                ),
                SizedBox(height: 6.h),
                Text(
                  'membership.auto_renew_cancel_how'.tr(),
                  style: TextStyles.font14RegularGrey.copyWith(
                    color: const Color(0xFF475467),
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class MembershipPreviewBanner extends StatelessWidget {
  const MembershipPreviewBanner({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(14.w, 12.h, 14.w, 12.h),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFAEB),
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: const Color(0xFFFEDF89)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.info_outline, size: 20.sp, color: const Color(0xFFB54708)),
          SizedBox(width: 10.w),
          Expanded(
            child: Text(
              'membership.preview_catalog_note'.tr(),
              style: TextStyles.font14RegularGrey.copyWith(
                color: const Color(0xFF7A2E0E),
                height: 1.4,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class MembershipBadge extends StatelessWidget {
  const MembershipBadge({
    super.key,
    required this.label,
    this.filled = true,
  });

  final String label;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 8.w, vertical: 4.h),
      decoration: BoxDecoration(
        color: filled ? ColorsManager.mainColor : ColorsManager.wash,
        borderRadius: BorderRadius.circular(6.r),
      ),
      child: Text(
        label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyles.font12RegularBlack.copyWith(
          color: filled ? Colors.white : ColorsManager.mainColor,
          fontWeight: FontWeight.w700,
          fontSize: 11.sp,
          letterSpacing: 0.4,
        ),
      ),
    );
  }
}

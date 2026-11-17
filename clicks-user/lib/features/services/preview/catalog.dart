// PREVIEW ONLY. The services with sample pictures and friendlier wording,
// shared by the ten layouts in versions_a.dart / versions_b.dart.
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

enum SvcGroup { maintenance, wash, other }

class Svc {
  final String type;
  final String titleKey;
  final String? shortKey;
  final SvcGroup group;
  final String image;
  final IconData icon;
  final String descEn;
  final String descAr;
  final String sayEn;
  final String sayAr;

  const Svc({
    required this.type,
    required this.titleKey,
    required this.group,
    required this.image,
    required this.icon,
    required this.descEn,
    required this.descAr,
    required this.sayEn,
    required this.sayAr,
    this.shortKey,
  });

  String get photo => 'assets/images/svc_photo_$image.jpg';
  String get art => 'assets/images/svc_art_$image.jpg';
}

const services = <Svc>[
  Svc(
    type: 'Battery Change',
    titleKey: 'services.battery_change',
    group: SvcGroup.maintenance,
    image: 'battery',
    icon: Icons.battery_charging_full_outlined,
    descEn: 'For a weak or dead battery',
    descAr: 'للبطارية الضعيفة أو الفارغة',
    sayEn: 'My battery is dead',
    sayAr: 'بطاريتي فارغة',
  ),
  Svc(
    type: 'Oil Change',
    titleKey: 'services.oil_change',
    group: SvcGroup.maintenance,
    image: 'oil',
    icon: Icons.water_drop_outlined,
    descEn: 'Fresh engine oil',
    descAr: 'زيت محرك جديد',
    sayEn: 'It\'s time for an oil change',
    sayAr: 'حان موعد تغيير الزيت',
  ),
  Svc(
    type: 'Tyre Change',
    titleKey: 'services.tire_change',
    group: SvcGroup.maintenance,
    image: 'tyre',
    icon: Icons.tire_repair,
    descEn: 'For a worn or damaged tire',
    descAr: 'للإطار التالف أو المتآكل',
    sayEn: 'I need a tire changed',
    sayAr: 'أحتاج إلى تغيير إطار',
  ),
  Svc(
    type: 'Full Service',
    titleKey: 'services.full_service',
    group: SvcGroup.maintenance,
    image: 'full_service',
    icon: Icons.car_repair_outlined,
    descEn: 'A full check and service',
    descAr: 'فحص وخدمة شاملة',
    sayEn: 'My car needs a full service',
    sayAr: 'سيارتي تحتاج خدمة كاملة',
  ),
  Svc(
    type: 'Car Wash - Interior',
    titleKey: 'services.car_wash_interior',
    shortKey: 'services.wash_interior',
    group: SvcGroup.wash,
    image: 'wash_interior',
    icon: Icons.event_seat_outlined,
    descEn: 'Inside the car',
    descAr: 'داخل السيارة',
    sayEn: 'Clean the inside',
    sayAr: 'تنظيف الداخل',
  ),
  Svc(
    type: 'Car Wash - Exterior',
    titleKey: 'services.car_wash_exterior',
    shortKey: 'services.wash_exterior',
    group: SvcGroup.wash,
    image: 'wash_exterior',
    icon: Icons.local_car_wash_outlined,
    descEn: 'Outside the car',
    descAr: 'خارج السيارة',
    sayEn: 'Wash the outside',
    sayAr: 'غسيل الخارج',
  ),
  Svc(
    type: 'Car Wash - Full',
    titleKey: 'services.car_wash_full',
    shortKey: 'services.wash_full',
    group: SvcGroup.wash,
    image: 'wash_full',
    icon: Icons.cleaning_services_outlined,
    descEn: 'Inside and out',
    descAr: 'من الداخل والخارج',
    sayEn: 'Wash it inside and out',
    sayAr: 'غسيل من الداخل والخارج',
  ),
  Svc(
    type: 'Car Wash - Full Polish',
    titleKey: 'services.car_wash_full_polish',
    shortKey: 'services.wash_full_polish',
    group: SvcGroup.wash,
    image: 'wash_polish',
    icon: Icons.auto_awesome_outlined,
    descEn: 'Inside, out and polished',
    descAr: 'من الداخل والخارج مع تلميع',
    sayEn: 'Wash and polish it',
    sayAr: 'غسيل مع تلميع',
  ),
  Svc(
    type: 'Car Tinting',
    titleKey: 'services.car_tinting',
    group: SvcGroup.other,
    image: 'tinting',
    icon: Icons.tonality_outlined,
    descEn: 'Window tint film',
    descAr: 'تظليل النوافذ',
    sayEn: 'I want my windows tinted',
    sayAr: 'أريد تظليل النوافذ',
  ),
  Svc(
    type: 'Breakdown Vehicle',
    titleKey: 'services.breakdown_vehicle',
    group: SvcGroup.other,
    image: 'breakdown',
    icon: Icons.car_crash_outlined,
    descEn: 'Car won\'t start or move',
    descAr: 'السيارة لا تعمل أو لا تتحرك',
    sayEn: 'My car won\'t start',
    sayAr: 'سيارتي لا تعمل',
  ),
];

List<Svc> inGroup(SvcGroup g) => services.where((s) => s.group == g).toList();
Svc svc(String image) => services.firstWhere((s) => s.image == image);

const groupOrder = [SvcGroup.maintenance, SvcGroup.wash, SvcGroup.other];

String groupTitle(SvcGroup g) => switch (g) {
      SvcGroup.maintenance => 'services.group_maintenance'.tr(),
      SvcGroup.wash => 'services.group_wash'.tr(),
      SvcGroup.other => 'services.group_other'.tr(),
    };

/// English or Arabic, for wording that only exists in this preview.
String L(BuildContext context, String en, String ar) =>
    context.locale.languageCode == 'ar' ? ar : en;

String descOf(BuildContext context, Svc s) => L(context, s.descEn, s.descAr);
String sayOf(BuildContext context, Svc s) => L(context, s.sayEn, s.sayAr);
String nameOf(Svc s, {bool short = false}) =>
    (short ? (s.shortKey ?? s.titleKey) : s.titleKey).tr();

void book(BuildContext context, Svc s) => openServiceRequestBottomSheet(
      context,
      serviceType: s.type,
      serviceLabel: s.titleKey.tr(),
    );

MembershipCover coverOf(MembershipState m, Svc s) =>
    m.enabled ? m.coverFor(s.type) : MembershipCover.none;

String? coverText(MembershipCover cover) => switch (cover.kind) {
      MembershipCoverKind.none => null,
      MembershipCoverKind.included =>
        'membership.pill_included'.tr(namedArgs: {'plan': cover.planName}),
      MembershipCoverKind.discounted => 'membership.pill_discount'.tr(
          namedArgs: {
            'percent': '${cover.discountPercent}',
            'plan': cover.planName,
          },
        ),
    };

TextStyle ts(
  double size, {
  FontWeight weight = FontWeight.w400,
  Color? color,
  double? height,
}) =>
    TextStyles.font14Medium.copyWith(
      fontSize: size.sp,
      fontWeight: weight,
      color: color ?? ColorsManager.blackColor,
      height: height,
    );

Color get ink => ColorsManager.blackColor;
Color get soft => ColorsManager.greyColor;
const red = ColorsManager.mainColor;

/// The soft panel colour the illustrations were drawn on.
const artPanel = Color(0xFFF3F0ED);

class Photo extends StatelessWidget {
  final String asset;
  final double radius;
  final BorderRadius? borderRadius;
  const Photo(this.asset, {super.key, this.radius = 12, this.borderRadius});

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: borderRadius ?? BorderRadius.circular(radius.r),
      child: Image.asset(asset, fit: BoxFit.cover),
    );
  }
}

class GroupTitle extends StatelessWidget {
  final String title;
  final double top;
  const GroupTitle(this.title, {super.key, this.top = 18});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: top.h, bottom: 8.h),
      child: Text(title, style: ts(15, weight: FontWeight.w700)),
    );
  }
}

/// "What does your car need today?" with a quieter line under it.
class Greeting extends StatelessWidget {
  final bool withSub;
  const Greeting({super.key, this.withSub = true});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          L(context, 'What does your car need today?', 'ماذا تحتاج سيارتك اليوم؟'),
          style: ts(20, weight: FontWeight.w700, height: 1.2),
        ),
        if (withSub) ...[
          SizedBox(height: 4.h),
          Text(
            L(context, 'Pick a service and we\'ll arrange it.',
                'اختر الخدمة ونحن نرتّبها لك.'),
            style: ts(13.5, color: soft, height: 1.35),
          ),
        ],
      ],
    );
  }
}

/// White card with the app's grey edge; ripples when tapped.
class TapCard extends StatelessWidget {
  final Widget child;
  final VoidCallback? onTap;
  final double radius;
  final Color? color;
  final bool border;
  const TapCard({
    super.key,
    required this.child,
    this.onTap,
    this.radius = 14,
    this.color,
    this.border = true,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: color ?? ColorsManager.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(radius.r),
        side: border
            ? const BorderSide(color: ColorsManager.cardBorder)
            : BorderSide.none,
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(onTap: onTap, child: child),
    );
  }
}

/// The membership line in red, when the customer's plan covers the service.
class CoverLine extends StatelessWidget {
  final MembershipCover cover;
  final double size;
  const CoverLine(this.cover, {super.key, this.size = 11});

  @override
  Widget build(BuildContext context) {
    final text = coverText(cover);
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: EdgeInsets.only(top: 3.h),
      child: Text(
        text,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: ts(size, weight: FontWeight.w600, color: red),
      ),
    );
  }
}

/// The same line as a small pill, for sitting on top of a photo.
class CoverPill extends StatelessWidget {
  final MembershipCover cover;
  const CoverPill(this.cover, {super.key});

  @override
  Widget build(BuildContext context) {
    final text = coverText(cover);
    if (text == null) return const SizedBox.shrink();
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 8.w, vertical: 3.h),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(text, style: ts(10.5, weight: FontWeight.w700, color: red)),
    );
  }
}

/// Two per row, equal height.
class TwoUp extends StatelessWidget {
  final List<Widget> children;
  final double gap;
  const TwoUp(this.children, {super.key, this.gap = 10});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        for (var i = 0; i < children.length; i += 2)
          Padding(
            padding: EdgeInsets.only(bottom: gap.h),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(child: children[i]),
                  SizedBox(width: gap.w),
                  Expanded(
                    child: i + 1 < children.length
                        ? children[i + 1]
                        : const SizedBox.shrink(),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

const servicesScrollKey = ValueKey<String>('services-scroll');

/// The scrolling body every layout sits in.
class ServicesPage extends StatelessWidget {
  final List<Widget> children;
  final double side;
  final Color? background;
  const ServicesPage({
    super.key,
    required this.children,
    this.side = 16,
    this.background,
  });

  @override
  Widget build(BuildContext context) {
    final list = SingleChildScrollView(
      key: servicesScrollKey,
      padding: EdgeInsets.fromLTRB(side.w, 14.h, side.w, 20.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    );
    return background == null
        ? list
        : ColoredBox(color: background!, child: list);
  }
}

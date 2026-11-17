// PREVIEW ONLY. Layouts 6 to 10 of the Services screen.
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import 'catalog.dart';
import 'versions_a.dart';

/// 6. One row per group that you swipe sideways.
class ServicesV6 extends StatelessWidget {
  final MembershipState m;
  const ServicesV6(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    return ServicesPage(
      side: 0,
      children: [
        Padding(
          padding: EdgeInsets.symmetric(horizontal: 16.w),
          child: const Greeting(),
        ),
        for (final g in groupOrder) ...[
          Padding(
            padding: EdgeInsets.symmetric(horizontal: 16.w),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(child: GroupTitle(groupTitle(g))),
                Padding(
                  padding: EdgeInsets.only(bottom: 9.h),
                  child: Text(
                    L(context, '${inGroup(g).length} services',
                        '${inGroup(g).length} خدمات'),
                    style: ts(12, color: soft),
                  ),
                ),
              ],
            ),
          ),
          SizedBox(
            height: (m.enabled && m.active != null ? 194 : 176).h,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: EdgeInsets.symmetric(horizontal: 16.w),
              itemCount: inGroup(g).length,
              separatorBuilder: (_, __) => SizedBox(width: 10.w),
              itemBuilder: (context, i) => SizedBox(
                width: 152.w,
                child: PhotoCard(inGroup(g)[i], m, ratio: 152 / 96),
              ),
            ),
          ),
        ],
      ],
    );
  }
}

/// 7. Friendly drawings instead of photos, on soft tiles.
class ServicesV7 extends StatelessWidget {
  final MembershipState m;
  const ServicesV7(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    return ServicesPage(
      background: Colors.white,
      children: [
        const Greeting(),
        for (final g in groupOrder) ...[
          GroupTitle(groupTitle(g)),
          TwoUp(
            [
              for (final s in inGroup(g))
                TapCard(
                  color: artPanel,
                  border: false,
                  radius: 18,
                  onTap: () => book(context, s),
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(12.w, 4.h, 12.w, 12.h),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Center(
                          child: SizedBox(
                            width: 96.w,
                            height: 96.w,
                            child: Image.asset(s.art, fit: BoxFit.cover),
                          ),
                        ),
                        Text(
                          nameOf(s, short: true),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: ts(14.5, weight: FontWeight.w700),
                        ),
                        SizedBox(height: 2.h),
                        Text(
                          descOf(context, s),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: ts(11.5, color: soft, height: 1.3),
                        ),
                        CoverLine(coverOf(m, s)),
                      ],
                    ),
                  ),
                ),
            ],
            gap: 12,
          ),
        ],
      ],
    );
  }
}

/// 8. Starts from what the customer would say, not from our service names.
class ServicesV8 extends StatelessWidget {
  final MembershipState m;
  const ServicesV8(this.m, {super.key});

  static const _order = ['breakdown', 'battery', 'tyre', 'oil', 'full_service'];

  @override
  Widget build(BuildContext context) {
    return ServicesPage(
      children: [
        Text(
          L(context, 'What\'s going on with your car?', 'ما الذي تحتاجه سيارتك؟'),
          style: ts(20, weight: FontWeight.w700, height: 1.2),
        ),
        SizedBox(height: 4.h),
        Text(
          L(context, 'Tell us and we\'ll take care of it.',
              'أخبرنا ونحن نهتم بالباقي.'),
          style: ts(13.5, color: soft),
        ),
        SizedBox(height: 14.h),
        for (final id in _order) _row(context, svc(id)),
        _washCard(context),
        _row(context, svc('tinting')),
      ],
    );
  }

  Widget _art(String asset) => ClipRRect(
        borderRadius: BorderRadius.circular(14.r),
        child: SizedBox(
          width: 58.w,
          height: 58.w,
          child: Image.asset(asset, fit: BoxFit.cover),
        ),
      );

  Widget _row(BuildContext context, Svc s) {
    return Padding(
      padding: EdgeInsets.only(bottom: 10.h),
      child: TapCard(
        radius: 16,
        onTap: () => book(context, s),
        child: Padding(
          padding: EdgeInsets.all(10.w),
          child: Row(
            children: [
              _art(s.art),
              SizedBox(width: 12.w),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(sayOf(context, s),
                        style: ts(15, weight: FontWeight.w700)),
                    SizedBox(height: 2.h),
                    Text(nameOf(s), style: ts(12.5, color: soft)),
                    CoverLine(coverOf(m, s), size: 11.5),
                  ],
                ),
              ),
              Icon(Icons.chevron_right,
                  color: ColorsManager.listTileArrowForward, size: 22.sp),
            ],
          ),
        ),
      ),
    );
  }

  Widget _washCard(BuildContext context) {
    final washes = inGroup(SvcGroup.wash);
    return Padding(
      padding: EdgeInsets.only(bottom: 10.h),
      child: TapCard(
        radius: 16,
        child: Padding(
          padding: EdgeInsets.all(10.w),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  _art(svc('wash_exterior').art),
                  SizedBox(width: 12.w),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          L(context, 'My car needs a wash', 'سيارتي تحتاج غسيل'),
                          style: ts(15, weight: FontWeight.w700),
                        ),
                        SizedBox(height: 2.h),
                        Text(
                          L(context, 'Car wash · pick one below',
                              'غسيل السيارة · اختر النوع'),
                          style: ts(12.5, color: soft),
                        ),
                        CoverLine(coverOf(m, washes.first), size: 11.5),
                      ],
                    ),
                  ),
                ],
              ),
              SizedBox(height: 10.h),
              TwoUp(
                [
                  for (final s in washes)
                    Material(
                      color: Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10.r),
                        side: const BorderSide(color: ColorsManager.cardBorder),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: () => book(context, s),
                        child: Padding(
                          padding: EdgeInsets.symmetric(
                              horizontal: 10.w, vertical: 10.h),
                          child: Text(
                            nameOf(s, short: true),
                            textAlign: TextAlign.center,
                            style: ts(13, weight: FontWeight.w600),
                          ),
                        ),
                      ),
                    ),
                ],
                gap: 8,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 9. Car wash becomes one card where you choose the wash.
class ServicesV9 extends StatelessWidget {
  final MembershipState m;
  const ServicesV9(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    final washes = inGroup(SvcGroup.wash);
    return ServicesPage(
      children: [
        const Greeting(),
        GroupTitle(groupTitle(SvcGroup.maintenance)),
        TwoUp(
          [
            for (final s in inGroup(SvcGroup.maintenance))
              PhotoCard(s, m, ratio: 16 / 9),
          ],
          gap: 12,
        ),
        GroupTitle(groupTitle(SvcGroup.wash), top: 8),
        Container(
          decoration: BoxDecoration(
            color: ColorsManager.card,
            borderRadius: BorderRadius.circular(16.r),
            border: Border.all(color: ColorsManager.cardBorder),
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                height: 124.h,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Image.asset(svc('wash_exterior').photo, fit: BoxFit.cover),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [
                            Colors.black.withValues(alpha: 0),
                            Colors.black.withValues(alpha: 0.65),
                          ],
                          stops: const [0.4, 1],
                        ),
                      ),
                    ),
                    PositionedDirectional(
                      start: 14.w,
                      bottom: 10.h,
                      child: Text(
                        L(context, 'Choose your wash', 'اختر نوع الغسيل'),
                        style: ts(17,
                            weight: FontWeight.w700, color: Colors.white),
                      ),
                    ),
                  ],
                ),
              ),
              for (final (i, s) in washes.indexed) ...[
                if (i > 0)
                  Divider(
                    height: 1,
                    thickness: 1,
                    color: ColorsManager.divider,
                    indent: 46.w,
                  ),
                Material(
                  color: Colors.transparent,
                  child: InkWell(
                    onTap: () => book(context, s),
                    child: Padding(
                      padding: EdgeInsets.symmetric(
                          horizontal: 14.w, vertical: 11.h),
                      child: Row(
                        children: [
                          Icon(s.icon, color: red, size: 20.sp),
                          SizedBox(width: 12.w),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(nameOf(s, short: true),
                                    style: ts(14.5, weight: FontWeight.w700)),
                                Text(descOf(context, s),
                                    style: ts(12, color: soft)),
                                CoverLine(coverOf(m, s)),
                              ],
                            ),
                          ),
                          Icon(Icons.chevron_right,
                              color: ColorsManager.listTileArrowForward,
                              size: 22.sp),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        GroupTitle(groupTitle(SvcGroup.other)),
        TwoUp(
          [
            for (final s in inGroup(SvcGroup.other))
              PhotoCard(s, m, ratio: 16 / 9),
          ],
          gap: 12,
        ),
      ],
    );
  }
}

/// 10. Membership first: a banner on top, and for members the services
/// sorted by what their plan gives them.
class ServicesV10 extends StatelessWidget {
  final MembershipState m;
  const ServicesV10(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    final active = m.enabled ? m.active : null;
    final sections = <(String, List<Svc>)>[];
    if (active == null) {
      for (final g in groupOrder) {
        sections.add((groupTitle(g), inGroup(g)));
      }
    } else {
      final included = <Svc>[];
      final discounted = <Svc>[];
      final rest = <Svc>[];
      for (final s in services) {
        switch (coverOf(m, s).kind) {
          case MembershipCoverKind.included:
            included.add(s);
          case MembershipCoverKind.discounted:
            discounted.add(s);
          case MembershipCoverKind.none:
            rest.add(s);
        }
      }
      if (included.isNotEmpty) {
        sections.add((
          L(context, 'Included in your ${active.planName} plan',
              'ضمن باقة ${active.planName}'),
          included,
        ));
      }
      if (discounted.isNotEmpty) {
        sections.add((
          L(context, '${active.discountPercent}% off for you',
              'خصم ${active.discountPercent}% لك'),
          discounted,
        ));
      }
      if (rest.isNotEmpty) {
        sections.add((groupTitle(SvcGroup.other), rest));
      }
    }

    return ServicesPage(
      children: [
        if (m.enabled) active == null ? _offer(context) : _member(context, active),
        for (final (title, items) in sections) ...[
          GroupTitle(title),
          TwoUp(
            [
              for (final s in items)
                PhotoCard(s, m, pillOnPhoto: active != null),
            ],
            gap: 12,
          ),
        ],
      ],
    );
  }

  Widget _offer(BuildContext context) {
    var best = 0;
    for (final p in m.plans) {
      if (p.discountPercent > best) best = p.discountPercent.round();
    }
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: () => Navigator.of(context).pushNamed(Routes.membershipPlans),
        borderRadius: BorderRadius.circular(18.r),
        child: Ink(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18.r),
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [Color(0xFFA82424), Color(0xFF7A1919)],
            ),
          ),
          padding: EdgeInsets.all(16.w),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      L(context, 'Save up to $best% on services',
                          'وفّر حتى $best% على الخدمات'),
                      style: ts(18,
                          weight: FontWeight.w700,
                          color: Colors.white,
                          height: 1.2),
                    ),
                    SizedBox(height: 4.h),
                    Text(
                      L(context, 'Members pay less, and some washes are included.',
                          'الأعضاء يدفعون أقل، وبعض الغسلات مشمولة.'),
                      style: ts(12.5,
                          color: Colors.white.withValues(alpha: 0.88),
                          height: 1.35),
                    ),
                    SizedBox(height: 12.h),
                    Container(
                      padding: EdgeInsets.symmetric(
                          horizontal: 14.w, vertical: 7.h),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        L(context, 'See membership plans', 'عرض باقات العضوية'),
                        style: ts(12.5, weight: FontWeight.w700, color: red),
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(width: 8.w),
              Icon(
                Icons.workspace_premium_outlined,
                size: 64.sp,
                color: Colors.white.withValues(alpha: 0.28),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _member(BuildContext context, CustomerMembership active) {
    return Container(
      padding: EdgeInsets.all(14.w),
      decoration: BoxDecoration(
        color: ColorsManager.wash,
        borderRadius: BorderRadius.circular(16.r),
        border: Border.all(color: ColorsManager.washBorder),
      ),
      child: Row(
        children: [
          Icon(Icons.verified_outlined, color: red, size: 28.sp),
          SizedBox(width: 12.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  L(context, 'Your ${active.planName} membership is active',
                      'عضوية ${active.planName} مفعّلة'),
                  style: ts(15, weight: FontWeight.w700),
                ),
                SizedBox(height: 2.h),
                Text(
                  L(context, 'What it gives you is shown first.',
                      'ما تمنحك إياه يظهر أولاً.'),
                  style: ts(12.5, color: soft),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// PREVIEW ONLY. Layouts 1 to 5 of the Services screen.
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import 'catalog.dart';

/// 1. Everything on one screen, small photo on each tile.
class ServicesV1 extends StatelessWidget {
  final MembershipState m;
  const ServicesV1(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    return ServicesPage(
      children: [
        const Greeting(withSub: false),
        for (final g in groupOrder) ...[
          GroupTitle(groupTitle(g), top: 14),
          TwoUp([
            for (final s in inGroup(g))
              TapCard(
                onTap: () => book(context, s),
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: 66.h),
                  child: Padding(
                    padding: EdgeInsets.all(8.w),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 50.w,
                          height: 50.w,
                          child: Photo(s.photo, radius: 10),
                        ),
                        SizedBox(width: 9.w),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                nameOf(s, short: true),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: ts(13,
                                    weight: FontWeight.w700, height: 1.25),
                              ),
                              CoverLine(coverOf(m, s), size: 10.5),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ]),
        ],
      ],
    );
  }
}

/// A card with the photo on top and the name and a short line under it.
class PhotoCard extends StatelessWidget {
  final Svc s;
  final MembershipState m;
  final double ratio;
  final bool pillOnPhoto;
  const PhotoCard(
    this.s,
    this.m, {
    super.key,
    this.ratio = 16 / 10,
    this.pillOnPhoto = false,
  });

  @override
  Widget build(BuildContext context) {
    final cover = coverOf(m, s);
    return TapCard(
      onTap: () => book(context, s),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AspectRatio(
            aspectRatio: ratio,
            child: Stack(
              fit: StackFit.expand,
              children: [
                Photo(s.photo, borderRadius: BorderRadius.zero),
                if (pillOnPhoto)
                  PositionedDirectional(
                    top: 8.h,
                    start: 8.w,
                    child: CoverPill(cover),
                  ),
              ],
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(10.w, 9.h, 10.w, 10.h),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  nameOf(s, short: true),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ts(14, weight: FontWeight.w700),
                ),
                SizedBox(height: 2.h),
                Text(
                  descOf(context, s),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: ts(11.5, color: soft, height: 1.3),
                ),
                if (!pillOnPhoto) CoverLine(cover),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 2. Photo cards, two per row.
class ServicesV2 extends StatelessWidget {
  final MembershipState m;
  const ServicesV2(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    return ServicesPage(
      children: [
        const Greeting(),
        for (final g in groupOrder) ...[
          GroupTitle(groupTitle(g)),
          TwoUp([for (final s in inGroup(g)) PhotoCard(s, m)], gap: 12),
        ],
      ],
    );
  }
}

/// 3. A list, like the Settings screen, with a photo on every row.
class ServicesV3 extends StatelessWidget {
  final MembershipState m;
  const ServicesV3(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    return ServicesPage(
      children: [
        const Greeting(),
        for (final g in groupOrder) ...[
          GroupTitle(groupTitle(g)),
          Container(
            decoration: BoxDecoration(
              color: ColorsManager.card,
              borderRadius: BorderRadius.circular(14.r),
              border: Border.all(color: ColorsManager.cardBorder),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                for (final (i, s) in inGroup(g).indexed) ...[
                  if (i > 0)
                    Divider(
                      height: 1,
                      thickness: 1,
                      color: ColorsManager.divider,
                      indent: 86.w,
                    ),
                  Material(
                    color: Colors.transparent,
                    child: InkWell(
                      onTap: () => book(context, s),
                      child: Padding(
                        padding: EdgeInsets.all(10.w),
                        child: Row(
                          children: [
                            SizedBox(
                              width: 64.w,
                              height: 64.w,
                              child: Photo(s.photo, radius: 12),
                            ),
                            SizedBox(width: 12.w),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    nameOf(s, short: true),
                                    style: ts(15, weight: FontWeight.w700),
                                  ),
                                  SizedBox(height: 2.h),
                                  Text(
                                    descOf(context, s),
                                    style: ts(12.5, color: soft),
                                  ),
                                  CoverLine(coverOf(m, s), size: 11.5),
                                ],
                              ),
                            ),
                            Icon(
                              Icons.chevron_right,
                              color: ColorsManager.listTileArrowForward,
                              size: 22.sp,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// 4. A welcome picture on top, then small illustrated shortcuts.
class ServicesV4 extends StatelessWidget {
  final MembershipState m;
  const ServicesV4(this.m, {super.key});

  @override
  Widget build(BuildContext context) {
    final first = context.read<SettingsCubit>().profile?.firstName ?? '';
    return ServicesPage(
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(18.r),
          child: SizedBox(
            height: 148.h,
            child: Stack(
              fit: StackFit.expand,
              children: [
                // Mirrored in Arabic so the words stay over the quiet side.
                Transform.flip(
                  flipX: Directionality.of(context) == TextDirection.rtl,
                  child:
                      Image.asset(svc('full_service').photo, fit: BoxFit.cover),
                ),
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: AlignmentDirectional.centerStart,
                      end: AlignmentDirectional.centerEnd,
                      colors: [
                        Colors.black.withValues(alpha: 0.78),
                        Colors.black.withValues(alpha: 0.05),
                      ],
                      stops: const [0.15, 0.95],
                    ),
                  ),
                ),
                PositionedDirectional(
                  start: 16.w,
                  top: 0,
                  bottom: 0,
                  width: 210.w,
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (first.isNotEmpty)
                        Text(
                          L(context, 'Hi $first,', 'مرحباً $first،'),
                          style: ts(13.5,
                              color: Colors.white.withValues(alpha: 0.85)),
                        ),
                      SizedBox(height: 2.h),
                      Text(
                        L(context, 'What does your car need today?',
                            'ماذا تحتاج سيارتك اليوم؟'),
                        style: ts(20,
                            weight: FontWeight.w700,
                            color: Colors.white,
                            height: 1.2),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        for (final g in groupOrder) ...[
          GroupTitle(groupTitle(g)),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var i = 0; i < 4; i++) ...[
                if (i > 0) SizedBox(width: 10.w),
                Expanded(
                  child: i < inGroup(g).length
                      ? _Shortcut(inGroup(g)[i], m)
                      : const SizedBox.shrink(),
                ),
              ],
            ],
          ),
        ],
      ],
    );
  }
}

class _Shortcut extends StatelessWidget {
  final Svc s;
  final MembershipState m;
  const _Shortcut(this.s, this.m);

  @override
  Widget build(BuildContext context) {
    final cover = coverOf(m, s);
    return InkWell(
      onTap: () => book(context, s),
      borderRadius: BorderRadius.circular(16.r),
      child: Column(
        children: [
          AspectRatio(
            aspectRatio: 1,
            child: Stack(
              fit: StackFit.expand,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(16.r),
                  child: ColoredBox(
                    color: artPanel,
                    child: Image.asset(s.art, fit: BoxFit.cover),
                  ),
                ),
                if (coverText(cover) != null)
                  PositionedDirectional(
                    top: 5.h,
                    end: 5.w,
                    child: Container(
                      padding:
                          EdgeInsets.symmetric(horizontal: 6.w, vertical: 2.h),
                      decoration: BoxDecoration(
                        color: red,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        cover.discountPercent > 0
                            ? '-${cover.discountPercent}%'
                            : cover.planName,
                        style: ts(9.5,
                            weight: FontWeight.w700, color: Colors.white),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          SizedBox(height: 6.h),
          Text(
            nameOf(s, short: true),
            maxLines: 2,
            textAlign: TextAlign.center,
            overflow: TextOverflow.ellipsis,
            style: ts(11.5, weight: FontWeight.w600, height: 1.25),
          ),
        ],
      ),
    );
  }
}

/// 5. Filter chips, then one large photo per service with the name on it.
class ServicesV5 extends StatefulWidget {
  final MembershipState m;
  const ServicesV5(this.m, {super.key});

  @override
  State<ServicesV5> createState() => _ServicesV5State();
}

class _ServicesV5State extends State<ServicesV5> {
  SvcGroup? _only;

  @override
  Widget build(BuildContext context) {
    final shown =
        services.where((s) => _only == null || s.group == _only).toList();
    return ServicesPage(
      children: [
        const Greeting(withSub: false),
        SizedBox(height: 12.h),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              _chip(L(context, 'All', 'الكل'), null),
              for (final g in groupOrder) _chip(groupTitle(g), g),
            ],
          ),
        ),
        SizedBox(height: 14.h),
        for (final s in shown)
          Padding(
            padding: EdgeInsets.only(bottom: 12.h),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(18.r),
              child: SizedBox(
                height: 136.h,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Image.asset(s.photo, fit: BoxFit.cover),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [
                            Colors.black.withValues(alpha: 0),
                            Colors.black.withValues(alpha: 0.72),
                          ],
                          stops: const [0.35, 1],
                        ),
                      ),
                    ),
                    Material(
                      color: Colors.transparent,
                      child: InkWell(onTap: () => book(context, s)),
                    ),
                    PositionedDirectional(
                      top: 10.h,
                      start: 10.w,
                      child: CoverPill(coverOf(widget.m, s)),
                    ),
                    PositionedDirectional(
                      start: 14.w,
                      bottom: 12.h,
                      end: 96.w,
                      child: IgnorePointer(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              nameOf(s),
                              style: ts(17,
                                  weight: FontWeight.w700,
                                  color: Colors.white),
                            ),
                            Text(
                              descOf(context, s),
                              style: ts(12.5,
                                  color: Colors.white.withValues(alpha: 0.88)),
                            ),
                          ],
                        ),
                      ),
                    ),
                    PositionedDirectional(
                      end: 12.w,
                      bottom: 12.h,
                      child: IgnorePointer(
                        child: Container(
                          padding: EdgeInsets.symmetric(
                              horizontal: 16.w, vertical: 7.h),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            L(context, 'Book', 'احجز'),
                            style: ts(13, weight: FontWeight.w700, color: red),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _chip(String label, SvcGroup? g) {
    final on = _only == g;
    return Padding(
      padding: EdgeInsetsDirectional.only(end: 8.w),
      child: Material(
        color: on ? red : Colors.white,
        shape: StadiumBorder(
          side: BorderSide(color: on ? red : ColorsManager.cardBorder),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => setState(() => _only = g),
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 8.h),
            child: Text(
              label,
              style: ts(13,
                  weight: FontWeight.w600, color: on ? Colors.white : ink),
            ),
          ),
        ),
      ),
    );
  }
}

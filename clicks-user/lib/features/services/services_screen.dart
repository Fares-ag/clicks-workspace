import 'package:clicks_user/core/components/clicks_app_header.dart';
import 'package:clicks_user/core/components/clicks_card.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:clicks_user/features/services/preview/versions_a.dart';
import 'package:clicks_user/features/services/preview/versions_b.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The bookable services, in groups. Tapping one opens the booking sheet,
/// which names the service and has its own close button.
class ServicesScreen extends StatelessWidget {
  const ServicesScreen({super.key});

  /// PREVIEW ONLY: 1 to 10 draws one of the trial layouts instead.
  static int previewVersion = 0;

  static const List<_ServiceGroup> _groups = [
    _ServiceGroup('services.group_maintenance', [
      _ServiceOption(
        serviceType: 'Battery Change',
        titleKey: 'services.battery_change',
        icon: Icons.battery_charging_full_outlined,
      ),
      _ServiceOption(
        serviceType: 'Oil Change',
        titleKey: 'services.oil_change',
        icon: Icons.water_drop_outlined,
      ),
      _ServiceOption(
        serviceType: 'Tyre Change',
        titleKey: 'services.tire_change',
        icon: Icons.tire_repair,
      ),
      _ServiceOption(
        serviceType: 'Full Service',
        titleKey: 'services.full_service',
        icon: Icons.car_repair_outlined,
      ),
    ]),
    // Under the "Car wash" heading the tiles carry the short name; the
    // booking sheet still shows the full one.
    _ServiceGroup('services.group_wash', [
      _ServiceOption(
        serviceType: 'Car Wash - Interior',
        titleKey: 'services.car_wash_interior',
        shortKey: 'services.wash_interior',
        icon: Icons.event_seat_outlined,
      ),
      _ServiceOption(
        serviceType: 'Car Wash - Exterior',
        titleKey: 'services.car_wash_exterior',
        shortKey: 'services.wash_exterior',
        icon: Icons.local_car_wash_outlined,
      ),
      _ServiceOption(
        serviceType: 'Car Wash - Full',
        titleKey: 'services.car_wash_full',
        shortKey: 'services.wash_full',
        icon: Icons.cleaning_services_outlined,
      ),
      _ServiceOption(
        serviceType: 'Car Wash - Full Polish',
        titleKey: 'services.car_wash_full_polish',
        shortKey: 'services.wash_full_polish',
        icon: Icons.auto_awesome_outlined,
      ),
    ]),
    _ServiceGroup('services.group_other', [
      _ServiceOption(
        serviceType: 'Car Tinting',
        titleKey: 'services.car_tinting',
        icon: Icons.tonality_outlined,
      ),
      _ServiceOption(
        serviceType: 'Breakdown Vehicle',
        titleKey: 'services.breakdown_vehicle',
        icon: Icons.car_crash_outlined,
      ),
    ]),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: ClicksAppHeader(title: 'services.title'.tr()),
      body: SafeArea(
        child: BlocBuilder<MembershipCubit, MembershipState>(
          builder: (context, membership) {
            final trial = switch (previewVersion) {
              1 => ServicesV1(membership),
              2 => ServicesV2(membership),
              3 => ServicesV3(membership),
              4 => ServicesV4(membership),
              5 => ServicesV5(membership),
              6 => ServicesV6(membership),
              7 => ServicesV7(membership),
              8 => ServicesV8(membership),
              9 => ServicesV9(membership),
              10 => ServicesV10(membership),
              _ => null,
            };
            if (trial != null) return trial;
            return SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(16.w, 2.h, 16.w, 20.h),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final group in _groups) ...[
                    _GroupTitle(title: group.titleKey.tr()),
                    for (var i = 0; i < group.services.length; i += 2)
                      Padding(
                        padding: EdgeInsets.only(bottom: 10.h),
                        child: IntrinsicHeight(
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Expanded(
                                child: _tile(
                                  context,
                                  membership,
                                  group.services[i],
                                ),
                              ),
                              SizedBox(width: 10.w),
                              Expanded(
                                child: i + 1 < group.services.length
                                    ? _tile(
                                        context,
                                        membership,
                                        group.services[i + 1],
                                      )
                                    : const SizedBox.shrink(),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ],
              ),
            );
          },
        ),
      ),
    );
  }

  Widget _tile(
    BuildContext context,
    MembershipState membership,
    _ServiceOption service,
  ) {
    return _ServiceTile(
      service: service,
      cover: membership.enabled
          ? membership.coverFor(service.serviceType)
          : MembershipCover.none,
      onTap: () => openServiceRequestBottomSheet(
        context,
        serviceType: service.serviceType,
        serviceLabel: service.titleKey.tr(),
      ),
    );
  }
}

/// Same heading as the groups on the Settings screen.
class _GroupTitle extends StatelessWidget {
  final String title;
  const _GroupTitle({required this.title});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: 16.h, bottom: 8.h),
      child: Text(
        title,
        style: TextStyles.font16RegularBlack.copyWith(
          fontWeight: FontWeight.w700,
          fontSize: 15.sp,
        ),
      ),
    );
  }
}

class _ServiceTile extends StatelessWidget {
  final _ServiceOption service;
  final MembershipCover cover;
  final VoidCallback onTap;

  const _ServiceTile({
    required this.service,
    required this.cover,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(12.r);

    return Material(
      color: ColorsManager.card,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: const BorderSide(color: ColorsManager.cardBorder),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: 68.h),
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 10.w, vertical: 12.h),
            child: Row(
              children: [
                ClicksIconWell(icon: service.icon, size: 38),
                SizedBox(width: 8.w),
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        (service.shortKey ?? service.titleKey).tr(),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyles.font14Medium.copyWith(
                          color: ColorsManager.blackColor,
                          fontWeight: FontWeight.w700,
                          height: 1.25,
                          fontSize: 13.sp,
                        ),
                      ),
                      if (cover.kind != MembershipCoverKind.none) ...[
                        SizedBox(height: 4.h),
                        Text(
                          cover.kind == MembershipCoverKind.included
                              ? 'membership.pill_included'.tr(namedArgs: {
                                  'plan': cover.planName,
                                })
                              : 'membership.pill_discount'.tr(namedArgs: {
                                  'percent': '${cover.discountPercent}',
                                  'plan': cover.planName,
                                }),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyles.font12RegularGrey.copyWith(
                            color: ColorsManager.mainColor,
                            fontSize: 11.sp,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ServiceGroup {
  final String titleKey;
  final List<_ServiceOption> services;

  const _ServiceGroup(this.titleKey, this.services);
}

class _ServiceOption {
  final String serviceType;
  final String titleKey;

  /// Name on the tile when the group heading already says the rest.
  final String? shortKey;
  final IconData icon;

  const _ServiceOption({
    required this.serviceType,
    required this.titleKey,
    required this.icon,
    this.shortKey,
  });
}

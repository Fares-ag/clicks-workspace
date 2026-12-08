import 'package:clicks_user/core/components/clicks_app_header.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/config/service_catalog.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

enum _ServiceGroup { maintenance, wash, other }

/// The bookable services, one large photo each. Chips at the top narrow the
/// list to one group. Tapping a service opens the booking sheet, which names
/// the service and has its own close button.
class ServicesScreen extends StatefulWidget {
  const ServicesScreen({super.key});

  @override
  State<ServicesScreen> createState() => _ServicesScreenState();
}

class _ServicesScreenState extends State<ServicesScreen> {
  /// The group being shown; null shows every service.
  _ServiceGroup? _group;

  @override
  void initState() {
    super.initState();
    // Which services are on can change in the admin at any time: ask again
    // when the tab is first shown, and redraw if the answer arrives.
    PublicConfig.load().then((ok) {
      if (ok && mounted) setState(() {});
    });
  }

  static const List<_ServiceOption> _services = [
    _ServiceOption(
      serviceType: 'Battery Change',
      titleKey: 'services.battery_change',
      descriptionKey: 'services.desc_battery_change',
      group: _ServiceGroup.maintenance,
      photo: 'assets/images/service_battery.jpg',
    ),
    _ServiceOption(
      serviceType: 'Oil Change',
      titleKey: 'services.oil_change',
      descriptionKey: 'services.desc_oil_change',
      group: _ServiceGroup.maintenance,
      photo: 'assets/images/service_oil.jpg',
    ),
    _ServiceOption(
      serviceType: 'Tyre Change',
      titleKey: 'services.tire_change',
      descriptionKey: 'services.desc_tire_change',
      group: _ServiceGroup.maintenance,
      photo: 'assets/images/service_tyre.jpg',
    ),
    _ServiceOption(
      serviceType: 'Punctured Tyre Repair',
      titleKey: 'services.punctured_tyre_repair',
      descriptionKey: 'services.desc_punctured_tyre_repair',
      group: _ServiceGroup.maintenance,
      photo: 'assets/images/service_puncture.jpg',
    ),
    _ServiceOption(
      serviceType: 'Full Service',
      titleKey: 'services.full_service',
      descriptionKey: 'services.desc_full_service',
      group: _ServiceGroup.maintenance,
      photo: 'assets/images/service_full_service.jpg',
    ),
    _ServiceOption(
      serviceType: 'Car Wash - Interior',
      titleKey: 'services.car_wash_interior',
      descriptionKey: 'services.desc_car_wash_interior',
      group: _ServiceGroup.wash,
      photo: 'assets/images/service_wash_interior.jpg',
    ),
    _ServiceOption(
      serviceType: 'Car Wash - Exterior',
      titleKey: 'services.car_wash_exterior',
      descriptionKey: 'services.desc_car_wash_exterior',
      group: _ServiceGroup.wash,
      photo: 'assets/images/service_wash_exterior.jpg',
    ),
    _ServiceOption(
      serviceType: 'Car Wash - Full',
      titleKey: 'services.car_wash_full',
      descriptionKey: 'services.desc_car_wash_full',
      group: _ServiceGroup.wash,
      photo: 'assets/images/service_wash_full.jpg',
    ),
    _ServiceOption(
      serviceType: 'Car Wash - Full Polish',
      titleKey: 'services.car_wash_full_polish',
      descriptionKey: 'services.desc_car_wash_full_polish',
      group: _ServiceGroup.wash,
      photo: 'assets/images/service_wash_polish.jpg',
    ),
    _ServiceOption(
      serviceType: 'Car Tinting',
      titleKey: 'services.car_tinting',
      descriptionKey: 'services.desc_car_tinting',
      group: _ServiceGroup.other,
      photo: 'assets/images/service_tinting.jpg',
    ),
    _ServiceOption(
      serviceType: 'Breakdown Vehicle',
      titleKey: 'services.breakdown_vehicle',
      descriptionKey: 'services.desc_breakdown_vehicle',
      group: _ServiceGroup.other,
      photo: 'assets/images/service_breakdown.jpg',
    ),
  ];

  static _ServiceGroup _groupNamed(String name, _ServiceGroup fallback) =>
      switch (name) {
        'maintenance' => _ServiceGroup.maintenance,
        'wash' => _ServiceGroup.wash,
        'other' => _ServiceGroup.other,
        _ => fallback,
      };

  /// What to offer, in order. With the admin's list (App Settings): its
  /// order, names, groups and photos, the app's own photo and words where
  /// the admin set none, and the services an admin added. Without it (an
  /// older server): the app's own list. Services switched off are left out.
  static List<_ServiceOption> _offered() {
    final catalog = PublicConfig.serviceCatalog;
    if (catalog.isEmpty) {
      return _services
          .where((service) => PublicConfig.serviceEnabled(service.serviceType))
          .toList();
    }
    final own = {for (final s in _services) s.serviceType.toLowerCase(): s};
    return [
      for (final entry in catalog)
        if (entry.enabled) _optionFor(entry, own[entry.type.toLowerCase()]),
    ];
  }

  static _ServiceOption _optionFor(
    ServiceCatalogEntry entry,
    _ServiceOption? own,
  ) {
    return _ServiceOption(
      serviceType: entry.type,
      titleKey: own?.titleKey ?? '',
      descriptionKey: own?.descriptionKey ?? '',
      group: _groupNamed(entry.group, own?.group ?? _ServiceGroup.other),
      photo: own?.photo,
      entry: entry,
    );
  }

  @override
  Widget build(BuildContext context) {
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    final offered = _offered();
    final groups = offered.map((service) => service.group).toSet();
    final group = groups.contains(_group) ? _group : null;
    final shown = offered
        .where((service) => group == null || service.group == group)
        .toList();

    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: ClicksAppHeader(title: 'services.title'.tr()),
      body: SafeArea(
        child: BlocBuilder<MembershipCubit, MembershipState>(
          builder: (context, membership) {
            return SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(16.w, 14.h, 16.w, 20.h),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'services.greeting'.tr(),
                    style: TextStyles.font20Bold.copyWith(
                      fontSize: 20.sp,
                      height: 1.2,
                      color: ColorsManager.blackColor,
                    ),
                  ),
                  if (membership.enabled) ...[
                    SizedBox(height: 12.h),
                    _PackagesLink(
                      hasPackages: membership.activeList.isNotEmpty,
                      onTap: () => context.toNamed(
                        membership.activeList.isEmpty
                            ? Routes.membershipPlans
                            : Routes.membershipHub,
                      ),
                    ),
                  ],
                  SizedBox(height: 12.h),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        _chip('services.filter_all'.tr(), null, group),
                        if (groups.contains(_ServiceGroup.maintenance))
                          _chip(
                            'services.group_maintenance'.tr(),
                            _ServiceGroup.maintenance,
                            group,
                          ),
                        if (groups.contains(_ServiceGroup.wash))
                          _chip(
                            'services.group_wash'.tr(),
                            _ServiceGroup.wash,
                            group,
                          ),
                        if (groups.contains(_ServiceGroup.other))
                          _chip(
                            'services.filter_other'.tr(),
                            _ServiceGroup.other,
                            group,
                          ),
                      ],
                    ),
                  ),
                  SizedBox(height: 14.h),
                  for (final service in shown)
                    Padding(
                      padding: EdgeInsets.only(bottom: 12.h),
                      child: _ServiceCard(
                        key: ValueKey<String>(
                          'service-${service.serviceType}',
                        ),
                        service: service,
                        cover: membership.enabled
                            ? membership.coverFor(service.serviceType)
                            : MembershipCover.none,
                        onTap: () => openServiceRequestBottomSheet(
                          context,
                          serviceType: service.serviceType,
                          serviceLabel: service.title(arabic),
                        ),
                      ),
                    ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }

  Widget _chip(String label, _ServiceGroup? group, _ServiceGroup? current) {
    final selected = current == group;
    return Padding(
      padding: EdgeInsetsDirectional.only(end: 8.w),
      child: Semantics(
        button: true,
        selected: selected,
        child: Material(
          color: selected ? ColorsManager.mainColor : ColorsManager.card,
          shape: StadiumBorder(
            side: BorderSide(
              color: selected
                  ? ColorsManager.mainColor
                  : ColorsManager.cardBorder,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => setState(() => _group = group),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 8.h),
              child: Text(
                label,
                style: TextStyles.font14Medium.copyWith(
                  fontSize: 13.sp,
                  fontWeight: FontWeight.w600,
                  color: selected ? Colors.white : ColorsManager.blackColor,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One service: its photo with the name and a short line over the darkened
/// lower edge, and a "Book" pill. The whole card is the button.
class _ServiceCard extends StatelessWidget {
  final _ServiceOption service;
  final MembershipCover cover;
  final VoidCallback onTap;

  const _ServiceCard({
    super.key,
    required this.service,
    required this.cover,
    required this.onTap,
  });

  String? _coverLabel(bool arabic) => switch (cover.kind) {
        MembershipCoverKind.none => null,
        MembershipCoverKind.included => 'membership.pill_included'.tr(
            namedArgs: {'plan': cover.localizedPlanName(arabic)},
          ),
        MembershipCoverKind.discounted => 'membership.pill_discount'.tr(
            namedArgs: {
              'percent': '${cover.discountPercent}',
              'plan': cover.localizedPlanName(arabic),
            },
          ),
      };

  @override
  Widget build(BuildContext context) {
    // Localizations, not context.locale: this card is also built in tests
    // that have no EasyLocalization above it.
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    final title = service.title(arabic);
    final description = service.description(arabic);
    final coverLabel = _coverLabel(arabic);

    return Semantics(
      button: true,
      label: [
        title,
        if (description.isNotEmpty) description,
        if (coverLabel != null) coverLabel,
      ].join('. '),
      onTap: onTap,
      excludeSemantics: true,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(18.r),
        child: SizedBox(
          height: 136.h,
          child: Stack(
            fit: StackFit.expand,
            children: [
              // Grey while the photo decodes, so the card never flashes white.
              const ColoredBox(color: ColorsManager.cardBorder),
              _ServicePhoto(service: service),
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
              if (coverLabel != null)
                PositionedDirectional(
                  top: 10.h,
                  start: 10.w,
                  child: _Pill(
                    label: coverLabel,
                    fontSize: 10.5,
                    padding:
                        EdgeInsets.symmetric(horizontal: 8.w, vertical: 3.h),
                  ),
                ),
              PositionedDirectional(
                start: 14.w,
                bottom: 12.h,
                end: 96.w,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyles.font14Medium.copyWith(
                        fontSize: 17.sp,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
                      ),
                    ),
                    if (description.isNotEmpty)
                      Text(
                        description,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyles.font14Medium.copyWith(
                          fontSize: 12.5.sp,
                          fontWeight: FontWeight.w400,
                          color: Colors.white.withValues(alpha: 0.88),
                        ),
                      ),
                  ],
                ),
              ),
              PositionedDirectional(
                end: 12.w,
                bottom: 12.h,
                child: _Pill(
                  label: 'services.book'.tr(),
                  fontSize: 13,
                  padding:
                      EdgeInsets.symmetric(horizontal: 16.w, vertical: 7.h),
                ),
              ),
              // On top of everything, so the ripple shows over the photo.
              Material(
                color: Colors.transparent,
                child: InkWell(onTap: onTap),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// White pill with red words, readable on any photo.
class _Pill extends StatelessWidget {
  final String label;
  final double fontSize;
  final EdgeInsetsGeometry padding;

  const _Pill({
    required this.label,
    required this.fontSize,
    required this.padding,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyles.font14Medium.copyWith(
          fontSize: fontSize.sp,
          fontWeight: FontWeight.w700,
          color: ColorsManager.mainColor,
        ),
      ),
    );
  }
}

class _ServiceOption {
  final String serviceType;

  /// The app's own words; '' for a service an admin added.
  final String titleKey;
  final String descriptionKey;
  final _ServiceGroup group;

  /// The app's own photo; null for a service an admin added.
  final String? photo;

  /// The admin's words and photo (App Settings), when the server sent them.
  final ServiceCatalogEntry? entry;

  const _ServiceOption({
    required this.serviceType,
    required this.titleKey,
    required this.descriptionKey,
    required this.group,
    required this.photo,
    this.entry,
  });

  String title(bool arabic) {
    final named = entry?.name(arabic: arabic) ?? '';
    if (named.isNotEmpty) return named;
    return titleKey.isEmpty ? serviceType : titleKey.tr();
  }

  /// The admin's short line when the server sent one (it may be left empty
  /// on purpose), else the app's own.
  String description(bool arabic) {
    final admin = entry;
    if (admin != null) return admin.description(arabic: arabic);
    return descriptionKey.isEmpty ? '' : descriptionKey.tr();
  }
}

/// The card's picture: the admin's photo, else the app's own, else (a
/// service an admin added without one) a plain brand-red card. A photo that
/// cannot be loaded falls back the same way.
class _ServicePhoto extends StatelessWidget {
  final _ServiceOption service;

  const _ServicePhoto({required this.service});

  Widget _ownOrPlain() {
    final photo = service.photo;
    if (photo != null) {
      return Image.asset(photo, fit: BoxFit.cover, gaplessPlayback: true);
    }
    return DecoratedBox(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: AlignmentDirectional.topStart,
          end: AlignmentDirectional.bottomEnd,
          colors: [Color(0xFFB8302C), ColorsManager.mainColor, Color(0xFF6E1414)],
          stops: [0, 0.55, 1],
        ),
      ),
      child: Align(
        alignment: AlignmentDirectional.topEnd,
        child: Padding(
          padding: EdgeInsets.all(12.w),
          child: Icon(
            Icons.home_repair_service_outlined,
            size: 40.sp,
            color: Colors.white.withValues(alpha: 0.35),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final url = service.entry?.photoUrl;
    if (url == null) return _ownOrPlain();
    return Image.network(
      url,
      fit: BoxFit.cover,
      gaplessPlayback: true,
      errorBuilder: (_, __, ___) => _ownOrPlain(),
    );
  }
}

/// The way from Services to the packages: one quiet row above the filters.
class _PackagesLink extends StatelessWidget {
  const _PackagesLink({required this.hasPackages, required this.onTap});

  final bool hasPackages;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: ColorsManager.wash,
      borderRadius: BorderRadius.circular(14.r),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 12.h),
          child: Row(
            children: [
              Icon(
                Icons.workspace_premium_outlined,
                color: ColorsManager.mainColor,
                size: 24.sp,
              ),
              SizedBox(width: 12.w),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      (hasPackages
                              ? 'membership.link_mine_title'
                              : 'membership.link_title')
                          .tr(),
                      style: TextStyles.font14Medium.copyWith(
                        fontWeight: FontWeight.w700,
                        color: ColorsManager.blackColor,
                      ),
                    ),
                    SizedBox(height: 2.h),
                    Text(
                      (hasPackages
                              ? 'membership.link_mine_body'
                              : 'membership.link_body')
                          .tr(),
                      style: TextStyles.font14RegularGrey.copyWith(
                        fontSize: 12.sp,
                        color: const Color(0xFF475467),
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(width: 8.w),
              Icon(
                Icons.arrow_forward,
                color: ColorsManager.mainColor,
                size: 20.sp,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

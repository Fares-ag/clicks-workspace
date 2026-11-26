import 'package:clicks_user/core/components/clicks_app_header.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/membership/membership_ui.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Choosing a package: one package on screen at a time, swiped sideways.
/// The package in view is the chosen one, and the button names it.
class MembershipPlansScreen extends StatefulWidget {
  const MembershipPlansScreen({super.key});

  @override
  State<MembershipPlansScreen> createState() => _MembershipPlansScreenState();
}

class _MembershipPlansScreenState extends State<MembershipPlansScreen> {
  /// How much of the screen's width one card takes; the rest shows the edge
  /// of the next card, which is what says "there is more this way".
  static const double _cardFraction = 0.84;

  final PageController _pages = PageController(viewportFraction: _cardFraction);

  /// The package in view. Null until the customer swipes: the first card.
  String? _selectedPlanId;

  /// The kind of package shown; null shows every kind.
  String? _category;

  @override
  void initState() {
    super.initState();
    context.read<MembershipCubit>().load();
  }

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  /// The packages to swipe through: the kind chosen, only those sold for the
  /// length chosen, and the recommended one first so it is the one the
  /// screen opens on.
  List<MembershipPlan> _shown(MembershipState state, String? category) {
    final plans =
        state.plans
            .where((p) => category == null || p.category == category)
            .where((p) => p.skuFor(state.interval) != null)
            .toList();
    return [
      ...plans.where(isRecommendedPlan),
      ...plans.where((p) => !isRecommendedPlan(p)),
    ];
  }

  /// Brings the cards to [index] when the list under them changed (another
  /// kind, another length) and the swipe position no longer matches.
  void _syncPage(int index) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_pages.hasClients) return;
      if (_pages.page?.round() != index) _pages.jumpToPage(index);
    });
  }

  @override
  Widget build(BuildContext context) {
    // The app's language as the widgets see it (the same as the chosen
    // language; read this way the screen also builds on its own in a test).
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: ClicksAppHeader(
        title: 'membership.title'.tr(),
        automaticallyImplyLeading: true,
      ),
      body: BlocBuilder<MembershipCubit, MembershipState>(
        builder: (context, state) {
          // A kind that is no longer on sale falls back to "All".
          final category =
              state.categories.any((c) => c.code == _category)
                  ? _category
                  : null;
          final plans = _shown(state, category);
          final found = plans.indexWhere((p) => p.id == _selectedPlanId);
          final index = found < 0 ? 0 : found;
          final selected = plans.isEmpty ? null : plans[index];
          _syncPage(index);

          return Column(
            children: [
              Padding(
                padding: EdgeInsets.fromLTRB(20.w, 8.h, 20.w, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'membership.plans_title'.tr(),
                      style: TextStyles.font20Bold.copyWith(
                        fontSize: 24.sp,
                        height: 1.2,
                      ),
                    ),
                    if (state.previewCatalog) ...[
                      SizedBox(height: 10.h),
                      const MembershipPreviewBanner(),
                    ],
                    if (state.categories.length > 1) ...[
                      SizedBox(height: 12.h),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            _KindChip(
                              label: 'membership.filter_all'.tr(),
                              selected: category == null,
                              onTap:
                                  () => setState(() {
                                    _category = null;
                                    _selectedPlanId = null;
                                  }),
                            ),
                            for (final kind in state.categories)
                              _KindChip(
                                label: kind.localizedName(arabic),
                                selected: category == kind.code,
                                onTap:
                                    () => setState(() {
                                      _category = kind.code;
                                      _selectedPlanId = null;
                                    }),
                              ),
                          ],
                        ),
                      ),
                    ],
                    SizedBox(height: 12.h),
                    MembershipSegmentedToggle(
                      interval: state.interval,
                      onChanged: context.read<MembershipCubit>().setInterval,
                    ),
                  ],
                ),
              ),
              SizedBox(height: 14.h),
              Expanded(
                child:
                    plans.isEmpty
                        ? _NothingOnSale(loading: state.loading)
                        : plans.length == 1
                        // One package only: nothing to swipe to, so the card
                        // takes the full width.
                        ? Padding(
                          padding: EdgeInsets.symmetric(horizontal: 16.w),
                          child: _PackageCard(
                            key: ValueKey<String>('package-${plans[0].id}'),
                            plan: plans[0],
                            interval: state.interval,
                            arabic: arabic,
                            autoRenew: state.autoRenew,
                            inView: true,
                            onTap: () {},
                          ),
                        )
                        : Padding(
                          // The last card stops short of the screen edge;
                          // the cards before it still slide out past this
                          // padding.
                          padding: EdgeInsetsDirectional.only(end: 16.w),
                          child: PageView.builder(
                            key: const ValueKey<String>('package-cards'),
                            controller: _pages,
                            padEnds: false,
                            clipBehavior: Clip.none,
                            itemCount: plans.length,
                            onPageChanged:
                                (page) => setState(
                                  () => _selectedPlanId = plans[page].id,
                                ),
                            itemBuilder:
                                (context, i) => Padding(
                                  padding: EdgeInsetsDirectional.only(
                                    start: 16.w,
                                  ),
                                  child: _PackageCard(
                                    key: ValueKey<String>(
                                      'package-${plans[i].id}',
                                    ),
                                    plan: plans[i],
                                    interval: state.interval,
                                    arabic: arabic,
                                    autoRenew: state.autoRenew,
                                    inView: i == index,
                                    onTap:
                                        () => _pages.animateToPage(
                                          i,
                                          duration: const Duration(
                                            milliseconds: 260,
                                          ),
                                          curve: Curves.easeOutCubic,
                                        ),
                                  ),
                                ),
                          ),
                        ),
              ),
              if (plans.length > 1)
                _Position(index: index, count: plans.length)
              else
                SizedBox(height: 12.h),
              MembershipStickyCta(
                label:
                    selected == null
                        ? 'membership.continue'.tr()
                        : 'membership.continue_with'.tr(
                          namedArgs: {'plan': selected.localizedName(arabic)},
                        ),
                enabled: selected != null,
                onPressed: () {
                  final plan = selected;
                  if (plan == null) return;
                  context.toNamed(
                    Routes.membershipReview,
                    arguments: {'planId': plan.id, 'interval': state.interval},
                  );
                },
              ),
            ],
          );
        },
      ),
    );
  }
}

/// One package: its photo, kind, name, price and what it covers. A card
/// taller than the space it gets scrolls inside itself.
class _PackageCard extends StatelessWidget {
  const _PackageCard({
    super.key,
    required this.plan,
    required this.interval,
    required this.arabic,
    required this.inView,
    required this.onTap,
    this.autoRenew = false,
  });

  final MembershipPlan plan;
  final String interval;
  final bool arabic;

  /// Bought now, the package renews by itself: said under the price.
  final bool autoRenew;

  /// The card the screen rests on: the chosen package.
  final bool inView;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final sku = plan.skuFor(interval);
    if (sku == null) return const SizedBox.shrink();
    final benefits = planBenefitLines(plan, sku);
    final description = plan.localizedDescription(arabic);

    return Semantics(
      selected: inView,
      child: GestureDetector(
        onTap: inView ? null : onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20.r),
            border: Border.all(
              color:
                  inView ? ColorsManager.mainColor : ColorsManager.cardBorder,
              width: inView ? 2 : 1,
            ),
          ),
          // The photo gives way on a short screen so the words keep
          // their room: about a quarter of the card, within limits.
          child: LayoutBuilder(
            builder:
                (context, box) => _MoreBelow(
                  cueKey: ValueKey<String>('package-more-${plan.id}'),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Stack(
                        children: [
                          Image.asset(
                            packagePhoto(plan, sku),
                            height: (box.maxHeight * 0.28).clamp(88.0, 150.0),
                            width: double.infinity,
                            fit: BoxFit.cover,
                            excludeFromSemantics: true,
                          ),
                          if (isRecommendedPlan(plan))
                            PositionedDirectional(
                              start: 12.w,
                              top: 12.h,
                              child: MembershipBadge(
                                label: 'membership.recommended'.tr(),
                              ),
                            ),
                        ],
                      ),
                      Padding(
                        padding: EdgeInsets.fromLTRB(16.w, 14.h, 16.w, 14.h),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              packageKindLabel(plan.category).toUpperCase(),
                              style: TextStyles.font12RegularBlack.copyWith(
                                fontSize: 11.sp,
                                fontWeight: FontWeight.w700,
                                color: const Color(0xFF667085),
                                // Spaced letters would pull Arabic words apart.
                                letterSpacing: arabic ? 0 : 0.6,
                              ),
                            ),
                            SizedBox(height: 2.h),
                            Text(
                              plan.localizedName(arabic),
                              style: TextStyles.font20Bold.copyWith(
                                fontSize: 22.sp,
                                height: 1.25,
                              ),
                            ),
                            SizedBox(height: 2.h),
                            _Price(
                              line: priceLine(
                                sku.priceQar,
                                interval,
                                months: sku.durationMonths,
                                currency: plan.currency,
                              ),
                            ),
                            if (autoRenew) ...[
                              SizedBox(height: 2.h),
                              Text(
                                'membership.auto_renew_short'.tr(),
                                key: ValueKey<String>(
                                  'package-renews-${plan.id}',
                                ),
                                style: TextStyles.font14RegularGrey.copyWith(
                                  fontSize: 12.sp,
                                  color: const Color(0xFF475467),
                                  height: 1.4,
                                ),
                              ),
                            ],
                            if (description.isNotEmpty) ...[
                              SizedBox(height: 8.h),
                              Text(
                                description,
                                style: TextStyles.font14RegularGrey.copyWith(
                                  color: const Color(0xFF475467),
                                  height: 1.4,
                                ),
                              ),
                            ],
                            SizedBox(height: 10.h),
                            for (final line in benefits) _Covered(label: line),
                            SizedBox(height: 2.h),
                            Text(
                              plan.coversEmergency
                                  ? 'membership.covers_emergency'.tr()
                                  : 'membership.not_covered'.tr(
                                    namedArgs: {
                                      'types': plan.excludedServiceTypes
                                          .map(serviceTypeLabel)
                                          .join(arabic ? '، ' : ', '),
                                    },
                                  ),
                              style: TextStyles.font14RegularGrey.copyWith(
                                fontSize: 12.sp,
                                color: const Color(0xFF667085),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
          ),
        ),
      ),
    );
  }
}

/// One thing the package covers, with its tick.
class _Covered extends StatelessWidget {
  const _Covered({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: 6.h),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            Icons.check_rounded,
            size: 18.sp,
            color: ColorsManager.mainColor,
          ),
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

/// Scrolls its child, and while some of it is still below the edge shows a
/// soft fade with a small arrow there, so a card cut short on a small phone
/// does not look finished.
class _MoreBelow extends StatefulWidget {
  const _MoreBelow({required this.child, required this.cueKey});

  final Widget child;
  final Key cueKey;

  @override
  State<_MoreBelow> createState() => _MoreBelowState();
}

class _MoreBelowState extends State<_MoreBelow> {
  bool _more = false;

  bool _measure(ScrollMetrics metrics) {
    final more = metrics.extentAfter > 4;
    if (more != _more && mounted) setState(() => _more = more);
    return false;
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        NotificationListener<ScrollMetricsNotification>(
          onNotification: (n) => _measure(n.metrics),
          child: NotificationListener<ScrollUpdateNotification>(
            onNotification: (n) => _measure(n.metrics),
            child: SingleChildScrollView(child: widget.child),
          ),
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: IgnorePointer(
            child: AnimatedOpacity(
              key: widget.cueKey,
              opacity: _more ? 1 : 0,
              duration: const Duration(milliseconds: 160),
              child: Container(
                height: 44.h,
                alignment: Alignment.bottomCenter,
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Colors.white.withValues(alpha: 0), Colors.white],
                  ),
                ),
                child: Icon(
                  Icons.keyboard_arrow_down_rounded,
                  size: 22.sp,
                  color: const Color(0xFF475467),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// "QAR 249 / month" with the amount large and the length beside it small.
/// A price worded without the slash ("QAR 450 for 3 months") stays one size.
class _Price extends StatelessWidget {
  const _Price({required this.line});

  final String line;

  @override
  Widget build(BuildContext context) {
    final cut = line.lastIndexOf(' / ');
    final amount = cut < 0 ? line : line.substring(0, cut);
    final length = cut < 0 ? '' : line.substring(cut);
    return Text.rich(
      TextSpan(
        text: amount,
        style: TextStyles.font20Bold.copyWith(
          fontSize: cut < 0 ? 20.sp : 24.sp,
          height: 1.3,
          color: ColorsManager.mainColor,
        ),
        children: [
          if (length.isNotEmpty)
            TextSpan(
              text: length,
              style: TextStyles.font14RegularGrey.copyWith(
                fontSize: 14.sp,
                fontWeight: FontWeight.w400,
                color: const Color(0xFF475467),
              ),
            ),
        ],
      ),
    );
  }
}

/// The dots under the cards and "1 of 3 · swipe for more".
class _Position extends StatelessWidget {
  const _Position({required this.index, required this.count});

  final int index;
  final int count;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.symmetric(vertical: 12.h),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < count; i++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              margin: EdgeInsetsDirectional.only(end: 6.w),
              width: i == index ? 22.w : 6.w,
              height: 6.w,
              decoration: BoxDecoration(
                color:
                    i == index
                        ? ColorsManager.mainColor
                        : const Color(0xFFC4C9D2),
                borderRadius: BorderRadius.circular(3.w),
              ),
            ),
          SizedBox(width: 4.w),
          Flexible(
            child: Text(
              'membership.swipe_position'.tr(
                namedArgs: {'current': '${index + 1}', 'total': '$count'},
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyles.font14RegularGrey.copyWith(
                fontSize: 13.sp,
                color: const Color(0xFF475467),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// No package of this kind is sold for the length chosen (or the list is
/// still on its way).
class _NothingOnSale extends StatelessWidget {
  const _NothingOnSale({required this.loading});

  final bool loading;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: EdgeInsets.symmetric(horizontal: 32.w),
        child:
            loading
                ? const CircularProgressIndicator(
                  color: ColorsManager.mainColor,
                )
                : Text(
                  'membership.unavailable'.tr(),
                  textAlign: TextAlign.center,
                  style: TextStyles.font14RegularGrey.copyWith(
                    color: const Color(0xFF475467),
                    height: 1.4,
                  ),
                ),
      ),
    );
  }
}

/// A filter chip, the same as the ones on the Services screen.
class _KindChip extends StatelessWidget {
  const _KindChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsetsDirectional.only(end: 8.w),
      child: Semantics(
        button: true,
        selected: selected,
        child: Material(
          color: selected ? ColorsManager.mainColor : ColorsManager.card,
          shape: StadiumBorder(
            side: BorderSide(
              color:
                  selected ? ColorsManager.mainColor : ColorsManager.cardBorder,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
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

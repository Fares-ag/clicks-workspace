import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/package_sale.dart';
import '../data/package_sales_api.dart';
import 'how_pay_screen.dart';
import 'sale_parts.dart';

/// Step 2: the packages this car can get, at the prices Sanad set. A
/// package of a kind the car already has is shown but cannot be sold.
class ChoosePackageScreen extends StatefulWidget {
  const ChoosePackageScreen({
    super.key,
    required this.customer,
    required this.car,
  });

  final SaleCustomer customer;
  final SaleCar car;

  static Route<void> route({
    required SaleCustomer customer,
    required SaleCar car,
  }) => saleRoute(
    'choose',
    (_) => ChoosePackageScreen(customer: customer, car: car),
  );

  @override
  State<ChoosePackageScreen> createState() => _ChoosePackageScreenState();
}

class _ChoosePackageScreenState extends State<ChoosePackageScreen> {
  SaleOptions? _options;
  String? _error;
  String _category = '';

  /// The period chosen per package ("month" / "year").
  final Map<String, String> _interval = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    final res = await PackageSalesApi.options(widget.car.id);
    if (!mounted) return;
    setState(() {
      if (res.ok) {
        _options = res.value;
      } else {
        _error = res.error;
      }
    });
  }

  void _sell(SalePlan plan) {
    final options = _options;
    if (options == null) return;
    final interval =
        _interval[plan.id] ?? plan.firstInterval?.interval ?? 'month';
    final row = plan.intervalFor(interval) ?? plan.firstInterval;
    if (row == null) return;
    Navigator.of(
      context,
    ).push(HowPayScreen.route(options: options, plan: plan, interval: row));
  }

  @override
  Widget build(BuildContext context) {
    final options = _options;
    // Before the packages load there is nothing to sort. (Sorting a const
    // empty list here crashed the first frame: Sentry CLICKS-TECHNICIAN-6.)
    final plans = <SalePlan>[
      ...?options?.plans.where(
        (p) => _category.isEmpty || p.category == _category,
      ),
    ]..sort((a, b) => (a.available ? 0 : 1).compareTo(b.available ? 0 : 1));
    return SaleStep(
      title: t('Choose a package'),
      onRefresh: _load,
      children: [
        Text(
          t('For {name}', {'name': widget.customer.name}) +
              saleSep +
              widget.car.title,
          style: saleText(13.5, SanadColors.muted),
        ),
        SizedBox(height: 12.h),
        if (options == null)
          SaleLoadState(error: _error, onRetry: _load)
        else ...[
          if (options.categories.length > 1) ...[
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _Chip(
                    label: t('All'),
                    selected: _category.isEmpty,
                    onTap: () => setState(() => _category = ''),
                  ),
                  for (final c in options.categories)
                    _Chip(
                      label: c.name,
                      selected: _category == c.code,
                      onTap: () => setState(() => _category = c.code),
                    ),
                ],
              ),
            ),
            SizedBox(height: 12.h),
          ],
          if (plans.isEmpty)
            Padding(
              padding: EdgeInsets.only(top: 40.h),
              child: Text(
                t('No packages are on sale right now.'),
                textAlign: TextAlign.center,
                style: saleText(14, SanadColors.muted),
              ),
            ),
          for (final plan in plans) ...[
            plan.available
                ? _PlanCard(
                  plan: plan,
                  currency: options.currency,
                  category:
                      options.categories
                          .where((c) => c.code == plan.category)
                          .firstOrNull,
                  interval:
                      _interval[plan.id] ??
                      plan.firstInterval?.interval ??
                      'month',
                  onInterval:
                      (value) => setState(() => _interval[plan.id] = value),
                  onSell: () => _sell(plan),
                )
                : _BlockedPlan(plan: plan, currency: options.currency),
            SizedBox(height: 10.h),
          ],
          SizedBox(height: 4.h),
          SaleNote(
            t(
              'Prices are set by Sanad and can\'t be changed here. The package is for this car only.',
            ),
          ),
        ],
      ],
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({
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
      child: InkWell(
        borderRadius: BorderRadius.circular(SanadRadius.round),
        onTap: onTap,
        child: Container(
          padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 7.h),
          decoration: BoxDecoration(
            color: selected ? SanadColors.red : Colors.white,
            borderRadius: BorderRadius.circular(SanadRadius.round),
            border: Border.all(
              color: selected ? SanadColors.red : SanadColors.fieldLine,
            ),
          ),
          child: Text(
            label,
            style: saleText(
              13,
              selected ? Colors.white : SanadColors.ink,
              weight: FontWeight.w600,
            ),
          ),
        ),
      ),
    );
  }
}

/// What the package gives, in one line: "1 Oil Change a month · 15% off".
String planIncludes(SalePlan plan, PlanInterval? row) {
  final parts = <String>[];
  for (final inc in row?.included ?? const <PlanAllowance>[]) {
    final services = inc.serviceTypes.join(' / ');
    if (services.isEmpty || inc.quota <= 0) continue;
    parts.add(switch (inc.per) {
      'month' => t('{n} {service} a month', {
        'n': inc.quota,
        'service': services,
      }),
      'week' => t('{n} {service} a week', {
        'n': inc.quota,
        'service': services,
      }),
      _ => t('{n} {service}', {'n': inc.quota, 'service': services}),
    });
  }
  if (plan.discountPercent > 0) {
    parts.add(t('{p}% off other services', {'p': plan.discountPercent}));
  }
  return parts.join(saleSep);
}

class _PlanCard extends StatelessWidget {
  const _PlanCard({
    required this.plan,
    required this.currency,
    required this.category,
    required this.interval,
    required this.onInterval,
    required this.onSell,
  });

  final SalePlan plan;
  final String currency;
  final PlanCategory? category;
  final String interval;
  final ValueChanged<String> onInterval;
  final VoidCallback onSell;

  @override
  Widget build(BuildContext context) {
    final row = plan.intervalFor(interval) ?? plan.firstInterval;
    final includes = planIncludes(plan, row);
    return SanadCard(
      color: Colors.white,
      borderColor: SanadColors.redLine,
      padding: EdgeInsets.all(16.w),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (category != null)
            Container(
              padding: EdgeInsets.symmetric(horizontal: 7.w, vertical: 2.h),
              decoration: BoxDecoration(
                color: SanadColors.redWash,
                borderRadius: BorderRadius.circular(SanadRadius.pill.r),
              ),
              child: Text(
                category!.name.toUpperCase(),
                style: saleText(10.5, SanadColors.red, weight: FontWeight.w700),
              ),
            ),
          SizedBox(height: 6.h),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Text(
                  plan.name,
                  style: saleText(20, SanadColors.ink, weight: FontWeight.w700),
                ),
              ),
              if (row != null)
                Text(
                  saleMoney(row.price, currency),
                  style: saleText(19, SanadColors.ink, weight: FontWeight.w700),
                ),
            ],
          ),
          if (row != null)
            Align(
              alignment: AlignmentDirectional.centerEnd,
              child: Text(
                row.interval == 'year' ? t('/ year') : t('/ month'),
                style: saleText(12, SanadColors.muted),
              ),
            ),
          if (includes.isNotEmpty) ...[
            SizedBox(height: 4.h),
            Text(includes, style: saleText(13, SanadColors.muted, height: 1.4)),
          ],
          if (plan.description.isNotEmpty && includes.isEmpty) ...[
            SizedBox(height: 4.h),
            Text(
              plan.description,
              style: saleText(13, SanadColors.muted, height: 1.4),
            ),
          ],
          if (plan.intervals.length > 1) ...[
            SizedBox(height: 10.h),
            Row(
              children: [
                for (final option in plan.intervals)
                  Padding(
                    padding: EdgeInsetsDirectional.only(end: 8.w),
                    child: ChoiceChip(
                      label: Text(
                        '${monthsLabel(option.months)}$saleSep${saleMoney(option.price, currency)}',
                        style: saleText(
                          12.5,
                          option.interval == row?.interval
                              ? Colors.white
                              : SanadColors.ink,
                          weight: FontWeight.w600,
                        ),
                      ),
                      selected: option.interval == row?.interval,
                      selectedColor: SanadColors.red,
                      backgroundColor: Colors.white,
                      showCheckmark: false,
                      onSelected: (_) => onInterval(option.interval),
                    ),
                  ),
              ],
            ),
          ],
          SizedBox(height: 12.h),
          SaleButton(
            label: t('Sell {plan}', {'plan': plan.name}),
            onPressed: row == null ? null : onSell,
          ),
        ],
      ),
    );
  }
}

class _BlockedPlan extends StatelessWidget {
  const _BlockedPlan({required this.plan, required this.currency});

  final SalePlan plan;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final row = plan.firstInterval;
    final why = switch (plan.block) {
      PlanBlock.onThisCar =>
        plan.blockedUntil == null
            ? t('On this car now.')
            : t('On this car until {date}', {
              'date': saleDate(plan.blockedUntil),
            }),
      PlanBlock.kindTaken => t(
        'Not now: this car already has a package of this kind.',
      ),
      PlanBlock.saleWaiting => t(
        'Not now: a sale of this kind is waiting for payment.',
      ),
      PlanBlock.none => '',
    };
    return SanadCard(
      child: Row(
        children: [
          Icon(Icons.lock_outline, size: 18.r, color: SanadColors.faint),
          SizedBox(width: 10.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  row == null
                      ? plan.name
                      : '${plan.name}$saleSep${saleMoney(row.price, currency)} ${row.interval == 'year' ? t('/ year') : t('/ month')}',
                  style: saleText(
                    14,
                    SanadColors.muted,
                    weight: FontWeight.w600,
                  ),
                ),
                Text(why, style: saleText(12.5, SanadColors.faint)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

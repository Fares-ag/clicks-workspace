import 'dart:async';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/package_sale.dart';
import '../data/package_sales_api.dart';
import '../logic/package_sale_events.dart';
import 'sale_parts.dart';
import 'sale_screen.dart';

/// Settings > My package sales: this month's count and money, then every
/// sale by day.
class MySalesScreen extends StatefulWidget {
  const MySalesScreen({super.key});

  static Route<void> route() => saleRoute('mine', (_) => const MySalesScreen());

  @override
  State<MySalesScreen> createState() => _MySalesScreenState();
}

class _MySalesScreenState extends State<MySalesScreen> {
  SalesPage? _page;
  String? _error;
  StreamSubscription<String>? _events;

  @override
  void initState() {
    super.initState();
    _events = PackageSaleEvents.updates.listen((_) => _load());
    _load();
  }

  @override
  void dispose() {
    _events?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final res = await PackageSalesApi.list();
    if (!mounted) return;
    setState(() {
      if (res.ok) {
        _page = res.value;
        _error = null;
      } else if (_page == null) {
        _error = res.error;
      }
    });
  }

  String _dayLabel(DateTime day) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final diff = today.difference(day).inDays;
    if (diff == 0) return t('Today').toUpperCase();
    if (diff == 1) return t('Yesterday').toUpperCase();
    return saleDate(day).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    final children = <Widget>[];
    if (page == null) {
      children.add(SaleLoadState(error: _error, onRetry: _load));
    } else {
      final s = page.summary;
      children.add(
        Row(
          children: [
            Expanded(
              child: _Tile(
                label: t('Sold this month'),
                value: localDigits('${s.monthCount}'),
              ),
            ),
            SizedBox(width: 10.w),
            Expanded(
              child: _Tile(
                label: t('Paid this month'),
                value: saleMoney(s.monthTotal, s.currency),
              ),
            ),
          ],
        ),
      );
      if (s.waitingFinance > 0) {
        children.add(
          Padding(
            padding: EdgeInsets.only(top: 10.h),
            child: SanadCard(
              color: SanadColors.amberBg,
              borderColor: SanadColors.amberBg,
              child: Text(
                t('{n} Fawran sales waiting for finance', {
                  'n': s.waitingFinance,
                }),
                style: saleText(
                  13.5,
                  SanadColors.amber,
                  weight: FontWeight.w600,
                ),
              ),
            ),
          ),
        );
      }
      if (page.sales.isEmpty) {
        children.add(
          Padding(
            padding: EdgeInsets.only(top: 60.h),
            child: Text(
              t(
                'No package sales yet. Sell one from Settings > Sell a package.',
              ),
              textAlign: TextAlign.center,
              style: saleText(14, SanadColors.muted),
            ),
          ),
        );
      }
      DateTime? lastDay;
      for (final sale in page.sales) {
        final at = (sale.createdAt ?? DateTime.now()).toLocal();
        final day = DateTime(at.year, at.month, at.day);
        if (lastDay != day) {
          lastDay = day;
          children.add(
            Padding(
              padding: EdgeInsets.only(top: 16.h, bottom: 6.h),
              child: Text(
                _dayLabel(day),
                style: saleText(12, SanadColors.muted, weight: FontWeight.w700),
              ),
            ),
          );
        }
        children.add(
          Padding(
            padding: EdgeInsets.only(bottom: 8.h),
            child: _SaleRow(
              sale: sale,
              onTap: () async {
                await Navigator.of(context).push(SaleScreen.route(sale));
                if (mounted) _load();
              },
            ),
          ),
        );
      }
      if (page.sales.isNotEmpty) {
        children.add(
          Padding(
            padding: EdgeInsets.only(top: 8.h),
            child: SaleNote(
              t(
                '"Not paid" means the offer was cancelled before it was paid. Nothing was switched on.',
              ),
            ),
          ),
        );
      }
    }
    return SaleStep(
      title: t('My package sales'),
      onRefresh: _load,
      children: children,
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: saleText(12.5, SanadColors.muted)),
          SizedBox(height: 2.h),
          Text(
            value,
            style: saleText(20, SanadColors.ink, weight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}

class _SaleRow extends StatelessWidget {
  const _SaleRow({required this.sale, required this.onTap});

  final PackageSale sale;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      onTap: onTap,
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${sale.shownPlanName}$saleSep${sale.priceText}',
                  style: saleText(
                    14.5,
                    SanadColors.ink,
                    weight: FontWeight.w700,
                  ),
                ),
                SizedBox(height: 2.h),
                // Name and car on their own lines, so the plate (what the
                // technician knows the car by) is never cut off.
                if (sale.customerName.isNotEmpty)
                  Text(
                    sale.customerName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: saleText(12.5, SanadColors.muted),
                  ),
                if (sale.car.isNotEmpty)
                  Text(
                    sale.car,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: saleText(12.5, SanadColors.muted),
                  ),
              ],
            ),
          ),
          SizedBox(width: 8.w),
          SanadPill(saleStatusLabel(sale), tone: saleStatusTone(sale.status)),
        ],
      ),
    );
  }
}

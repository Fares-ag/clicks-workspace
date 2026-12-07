import 'dart:async';

import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/package_sale.dart';
import '../data/package_sales_api.dart';
import '../logic/package_sale_events.dart';
import 'sale_parts.dart';

/// One sale: waiting for finance (Fawran), paid, or not paid. Reads again
/// when the server says the sale changed.
class SaleScreen extends StatefulWidget {
  const SaleScreen({
    super.key,
    this.sale,
    this.saleId,
    this.fromFlow = false,
    this.fawranNumber = '',
  });

  final PackageSale? sale;
  final String? saleId;

  /// Opened while selling (not from My package sales): Done closes the flow.
  final bool fromFlow;
  final String fawranNumber;

  static String routeName(String id) => '${saleRoutePrefix}sale/$id';

  static Route<void> route(
    PackageSale sale, {
    bool fromFlow = false,
    String fawranNumber = '',
  }) => MaterialPageRoute<void>(
    settings: RouteSettings(name: routeName(sale.id)),
    builder:
        (_) => SaleScreen(
          sale: sale,
          fromFlow: fromFlow,
          fawranNumber: fawranNumber,
        ),
  );

  static Route<void> routeById(String id) => MaterialPageRoute<void>(
    settings: RouteSettings(name: routeName(id)),
    builder: (_) => SaleScreen(saleId: id),
  );

  @override
  State<SaleScreen> createState() => _SaleScreenState();
}

class _SaleScreenState extends State<SaleScreen> {
  PackageSale? _sale;
  String? _error;
  bool _busy = false;
  StreamSubscription<String>? _events;

  String get _id => widget.sale?.id ?? widget.saleId ?? '';

  @override
  void initState() {
    super.initState();
    _sale = widget.sale;
    PackageSaleEvents.onScreen = _id;
    _events = PackageSaleEvents.updates.listen((id) {
      if (id == _id) _load();
    });
    if (_sale == null) _load();
  }

  @override
  void dispose() {
    _events?.cancel();
    if (PackageSaleEvents.onScreen == _id) PackageSaleEvents.onScreen = null;
    super.dispose();
  }

  Future<void> _load() async {
    final res = await PackageSalesApi.get(_id);
    if (!mounted) return;
    setState(() {
      if (res.ok) {
        _sale = res.value;
        _error = null;
      } else if (_sale == null) {
        _error = res.error;
      }
    });
  }

  Future<bool> _confirmCancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder:
          (ctx) => AlertDialog(
            title: Text(t('Cancel the offer?')),
            content: Text(t('The offer ends and nothing is switched on.')),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: Text(t('Keep it')),
              ),
              FilledButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: Text(t('Cancel the offer')),
              ),
            ],
          ),
    );
    return ok == true;
  }

  Future<void> _cancel() async {
    if (!await _confirmCancel()) return;
    setState(() => _busy = true);
    final res = await PackageSalesApi.cancel(_id);
    if (!mounted) return;
    setState(() => _busy = false);
    if (!res.ok) {
      AppSnackBars.errorSnackBar(res.error!);
      return;
    }
    setState(() => _sale = res.value);
  }

  void _done() {
    if (widget.fromFlow) {
      closeSaleFlow(context);
    } else {
      Navigator.of(context).pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final sale = _sale;
    if (sale == null) {
      return SaleStep(
        title: t('Package sale'),
        children: [SaleLoadState(error: _error, onRetry: _load)],
      );
    }
    return switch (sale.status) {
      SaleStatus.waitingFinance => _waitingFinance(sale),
      SaleStatus.paid => _paid(sale),
      _ => _ended(sale),
    };
  }

  Widget _waitingFinance(PackageSale sale) {
    final number = widget.fawranNumber;
    return SaleStep(
      title: t('Paid by Fawran'),
      onRefresh: _load,
      button: SaleButton(label: t('Done'), onPressed: _done),
      extraButtons: [
        TextButton(
          onPressed: _busy ? null : _cancel,
          child: Text(
            t('Cancel the offer'),
            style: saleText(14, SanadColors.danger, weight: FontWeight.w600),
          ),
        ),
      ],
      children: [
        Center(
          child: SanadPill(t('Waiting for finance'), tone: SanadTone.amber),
        ),
        SizedBox(height: 10.h),
        Text(
          t(
            '{plan} switches on when finance confirms the {price} arrived. You get a notification.',
            {'plan': sale.shownPlanName, 'price': sale.priceText},
          ),
          textAlign: TextAlign.center,
          style: saleText(13.5, SanadColors.muted, height: 1.45),
        ),
        SizedBox(height: 16.h),
        Text(
          t('Ask the customer to send'),
          style: saleText(13.5, SanadColors.muted, weight: FontWeight.w600),
        ),
        SizedBox(height: 6.h),
        SanadCard(
          child: Column(
            children: [
              SanadKeyValue(t('Amount'), sale.priceText),
              if (number.isNotEmpty) SanadKeyValue(t('To'), ltrText(number)),
              SanadKeyValue(
                t('Note on the transfer'),
                ltrCode(sale.number),
                last: true,
              ),
            ],
          ),
        ),
        SizedBox(height: 12.h),
        SaleNote(
          t(
            'The money goes to Sanad, not to you, so nothing is added to your cash.',
          ),
        ),
      ],
    );
  }

  Widget _paid(PackageSale sale) {
    final how = switch (sale.method) {
      SaleMethod.cash => t('{price} in cash', {'price': sale.priceText}),
      SaleMethod.card => t('{price} by card machine', {
        'price': sale.priceText,
      }),
      SaleMethod.fawran => t('{price} by Fawran', {'price': sale.priceText}),
      null => sale.priceText,
    };
    return SaleStep(
      title: t('Package sale'),
      button: SaleButton(label: t('Done'), onPressed: _done),
      children: [
        SizedBox(height: 8.h),
        Center(
          child: Container(
            width: 64.r,
            height: 64.r,
            decoration: const BoxDecoration(
              color: SanadColors.greenBg,
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.check_rounded,
              color: SanadColors.green,
              size: 38.r,
            ),
          ),
        ),
        SizedBox(height: 12.h),
        Center(
          child: Text(
            t('Paid. {plan} is on.', {'plan': sale.shownPlanName}),
            textAlign: TextAlign.center,
            style: saleText(20, SanadColors.ink, weight: FontWeight.w700),
          ),
        ),
        SizedBox(height: 4.h),
        Text(
          t(
            sale.customerHasApp
                ? '{name} can see it in the Sanad RSA app now. Package discounts work on this car from today.'
                : '{name} can see it after signing in to the Sanad RSA app with this number. Package discounts work on this car from today.',
            {
              'name':
                  sale.customerFirstName.isEmpty
                      ? sale.customerName
                      : sale.customerFirstName,
            },
          ),
          textAlign: TextAlign.center,
          style: saleText(13.5, SanadColors.muted, height: 1.45),
        ),
        SizedBox(height: 16.h),
        SanadCard(
          child: Column(
            children: [
              SanadKeyValue(
                t('Package'),
                '${sale.shownPlanName}$saleSep${monthsLabel(sale.months)}',
              ),
              SanadKeyValue(t('Car'), sale.car),
              SanadKeyValue(
                t('Paid'),
                sale.paidAt == null
                    ? how
                    : '$how$saleSep${saleTime(sale.paidAt)}',
              ),
              if (sale.reference.isNotEmpty)
                SanadKeyValue(t('Reference'), ltrCode(sale.reference)),
              SanadKeyValue(t('Valid until'), saleDate(sale.validUntil)),
              SanadKeyValue(t('Sale number'), ltrCode(sale.number), last: true),
            ],
          ),
        ),
        if (sale.method == SaleMethod.cash) ...[
          SizedBox(height: 12.h),
          SaleNote(
            t(
              '{price} was added to your cash balance. Hand it in at settlement.',
              {'price': sale.priceText},
            ),
          ),
        ],
      ],
    );
  }

  Widget _ended(PackageSale sale) {
    final why = switch (sale.status) {
      SaleStatus.notPaid => switch (sale.endedReason) {
        'technician' => t('You cancelled the offer. Nothing was switched on.'),
        _ => t(
          'Not paid: the offer was cancelled before it was paid. Nothing was switched on.',
        ),
      },
      SaleStatus.notReceived =>
        sale.financeNote.isEmpty
            ? t(
              'Finance did not receive the Fawran transfer. Nothing was switched on.',
            )
            : t('Finance did not receive the Fawran transfer: {note}', {
              'note': sale.financeNote,
            }),
      SaleStatus.refunding => t(
        'The customer paid, but the car already had a package of this kind. The payment is being refunded.',
      ),
      _ => t('This package was cancelled.'),
    };
    return SaleStep(
      title: t('Package sale'),
      button: SaleButton(label: t('Done'), onPressed: _done),
      children: [
        SaleSummaryCard(
          title: '${sale.shownPlanName}$saleSep${monthsLabel(sale.months)}',
          subtitle: '${sale.customerName}$saleSep${sale.car}',
          price: sale.priceText,
        ),
        SizedBox(height: 12.h),
        Row(
          children: [
            SanadPill(saleStatusLabel(sale), tone: saleStatusTone(sale.status)),
          ],
        ),
        SizedBox(height: 10.h),
        Text(why, style: saleText(14, SanadColors.ink, height: 1.45)),
      ],
    );
  }
}

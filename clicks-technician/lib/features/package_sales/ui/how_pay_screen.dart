import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/package_sale.dart';
import '../data/package_sales_api.dart';
import 'sale_parts.dart';
import 'sale_screen.dart';

/// Step 3: how the customer pays: cash or the card machine (the technician
/// takes it), or Fawran (to Sanad, confirmed by finance). Cash is chosen first.
class HowPayScreen extends StatefulWidget {
  const HowPayScreen({
    super.key,
    required this.options,
    required this.plan,
    required this.interval,
  });

  final SaleOptions options;
  final SalePlan plan;
  final PlanInterval interval;

  static Route<void> route({
    required SaleOptions options,
    required SalePlan plan,
    required PlanInterval interval,
  }) => saleRoute(
    'how-pay',
    (_) => HowPayScreen(options: options, plan: plan, interval: interval),
  );

  @override
  State<HowPayScreen> createState() => _HowPayScreenState();
}

class _HowPayScreenState extends State<HowPayScreen> {
  SaleMethod _method = SaleMethod.cash;
  bool _sending = false;
  String? _error;

  String get _price =>
      saleMoney(widget.interval.price, widget.options.currency);

  String get _until {
    final now = DateTime.now();
    final end = DateTime(now.year, now.month + widget.interval.months, now.day);
    return saleDate(end);
  }

  Future<void> _go() async {
    final method = _method;
    if (method == SaleMethod.cash || method == SaleMethod.card) {
      Navigator.of(context).push(
        TakePaymentScreen.route(
          options: widget.options,
          plan: widget.plan,
          interval: widget.interval,
          method: method,
        ),
      );
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
    });
    final res = await PackageSalesApi.sell(
      carId: widget.options.car.id,
      planId: widget.plan.id,
      interval: widget.interval.interval,
      method: method,
    );
    if (!mounted) return;
    setState(() => _sending = false);
    if (!res.ok) {
      setState(() => _error = res.error);
      return;
    }
    await Navigator.of(context).push(
      SaleScreen.route(
        res.value!.sale,
        fromFlow: true,
        fawranNumber: widget.options.fawranNumber,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final methods = widget.options.methods;
    final label = switch (_method) {
      SaleMethod.fawran => t('Customer pays by Fawran'),
      _ => t('Next'),
    };
    return SaleStep(
      title: t('How will they pay?'),
      button: SaleButton(label: label, loading: _sending, onPressed: _go),
      children: [
        SaleSummaryCard(
          title:
              '${widget.plan.name}$saleSep${monthsLabel(widget.interval.months)}',
          subtitle: t('{car}, until {date}', {
            'car': widget.options.car.title,
            'date': _until,
          }),
          price: _price,
        ),
        SizedBox(height: 14.h),
        _MethodTile(
          icon: Icons.payments_outlined,
          title: t('Cash'),
          text: t('You take {price}. It is added to your cash balance.', {
            'price': _price,
          }),
          selected: _method == SaleMethod.cash,
          onTap: () => setState(() => _method = SaleMethod.cash),
        ),
        _MethodTile(
          icon: Icons.contactless_outlined,
          title: t('Card machine'),
          text: t('The customer taps their card on your machine.'),
          selected: _method == SaleMethod.card,
          onTap: () => setState(() => _method = SaleMethod.card),
        ),
        if (methods.contains(SaleMethod.fawran))
          _MethodTile(
            icon: Icons.account_balance_outlined,
            title: t('Fawran'),
            text: t(
              'The customer sends {price} to Sanad. Finance confirms it.',
              {'price': _price},
            ),
            selected: _method == SaleMethod.fawran,
            onTap: () => setState(() => _method = SaleMethod.fawran),
          ),
        if (_error != null) ...[
          SizedBox(height: 10.h),
          Text(_error!, style: saleText(13, SanadColors.danger)),
        ],
      ],
    );
  }
}

class _MethodTile extends StatelessWidget {
  const _MethodTile({
    required this.icon,
    required this.title,
    required this.text,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String text;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: 10.h),
      child: SanadCard(
        onTap: onTap,
        color: selected ? SanadColors.redWash : SanadColors.card,
        borderColor: selected ? SanadColors.red : SanadColors.line,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 38.r,
              height: 38.r,
              decoration: BoxDecoration(
                color: selected ? SanadColors.red : Colors.white,
                borderRadius: BorderRadius.circular(SanadRadius.button.r),
              ),
              child: Icon(
                icon,
                size: 20.r,
                color: selected ? Colors.white : SanadColors.ink,
              ),
            ),
            SizedBox(width: 12.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: saleText(
                      15,
                      SanadColors.ink,
                      weight: FontWeight.w700,
                    ),
                  ),
                  SizedBox(height: 2.h),
                  Text(
                    text,
                    style: saleText(12.5, SanadColors.muted, height: 1.4),
                  ),
                ],
              ),
            ),
            Icon(
              selected ? Icons.radio_button_checked : Icons.radio_button_off,
              color: selected ? SanadColors.red : SanadColors.faint,
              size: 22.r,
            ),
          ],
        ),
      ),
    );
  }
}

/// Cash or the card machine: the technician takes the money, then confirms.
class TakePaymentScreen extends StatefulWidget {
  const TakePaymentScreen({
    super.key,
    required this.options,
    required this.plan,
    required this.interval,
    required this.method,
  });

  final SaleOptions options;
  final SalePlan plan;
  final PlanInterval interval;
  final SaleMethod method;

  static Route<void> route({
    required SaleOptions options,
    required SalePlan plan,
    required PlanInterval interval,
    required SaleMethod method,
  }) => saleRoute(
    'take-payment',
    (_) => TakePaymentScreen(
      options: options,
      plan: plan,
      interval: interval,
      method: method,
    ),
  );

  @override
  State<TakePaymentScreen> createState() => _TakePaymentScreenState();
}

class _TakePaymentScreenState extends State<TakePaymentScreen> {
  late SaleMethod _method = widget.method;
  final _receipt = TextEditingController();
  bool _received = false;
  bool _sending = false;
  String? _error;
  String? _receiptError;

  /// Confirm was tapped before the "I have received" box was ticked.
  bool _tickMissing = false;

  @override
  void dispose() {
    _receipt.dispose();
    super.dispose();
  }

  String get _currency => widget.options.currency;
  num get _amount => widget.interval.price;

  Future<void> _confirm() async {
    if (_method == SaleMethod.cash && !_received) {
      setState(() => _tickMissing = true);
      return;
    }
    if (_method == SaleMethod.card && _receipt.text.trim().isEmpty) {
      setState(
        () =>
            _receiptError = t(
              'Enter the receipt number from the card machine.',
            ),
      );
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
      _receiptError = null;
    });
    final res = await PackageSalesApi.sell(
      carId: widget.options.car.id,
      planId: widget.plan.id,
      interval: widget.interval.interval,
      method: _method,
      reference: _method == SaleMethod.card ? storedDigits(_receipt.text) : '',
    );
    if (!mounted) return;
    setState(() => _sending = false);
    if (!res.ok) {
      setState(() => _error = res.error);
      return;
    }
    await Navigator.of(
      context,
    ).pushReplacement(SaleScreen.route(res.value!.sale, fromFlow: true));
  }

  @override
  Widget build(BuildContext context) {
    final price = saleMoney(_amount, _currency);
    final cash = _method == SaleMethod.cash;
    return SaleStep(
      title: t('Take the payment'),
      button: SaleButton(
        label: cash ? t('Confirm cash received') : t('Confirm card payment'),
        loading: _sending,
        onPressed: _confirm,
      ),
      children: [
        SegmentedButton<SaleMethod>(
          segments: [
            ButtonSegment(value: SaleMethod.cash, label: Text(t('Cash'))),
            ButtonSegment(
              value: SaleMethod.card,
              label: Text(t('Card machine')),
            ),
          ],
          selected: {_method},
          showSelectedIcon: false,
          style: SegmentedButton.styleFrom(
            selectedBackgroundColor: SanadColors.red,
            selectedForegroundColor: Colors.white,
            textStyle: saleText(14, SanadColors.ink, weight: FontWeight.w600),
          ),
          onSelectionChanged:
              (value) => setState(() {
                _method = value.first;
                _error = null;
                _tickMissing = false;
                _receiptError = null;
              }),
        ),
        SizedBox(height: 18.h),
        Center(
          child: Text(
            t('Take from {name}', {'name': widget.options.customer.name}),
            style: saleText(13.5, SanadColors.muted),
          ),
        ),
        SizedBox(height: 4.h),
        Center(
          child: Text(
            price,
            style: saleText(34, SanadColors.ink, weight: FontWeight.w700),
          ),
        ),
        Center(
          child: Text(
            '${widget.plan.name}$saleSep${monthsLabel(widget.interval.months)}$saleSep${widget.options.car.title}',
            textAlign: TextAlign.center,
            style: saleText(12.5, SanadColors.muted),
          ),
        ),
        SizedBox(height: 18.h),
        if (cash) ...[
          SanadCard(
            key: const ValueKey('sale-cash-tick'),
            onTap:
                () => setState(() {
                  _received = !_received;
                  _tickMissing = false;
                }),
            color: _received ? SanadColors.greenBg : SanadColors.card,
            borderColor:
                _received
                    ? SanadColors.green
                    : _tickMissing
                    ? SanadColors.danger
                    : SanadColors.line,
            child: Row(
              children: [
                Icon(
                  _received ? Icons.check_box : Icons.check_box_outline_blank,
                  color:
                      _received
                          ? SanadColors.green
                          : _tickMissing
                          ? SanadColors.danger
                          : SanadColors.faint,
                ),
                SizedBox(width: 10.w),
                Expanded(
                  child: Text(
                    t('I have received {price} in cash', {'price': price}),
                    style: saleText(
                      14.5,
                      SanadColors.ink,
                      weight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (_tickMissing) ...[
            SizedBox(height: 6.h),
            Text(
              t('Tick the box once the customer has paid you the cash.'),
              style: saleText(12, SanadColors.danger),
            ),
          ],
          SizedBox(height: 12.h),
          SanadCard(
            child: Column(
              children: [
                SanadKeyValue(
                  t('Cash with you now'),
                  saleMoney(widget.options.cashBalance, _currency),
                ),
                SanadKeyValue(
                  t('After this sale'),
                  saleMoney(widget.options.cashBalance + _amount, _currency),
                  last: true,
                ),
              ],
            ),
          ),
          SizedBox(height: 12.h),
          SaleNote(
            t(
              'The package switches on as soon as you confirm. You hand the cash over at settlement, the same as job cash.',
            ),
          ),
        ] else ...[
          Text(
            t('Receipt number'),
            style: saleText(13.5, SanadColors.muted, weight: FontWeight.w600),
          ),
          SizedBox(height: 6.h),
          TextField(
            key: const ValueKey('sale-receipt'),
            controller: _receipt,
            keyboardType: TextInputType.text,
            onChanged: (_) {
              if (_receiptError != null) setState(() => _receiptError = null);
            },
            maxLength: 40,
            style: saleText(15, SanadColors.ink),
            decoration: saleField(
              hint: t('From the card machine slip'),
              error: _receiptError,
            ).copyWith(counterText: ''),
          ),
          SizedBox(height: 12.h),
          SaleNote(
            t(
              'The package switches on as soon as you confirm. Nothing is added to your cash.',
            ),
          ),
        ],
        if (_error != null) ...[
          SizedBox(height: 12.h),
          Text(_error!, style: saleText(13, SanadColors.danger)),
        ],
      ],
    );
  }
}

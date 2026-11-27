import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import '../../../../../core/config/tech_market.dart';

/// Ways a technician can record a payment, in the order they are listed.
/// The first of each pair goes to the server; the second is the English
/// name, shown through `t()`.
const List<(String, String)> technicianPaymentMethods = [
  ('cash', 'Cash'),
  ('card', 'Card'),
  ('wallet', 'Wallet'),
  ('fawran', 'Fawran'),
];

TextStyle _text(double size, FontWeight weight, Color color) => TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );

/// Opens the Collect Payment sheet. Nothing is recorded until the technician
/// confirms the amount and the method.
Future<void> showCollectPaymentSheet(
  BuildContext context, {
  required Future<double?> total,
  required void Function(String method, {required bool cancelCard}) onConfirm,
  required VoidCallback onRecheck,
}) {
  return showModalBottomSheet<void>(
    context: context,
    // The list is taller than the default half-height sheet on most phones.
    isScrollControlled: true,
    backgroundColor: SanadColors.ground,
    shape: RoundedRectangleBorder(
      borderRadius:
          BorderRadius.vertical(top: Radius.circular(SanadRadius.sheet.r)),
    ),
    builder: (ctx) => ConstrainedBox(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(ctx).size.height * 0.85,
      ),
      child: CollectPaymentSheet(
        total: total,
        onConfirm: onConfirm,
        onRecheck: onRecheck,
      ),
    ),
  );
}

class CollectPaymentSheet extends StatelessWidget {
  const CollectPaymentSheet({
    super.key,
    required this.total,
    required this.onConfirm,
    required this.onRecheck,
  });

  /// What the server will charge: price plus any repairs and fees.
  final Future<double?> total;

  final void Function(String method, {required bool cancelCard}) onConfirm;

  final VoidCallback onRecheck;

  Future<void> _choose(
    BuildContext context, {
    required double? amount,
    required String method,
    required String label,
    required bool cancelCard,
  }) async {
    final confirmed = await confirmPaymentDialog(
      context,
      amount: amount,
      methodLabel: label,
      cancelCard: cancelCard,
    );
    if (!confirmed || !context.mounted) return;
    Navigator.pop(context);
    onConfirm(method, cancelCard: cancelCard);
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 16.h),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SanadSheetHandle(),
            SizedBox(height: 4.h),
            Text(
              t('Collect your Payment'),
              style: _text(17, FontWeight.w700, SanadColors.ink),
            ),
            FutureBuilder<double?>(
              future: total,
              builder: (_, snap) {
                if (snap.connectionState != ConnectionState.done) {
                  return Padding(
                    padding: EdgeInsets.symmetric(vertical: 20.h),
                    child: const Center(
                      child: SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    ),
                  );
                }
                final amount = snap.data;
                return Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (amount != null) ...[
                      SizedBox(height: 12.h),
                      Text(
                        t('Amount'),
                        style: _text(12, FontWeight.w700, SanadColors.muted),
                      ),
                      SizedBox(height: 2.h),
                      Text(
                        // English has always put the currency last here.
                        appIsArabic
                            ? money(amount.toStringAsFixed(2))
                            : '${amount.toStringAsFixed(2)} ${TechMarket.currency}',
                        style: _text(32, FontWeight.w800, SanadColors.red)
                            .copyWith(height: 1.15, letterSpacing: -0.3),
                      ),
                    ],
                    SizedBox(height: 8.h),
                    // A country that takes cash only offers cash only:
                    // no card machine, no transfer, no card in the app.
                    for (final method in technicianPaymentMethods)
                      if (!TechMarket.cashOnly || method.$1 == 'cash')
                        _PayRow(
                          icon: method.$1 == 'cash'
                              ? Icons.payments_outlined
                              : Icons.credit_card,
                          title: t(method.$2),
                          last: TechMarket.cashOnly,
                          onTap: () => _choose(
                            context,
                            amount: amount,
                            method: method.$1,
                            label: method.$2,
                            cancelCard: false,
                          ),
                        ),
                    if (!TechMarket.cashOnly) ...[
                      _PayRow(
                        icon: Icons.sync,
                        title: t('Re-check card payment'),
                        subtitle: t('Customer paid by card in the app'),
                        onTap: () {
                          Navigator.pop(context);
                          onRecheck();
                        },
                      ),
                      _PayRow(
                        icon: Icons.credit_card_off_outlined,
                        title: t('Cancel card payment, take cash'),
                        subtitle: t('Checks SkipCash first'),
                        last: true,
                        onTap: () => _choose(
                          context,
                          amount: amount,
                          method: 'cash',
                          label: 'Cash',
                          cancelCard: true,
                        ),
                      ),
                    ],
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// One way to pay: an icon, a name and an optional line under it, with a
/// hairline between rows.
class _PayRow extends StatelessWidget {
  const _PayRow({
    required this.icon,
    required this.title,
    required this.onTap,
    this.subtitle,
    this.last = false,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;
  final bool last;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Container(
        constraints: BoxConstraints(minHeight: 52.h),
        padding: EdgeInsets.symmetric(horizontal: 6.w, vertical: 12.h),
        decoration: BoxDecoration(
          border: last
              ? null
              : const Border(bottom: BorderSide(color: SanadColors.line)),
        ),
        child: Row(
          children: [
            Icon(icon, size: 22.r, color: SanadColors.ink),
            SizedBox(width: 14.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(title, style: _text(16, FontWeight.w400, SanadColors.ink)),
                  if (subtitle != null)
                    Text(
                      subtitle!,
                      style: _text(12, FontWeight.w400, SanadColors.muted),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Last look before a payment is recorded: it locks the price and the method.
/// [methodLabel] is the method's English name; it is shown through `t()`.
Future<bool> confirmPaymentDialog(
  BuildContext context, {
  required double? amount,
  required String methodLabel,
  bool cancelCard = false,
}) async {
  final isZero = amount != null && amount <= 0;
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(SanadRadius.dialog.r),
      ),
      titlePadding: EdgeInsets.fromLTRB(22.w, 22.h, 22.w, 0),
      contentPadding: EdgeInsets.fromLTRB(22.w, 10.h, 22.w, 4.h),
      actionsPadding: EdgeInsets.fromLTRB(22.w, 12.h, 22.w, 22.h),
      title: Text(
        t('Confirm payment'),
        style: _text(17, FontWeight.w700, SanadColors.ink),
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (amount != null)
              Text(
                money(amount.toStringAsFixed(2)),
                style: _text(32, FontWeight.w800, SanadColors.red)
                    .copyWith(height: 1.15, letterSpacing: -0.3),
              ),
            SizedBox(height: 2.h),
            Text(
              t('by {method}', {'method': t(methodLabel)}),
              style: _text(14, FontWeight.w700, SanadColors.ink),
            ),
            if (isZero) ...[
              SizedBox(height: 12.h),
              Container(
                width: double.infinity,
                padding: EdgeInsets.all(12.w),
                decoration: BoxDecoration(
                  color: SanadColors.dangerBg,
                  borderRadius: BorderRadius.circular(SanadRadius.button.r),
                  border: Border.all(color: SanadColors.redLine),
                ),
                child: Text(
                  t(
                    'The price is {amount}. If the customer is paying, go back '
                    'and set the price first.',
                    {'amount': money('0')},
                  ),
                  style: _text(13, FontWeight.w500, SanadColors.danger),
                ),
              ),
            ],
            if (cancelCard) ...[
              SizedBox(height: 12.h),
              Text(
                t("The customer's card payment is cancelled first."),
                style: _text(13, FontWeight.w600, SanadColors.ink),
              ),
            ],
            SizedBox(height: 12.h),
            Text(
              t('After you confirm, the price and the payment method cannot '
                  'be changed.'),
              style: _text(14, FontWeight.w400, SanadColors.muted)
                  .copyWith(height: 1.4),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          style: TextButton.styleFrom(
            foregroundColor: SanadColors.red,
            minimumSize: Size(64.w, SanadSizes.buttonHeight.h),
            padding: EdgeInsets.symmetric(horizontal: 16.w),
          ),
          onPressed: () => Navigator.pop(ctx, false),
          child: Text(t('Back')),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: SanadColors.red,
            minimumSize: Size(64.w, SanadSizes.buttonHeight.h),
            padding: EdgeInsets.symmetric(horizontal: 18.w),
          ),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(
            isZero
                ? t('Confirm {amount}', {'amount': money('0')})
                : t('Confirm'),
          ),
        ),
      ],
    ),
  );
  return confirmed == true;
}

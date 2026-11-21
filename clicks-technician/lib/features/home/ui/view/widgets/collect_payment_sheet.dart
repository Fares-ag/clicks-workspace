import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Ways a technician can record a payment, in the order they are listed.
const List<(String, String)> technicianPaymentMethods = [
  ('cash', 'Cash'),
  ('card', 'Card'),
  ('wallet', 'Wallet'),
  ('fawran', 'Fawran'),
];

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
    backgroundColor: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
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
        padding: EdgeInsets.all(16.w),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Collect your Payment',
              style: TextStyles.font16RegularBlack
                  .copyWith(fontWeight: FontWeight.bold),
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
                        'Amount',
                        style: TextStyles.font12RegularGrey.copyWith(
                          fontWeight: FontWeight.w700,
                          color: const Color(0xFF667085),
                        ),
                      ),
                      SizedBox(height: 4.h),
                      Text(
                        '${amount.toStringAsFixed(2)} QAR',
                        style: TextStyles.font16RegularBlack.copyWith(
                          fontSize: 28.sp,
                          fontWeight: FontWeight.w800,
                          color: ColorsManager.mainColor,
                        ),
                      ),
                    ],
                    SizedBox(height: 12.h),
                    for (final method in technicianPaymentMethods)
                      ListTile(
                        leading: Icon(
                          method.$1 == 'cash'
                              ? Icons.payments_outlined
                              : Icons.credit_card,
                        ),
                        title: Text(method.$2),
                        onTap: () => _choose(
                          context,
                          amount: amount,
                          method: method.$1,
                          label: method.$2,
                          cancelCard: false,
                        ),
                      ),
                    ListTile(
                      leading: const Icon(Icons.sync),
                      title: const Text('Re-check card payment'),
                      subtitle: const Text('Customer paid by card in the app'),
                      onTap: () {
                        Navigator.pop(context);
                        onRecheck();
                      },
                    ),
                    ListTile(
                      leading: const Icon(Icons.credit_card_off_outlined),
                      title: const Text('Cancel card payment, take cash'),
                      subtitle: const Text('Checks SkipCash first'),
                      onTap: () => _choose(
                        context,
                        amount: amount,
                        method: 'cash',
                        label: 'Cash',
                        cancelCard: true,
                      ),
                    ),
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

/// Last look before a payment is recorded: it locks the price and the method.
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
        borderRadius: BorderRadius.circular(16.r),
      ),
      title: Text(
        'Confirm payment',
        style: TextStyles.font16RegularBlack
            .copyWith(fontWeight: FontWeight.bold),
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (amount != null)
              Text(
                'QAR ${amount.toStringAsFixed(2)}',
                style: TextStyles.font16RegularBlack.copyWith(
                  fontSize: 28.sp,
                  fontWeight: FontWeight.w800,
                  color: ColorsManager.mainColor,
                ),
              ),
            SizedBox(height: 4.h),
            Text(
              'by $methodLabel',
              style: TextStyles.font16RegularBlack
                  .copyWith(fontWeight: FontWeight.w600),
            ),
            if (isZero) ...[
              SizedBox(height: 12.h),
              Container(
                width: double.infinity,
                padding: EdgeInsets.all(10.w),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF3F2),
                  borderRadius: BorderRadius.circular(8.r),
                  border: Border.all(color: const Color(0xFFFDA29B)),
                ),
                child: Text(
                  'The price is QAR 0. If the customer is paying, go back '
                  'and set the price first.',
                  style: TextStyles.font12RegularGrey.copyWith(
                    color: const Color(0xFFB42318),
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
            if (cancelCard) ...[
              SizedBox(height: 12.h),
              Text(
                "The customer's card payment is cancelled first.",
                style: TextStyles.font12RegularGrey,
              ),
            ],
            SizedBox(height: 12.h),
            Text(
              'After you confirm, the price and the payment method cannot '
              'be changed.',
              style: TextStyles.font12RegularGrey,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          style: TextButton.styleFrom(
            foregroundColor: ColorsManager.mainColor,
          ),
          onPressed: () => Navigator.pop(ctx, false),
          child: const Text('Back'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: ColorsManager.mainColor,
          ),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(isZero ? 'Confirm QAR 0' : 'Confirm'),
        ),
      ],
    ),
  );
  return confirmed == true;
}

import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../data/package_sale.dart';

/// Words and small pieces the package sale screens share.

/// Every screen of the sale flow has a route name starting with this, so
/// "Done" can close the whole flow and land back in Settings.
const String saleRoutePrefix = 'sell/';

/// Closes every sale screen.
void closeSaleFlow(BuildContext context) {
  Navigator.of(context).popUntil(
    (route) => !(route.settings.name ?? '').startsWith(saleRoutePrefix),
  );
}

Route<T> saleRoute<T>(String name, WidgetBuilder builder) =>
    MaterialPageRoute<T>(
      settings: RouteSettings(name: '$saleRoutePrefix$name'),
      builder: builder,
    );

TextStyle saleText(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
  double? height,
}) => TextStyle(
  fontFamily: 'Poppins',
  fontSize: size.sp,
  fontWeight: weight,
  color: color,
  height: height,
);

/// Between two short facts on one line (Arabic: a comma; a dot next to
/// Arabic digits reads as a zero).
String get saleSep => appIsArabic ? '، ' : ' · ';

InputDecoration saleField({String? hint, String? error, Widget? prefix}) {
  OutlineInputBorder border(Color color, [double width = 1]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(SanadRadius.field.r),
        borderSide: BorderSide(color: color, width: width),
      );
  return InputDecoration(
    hintText: hint,
    hintStyle: saleText(14, SanadColors.faint),
    errorText: error,
    errorMaxLines: 3,
    errorStyle: saleText(12, SanadColors.danger),
    isDense: true,
    filled: true,
    fillColor: SanadColors.ground,
    prefixIcon: prefix,
    prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
    contentPadding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 13.h),
    border: border(SanadColors.fieldLine),
    enabledBorder: border(SanadColors.fieldLine),
    focusedBorder: border(SanadColors.red, 1.5),
    errorBorder: border(SanadColors.danger),
    focusedErrorBorder: border(SanadColors.danger, 1.5),
  );
}

/// "6 Jan 2027" in the app's language.
String saleDate(DateTime? at) {
  if (at == null) return '';
  return localDigits(DateFormat('d MMM yyyy').format(at.toLocal()));
}

/// "21:30".
String saleTime(DateTime? at) {
  if (at == null) return '';
  return localDigits(DateFormat('HH:mm').format(at.toLocal()));
}

/// "1 month", "12 months".
String monthsLabel(int months) {
  if (months == 12) return t('1 year');
  if (months <= 1) return t('1 month');
  return t('{n} months', {'n': months});
}

String saleStatusLabel(PackageSale sale) => switch (sale.status) {
  SaleStatus.waitingFinance => t('Fawran, waiting'),
  SaleStatus.paid => sale.method?.paidLabel ?? t('Paid'),
  SaleStatus.notPaid => t('Not paid'),
  SaleStatus.notReceived => t('Not received'),
  SaleStatus.refunding => t('Refunding'),
  SaleStatus.cancelled => t('Cancelled'),
  SaleStatus.unknown => '',
};

SanadTone saleStatusTone(SaleStatus status) => switch (status) {
  SaleStatus.paid => SanadTone.green,
  SaleStatus.waitingFinance => SanadTone.amber,
  SaleStatus.notReceived || SaleStatus.refunding => SanadTone.danger,
  _ => SanadTone.neutral,
};

/// A screen of the flow: a title bar, a scrolling body and, at the bottom,
/// the step's main button.
class SaleStep extends StatelessWidget {
  const SaleStep({
    super.key,
    required this.title,
    required this.children,
    this.button,
    this.extraButtons = const [],
    this.showBack = true,
    this.onRefresh,
  });

  final String title;
  final List<Widget> children;
  final Widget? button;
  final List<Widget> extraButtons;
  final bool showBack;
  final Future<void> Function()? onRefresh;

  @override
  Widget build(BuildContext context) {
    final list = ListView(
      padding: EdgeInsets.fromLTRB(16.w, 6.h, 16.w, 20.h),
      physics: const AlwaysScrollableScrollPhysics(),
      children: children,
    );
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: title, showBack: showBack),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child:
                  onRefresh == null
                      ? list
                      : RefreshIndicator(
                        color: SanadColors.red,
                        onRefresh: onRefresh!,
                        child: list,
                      ),
            ),
            if (button != null || extraButtons.isNotEmpty)
              Container(
                padding: EdgeInsets.fromLTRB(16.w, 10.h, 16.w, 14.h),
                decoration: const BoxDecoration(
                  color: SanadColors.ground,
                  border: Border(top: BorderSide(color: SanadColors.line)),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (button != null) button!,
                    for (final extra in extraButtons) ...[
                      SizedBox(height: 8.h),
                      extra,
                    ],
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The red main button of a step.
class SaleButton extends StatelessWidget {
  const SaleButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;

  @override
  Widget build(BuildContext context) => AppButton(
    label: label,
    isLoading: loading,
    onPressed: loading ? null : onPressed,
    margin: 0,
    width: double.infinity,
    bgColor: SanadColors.red,
    textColor: Colors.white,
  );
}

/// A white button with a grey border, for the second choices.
class SaleOutlineButton extends StatelessWidget {
  const SaleOutlineButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.danger = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool danger;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: SanadSizes.buttonHeight.h,
    child: OutlinedButton(
      onPressed: onPressed,
      style: OutlinedButton.styleFrom(
        backgroundColor: Colors.white,
        side: const BorderSide(color: SanadColors.fieldLine, width: 1.2),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SanadRadius.button.r),
        ),
      ),
      child: Text(
        label,
        style: saleText(
          15,
          danger ? SanadColors.danger : SanadColors.ink,
          weight: FontWeight.w600,
        ),
      ),
    ),
  );
}

/// The package, car and price a step is about, in one card.
class SaleSummaryCard extends StatelessWidget {
  const SaleSummaryCard({
    super.key,
    required this.title,
    required this.subtitle,
    required this.price,
  });

  final String title;
  final String subtitle;
  final String price;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      color: SanadColors.redWash,
      borderColor: SanadColors.redLine,
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: saleText(
                    16,
                    SanadColors.redDark,
                    weight: FontWeight.w700,
                  ),
                ),
                SizedBox(height: 2.h),
                Text(
                  subtitle,
                  style: saleText(12.5, SanadColors.muted, height: 1.35),
                ),
              ],
            ),
          ),
          SizedBox(width: 10.w),
          Text(
            price,
            style: saleText(19, SanadColors.ink, weight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}

/// A short grey note with an info mark.
class SaleNote extends StatelessWidget {
  const SaleNote(this.text, {super.key, this.icon = Icons.info_outline});

  final String text;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: EdgeInsets.only(top: 1.h),
          child: Icon(icon, size: 17.r, color: SanadColors.muted),
        ),
        SizedBox(width: 8.w),
        Expanded(
          child: Text(
            text,
            style: saleText(12.5, SanadColors.muted, height: 1.45),
          ),
        ),
      ],
    );
  }
}

/// A loading or failed screen body.
class SaleLoadState extends StatelessWidget {
  const SaleLoadState({super.key, this.error, this.onRetry});

  final String? error;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    if (error == null) {
      return Padding(
        padding: EdgeInsets.only(top: 120.h),
        child: const Center(
          child: CircularProgressIndicator(color: SanadColors.red),
        ),
      );
    }
    return Padding(
      padding: EdgeInsets.only(top: 80.h),
      child: Column(
        children: [
          Text(
            error!,
            textAlign: TextAlign.center,
            style: saleText(14, SanadColors.muted),
          ),
          if (onRetry != null)
            TextButton(onPressed: onRetry, child: Text(t('Retry'))),
        ],
      ),
    );
  }
}

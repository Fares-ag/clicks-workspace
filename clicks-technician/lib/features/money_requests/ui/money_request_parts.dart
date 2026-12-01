import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../data/money_request.dart';

/// Words and small pieces the money request screens share.

String purposeLabel(MoneyPurpose purpose) => switch (purpose) {
      MoneyPurpose.jobPart => t('Part'),
      MoneyPurpose.batteryStock => t('Battery stock'),
      MoneyPurpose.petrol => t('Petrol'),
      MoneyPurpose.tool => t('Tool'),
      MoneyPurpose.other => t('General purchase'),
    };

/// What it is for, with its job when it has one: "Part for job SAN-4821",
/// "Part", "Tool · job SAN-4821", "General purchase".
String purposeWithJob(MoneyRequest r) {
  final ref = r.jobReference;
  if (r.purpose == MoneyPurpose.jobPart) {
    return ref.isEmpty
        ? t('Part')
        : t('Part for job {id}', {'id': ltrCode(ref)});
  }
  final label = purposeLabel(r.purpose);
  if (ref.isEmpty || !r.purpose.takesJob) return label;
  return '$label$moneySep${t('job {id}', {'id': ltrCode(ref)})}';
}

String statusLabel(MoneyStatus status) => switch (status) {
      MoneyStatus.waiting => t('Waiting'),
      MoneyStatus.approved => t('Approved'),
      MoneyStatus.sent => t('Sent'),
      MoneyStatus.refused => t('Refused'),
      MoneyStatus.cancelled => t('Cancelled'),
    };

SanadTone statusTone(MoneyStatus status) => switch (status) {
      MoneyStatus.waiting => SanadTone.amber,
      MoneyStatus.approved => SanadTone.blue,
      MoneyStatus.sent => SanadTone.green,
      MoneyStatus.refused => SanadTone.danger,
      MoneyStatus.cancelled => SanadTone.neutral,
    };

/// "QAR 1,200" / "١٬٢٠٠ ر.ق": whole amounts without decimals, others with
/// two, in the request's own currency (the market's when it has none).
String moneyAmount(num value, [String currency = '']) {
  final whole = value == value.roundToDouble();
  final text = NumberFormat(whole ? '#,##0' : '#,##0.00', 'en').format(value);
  return money(text, currency: currency.isEmpty ? TechMarket.currency : currency);
}

/// Between two short facts on one line. In Arabic a middle dot next to
/// Arabic digits reads as a zero ("١ · ٢" looks like "١٠٢"): the Arabic
/// comma is used there.
String get moneySep => appIsArabic ? '، ' : ' · ';

/// What a card says under the amount: the purpose, and the job or the shop.
String requestLine(MoneyRequest r) {
  final purpose = purposeWithJob(r);
  final extra = switch (r.status) {
    MoneyStatus.sent => t('sent by Fawran'),
    MoneyStatus.approved => t('finance is sending it'),
    MoneyStatus.refused when r.refusedReason.isNotEmpty => '"${r.refusedReason}"',
    _ => r.shop,
  };
  return extra.isEmpty ? purpose : '$purpose$moneySep$extra';
}

TextStyle moneyText(double size, Color color,
        {FontWeight weight = FontWeight.w400, double? height}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
      height: height,
    );

/// The box style of the form's fields: hairline border, red when focused.
InputDecoration moneyFieldDecoration({String? hint, String? error}) {
  OutlineInputBorder border(Color color, [double width = 1]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(SanadRadius.field.r),
        borderSide: BorderSide(color: color, width: width),
      );
  return InputDecoration(
    hintText: hint,
    hintStyle: moneyText(14, SanadColors.faint),
    errorText: error,
    errorMaxLines: 3,
    errorStyle: moneyText(12, SanadColors.danger),
    isDense: true,
    filled: true,
    fillColor: SanadColors.ground,
    contentPadding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 13.h),
    border: border(SanadColors.fieldLine),
    enabledBorder: border(SanadColors.fieldLine),
    focusedBorder: border(SanadColors.red, 1.5),
    errorBorder: border(SanadColors.danger),
    focusedErrorBorder: border(SanadColors.danger, 1.5),
  );
}

/// The wallet mark used on the job button, the Earnings card and the form.
const IconData moneyIcon = Icons.account_balance_wallet_outlined;

/// One request in the list: date, status, amount, what for.
class MoneyRequestCard extends StatelessWidget {
  const MoneyRequestCard({super.key, required this.request, this.onTap});

  final MoneyRequest request;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      onTap: onTap,
      padding: EdgeInsets.all(14.w),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  _when(request.createdAt),
                  style: moneyText(12, SanadColors.muted),
                ),
              ),
              SizedBox(width: 8.w),
              SanadPill(statusLabel(request.status),
                  tone: statusTone(request.status)),
            ],
          ),
          SizedBox(height: 6.h),
          Text(
            moneyAmount(request.currentAmount, request.currency),
            style: moneyText(17, SanadColors.ink, weight: FontWeight.w700),
          ),
          SizedBox(height: 2.h),
          Text(
            requestLine(request),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: moneyText(13, SanadColors.muted, height: 1.35),
          ),
        ],
      ),
    );
  }
}

/// "Dec 1, 2026 - 10:40 AM" in the app's language.
String _when(DateTime? at) {
  if (at == null) return '';
  final pattern = appIsArabic ? 'd MMM yyyy - h:mm a' : 'MMM d, yyyy - h:mm a';
  return localDigits(DateFormat(pattern).format(at.toLocal()));
}

/// The same, for the detail screen's steps.
String moneyWhen(DateTime? at) => _when(at);

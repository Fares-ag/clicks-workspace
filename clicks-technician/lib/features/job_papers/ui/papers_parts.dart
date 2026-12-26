import 'dart:typed_data';

import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/constants/job_types.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../data/paper_models.dart';
import '../logic/papers_center.dart';

/// Words and pieces the job paper screens and the salary advance share: big
/// buttons with one thing to do, few words, large type.

String paperName(PaperKey key) => switch (key) {
      PaperKey.jobCard => t('Job card'),
      // Elsewhere the app calls its own invoice page الإيصال, which here is
      // the shop's receipt: two different papers need two words.
      PaperKey.invoice => appIsArabic ? 'الفاتورة' : 'Invoice',
      PaperKey.cardSlip => t('Card slip'),
      PaperKey.fawranShot => t('Fawran screenshot'),
    };

String receiptKindName(ReceiptKind kind) => switch (kind) {
      ReceiptKind.battery => t('Battery'),
      ReceiptKind.tyre => t('Tyre'),
      ReceiptKind.carKey => t('Car key'),
      ReceiptKind.sparePart => t('Spare part'),
      ReceiptKind.garage => t('Garage'),
      ReceiptKind.fuel => t('Fuel'),
      ReceiptKind.other => t('Other'),
    };

IconData receiptKindIcon(ReceiptKind kind) => switch (kind) {
      ReceiptKind.battery => Icons.battery_charging_full_rounded,
      ReceiptKind.tyre => Icons.tire_repair_outlined,
      ReceiptKind.carKey => Icons.key_outlined,
      ReceiptKind.sparePart => Icons.settings_outlined,
      ReceiptKind.garage => Icons.garage_outlined,
      ReceiptKind.fuel => Icons.local_gas_station_outlined,
      ReceiptKind.other => Icons.more_horiz_rounded,
    };

String paidWithName(PaidWith paid) => switch (paid) {
      PaidWith.customerCash => t('Cash from customers'),
      PaidWith.company => t('Money from finance'),
      PaidWith.own => t('My own money'),
    };

String vanKindName(VanKind kind) => switch (kind) {
      VanKind.batteries => t('Batteries'),
      VanKind.petrol => t('Petrol'),
      VanKind.other => t('Something else'),
    };

/// Why finance sent a photo back: a word on the photo and a sentence.
(String, String) sentBackWords(SentBack back) => switch (back.reason) {
      'not_clear' => (t('Not clear'), t('Finance can’t read it.')),
      'cut_off' => (t('Cut off'), t('Part of the paper is not in the photo.')),
      'wrong_paper' => (t('Wrong paper'), t('This is not the right paper.')),
      'not_filled_in' => (
          t('Not filled in'),
          t('Something on the paper is empty. Write it, then take the photo.')
        ),
      'same_receipt' => (
          t('Used before'),
          t('This receipt was already used for another job.')
        ),
      'wrong_total' => (t('Wrong total'), t('The total is not right.')),
      _ => (t('Sent back'), t('Finance needs a new photo.')),
    };

/// "Job 4823, Fuel Delivery".
String jobTitle(PaperJob job, {bool service = true}) =>
    jobTitleOf(job.reference, service ? job.service : '');

String serviceName(String service) => jobTypeLabel(service);

String jobTitleOf(String reference, String service) => service.isEmpty
    ? t('Job {id}', {'id': reference})
    : t('Job {id}, {service}',
        {'id': reference, 'service': jobTypeLabel(service)});

/// "Today", "Yesterday" or "24 Dec".
String paperDay(DateTime? at) {
  if (at == null) return '';
  final day = at.toLocal();
  final now = DateTime.now();
  final days = DateTime(now.year, now.month, now.day)
      .difference(DateTime(day.year, day.month, day.day))
      .inDays;
  if (days == 0) return t('Today');
  if (days == 1) return t('Yesterday');
  return localDigits(DateFormat('d MMM').format(day));
}

TextStyle papersText(double size, Color color,
        {FontWeight weight = FontWeight.w400, double? height}) =>
    moneyText(size, color, weight: weight, height: height);

/// White page with a back button, a scrolling middle and buttons at the
/// bottom.
class PapersPageFrame extends StatelessWidget {
  const PapersPageFrame({
    super.key,
    required this.title,
    required this.children,
    this.onBack,
    this.pill,
    this.bottom = const [],
    this.keypad,
  });

  final String title;
  final VoidCallback? onBack;
  final Widget? pill;
  final List<Widget> children;
  final List<Widget> bottom;

  /// The app's own number keys, at the very bottom.
  final Widget? keypad;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(
        title: title,
        onBack: onBack,
        actions: [
          if (pill != null)
            Padding(
                padding: EdgeInsetsDirectional.only(end: 4.w), child: pill),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: ListView(
                padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 20.h),
                children: children,
              ),
            ),
            if (bottom.isNotEmpty) PapersBottomBar(children: bottom),
            if (keypad != null) keypad!,
          ],
        ),
      ),
    );
  }
}

class PapersBottomBar extends StatelessWidget {
  const PapersBottomBar({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 16.h),
      decoration: const BoxDecoration(
        color: SanadColors.ground,
        border: Border(top: BorderSide(color: SanadColors.line)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) SizedBox(height: 10.h),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// The one thing to do on a page.
class BigRedButton extends StatelessWidget {
  const BigRedButton(
    this.label, {
    super.key,
    required this.onPressed,
    this.icon,
    this.loading = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 56.h,
      child: ElevatedButton(
        onPressed: loading ? null : onPressed,
        style: ElevatedButton.styleFrom(
          backgroundColor: SanadColors.red,
          foregroundColor: Colors.white,
          disabledBackgroundColor: SanadColors.red.withValues(alpha: 0.45),
          disabledForegroundColor: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(SanadRadius.button.r),
          ),
        ),
        child: loading
            ? SizedBox(
                width: 22.r,
                height: 22.r,
                child: const CircularProgressIndicator(
                    color: Colors.white, strokeWidth: 2.5),
              )
            : _ButtonWords(label,
                icon: icon, size: 17, color: Colors.white),
      ),
    );
  }
}

class PlainButton extends StatelessWidget {
  const PlainButton(this.label,
      {super.key, required this.onPressed, this.icon, this.height = 50});

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final double height;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: height.h,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          backgroundColor: SanadColors.ground,
          foregroundColor: SanadColors.ink,
          side: const BorderSide(color: SanadColors.fieldLine),
          padding: EdgeInsets.symmetric(horizontal: 12.w),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(SanadRadius.button.r),
          ),
        ),
        child:
            _ButtonWords(label, icon: icon, size: 15, color: SanadColors.ink),
      ),
    );
  }
}

class _ButtonWords extends StatelessWidget {
  const _ButtonWords(this.label,
      {required this.icon, required this.size, required this.color});

  final String label;
  final IconData? icon;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (icon != null) ...[
          Icon(icon, size: (size + 4).r, color: color),
          SizedBox(width: 8.w),
        ],
        Flexible(
          child: Text(
            label,
            maxLines: 2,
            textAlign: TextAlign.center,
            style: papersText(size, color,
                weight: FontWeight.w600, height: 1.2),
          ),
        ),
      ],
    );
  }
}

/// A large question with one short line under it.
class BigQuestion extends StatelessWidget {
  const BigQuestion(this.text, {super.key, this.under = ''});

  final String text;
  final String under;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: 14.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(text,
              style: papersText(24, SanadColors.ink,
                  weight: FontWeight.w700, height: 1.25)),
          if (under.isNotEmpty)
            Padding(
              padding: EdgeInsets.only(top: 4.h),
              child: Text(under,
                  style: papersText(14, SanadColors.muted, height: 1.4)),
            ),
        ],
      ),
    );
  }
}

/// One answer: a big box with a picture and a few words.
class BigChoice extends StatelessWidget {
  const BigChoice({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.under = '',
    this.height = 136,
  });

  final IconData icon;
  final String label;
  final String under;
  final VoidCallback onTap;
  final double height;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(18.r);
    final box = (height * 0.54).clamp(48, 72).toDouble();
    return Padding(
      padding: EdgeInsets.only(bottom: 14.h),
      child: Material(
        color: SanadColors.ground,
        shape: RoundedRectangleBorder(
          borderRadius: radius,
          side: const BorderSide(color: SanadColors.red, width: 2),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: radius,
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: height.h),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 18.w, vertical: 12.h),
              child: Row(
                children: [
                  Container(
                    width: box.r,
                    height: box.r,
                    decoration: BoxDecoration(
                      color: SanadColors.redWash,
                      borderRadius: BorderRadius.circular(16.r),
                    ),
                    child: Icon(icon,
                        color: SanadColors.red, size: (box * 0.5).r),
                  ),
                  SizedBox(width: 16.w),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(label,
                            style: papersText(18, SanadColors.red,
                                weight: FontWeight.w700, height: 1.3)),
                        if (under.isNotEmpty)
                          Text(under,
                              style: papersText(12.5, SanadColors.muted,
                                  height: 1.4)),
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

/// An answer in a grid: the picture above the word.
class GridChoice extends StatelessWidget {
  const GridChoice(
      {super.key, required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(18.r);
    return Material(
      color: SanadColors.ground,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: const BorderSide(color: SanadColors.red, width: 2),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: radius,
        child: SizedBox(
          height: 122.h,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 34.r, color: SanadColors.red),
              SizedBox(height: 10.h),
              Padding(
                padding: EdgeInsets.symmetric(horizontal: 6.w),
                child: Text(label,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    style: papersText(16, SanadColors.red,
                        weight: FontWeight.w700, height: 1.2)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The third, rarer answer: underlined words in the middle.
class UnderlinedLink extends StatelessWidget {
  const UnderlinedLink(this.label,
      {super.key,
      required this.onTap,
      this.color = SanadColors.ink,
      this.atStart = false});

  final String label;
  final VoidCallback? onTap;
  final Color color;

  /// At the start of the line instead of in the middle.
  final bool atStart;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: atStart ? AlignmentDirectional.centerStart : Alignment.center,
      child: TextButton(
        onPressed: onTap,
        style: TextButton.styleFrom(
          foregroundColor: color,
          minimumSize: Size(0, 48.h),
          padding: EdgeInsets.symmetric(horizontal: atStart ? 0 : 14.w),
        ),
        child: Text(
          label,
          textAlign: TextAlign.center,
          style: papersText(14.5, color, weight: FontWeight.w600).copyWith(
            decoration: TextDecoration.underline,
            decorationColor: color,
          ),
        ),
      ),
    );
  }
}

/// "✓ Job card  ✓ Invoice": what is already in.
class DoneChips extends StatelessWidget {
  const DoneChips(this.labels, {super.key});

  final List<String> labels;

  @override
  Widget build(BuildContext context) {
    if (labels.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: EdgeInsets.only(bottom: 26.h),
      child: Wrap(
        spacing: 8.w,
        runSpacing: 8.h,
        children: [
          for (final label in labels)
            Container(
              padding: EdgeInsets.symmetric(horizontal: 11.w, vertical: 5.h),
              decoration: BoxDecoration(
                color: SanadColors.greenBg,
                borderRadius: BorderRadius.circular(SanadRadius.pill.r),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.check_rounded,
                      size: 16.r, color: SanadColors.green),
                  SizedBox(width: 6.w),
                  Text(label,
                      style: papersText(12.5, SanadColors.green,
                          weight: FontWeight.w600)),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// The amount being typed: "QAR 300" in a red box.
class AmountBox extends StatelessWidget {
  const AmountBox(this.typed, {super.key, this.currency = ''});

  final String typed;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final code = currency.isEmpty ? TechMarket.currency : currency;
    final number = Text(
      typed.isEmpty ? localDigits('0') : _shown(typed),
      style: papersText(
          32, typed.isEmpty ? SanadColors.faint : SanadColors.ink,
          weight: FontWeight.w700),
    );
    final label = Text(
      appIsArabic ? arabicCurrency(code) : code,
      style: papersText(32, SanadColors.red, weight: FontWeight.w700),
    );
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 18.w, vertical: 12.h),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(SanadRadius.card.r),
        border: Border.all(color: SanadColors.red, width: 2),
      ),
      child: FittedBox(
        fit: BoxFit.scaleDown,
        alignment: AlignmentDirectional.centerStart,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          // "QAR 300" in English, "٣٠٠ ر.ق" in Arabic.
          children: appIsArabic
              ? [number, SizedBox(width: 10.w), label]
              : [label, SizedBox(width: 10.w), number],
        ),
      ),
    );
  }

  static String _shown(String typed) {
    final parts = typed.split('.');
    final whole = NumberFormat('#,##0', 'en').format(int.tryParse(parts[0]) ?? 0);
    final text = parts.length > 1 ? '$whole.${parts[1]}' : whole;
    return appIsArabic
        ? localDigits(text).replaceAll(',', '٬').replaceAll('.', '٫')
        : text;
  }
}

/// Large number keys, always there: no keyboard that opens and closes. In
/// the same order in Arabic, as on a phone's own keypad.
class NumberKeys extends StatelessWidget {
  const NumberKeys({
    super.key,
    required this.value,
    required this.onChanged,
    this.decimals = true,
  });

  final String value;
  final ValueChanged<String> onChanged;
  final bool decimals;

  void _press(String key) {
    var next = value;
    if (key == '<') {
      next = next.isEmpty ? '' : next.substring(0, next.length - 1);
    } else if (key == '.') {
      if (next.contains('.')) return;
      next = next.isEmpty ? '0.' : '$next.';
    } else {
      final point = next.indexOf('.');
      if (point >= 0 && next.length - point > 2) return;
      if (point < 0 && next.length >= 6) return;
      next = next == '0' ? key : '$next$key';
    }
    onChanged(next);
  }

  Widget _key(String key) {
    final blank = key == '.' && !decimals;
    return Expanded(
      child: Padding(
        padding: EdgeInsets.all(3.r),
        child: blank
            ? SizedBox(height: 48.h)
            : Material(
                color: Colors.white,
                borderRadius: BorderRadius.circular(8.r),
                child: InkWell(
                  borderRadius: BorderRadius.circular(8.r),
                  onTap: () => _press(key),
                  child: SizedBox(
                    height: 48.h,
                    child: Center(
                      child: key == '<'
                          ? Icon(Icons.backspace_outlined,
                              size: 22.r,
                              color: SanadColors.ink,
                              textDirection: TextDirection.ltr,
                              semanticLabel: t('Delete'))
                          : Text(
                              key == '.'
                                  ? (appIsArabic ? '٫' : '.')
                                  : localDigits(key),
                              style: papersText(20, SanadColors.ink,
                                  weight: FontWeight.w600),
                            ),
                    ),
                  ),
                ),
              ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFFE4E7EC),
      padding: EdgeInsets.fromLTRB(5.w, 5.h, 5.w, 10.h),
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final row in const ['123', '456', '789', '.0<'])
              Row(children: [for (final key in row.split('')) _key(key)]),
          ],
        ),
      ),
    );
  }
}

/// "260" or "260.50" typed on [NumberKeys]; null when it is not an amount.
num? typedAmount(String typed) {
  final value = num.tryParse(typed.endsWith('.') ? '${typed}0' : typed);
  if (value == null || value <= 0 || value > 100000) return null;
  return value == value.roundToDouble() ? value.toInt() : value;
}

String amountAsTyped(num value) =>
    value == value.roundToDouble() ? '${value.toInt()}' : value.toStringAsFixed(2);

/// A photo kept on the phone or on the server.
class PaperPhotoView extends StatefulWidget {
  const PaperPhotoView(this.clientId, {super.key, this.fit = BoxFit.cover});

  final String clientId;
  final BoxFit fit;

  @override
  State<PaperPhotoView> createState() => _PaperPhotoViewState();
}

class _PaperPhotoViewState extends State<PaperPhotoView> {
  Uint8List? _bytes;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant PaperPhotoView old) {
    super.didUpdateWidget(old);
    if (old.clientId != widget.clientId) {
      _bytes = null;
      _load();
    }
  }

  Future<void> _load() async {
    final id = widget.clientId;
    _failed = false;
    final bytes = await PapersCenter.instance.photoBytes(id);
    if (!mounted || id != widget.clientId) return;
    setState(() {
      _bytes = bytes;
      _failed = bytes == null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final bytes = _bytes;
    if (bytes == null) {
      return ColoredBox(
        color: SanadColors.line,
        child: Center(
          child: _failed
              ? Icon(Icons.image_not_supported_outlined,
                  size: 20.r, color: SanadColors.muted)
              : null,
        ),
      );
    }
    return Image.memory(
      bytes,
      fit: widget.fit,
      gaplessPlayback: true,
      cacheWidth: widget.fit == BoxFit.cover ? 900 : null,
      errorBuilder: (_, __, ___) => const ColoredBox(color: SanadColors.line),
    );
  }
}

/// One line of "All good. Submit it?" and of "Change something?".
class PaperRow extends StatelessWidget {
  const PaperRow({
    super.key,
    required this.title,
    required this.under,
    this.photo = '',
    this.icon = Icons.receipt_long_outlined,
    this.end,
    this.warn = false,
    this.onTap,
  });

  final String title;
  final String under;
  final String photo;
  final IconData icon;
  final Widget? end;

  /// The second line in amber: a lost paper, a number that is not the same.
  final bool warn;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: 10.h),
      child: SanadCard(
        color: SanadColors.ground,
        onTap: onTap,
        padding: EdgeInsets.all(12.w),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8.r),
              child: SizedBox(
                width: 48.w,
                height: 58.h,
                child: photo.isEmpty
                    ? ColoredBox(
                        color: SanadColors.redWash,
                        child: Icon(icon, color: SanadColors.red, size: 24.r),
                      )
                    : PaperPhotoView(photo),
              ),
            ),
            SizedBox(width: 13.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title,
                      style: papersText(15, SanadColors.ink,
                          weight: FontWeight.w600, height: 1.35)),
                  Text(under,
                      style: papersText(
                          12.5, warn ? SanadColors.amber : SanadColors.muted,
                          height: 1.4)),
                ],
              ),
            ),
            if (end != null) ...[SizedBox(width: 10.w), end!],
          ],
        ),
      ),
    );
  }
}

class GreenTick extends StatelessWidget {
  const GreenTick({super.key, this.size = 26});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size.r,
      height: size.r,
      decoration: const BoxDecoration(
          color: SanadColors.green, shape: BoxShape.circle),
      child: Icon(Icons.check_rounded,
          color: Colors.white, size: (size * 0.6).r),
    );
  }
}

/// The page at the end: a large mark, what happened, one line under it.
class PapersDoneView extends StatelessWidget {
  const PapersDoneView({
    super.key,
    required this.title,
    required this.under,
    required this.buttons,
    this.waiting = false,
  });

  final String title;
  final String under;
  final List<Widget> buttons;

  /// Kept on the phone, not sent yet.
  final bool waiting;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: Center(
                child: SingleChildScrollView(
                  padding: EdgeInsets.symmetric(horizontal: 24.w),
                  child: Column(
                    children: [
                      if (waiting)
                        Container(
                          width: 92.r,
                          height: 92.r,
                          decoration: const BoxDecoration(
                              color: SanadColors.amberBg,
                              shape: BoxShape.circle),
                          child: Icon(Icons.phone_android_rounded,
                              color: SanadColors.amber, size: 46.r),
                        )
                      else
                        const GreenTick(size: 92),
                      SizedBox(height: 18.h),
                      Text(title,
                          textAlign: TextAlign.center,
                          style: papersText(23, SanadColors.ink,
                              weight: FontWeight.w700, height: 1.3)),
                      SizedBox(height: 6.h),
                      Text(under,
                          textAlign: TextAlign.center,
                          style: papersText(14.5, SanadColors.muted,
                              height: 1.45)),
                      SizedBox(height: 60.h),
                    ],
                  ),
                ),
              ),
            ),
            PapersBottomBar(children: buttons),
          ],
        ),
      ),
    );
  }
}

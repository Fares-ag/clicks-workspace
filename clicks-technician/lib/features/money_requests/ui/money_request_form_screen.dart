import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:image_picker/image_picker.dart';

import '../data/money_request.dart';
import '../logic/money_request_form.dart';
import '../logic/money_requests_cubit.dart';
import 'money_request_detail_screen.dart';
import 'money_request_parts.dart';

/// Asks finance for purchase money. From a job (a part for that job) or from
/// Earnings (battery stock, petrol, a tool, anything else).
class MoneyRequestFormScreen extends StatelessWidget {
  const MoneyRequestFormScreen({
    super.key,
    this.jobId,
    this.jobReference = '',
    this.vehicle = '',
  });

  /// The job it was opened from; null from Earnings.
  final String? jobId;
  final String jobReference;
  final String vehicle;

  static Route<void> route({
    String? jobId,
    String jobReference = '',
    String vehicle = '',
  }) =>
      MaterialPageRoute<void>(
        builder: (_) => MoneyRequestFormScreen(
          jobId: jobId,
          jobReference: jobReference,
          vehicle: vehicle,
        ),
      );

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => MoneyFormCubit(jobId: jobId),
      child: _FormView(jobReference: jobReference, vehicle: vehicle),
    );
  }
}

class _FormView extends StatefulWidget {
  const _FormView({required this.jobReference, required this.vehicle});

  final String jobReference;
  final String vehicle;

  @override
  State<_FormView> createState() => _FormViewState();
}

class _FormViewState extends State<_FormView> {
  final _amount = TextEditingController();
  final _shop = TextEditingController();
  final _note = TextEditingController();

  @override
  void dispose() {
    _amount.dispose();
    _shop.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _pickPhoto() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      backgroundColor: SanadColors.ground,
      shape: RoundedRectangleBorder(
        borderRadius:
            BorderRadius.vertical(top: Radius.circular(SanadRadius.sheet.r)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 12.h),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SanadSheetHandle(),
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined,
                    color: SanadColors.red),
                title: Text(t('Take a photo'),
                    style: moneyText(15, SanadColors.ink,
                        weight: FontWeight.w600)),
                onTap: () => Navigator.pop(ctx, ImageSource.camera),
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_outlined,
                    color: SanadColors.red),
                title: Text(t('Choose from gallery'),
                    style: moneyText(15, SanadColors.ink,
                        weight: FontWeight.w600)),
                onTap: () => Navigator.pop(ctx, ImageSource.gallery),
              ),
            ],
          ),
        ),
      ),
    );
    if (source == null || !mounted) return;
    // The system picker and the camera: no photo-library permission needed.
    final XFile? file;
    try {
      file = await ImagePicker().pickImage(
        source: source,
        maxWidth: MoneyRequestForm.photoMaxSide,
        maxHeight: MoneyRequestForm.photoMaxSide,
        imageQuality: MoneyRequestForm.photoQuality,
      );
    } catch (_) {
      AppSnackBars.errorSnackBar(t('Could not open the camera or gallery.'));
      return;
    }
    if (file == null || !mounted) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    final problem = context.read<MoneyFormCubit>().setPhoto(
          bytes,
          name: file.name.isNotEmpty ? file.name : 'photo.jpg',
        );
    if (problem != null) AppSnackBars.errorSnackBar(problem);
  }

  Future<void> _send() async {
    FocusScope.of(context).unfocus();
    final cubit = context.read<MoneyFormCubit>();
    final ok = await cubit.submit(
      amount: _amount.text,
      note: _note.text,
      shop: _shop.text,
    );
    if (!ok || !mounted) return;
    final created = cubit.state.created!;
    AppSnackBars.successSnackBar(t('Request sent to finance.'));
    Navigator.of(context).pushReplacement(
      MoneyRequestDetailScreen.route(created.id, initial: created),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<MoneyFormCubit>().state;
    final cubit = context.read<MoneyFormCubit>();
    final fromJob = cubit.jobId != null;
    final purposes = [
      if (fromJob) MoneyPurpose.jobPart,
      MoneyPurpose.batteryStock,
      MoneyPurpose.petrol,
      MoneyPurpose.tool,
      MoneyPurpose.other,
    ];

    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Request money')),
      body: ListView(
        padding: EdgeInsets.fromLTRB(16.w, 4.h, 16.w, 24.h),
        children: [
          if (fromJob) ...[
            _JobCard(reference: widget.jobReference, vehicle: widget.vehicle),
            SizedBox(height: 16.h),
          ],
          SanadLabel(t('What is it for?')),
          SizedBox(height: 8.h),
          Wrap(
            spacing: 8.w,
            runSpacing: 8.h,
            children: [
              for (final p in purposes)
                _PurposeChip(
                  label: purposeLabel(p),
                  selected: state.purpose == p,
                  onTap: state.sending ? null : () => cubit.choose(p),
                ),
            ],
          ),
          if (state.problems['purpose'] != null) ...[
            SizedBox(height: 6.h),
            Text(state.problems['purpose']!,
                style: moneyText(12, SanadColors.danger)),
          ],
          SizedBox(height: 16.h),
          SanadLabel(t('Amount')),
          SizedBox(height: 6.h),
          _AmountBox(
            controller: _amount,
            error: state.problems['amount'],
            enabled: !state.sending,
            onChanged: (_) => cubit.edited('amount'),
          ),
          SizedBox(height: 16.h),
          _OptionalLabel(t('Shop')),
          SizedBox(height: 6.h),
          TextField(
            controller: _shop,
            enabled: !state.sending,
            maxLength: MoneyRequestForm.shopMax,
            textCapitalization: TextCapitalization.words,
            style: moneyText(15, SanadColors.ink),
            onChanged: (_) => cubit.edited('shop'),
            decoration: moneyFieldDecoration(
              hint: t('Where you will buy it'),
              error: state.problems['shop'],
            ).copyWith(counterText: ''),
          ),
          SizedBox(height: 16.h),
          SanadLabel(t('Note')),
          SizedBox(height: 6.h),
          TextField(
            controller: _note,
            enabled: !state.sending,
            minLines: 3,
            maxLines: 5,
            maxLength: MoneyRequestForm.noteMax,
            textCapitalization: TextCapitalization.sentences,
            style: moneyText(15, SanadColors.ink),
            onChanged: (_) => cubit.edited('note'),
            decoration: moneyFieldDecoration(
              hint: t('What you are buying and why'),
              error: state.problems['note'],
            ).copyWith(counterText: ''),
          ),
          SizedBox(height: 16.h),
          _PhotoBox(
            photo: state.photo,
            onAdd: state.sending ? null : _pickPhoto,
            onRemove: state.sending ? null : cubit.removePhoto,
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 12.h),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (state.error != null) ...[
                Text(
                  state.error!,
                  textAlign: TextAlign.center,
                  style: moneyText(13, SanadColors.danger, height: 1.35),
                ),
                SizedBox(height: 8.h),
              ],
              Text(
                t('Finance sends approved money to you by Fawran.'),
                textAlign: TextAlign.center,
                style: moneyText(12, SanadColors.muted),
              ),
              SizedBox(height: 8.h),
              AppButton(
                label: t('Send request'),
                isLoading: state.sending,
                onPressed: state.sending ? null : _send,
                margin: 0,
                width: double.infinity,
                bgColor: SanadColors.red,
                textColor: Colors.white,
                height: SanadSizes.buttonHeight.h,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _JobCard extends StatelessWidget {
  const _JobCard({required this.reference, required this.vehicle});

  final String reference;
  final String vehicle;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 12.h),
      child: Row(
        children: [
          Container(
            width: 38.r,
            height: 38.r,
            decoration: BoxDecoration(
              color: SanadColors.redWash,
              borderRadius: BorderRadius.circular(SanadRadius.button.r),
            ),
            child: Icon(Icons.build_outlined,
                color: SanadColors.red, size: 20.r),
          ),
          SizedBox(width: 12.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  t('Job Id: {id}', {'id': ltrCode(reference)}),
                  style:
                      moneyText(14, SanadColors.ink, weight: FontWeight.w700),
                ),
                if (vehicle.isNotEmpty)
                  Text(
                    vehicle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: moneyText(13, SanadColors.muted),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _PurposeChip extends StatelessWidget {
  const _PurposeChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(18.r);
    return Material(
      color: selected ? SanadColors.red : SanadColors.card,
      borderRadius: radius,
      child: InkWell(
        borderRadius: radius,
        onTap: onTap,
        child: Container(
          height: 36.h,
          padding: EdgeInsets.symmetric(horizontal: 14.w),
          decoration: BoxDecoration(
            borderRadius: radius,
            border: Border.all(
                color: selected ? SanadColors.red : SanadColors.line),
          ),
          // As wide as its words, not the row.
          child: Center(
            widthFactor: 1,
            child: Text(
              label,
              style: moneyText(
                13,
                selected ? Colors.white : SanadColors.ink,
                weight: selected ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Shop (optional)".
class _OptionalLabel extends StatelessWidget {
  const _OptionalLabel(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text.rich(
      TextSpan(children: [
        TextSpan(text: text),
        const TextSpan(text: ' '),
        TextSpan(
          text: t('(optional)'),
          style: moneyText(12, SanadColors.faint),
        ),
      ]),
      style: moneyText(12, SanadColors.muted, weight: FontWeight.w600),
    );
  }
}

/// The amount, large, with the currency in red before it.
class _AmountBox extends StatelessWidget {
  const _AmountBox({
    required this.controller,
    required this.error,
    required this.enabled,
    required this.onChanged,
  });

  final TextEditingController controller;
  final String? error;
  final bool enabled;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final style = moneyText(24, SanadColors.ink, weight: FontWeight.w700);
    final red = style.copyWith(color: SanadColors.red);
    // As the job's price box: "QAR 350" in English; in Arabic the amount
    // first and "ر.ق" after it.
    return TextField(
      controller: controller,
      enabled: enabled,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      inputFormatters: List<TextInputFormatter>.of(PriceInput.formatters),
      style: style,
      onChanged: onChanged,
      decoration: moneyFieldDecoration(hint: '0', error: error).copyWith(
        hintStyle: style.copyWith(color: SanadColors.faint),
        prefixText: appIsArabic ? null : '${TechMarket.currency} ',
        prefixStyle: red,
        suffixText: appIsArabic ? arabicCurrency(TechMarket.currency) : null,
        suffixStyle: red,
        contentPadding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 12.h),
      ),
    );
  }
}

class _PhotoBox extends StatelessWidget {
  const _PhotoBox({
    required this.photo,
    required this.onAdd,
    required this.onRemove,
  });

  final Uint8List? photo;
  final VoidCallback? onAdd;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(12.r);
    final bytes = photo;
    if (bytes != null) {
      return SanadCard(
        padding: EdgeInsets.all(10.w),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8.r),
              child: Image.memory(
                bytes,
                width: 64.r,
                height: 64.r,
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => Container(
                  width: 64.r,
                  height: 64.r,
                  color: SanadColors.line,
                  child: const Icon(Icons.image_outlined,
                      color: SanadColors.muted),
                ),
              ),
            ),
            SizedBox(width: 12.w),
            Expanded(
              child: Text(
                t('Photo added'),
                style: moneyText(14, SanadColors.ink, weight: FontWeight.w600),
              ),
            ),
            IconButton(
              tooltip: t('Remove photo'),
              onPressed: onRemove,
              icon: const Icon(Icons.delete_outline, color: SanadColors.red),
            ),
          ],
        ),
      );
    }
    return Material(
      color: SanadColors.card,
      borderRadius: radius,
      child: InkWell(
        borderRadius: radius,
        onTap: onAdd,
        child: CustomPaint(
          painter: _DashedBorder(radius: 12.r),
          child: SizedBox(
            height: 64.h,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.photo_camera_outlined,
                    color: SanadColors.muted, size: 22.r),
                SizedBox(width: 10.w),
                Flexible(
                  child: Text.rich(
                    TextSpan(children: [
                      TextSpan(text: t('Add a photo')),
                      const TextSpan(text: ' '),
                      TextSpan(
                        text: t('(optional)'),
                        style: moneyText(14, SanadColors.faint),
                      ),
                    ]),
                    style: moneyText(14, SanadColors.muted,
                        weight: FontWeight.w500),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A dashed hairline round the "Add a photo" box.
class _DashedBorder extends CustomPainter {
  _DashedBorder({required this.radius});

  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = SanadColors.fieldLine
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5;
    final path = Path()
      ..addRRect(RRect.fromRectAndRadius(
          Offset.zero & size, Radius.circular(radius)));
    for (final metric in path.computeMetrics()) {
      var d = 0.0;
      while (d < metric.length) {
        canvas.drawPath(metric.extractPath(d, d + 6), paint);
        d += 11;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DashedBorder old) => old.radius != radius;
}

import 'dart:ui' as ui;

import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Lightweight signature capture — no extra package.
class SignaturePadSheet extends StatefulWidget {
  const SignaturePadSheet({super.key, required this.cubit});

  final HomeCubit cubit;

  @override
  State<SignaturePadSheet> createState() => _SignaturePadSheetState();
}

class _SignaturePadSheetState extends State<SignaturePadSheet> {
  final _points = <Offset?>[];
  final _repaintKey = GlobalKey();
  bool _saving = false;

  Future<void> _save() async {
    if (_points.whereType<Offset>().length < 5) {
      AppSnackBars.errorSnackBar(t('Please provide a signature'));
      return;
    }
    setState(() => _saving = true);
    try {
      final boundary = _repaintKey.currentContext!.findRenderObject()
          as RenderRepaintBoundary;
      final image = await boundary.toImage(pixelRatio: 2);
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      if (bytes == null) {
        AppSnackBars.errorSnackBar(t('Failed to save signature'));
        return;
      }
      final ok = await widget.cubit.uploadCustomerSignatureBytes(
        bytes.buffer.asUint8List(),
      );
      if (!mounted) return;
      if (ok) {
        Navigator.pop(context, true);
      } else {
        AppSnackBars.errorSnackBar(
          widget.cubit.lastActionError ?? t('Failed to upload signature'),
        );
      }
    } catch (_) {
      AppSnackBars.errorSnackBar(t('Failed to save signature'));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    TextStyle text(double size, FontWeight weight, Color color) => TextStyle(
          fontFamily: 'Poppins',
          fontSize: size.sp,
          fontWeight: weight,
          color: color,
        );
    final padRadius = BorderRadius.circular(SanadRadius.card.r);
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 16.h),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SanadSheetHandle(),
            SizedBox(height: 4.h),
            Text(
              t('Customer signature'),
              style: text(17, FontWeight.w700, SanadColors.ink),
            ),
            SizedBox(height: 2.h),
            Text(
              t('Ask the customer to sign below before completing the job.'),
              style: text(14, FontWeight.w400, SanadColors.muted),
            ),
            SizedBox(height: 14.h),
            Container(
              height: 190.h,
              decoration: BoxDecoration(
                border: Border.all(color: SanadColors.fieldLine),
                borderRadius: padRadius,
                color: Colors.white,
              ),
              child: ClipRRect(
                borderRadius: padRadius,
                child: RepaintBoundary(
                  key: _repaintKey,
                  child: GestureDetector(
                    onPanStart: (d) {
                      setState(() => _points.add(d.localPosition));
                    },
                    onPanUpdate: (d) {
                      setState(() => _points.add(d.localPosition));
                    },
                    onPanEnd: (_) => setState(() => _points.add(null)),
                    child: CustomPaint(
                      painter: _SigPainter(_points),
                      child: const SizedBox.expand(),
                    ),
                  ),
                ),
              ),
            ),
            SizedBox(height: 14.h),
            Row(
              children: [
                Expanded(
                  flex: 2,
                  child: OutlinedButton(
                    onPressed:
                        _saving ? null : () => setState(() => _points.clear()),
                    style: OutlinedButton.styleFrom(
                      minimumSize: Size(0, SanadSizes.buttonHeight.h),
                    ),
                    child: Text(t('Clear')),
                  ),
                ),
                SizedBox(width: 10.w),
                Expanded(
                  flex: 3,
                  child: AppButton(
                    isLoading: _saving,
                    onPressed: _saving ? null : _save,
                    label: t('Save signature'),
                    margin: 0,
                    height: SanadSizes.buttonHeight.h,
                    bgColor: SanadColors.red,
                    textColor: Colors.white,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _SigPainter extends CustomPainter {
  _SigPainter(this.points);
  final List<Offset?> points;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = Colors.black
      ..strokeWidth = 2.5
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;
    for (var i = 0; i < points.length - 1; i++) {
      final a = points[i];
      final b = points[i + 1];
      if (a != null && b != null) canvas.drawLine(a, b, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _SigPainter oldDelegate) => true;
}

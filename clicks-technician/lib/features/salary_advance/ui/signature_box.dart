import 'dart:convert';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

const _ink = Color(0xFF1B2433);

/// The strokes of a signature drawn with a finger.
class SignatureInk extends ChangeNotifier {
  final List<List<Offset>> _strokes = [];

  int get _points => _strokes.fold(0, (sum, s) => sum + s.length);

  /// More than a touch by accident.
  bool get signed => _points >= 8 && _bounds.longestSide >= 24;

  Rect get _bounds {
    var out = Rect.zero;
    var first = true;
    for (final p in _strokes.expand((s) => s)) {
      final at = Rect.fromCenter(center: p, width: 0, height: 0);
      out = first ? at : out.expandToInclude(at);
      first = false;
    }
    return out;
  }

  void start(Offset at) {
    _strokes.add([at]);
    notifyListeners();
  }

  void go(Offset at) {
    if (_strokes.isEmpty) return;
    _strokes.last.add(at);
    notifyListeners();
  }

  void clear() {
    _strokes.clear();
    notifyListeners();
  }

  void draw(Canvas canvas, {double width = 2.6}) {
    final paint = Paint()
      ..color = _ink
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;
    for (final stroke in _strokes) {
      if (stroke.length == 1) {
        canvas.drawPoints(ui.PointMode.points, stroke, paint);
        continue;
      }
      final path = Path()..moveTo(stroke.first.dx, stroke.first.dy);
      for (var i = 1; i < stroke.length - 1; i++) {
        final mid = (stroke[i] + stroke[i + 1]) / 2;
        path.quadraticBezierTo(stroke[i].dx, stroke[i].dy, mid.dx, mid.dy);
      }
      path.lineTo(stroke.last.dx, stroke.last.dy);
      canvas.drawPath(path, paint);
    }
  }

  /// The signature alone on a clear background, small enough to send.
  Future<String> toDataUrl() async {
    final box = _bounds.inflate(6);
    final scale = min(2.0, 520 / max(box.width, box.height * 2));
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder)
      ..scale(scale)
      ..translate(-box.left, -box.top);
    draw(canvas);
    final picture = recorder.endRecording();
    final image = await picture.toImage(
        max(1, (box.width * scale).ceil()), max(1, (box.height * scale).ceil()));
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    picture.dispose();
    return 'data:image/png;base64,${base64Encode(bytes!.buffer.asUint8List())}';
  }
}

/// Dashed box to sign in. Takes the finger before the page can scroll.
class SignatureBox extends StatelessWidget {
  const SignatureBox({super.key, required this.ink, this.enabled = true});

  final SignatureInk ink;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 132.h,
      child: RawGestureDetector(
        behavior: HitTestBehavior.opaque,
        gestures: {
          if (enabled)
            _SignGesture: GestureRecognizerFactoryWithHandlers<_SignGesture>(
              _SignGesture.new,
              (g) => g
                ..onStart = ((d) => ink.start(d.localPosition))
                ..onUpdate = (d) => ink.go(d.localPosition),
            ),
        },
        child: ClipRRect(
          borderRadius: BorderRadius.circular(SanadRadius.card.r),
          child: CustomPaint(
            painter: _BoxPainter(ink, SanadRadius.card.r),
            size: Size.infinite,
          ),
        ),
      ),
    );
  }
}

class _SignGesture extends PanGestureRecognizer {
  @override
  void addAllowedPointer(PointerDownEvent event) {
    super.addAllowedPointer(event);
    resolve(GestureDisposition.accepted);
  }
}

class _BoxPainter extends CustomPainter {
  _BoxPainter(this.ink, this.radius) : super(repaint: ink);

  final SignatureInk ink;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final border = Path()
      ..addRRect(RRect.fromRectAndRadius(
          (Offset.zero & size).deflate(1), Radius.circular(radius)));
    final paint = Paint()
      ..color = SanadColors.faint
      ..strokeWidth = 1.6
      ..style = PaintingStyle.stroke;
    for (final line in border.computeMetrics()) {
      for (var at = 0.0; at < line.length; at += 11) {
        canvas.drawPath(line.extractPath(at, at + 6), paint);
      }
    }
    ink.draw(canvas);
  }

  @override
  bool shouldRepaint(covariant _BoxPainter old) =>
      old.ink != ink || old.radius != radius;
}

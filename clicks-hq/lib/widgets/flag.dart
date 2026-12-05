import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../core/theme.dart';

/// A country's flag in a circle, drawn in the app (no pictures to download).
/// The countries the group works in or is preparing are drawn; any other
/// shows its two letters on grey.
class Flag extends StatelessWidget {
  const Flag(this.code, {super.key, this.size = 24, this.ring, this.border = 0});
  final String? code;
  final double size;

  /// A status ring around the flag, with a small gap (green = open).
  final Color? ring;

  /// A white edge, for a flag sitting on a picture or a coloured tile.
  final double border;

  static const _drawn = {'QA', 'AE', 'EG', 'SA', 'KW', 'BH', 'OM', 'JO', 'LB', 'IQ', 'MA'};

  @override
  Widget build(BuildContext context) {
    final c = (code ?? '').toUpperCase();
    Widget face = _drawn.contains(c)
        ? CustomPaint(size: Size.square(size), painter: _FlagPainter(c))
        : Container(
            alignment: Alignment.center,
            color: Hq.greyTint,
            child: Text(
              c.isEmpty ? '?' : c,
              style: TextStyle(fontSize: size * 0.34, fontWeight: FontWeight.w600, color: Hq.body),
            ),
          );
    face = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: border > 0 ? Border.all(color: Colors.white, width: border) : null,
      ),
      child: ClipOval(child: face),
    );
    if (ring == null) return face;
    final gap = math.max(2.0, size * 0.07);
    final width = math.max(2.0, size * 0.06);
    return Container(
      padding: EdgeInsets.all(gap),
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: ring!, width: width),
      ),
      child: face,
    );
  }
}

class _FlagPainter extends CustomPainter {
  _FlagPainter(this.code);
  final String code;

  static const _white = Color(0xFFFFFFFF);
  static const _black = Color(0xFF111111);

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    final p = Paint()..isAntiAlias = true;
    void rect(double x, double y, double rw, double rh, Color c) => canvas.drawRect(Rect.fromLTWH(x * w, y * h, rw * w, rh * h), p..color = c);
    void stripes(List<Color> colors) {
      for (var i = 0; i < colors.length; i++) {
        rect(0, i / colors.length, 1, 1 / colors.length + 0.002, colors[i]);
      }
    }

    void serrated(Color field, int points, double band, double teeth) {
      rect(0, 0, 1, 1, field);
      final path = Path()
        ..moveTo(0, 0)
        ..lineTo(band * w, 0);
      for (var i = 0; i < points; i++) {
        path
          ..lineTo(teeth * w, (i + 0.5) * h / points)
          ..lineTo(band * w, (i + 1) * h / points);
      }
      path
        ..lineTo(0, h)
        ..close();
      canvas.drawPath(path, p..color = _white);
    }

    switch (code) {
      case 'QA':
        serrated(const Color(0xFF8D1B3D), 9, 0.22, 0.44);
      case 'BH':
        serrated(const Color(0xFFCE1126), 5, 0.30, 0.55);
      case 'AE':
        stripes(const [Color(0xFF00843D), _white, _black]);
        rect(0, 0, 0.33, 1, const Color(0xFFC8102E));
      case 'EG':
        stripes(const [Color(0xFFCE1126), _white, _black]);
        final eagle = Path()
          ..moveTo(0.5 * w, 0.375 * h)
          ..lineTo(0.583 * w, 0.442 * h)
          ..lineTo(0.554 * w, 0.6 * h)
          ..lineTo(0.5 * w, 0.642 * h)
          ..lineTo(0.446 * w, 0.6 * h)
          ..lineTo(0.417 * w, 0.442 * h)
          ..close();
        canvas.drawPath(eagle, p..color = const Color(0xFFC09300));
      case 'KW':
        stripes(const [Color(0xFF007A3D), _white, Color(0xFFCE1126)]);
        final trap = Path()
          ..moveTo(0, 0)
          ..lineTo(0.3 * w, h / 3)
          ..lineTo(0.3 * w, 2 * h / 3)
          ..lineTo(0, h)
          ..close();
        canvas.drawPath(trap, p..color = _black);
      case 'JO':
        stripes(const [_black, _white, Color(0xFF007A3D)]);
        final tri = Path()
          ..moveTo(0, 0)
          ..lineTo(0.55 * w, 0.5 * h)
          ..lineTo(0, h)
          ..close();
        canvas.drawPath(tri, p..color = const Color(0xFFCE1126));
        _star(canvas, Offset(0.2 * w, 0.5 * h), 0.07 * w, 7, p..color = _white);
      case 'IQ':
        stripes(const [Color(0xFFCE1126), _white, _black]);
        final s = Paint()
          ..color = const Color(0xFF007A3D)
          ..style = PaintingStyle.stroke
          ..strokeWidth = math.max(1, w * 0.045)
          ..strokeCap = StrokeCap.round;
        final script = Path()
          ..moveTo(0.3 * w, 0.52 * h)
          ..quadraticBezierTo(0.38 * w, 0.42 * h, 0.44 * w, 0.54 * h)
          ..moveTo(0.5 * w, 0.42 * h)
          ..lineTo(0.5 * w, 0.56 * h)
          ..moveTo(0.56 * w, 0.54 * h)
          ..quadraticBezierTo(0.63 * w, 0.42 * h, 0.7 * w, 0.52 * h);
        canvas.drawPath(script, s);
      case 'SA':
        rect(0, 0, 1, 1, const Color(0xFF006C35));
        final s = Paint()
          ..color = _white
          ..style = PaintingStyle.stroke
          ..strokeWidth = math.max(1, w * 0.04)
          ..strokeCap = StrokeCap.round;
        final script = Path()
          ..moveTo(0.26 * w, 0.42 * h)
          ..quadraticBezierTo(0.36 * w, 0.3 * h, 0.44 * w, 0.42 * h)
          ..quadraticBezierTo(0.52 * w, 0.3 * h, 0.6 * w, 0.42 * h)
          ..quadraticBezierTo(0.68 * w, 0.3 * h, 0.74 * w, 0.42 * h);
        canvas.drawPath(script, s);
        canvas.drawLine(Offset(0.28 * w, 0.62 * h), Offset(0.72 * w, 0.62 * h), s);
        canvas.drawLine(Offset(0.66 * w, 0.57 * h), Offset(0.66 * w, 0.67 * h), s);
      case 'OM':
        rect(0, 0, 1, 1, const Color(0xFFDB161B));
        rect(0.33, 0, 0.67, 1 / 3, _white);
        rect(0.33, 2 / 3, 0.67, 1 / 3 + 0.002, const Color(0xFF008000));
      case 'LB':
        rect(0, 0, 1, 1, _white);
        rect(0, 0, 1, 0.25, const Color(0xFFED1C24));
        rect(0, 0.75, 1, 0.25 + 0.002, const Color(0xFFED1C24));
        final cedar = Path()
          ..moveTo(0.5 * w, 0.3 * h)
          ..lineTo(0.68 * w, 0.62 * h)
          ..lineTo(0.32 * w, 0.62 * h)
          ..close();
        canvas.drawPath(cedar, p..color = const Color(0xFF00A651));
        rect(0.48, 0.6, 0.04, 0.1, const Color(0xFF00A651));
      case 'MA':
        rect(0, 0, 1, 1, const Color(0xFFC1272D));
        final s = Paint()
          ..color = const Color(0xFF006233)
          ..style = PaintingStyle.stroke
          ..strokeWidth = math.max(1, w * 0.04)
          ..strokeJoin = StrokeJoin.round;
        final c = Offset(0.5 * w, 0.52 * h);
        final r = 0.22 * w;
        final star = Path();
        for (var i = 0; i < 5; i++) {
          final a = -math.pi / 2 + i * 4 * math.pi / 5;
          final pt = c + Offset(math.cos(a) * r, math.sin(a) * r);
          i == 0 ? star.moveTo(pt.dx, pt.dy) : star.lineTo(pt.dx, pt.dy);
        }
        star.close();
        canvas.drawPath(star, s);
    }
  }

  static void _star(Canvas canvas, Offset c, double r, int points, Paint p) {
    final path = Path();
    for (var i = 0; i < points * 2; i++) {
      final a = -math.pi / 2 + i * math.pi / points;
      final rr = i.isEven ? r : r * 0.45;
      final pt = c + Offset(math.cos(a) * rr, math.sin(a) * rr);
      i == 0 ? path.moveTo(pt.dx, pt.dy) : path.lineTo(pt.dx, pt.dy);
    }
    canvas.drawPath(path..close(), p);
  }

  @override
  bool shouldRepaint(_FlagPainter old) => old.code != code;
}

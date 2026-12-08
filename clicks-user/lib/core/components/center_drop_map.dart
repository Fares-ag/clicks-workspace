import 'dart:async';

import 'package:clicks_user/core/constants/map_style.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

/// A map whose pin stays in the middle. The customer pans the map under it
/// instead of dragging Google's tiny marker, which is especially fiddly on
/// iPhone.
class CenterDropMap extends StatefulWidget {
  const CenterDropMap({
    super.key,
    required this.initialCamera,
    required this.onCenterChanged,
    this.onMapCreated,
    this.showPin = true,
  });

  final CameraPosition initialCamera;
  final ValueChanged<LatLng> onCenterChanged;
  final ValueChanged<GoogleMapController>? onMapCreated;
  final bool showPin;

  @override
  State<CenterDropMap> createState() => _CenterDropMapState();
}

class _CenterDropMapState extends State<CenterDropMap> {
  static const _pin = 48.0;
  /// Tip of the teardrop, as a fraction of the pin's height.
  static const _tip = 0.92;

  /// The map fires a move on first layout; ignore that one.
  bool _ready = false;
  bool _fromUser = false;
  bool _lifting = false;
  LatLng? _pending;
  Timer? _commit;

  @override
  void dispose() {
    _commit?.cancel();
    super.dispose();
  }

  void _started() {
    if (!_ready) return;
    _fromUser = true;
    if (!_lifting) setState(() => _lifting = true);
  }

  void _moved(CameraPosition position) {
    if (!_fromUser) return;
    _pending = position.target;
    // iPhone sometimes skips [onCameraIdle]; commit shortly after the last pan.
    _commit?.cancel();
    _commit = Timer(const Duration(milliseconds: 180), _apply);
  }

  void _idle() {
    if (!_ready) {
      _ready = true;
      return;
    }
    _commit?.cancel();
    _apply();
  }

  void _apply() {
    if (!_fromUser) {
      if (_lifting && mounted) setState(() => _lifting = false);
      return;
    }
    _fromUser = false;
    final at = _pending;
    if (_lifting && mounted) setState(() => _lifting = false);
    if (at != null) widget.onCenterChanged(at);
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      alignment: Alignment.center,
      children: [
        GoogleMap(
          initialCameraPosition: widget.initialCamera,
          style: kMapStyle,
          myLocationEnabled: false,
          myLocationButtonEnabled: false,
          zoomControlsEnabled: true,
          mapToolbarEnabled: false,
          compassEnabled: false,
          gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
            Factory<OneSequenceGestureRecognizer>(
              () => EagerGestureRecognizer(),
            ),
          },
          onMapCreated: widget.onMapCreated,
          onCameraMoveStarted: _started,
          onCameraMove: _moved,
          onCameraIdle: _idle,
        ),
        if (widget.showPin) ...[
          IgnorePointer(
            child: Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: const Color(0xFFEA4335).withValues(alpha: 0.35),
              ),
            ),
          ),
          IgnorePointer(
            child: Transform.translate(
              offset: Offset(
                0,
                -_pin * (_tip - 0.5) - (_lifting ? 10 : 0),
              ),
              child: AnimatedScale(
                duration: const Duration(milliseconds: 140),
                scale: _lifting ? 1.08 : 1,
                child: const _DropPin(size: _pin),
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _DropPin extends StatelessWidget {
  const _DropPin({required this.size});
  final double size;

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      size: Size(size, size),
      painter: const _DropPinPainter(),
    );
  }
}

class _DropPinPainter extends CustomPainter {
  const _DropPinPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final cx = w / 2;
    final head = Offset(cx, h * 0.38);
    final headR = w * 0.28;
    final path = Path()
      ..moveTo(cx, h * 0.92)
      ..quadraticBezierTo(
        w * 0.16,
        h * 0.58,
        head.dx - headR * 0.82,
        head.dy + headR * 0.35,
      )
      ..arcTo(
        Rect.fromCircle(center: head, radius: headR),
        3.5,
        5.5,
        false,
      )
      ..quadraticBezierTo(w * 0.84, h * 0.58, cx, h * 0.92)
      ..close();
    canvas.drawShadow(path, Colors.black, 4, true);
    canvas.drawPath(
      path,
      Paint()
        ..color = const Color(0xFFEA4335)
        ..style = PaintingStyle.fill,
    );
    canvas.drawCircle(head, headR * 0.38, Paint()..color = Colors.white);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

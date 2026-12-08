import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import 'heat_map_logic.dart';

/// The heat map drawn without Google Maps (builds with no Maps key): the
/// density of jobs over a lat/lng box, with well-known places written on it
/// so it can be read, the busiest areas numbered, and single jobs as dots
/// once zoomed in. Pinch to zoom; tap to list the jobs nearby.
class DrawnHeatMap extends StatefulWidget {
  const DrawnHeatMap({
    super.key,
    required this.points,
    required this.extent,
    required this.gridSize,
    required this.dots,
    required this.hotspots,
    required this.onTapPlace,
    required this.onHotspot,
    required this.onDot,
    this.marker,
  });

  final Float64List points;
  final GeoBox? extent;
  final double gridSize;
  final List<Map> dots;
  final List<Map> hotspots;
  final (double, double)? marker;
  final void Function(double lat, double lng) onTapPlace;
  final void Function(int index) onHotspot;
  final void Function(Map dot) onDot;

  @override
  State<DrawnHeatMap> createState() => DrawnHeatMapState();
}

/// Single jobs show from this zoom (pinch) in, as street level on the website.
const _dotsMinScale = 4.0;
const _maxScale = 14.0;

class DrawnHeatMapState extends State<DrawnHeatMap> {
  final _tc = TransformationController();
  ui.Image? _image;
  Object? _imageKey;
  Object? _pendingKey;
  Size _size = Size.zero;
  GeoBox _box = qatarBox;

  @override
  void dispose() {
    _tc.dispose();
    _image?.dispose();
    super.dispose();
  }

  double get _scale => _tc.value.getMaxScaleOnAxis();

  Offset _toPx(double lat, double lng) => Offset(
    (lng - _box.west) / _box.lngSpan * _size.width,
    (_box.north - lat) / _box.latSpan * _size.height,
  );

  (double, double) _toGeo(Offset p) => (
    _box.north - p.dy / _size.height * _box.latSpan,
    _box.west + p.dx / _size.width * _box.lngSpan,
  );

  Matrix4 _matrix(double s, double tx, double ty) {
    final w = _size.width;
    final h = _size.height;
    final x = tx.clamp(w - w * s, 0.0);
    final y = ty.clamp(h - h * s, 0.0);
    return Matrix4.identity()
      ..setEntry(0, 0, s)
      ..setEntry(1, 1, s)
      ..setEntry(0, 3, x)
      ..setEntry(1, 3, y);
  }

  void _zoomBy(double factor) {
    final m = _tc.value;
    final s = _scale;
    final ns = (s * factor).clamp(1.0, _maxScale);
    final c = Offset(_size.width / 2, _size.height / 2);
    final px = (c.dx - m.entry(0, 3)) / s;
    final py = (c.dy - m.entry(1, 3)) / s;
    _tc.value = _matrix(ns, c.dx - px * ns, c.dy - py * ns);
  }

  /// Centres the drawing on a place, zoomed in at least to street level.
  void focusOn(double lat, double lng) {
    if (_size.isEmpty) return;
    final p = _toPx(lat, lng);
    final s = math.max(_scale, _dotsMinScale);
    _tc.value = _matrix(
      s,
      _size.width / 2 - p.dx * s,
      _size.height / 2 - p.dy * s,
    );
  }

  void _ensureImage(GeoBox box, Size size) {
    final key = Object.hash(
      box,
      identityHashCode(widget.points),
      widget.gridSize,
    );
    if (key == _imageKey || key == _pendingKey) return;
    _pendingKey = key;
    final cols = (size.width / 3).clamp(60, 180).round();
    final rows = math.max(1, (cols * size.height / size.width).round());
    final req = HeatGridRequest(
      points: widget.points,
      box: box,
      cols: cols,
      rows: rows,
      radiusCells: heatRadiusCells(widget.gridSize, box, cols),
    );
    // Off the screen's thread: thousands of points are a few million sums.
    compute(buildHeatPixels, req).then((pixels) {
      if (!mounted || _pendingKey != key) return;
      ui.decodeImageFromPixels(pixels, cols, rows, ui.PixelFormat.rgba8888, (
        img,
      ) {
        if (!mounted || _pendingKey != key) {
          img.dispose();
          return;
        }
        setState(() {
          _image?.dispose();
          _image = img;
          _imageKey = key;
        });
      });
    });
  }

  void _onTapUp(TapUpDetails d) {
    final p = d.localPosition;
    final s = _scale;
    // Busy areas first (they sit on top), then single jobs, then the place.
    for (var i = 0; i < widget.hotspots.length; i++) {
      final h = widget.hotspots[i];
      final hp = _toPx(toDouble(h['lat']), toDouble(h['lng']));
      if ((hp - p).distance <= 18 / s) {
        widget.onHotspot(i);
        return;
      }
    }
    if (s >= _dotsMinScale) {
      Map? best;
      var bestD = 14 / s;
      for (final dot in widget.dots) {
        final dp = _toPx(toDouble(dot['lat']), toDouble(dot['lng']));
        final dd = (dp - p).distance;
        if (dd < bestD) {
          bestD = dd;
          best = dot;
        }
      }
      if (best != null) {
        widget.onDot(best);
        return;
      }
    }
    final (lat, lng) = _toGeo(p);
    widget.onTapPlace(lat, lng);
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        final size = c.biggest;
        _size = size;
        _box = fitHeatBox(widget.extent, size.width, size.height);
        final box = _box;
        final key = Object.hash(
          box,
          identityHashCode(widget.points),
          widget.gridSize,
        );
        if (key != _imageKey) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) _ensureImage(box, size);
          });
        }
        return ClipRect(
          child: Stack(
            children: [
              InteractiveViewer(
                transformationController: _tc,
                minScale: 1,
                maxScale: _maxScale,
                child: GestureDetector(
                  onTapUp: _onTapUp,
                  child: SizedBox(
                    width: size.width,
                    height: size.height,
                    child: Stack(
                      children: [
                        Positioned.fill(
                          child: RepaintBoundary(
                            child: CustomPaint(painter: _BasePainter(box)),
                          ),
                        ),
                        if (_image != null && _imageKey == key)
                          Positioned.fill(
                            child: RawImage(
                              image: _image,
                              fit: BoxFit.fill,
                              filterQuality: FilterQuality.medium,
                            ),
                          ),
                        Positioned.fill(
                          child: CustomPaint(
                            painter: _OverlayPainter(
                              tc: _tc,
                              box: box,
                              dots: widget.dots,
                              hotspots: widget.hotspots,
                              marker: widget.marker,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              Positioned(
                right: 8,
                top: 8,
                child: Column(
                  children: [
                    _MapButton(
                      icon: Icons.add,
                      tooltip: 'Zoom in',
                      onTap: () => _zoomBy(1.8),
                    ),
                    const SizedBox(height: 6),
                    _MapButton(
                      icon: Icons.remove,
                      tooltip: 'Zoom out',
                      onTap: () => _zoomBy(1 / 1.8),
                    ),
                    const SizedBox(height: 6),
                    _MapButton(
                      icon: Icons.fit_screen_outlined,
                      tooltip: 'Show all',
                      onTap: () => _tc.value = Matrix4.identity(),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _MapButton extends StatelessWidget {
  const _MapButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
  });
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      elevation: 2,
      borderRadius: BorderRadius.circular(8),
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: onTap,
        child: Tooltip(
          message: tooltip,
          child: SizedBox(
            width: 40,
            height: 40,
            child: Icon(icon, size: 20, color: AppColors.textPrimary),
          ),
        ),
      ),
    );
  }
}

/// Light ground with a faint lat/lng grid, like the website's pale base map.
class _BasePainter extends CustomPainter {
  _BasePainter(this.box);
  final GeoBox box;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(
      Offset.zero & size,
      Paint()..color = const Color(0xFFEFF2F5),
    );
    final line =
        Paint()
          ..color = const Color(0xFFE0E4EA)
          ..strokeWidth = 0.6;
    const step = 0.05;
    for (
      var lat = (box.south / step).ceil() * step;
      lat <= box.north;
      lat += step
    ) {
      final y = (box.north - lat) / box.latSpan * size.height;
      canvas.drawLine(Offset(0, y), Offset(size.width, y), line);
    }
    for (
      var lng = (box.west / step).ceil() * step;
      lng <= box.east;
      lng += step
    ) {
      final x = (lng - box.west) / box.lngSpan * size.width;
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), line);
    }
  }

  @override
  bool shouldRepaint(_BasePainter old) => old.box != box;
}

/// Place names, busy areas, single jobs and the tapped point, drawn at the
/// same size on screen whatever the zoom.
class _OverlayPainter extends CustomPainter {
  _OverlayPainter({
    required this.tc,
    required this.box,
    required this.dots,
    required this.hotspots,
    required this.marker,
  }) : super(repaint: tc);

  final TransformationController tc;
  final GeoBox box;
  final List<Map> dots;
  final List<Map> hotspots;
  final (double, double)? marker;

  Offset _px(Size size, double lat, double lng) => Offset(
    (lng - box.west) / box.lngSpan * size.width,
    (box.north - lat) / box.latSpan * size.height,
  );

  void _text(
    Canvas canvas,
    Offset at,
    String text,
    double s, {
    required TextStyle style,
    bool center = false,
  }) {
    final tp = TextPainter(
      text: TextSpan(text: text, style: style),
      textDirection: TextDirection.ltr,
    )..layout();
    canvas.save();
    canvas.translate(at.dx, at.dy);
    canvas.scale(1 / s);
    tp.paint(
      canvas,
      center
          ? Offset(-tp.width / 2, -tp.height / 2)
          : Offset(6, -tp.height / 2),
    );
    canvas.restore();
  }

  @override
  void paint(Canvas canvas, Size size) {
    final s = tc.value.getMaxScaleOnAxis();
    final viewRect = Offset.zero & size;

    // Place names, skipping any that would overlap one already written.
    final taken = <Rect>[];
    final placeDot = Paint()..color = const Color(0xFF98A2B3);
    for (final p in kKnownPlaces) {
      final at = _px(size, p.lat, p.lng);
      if (!viewRect.contains(at)) continue;
      final w = (p.name.length * 6.4 + 10) / s;
      final r = Rect.fromLTWH(at.dx - 3 / s, at.dy - 8 / s, w, 16 / s);
      if (taken.any((t) => t.overlaps(r))) continue;
      taken.add(r);
      canvas.drawCircle(at, 2.5 / s, placeDot);
      _text(
        canvas,
        at,
        p.name,
        s,
        style: const TextStyle(
          fontSize: 11,
          color: Color(0xFF475467),
          fontWeight: FontWeight.w500,
          shadows: [Shadow(color: Colors.white, blurRadius: 3)],
        ),
      );
    }

    if (s >= _dotsMinScale) {
      final fill = Paint()..color = AppColors.primaryHover;
      final edge =
          Paint()
            ..color = Colors.white
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.2 / s;
      for (final d in dots) {
        final at = _px(size, toDouble(d['lat']), toDouble(d['lng']));
        canvas.drawCircle(at, 4 / s, fill);
        canvas.drawCircle(at, 4 / s, edge);
      }
    }

    final spotFill = Paint()..color = AppColors.primary;
    final spotEdge =
        Paint()
          ..color = Colors.white
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5 / s;
    for (var i = hotspots.length - 1; i >= 0; i--) {
      final h = hotspots[i];
      final at = _px(size, toDouble(h['lat']), toDouble(h['lng']));
      canvas.drawCircle(at, 12 / s, spotFill);
      canvas.drawCircle(at, 12 / s, spotEdge);
      _text(
        canvas,
        at,
        '${i + 1}',
        s,
        center: true,
        style: const TextStyle(
          fontSize: 12,
          color: Colors.white,
          fontWeight: FontWeight.w700,
        ),
      );
    }

    final m = marker;
    if (m != null) {
      final at = _px(size, m.$1, m.$2);
      canvas.drawCircle(at, 8 / s, Paint()..color = AppColors.info);
      canvas.drawCircle(
        at,
        8 / s,
        Paint()
          ..color = Colors.white
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5 / s,
      );
    }
  }

  @override
  bool shouldRepaint(_OverlayPainter old) =>
      old.box != box ||
      old.dots != dots ||
      old.hotspots != hotspots ||
      old.marker != marker;
}

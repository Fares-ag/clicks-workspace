import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart' as g;

import '../core/config.dart';
import '../core/theme.dart';

/// One thing to put on a map.
class Spot {
  Spot({required this.lat, required this.lng, required this.kind, this.label, this.weight = 1, this.faded = false, this.onTap});
  final double lat, lng;

  /// van, van_busy, sos, job, heat, idle, refused
  final String kind;
  final String? label;
  final double weight;
  final bool faded;
  final VoidCallback? onTap;
}

/// A zone ring: [lng, lat] pairs from GeoJSON.
List<List<double>> firstRing(Object? shape) {
  if (shape is! Map) return const [];
  final c = shape['coordinates'];
  try {
    final outer = (c as List)[0] as List;
    final ring = shape['type'] == 'MultiPolygon' ? outer[0] as List : outer;
    return [
      for (final p in ring.cast<List>()) [(p[0] as num).toDouble(), (p[1] as num).toDouble()],
    ];
  } catch (_) {
    return const [];
  }
}

/// The main city of each country we may open in, for a country whose admin
/// has not set a map centre and has nothing on the map yet.
const _capitals = <String, ({double lat, double lng})>{
  'QA': (lat: 25.2854, lng: 51.5310),
  'AE': (lat: 25.2048, lng: 55.2708),
  'SA': (lat: 24.7136, lng: 46.6753),
  'KW': (lat: 29.3759, lng: 47.9774),
  'BH': (lat: 26.2285, lng: 50.5860),
  'OM': (lat: 23.5880, lng: 58.3829),
  'EG': (lat: 30.0444, lng: 31.2357),
  'JO': (lat: 31.9454, lng: 35.9284),
  'LB': (lat: 33.8938, lng: 35.5018),
  'IQ': (lat: 33.3152, lng: 44.3661),
  'MA': (lat: 33.5731, lng: -7.5898),
};

/// Where to look for a country: its own map centre, else its main city.
({double lat, double lng})? countryCentre(String? code, ({double lat, double lng})? own) => own ?? _capitals[(code ?? '').toUpperCase()];

/// Google Maps when the build has a key; otherwise a plain map drawn here,
/// so the screen works on every build.
///
/// [place] names what is shown (a country code). When it changes, the map
/// moves to the new place; the 15-second refreshes leave the camera alone.
class GeoView extends StatelessWidget {
  const GeoView({super.key, required this.spots, this.zones = const [], this.center, this.heat = false, this.place});
  final List<Spot> spots;
  final List<List<List<double>>> zones;
  final ({double lat, double lng})? center;
  final bool heat;
  final String? place;

  @override
  Widget build(BuildContext context) {
    if (Config.mapsEnabled) return _GoogleView(spots: spots, zones: zones, center: center, heat: heat, place: place);
    return _PlainView(spots: spots, zones: zones, center: center, heat: heat);
  }
}

class _Bounds {
  _Bounds(this.minLat, this.maxLat, this.minLng, this.maxLng);
  double minLat, maxLat, minLng, maxLng;

  static _Bounds of(List<Spot> spots, List<List<List<double>>> zones, ({double lat, double lng})? center) {
    final lats = <double>[
      for (final s in spots) s.lat,
      for (final z in zones)
        for (final p in z) p[1],
    ];
    final lngs = <double>[
      for (final s in spots) s.lng,
      for (final z in zones)
        for (final p in z) p[0],
    ];
    if (lats.isEmpty) {
      final c = center ?? (lat: 25.2854, lng: 51.531);
      return _Bounds(c.lat - 0.15, c.lat + 0.15, c.lng - 0.15, c.lng + 0.15);
    }
    final b = _Bounds(lats.reduce(math.min), lats.reduce(math.max), lngs.reduce(math.min), lngs.reduce(math.max));
    final padLat = math.max(0.02, (b.maxLat - b.minLat) * 0.12);
    final padLng = math.max(0.02, (b.maxLng - b.minLng) * 0.12);
    b.minLat -= padLat;
    b.maxLat += padLat;
    b.minLng -= padLng;
    b.maxLng += padLng;
    return b;
  }
}

class _PlainView extends StatelessWidget {
  const _PlainView({required this.spots, required this.zones, required this.center, required this.heat});
  final List<Spot> spots;
  final List<List<List<double>>> zones;
  final ({double lat, double lng})? center;
  final bool heat;

  @override
  Widget build(BuildContext context) {
    final b = _Bounds.of(spots, zones, center);
    return LayoutBuilder(
      builder: (context, box) {
        final w = box.maxWidth, h = box.maxHeight;
        // Keep the map's shape: the same scale both ways (near the equator a
        // degree of longitude is close to a degree of latitude).
        final kx = w / (b.maxLng - b.minLng);
        final ky = h / (b.maxLat - b.minLat);
        final k = math.min(kx, ky);
        final ox = (w - (b.maxLng - b.minLng) * k) / 2;
        final oy = (h - (b.maxLat - b.minLat) * k) / 2;
        Offset at(double lat, double lng) => Offset(ox + (lng - b.minLng) * k, oy + (b.maxLat - lat) * k);
        final top = spots.fold<double>(1, (m, s) => math.max(m, s.weight));
        return Container(
          color: const Color(0xFFEEF1EC),
          child: Stack(
            clipBehavior: Clip.hardEdge,
            children: [
              Positioned.fill(child: CustomPaint(painter: _GridPainter())),
              Positioned.fill(
                child: CustomPaint(
                  painter: _ZonePainter([
                    for (final z in zones) [for (final p in z) at(p[1], p[0])],
                  ]),
                ),
              ),
              if (heat)
                Positioned.fill(
                  child: CustomPaint(
                    painter: _HeatPainter([
                      for (final s in spots)
                        if (s.kind == 'heat') (at(s.lat, s.lng), s.weight / top),
                    ]),
                  ),
                ),
              for (final s in spots.where((s) => s.kind != 'heat')) _place(at(s.lat, s.lng), s),
            ],
          ),
        );
      },
    );
  }

  Widget _place(Offset o, Spot s) {
    const size = 36.0;
    Widget child;
    switch (s.kind) {
      case 'sos':
        child = const _SosMark();
      case 'job':
        child = Transform.rotate(
          angle: math.pi / 4,
          child: Container(
            width: 13,
            height: 13,
            decoration: BoxDecoration(
              color: const Color(0xFFEDA100),
              border: Border.all(color: Colors.white, width: 2),
              boxShadow: Hq.softShadow,
            ),
          ),
        );
      case 'idle':
        child = Container(
          width: 10,
          height: 10,
          decoration: BoxDecoration(
            color: Hq.good,
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 2),
          ),
        );
      case 'refused':
        child = Container(
          width: 9,
          height: 9,
          decoration: BoxDecoration(color: Hq.ink.withValues(alpha: .55), shape: BoxShape.circle),
        );
      default:
        // Free: green ring. On a job: blue ring. The van picture has wide
        // transparent margins, so it is drawn larger and clipped to the circle.
        final ring = s.kind == 'van_busy' ? Hq.info : Hq.good;
        child = Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: ring, width: 3),
            boxShadow: Hq.softShadow,
          ),
          child: ClipOval(
            child: OverflowBox(
              maxWidth: size * 2.6,
              maxHeight: size * 2.6,
              child: Image.asset('assets/images/van.png', width: size * 2.6, height: size * 2.6),
            ),
          ),
        );
    }
    final dim = s.kind.startsWith('van') ? size : (s.kind == 'sos' ? 52.0 : 16.0);
    return Positioned(
      left: o.dx - dim / 2,
      top: o.dy - dim / 2,
      child: Semantics(
        button: s.onTap != null,
        label: s.label,
        child: GestureDetector(
          onTap: s.onTap,
          child: Opacity(
            opacity: s.faded ? 0.4 : 1,
            child: SizedBox(
              width: dim,
              height: dim,
              child: Center(child: child),
            ),
          ),
        ),
      ),
    );
  }
}

class _SosMark extends StatefulWidget {
  const _SosMark();
  @override
  State<_SosMark> createState() => _SosMarkState();
}

class _SosMarkState extends State<_SosMark> with SingleTickerProviderStateMixin {
  late final AnimationController _a = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600))..repeat();
  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _a,
    builder: (_, _) => Stack(
      alignment: Alignment.center,
      children: [
        Container(
          width: 20 + 32 * _a.value,
          height: 20 + 32 * _a.value,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: Hq.bad.withValues(alpha: 1 - _a.value), width: 2),
          ),
        ),
        const Icon(Icons.warning_rounded, color: Hq.bad, size: 26),
      ],
    ),
  );
}

class _GridPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = Colors.white
      ..strokeWidth = 1;
    for (var x = 0.0; x < size.width; x += 48) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), p);
    }
    for (var y = 0.0; y < size.height; y += 48) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), p);
    }
  }

  @override
  bool shouldRepaint(_GridPainter oldDelegate) => false;
}

class _ZonePainter extends CustomPainter {
  _ZonePainter(this.rings);
  final List<List<Offset>> rings;
  @override
  void paint(Canvas canvas, Size size) {
    for (final r in rings) {
      if (r.length < 3) continue;
      final path = Path()..addPolygon(r, true);
      canvas.drawPath(path, Paint()..color = Hq.red.withValues(alpha: 0.05));
      canvas.drawPath(
        path,
        Paint()
          ..color = Hq.red.withValues(alpha: 0.55)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2,
      );
    }
  }

  @override
  bool shouldRepaint(_ZonePainter old) => old.rings != rings;
}

class _HeatPainter extends CustomPainter {
  _HeatPainter(this.points);
  final List<(Offset, double)> points;
  @override
  void paint(Canvas canvas, Size size) {
    for (final (o, t) in points) {
      final r = 18 + 46 * math.sqrt(t);
      final shader = RadialGradient(
        colors: [
          Color.lerp(const Color(0xFFEDA100), Hq.red, t)!.withValues(alpha: 0.35 + 0.5 * t),
          const Color(0xFFEDA100).withValues(alpha: 0),
        ],
      ).createShader(Rect.fromCircle(center: o, radius: r));
      canvas.drawCircle(o, r, Paint()..shader = shader);
    }
  }

  @override
  bool shouldRepaint(_HeatPainter old) => old.points != points;
}

class _GoogleView extends StatefulWidget {
  const _GoogleView({required this.spots, required this.zones, required this.center, required this.heat, required this.place});
  final List<Spot> spots;
  final List<List<List<double>>> zones;
  final ({double lat, double lng})? center;
  final bool heat;
  final String? place;
  @override
  State<_GoogleView> createState() => _GoogleViewState();
}

/// The technician marker for Google Maps, drawn the same way as on the plain
/// map: a white circle with a status ring (green free, blue on a job) and the
/// van filling it. The van picture is mostly empty margin, so it is cropped
/// to the van itself; as a plain asset it showed only about 13 points wide.
Future<g.BitmapDescriptor> _vanMarker(Color ring, double dpr) async => g.BitmapDescriptor.bytes(await vanMarkerPng(ring, dpr), imagePixelRatio: dpr);

/// The PNG behind [_vanMarker]: 40 points square at [dpr].
Future<Uint8List> vanMarkerPng(Color ring, double dpr) async {
  const side = 40.0, circle = 35.0, ringWidth = 3.0;
  final data = await rootBundle.load('assets/images/van.png');
  final codec = await ui.instantiateImageCodec(data.buffer.asUint8List());
  final van = (await codec.getNextFrame()).image;

  final rec = ui.PictureRecorder();
  final canvas = Canvas(rec)..scale(dpr);
  const c = Offset(side / 2, side / 2);
  canvas.drawCircle(
    c + const Offset(0, 1.5),
    circle / 2,
    Paint()
      ..color = Colors.black.withValues(alpha: .28)
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 2),
  );
  canvas.drawCircle(c, circle / 2, Paint()..color = Colors.white);
  canvas.save();
  canvas.clipPath(Path()..addOval(Rect.fromCircle(center: c, radius: circle / 2 - ringWidth)));
  // The van sits at about (113,113)-(221,226) in the 334-pixel picture.
  canvas.drawImageRect(
    van,
    const Rect.fromLTRB(109, 111, 227, 229),
    Rect.fromCircle(center: c, radius: 14.5),
    Paint()..filterQuality = FilterQuality.high,
  );
  canvas.restore();
  canvas.drawCircle(
    c,
    circle / 2 - ringWidth / 2,
    Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = ringWidth
      ..color = ring,
  );
  final px = (side * dpr).round();
  final img = await rec.endRecording().toImage(px, px);
  final png = await img.toByteData(format: ui.ImageByteFormat.png);
  return png!.buffer.asUint8List();
}

class _GoogleViewState extends State<_GoogleView> {
  g.BitmapDescriptor? _van, _vanBusy;
  double? _dpr;
  g.GoogleMapController? _map;
  bool _fitted = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final dpr = MediaQuery.devicePixelRatioOf(context);
    if (dpr == _dpr) return;
    _dpr = dpr;
    Future.wait([_vanMarker(Hq.good, dpr), _vanMarker(Hq.info, dpr)]).then((m) {
      if (!mounted) return;
      setState(() {
        _van = m[0];
        _vanBusy = m[1];
      });
    });
  }

  @override
  void didUpdateWidget(_GoogleView old) {
    super.didUpdateWidget(old);
    // Another country chosen: fly there. Same country (a refresh): stay put.
    if (old.place != widget.place) {
      _fitted = false;
      WidgetsBinding.instance.addPostFrameCallback((_) => _fit(animate: true));
    }
  }

  void _fit({bool animate = false}) {
    if (_fitted || _map == null) return;
    final b = _Bounds.of(widget.spots, widget.zones, widget.center);
    _fitted = true;
    final to = g.CameraUpdate.newLatLngBounds(g.LatLngBounds(southwest: g.LatLng(b.minLat, b.minLng), northeast: g.LatLng(b.maxLat, b.maxLng)), 24);
    animate ? _map!.animateCamera(to) : _map!.moveCamera(to);
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.center ?? (lat: 25.2854, lng: 51.531);
    final markers = <g.Marker>{};
    final circles = <g.Circle>{};
    var i = 0;
    final top = widget.spots.fold<double>(1, (m, s) => math.max(m, s.weight));
    for (final s in widget.spots) {
      final pos = g.LatLng(s.lat, s.lng);
      final id = '${s.kind}-${i++}';
      if (s.kind == 'heat') {
        final t = s.weight / top;
        circles.add(
          g.Circle(
            circleId: g.CircleId(id),
            center: pos,
            radius: 300 + 900 * math.sqrt(t),
            fillColor: Color.lerp(const Color(0xFFEDA100), Hq.red, t)!.withValues(alpha: 0.25 + 0.4 * t),
            strokeWidth: 0,
          ),
        );
        continue;
      }
      final icon = switch (s.kind) {
        'sos' => g.BitmapDescriptor.defaultMarkerWithHue(g.BitmapDescriptor.hueRed),
        'job' => g.BitmapDescriptor.defaultMarkerWithHue(g.BitmapDescriptor.hueOrange),
        'idle' => g.BitmapDescriptor.defaultMarkerWithHue(g.BitmapDescriptor.hueGreen),
        'refused' => g.BitmapDescriptor.defaultMarkerWithHue(g.BitmapDescriptor.hueViolet),
        'van_busy' => _vanBusy ?? g.BitmapDescriptor.defaultMarkerWithHue(g.BitmapDescriptor.hueAzure),
        _ => _van ?? g.BitmapDescriptor.defaultMarkerWithHue(g.BitmapDescriptor.hueGreen),
      };
      final isVan = s.kind.startsWith('van');
      markers.add(
        g.Marker(
          markerId: g.MarkerId(id),
          position: pos,
          icon: icon,
          // The van circle sits on the spot; pins stand on it.
          anchor: isVan && _van != null ? const Offset(.5, .5) : const Offset(.5, 1),
          zIndexInt: isVan ? 2 : 1,
          alpha: s.faded ? 0.45 : 1,
          infoWindow: g.InfoWindow(title: s.label),
          onTap: s.onTap,
        ),
      );
    }
    final polygons = {
      for (var z = 0; z < widget.zones.length; z++)
        g.Polygon(
          polygonId: g.PolygonId('zone$z'),
          points: [for (final p in widget.zones[z]) g.LatLng(p[1], p[0])],
          strokeColor: Hq.red.withValues(alpha: .6),
          strokeWidth: 2,
          fillColor: Hq.red.withValues(alpha: .05),
        ),
    };
    return g.GoogleMap(
      initialCameraPosition: g.CameraPosition(target: g.LatLng(c.lat, c.lng), zoom: 10.5),
      markers: markers,
      circles: circles,
      polygons: polygons,
      myLocationButtonEnabled: false,
      mapToolbarEnabled: false,
      zoomControlsEnabled: false,
      onMapCreated: (m) {
        _map = m;
        WidgetsBinding.instance.addPostFrameCallback((_) => _fit());
      },
    );
  }
}

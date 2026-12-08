import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/painting.dart' show Color;
import 'package:intl/intl.dart';

import '../../core/constants/job_status_labels.dart';
import '../../core/constants/job_types.dart';

/// Pure logic of the Heat Map page, the same rules as the website's
/// `pages/HeatMap/jobHeatmapUtils.js` and `heatScale.js`. No widgets here,
/// so it runs under `flutter test`.

const heatMapEndpoint = '/jobs/heatmap';
const jobsNearbyEndpoint = '/jobs/nearby';

/// Qatar centre and zoom, as on the website and the Live Map.
const qatarCenterLat = 25.276987;
const qatarCenterLng = 51.520008;
const heatMapZoom = 11.0;

/// The website hides single jobs further out than this (street level).
const dotsMinZoom = 15.0;

/// A busy area never opens further out than this.
const hotspotMinZoom = 13.0;

class HeatOption {
  const HeatOption(this.id, this.label, {this.hourFrom, this.hourTo});
  final String id;
  final String label;
  final int? hourFrom;
  final int? hourTo;
}

const kHeatDatePresets = <HeatOption>[
  HeatOption('all', 'All time'),
  HeatOption('30d', 'Last 30 days'),
  HeatOption('7d', 'Last 7 days'),
  HeatOption('custom', 'Custom'),
];

const kHeatTimePresets = <HeatOption>[
  HeatOption('all', 'All hours'),
  HeatOption('business', '8am – 6pm', hourFrom: 8, hourTo: 18),
  HeatOption('morning', '6am – 12pm', hourFrom: 6, hourTo: 11),
  HeatOption('afternoon', '12pm – 6pm', hourFrom: 12, hourTo: 17),
  HeatOption('evening', '6pm – 12am', hourFrom: 18, hourTo: 23),
  HeatOption('night', '12am – 6am', hourFrom: 0, hourTo: 5),
  HeatOption('custom', 'Custom'),
];

const kHeatRadiusOptions = <double>[0.5, 1, 2];

/// Status filter: "All statuses" then the server's job statuses.
const kHeatStatusKeys = <String>[
  'pending',
  'assigned',
  'accepted',
  'en_route',
  'arrived',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
];

List<HeatOption> heatStatusOptions() => [
  const HeatOption('', 'All statuses'),
  for (final k in kHeatStatusKeys) HeatOption(k, JobStatusLabels.labelFor(k)),
];

/// Job type filter: today's types, then the older spellings still stored on
/// old jobs, as the website's HEATMAP_JOB_TYPES.
List<HeatOption> heatJobTypeOptions() => [
  const HeatOption('', 'All types'),
  for (final t in kJobTypes) HeatOption(t.value, t.label),
  for (final t in const [
    'Jump start',
    'Flat tire',
    'Lockout',
    'Fuel delivery',
    'Battery replacement',
    'Accident assistance',
    'Tires',
    'Engines',
    'Gearbox',
    'keyless_car_opening',
    'tire_change',
  ])
    HeatOption(t, jobTypeLabel(t)),
];

String _iso(DateTime d) =>
    DateTime.fromMillisecondsSinceEpoch(
      d.millisecondsSinceEpoch,
      isUtc: true,
    ).toIso8601String();

/// `from` / `to` sent to the server for a date preset (phone clock, sent as UTC).
Map<String, String> resolveHeatDateRange(
  String preset,
  DateTime? customFrom,
  DateTime? customTo, {
  DateTime? now,
}) {
  if (preset == 'custom') {
    final out = <String, String>{};
    if (customFrom != null) {
      out['from'] = _iso(
        DateTime(customFrom.year, customFrom.month, customFrom.day),
      );
    }
    if (customTo != null) {
      out['to'] = _iso(
        DateTime(customTo.year, customTo.month, customTo.day, 23, 59, 59, 999),
      );
    }
    return out;
  }
  if (preset == 'all') return const {};
  final n = now ?? DateTime.now();
  final days = preset == '7d' ? 7 : 30;
  final from = DateTime(n.year, n.month, n.day - days);
  return {'from': _iso(from), 'to': _iso(n)};
}

/// `hourFrom` / `hourTo` for a time-of-day preset.
Map<String, int> resolveHeatTimeRange(
  String preset,
  int? customFromHour,
  int? customToHour,
) {
  if (preset == 'all') return const {};
  if (preset == 'custom') {
    return {
      if (customFromHour != null) 'hourFrom': customFromHour,
      if (customToHour != null) 'hourTo': customToHour,
    };
  }
  for (final p in kHeatTimePresets) {
    if (p.id == preset && p.hourFrom != null) {
      return {'hourFrom': p.hourFrom!, 'hourTo': p.hourTo!};
    }
  }
  return const {};
}

String formatHourLabel(int hour) {
  final h = hour % 24;
  if (h == 0) return '12am';
  if (h == 12) return '12pm';
  if (h < 12) return '${h}am';
  return '${h - 12}pm';
}

String formatTimeRangeLabel(Map<String, int> range) {
  if (range['hourFrom'] == null && range['hourTo'] == null) return '';
  final from = range['hourFrom'] ?? 0;
  final to = range['hourTo'] ?? 23;
  return '${formatHourLabel(from)} – ${formatHourLabel(to)} (Qatar)';
}

String formatHeatDate(dynamic raw) {
  final dt = raw is DateTime ? raw : DateTime.tryParse(raw?.toString() ?? '');
  if (dt == null) return '';
  return DateFormat('d MMM y').format(dt.toLocal());
}

String formatStatsDateSpan(Map? stats) {
  final a = formatHeatDate(stats?['dateMin']);
  final b = formatHeatDate(stats?['dateMax']);
  if (a.isNotEmpty && b.isNotEmpty) return '$a – $b';
  return a.isNotEmpty ? a : b;
}

final _count = NumberFormat.decimalPattern('en');
String formatCount(num n) => _count.format(n);

/// What to call a busy area: its name when the server found one.
String hotspotLabel(Map spot, int index) {
  final name = (spot['name'] ?? '').toString().trim();
  return name.isNotEmpty ? name : 'Area ${index + 1}';
}

double toDouble(dynamic v) {
  if (v is num) return v.toDouble();
  return double.tryParse(v?.toString() ?? '') ?? double.nan;
}

/// Jobs behind the loaded heat (the view plus a small margin).
int jobsInView(Float64List points) {
  var n = 0.0;
  for (var i = 2; i < points.length; i += 3) {
    n += math.max(points[i], 0);
  }
  return n.round();
}

/// Packs the server's `points` as [lat, lng, weight, lat, lng, weight, ...].
Float64List packHeatPoints(dynamic raw) {
  if (raw is! List) return Float64List(0);
  final out = <double>[];
  for (final p in raw) {
    if (p is! Map) continue;
    final lat = toDouble(p['lat']);
    final lng = toDouble(p['lng']);
    if (!lat.isFinite || !lng.isFinite) continue;
    final w = toDouble(p['weight']);
    out
      ..add(lat)
      ..add(lng)
      ..add(w.isFinite ? w : 1);
  }
  return Float64List.fromList(out);
}

/// Haversine distance in metres.
double distanceMeters(double lat1, double lng1, double lat2, double lng2) {
  const r = 6371000.0;
  final p1 = lat1 * math.pi / 180;
  final p2 = lat2 * math.pi / 180;
  final dp = (lat2 - lat1) * math.pi / 180;
  final dl = (lng2 - lng1) * math.pi / 180;
  final a =
      math.pow(math.sin(dp / 2), 2) +
      math.cos(p1) * math.cos(p2) * math.pow(math.sin(dl / 2), 2);
  return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
}

/// Tap pick radius on the Google map: tighter when zoomed in.
double dotPickRadiusMeters(double zoom) {
  if (zoom >= 15) return 22;
  if (zoom >= 13) return 35;
  if (zoom >= 11) return 50;
  return 70;
}

Map? findNearestDot(List<Map> dots, double lat, double lng, double maxMeters) {
  Map? best;
  var bestDist = maxMeters;
  for (final dot in dots) {
    final d = distanceMeters(
      lat,
      lng,
      toDouble(dot['lat']),
      toDouble(dot['lng']),
    );
    if (d < bestDist) {
      bestDist = d;
      best = dot;
    }
  }
  return best;
}

// --- Heat colours ----------------------------------------------------------

/// [position, r, g, b, opacity], from a few jobs to the most. The same list
/// as the website's HEAT_RAMP, so both screens use the same colours.
const kHeatRamp = <List<double>>[
  [0.0, 60, 90, 220, 0.0],
  [0.08, 60, 100, 230, 0.27],
  [0.25, 40, 160, 250, 0.55],
  [0.45, 50, 205, 160, 0.67],
  [0.64, 248, 222, 62, 0.78],
  [0.82, 250, 140, 40, 0.87],
  [1.0, 222, 38, 38, 0.93],
];

/// [r, g, b, opacity] at position [t] (0..1) of the ramp.
List<double> heatRampAt(double t) {
  final x = t.clamp(0.0, 1.0);
  var a = kHeatRamp.first;
  var b = kHeatRamp.last;
  for (var s = 0; s < kHeatRamp.length - 1; s++) {
    if (x >= kHeatRamp[s][0] && x <= kHeatRamp[s + 1][0]) {
      a = kHeatRamp[s];
      b = kHeatRamp[s + 1];
      break;
    }
  }
  final f = b[0] == a[0] ? 0.0 : (x - a[0]) / (b[0] - a[0]);
  return [
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
    a[3] + (b[3] - a[3]) * f,
    a[4] + (b[4] - a[4]) * f,
  ];
}

/// The legend colours (solid), left to right.
List<Color> heatLegendColors() => [
  for (final s in kHeatRamp.skip(1))
    Color.fromARGB(255, s[1].round(), s[2].round(), s[3].round()),
];

/// A lat/lng rectangle of the drawn map.
class GeoBox {
  const GeoBox({
    required this.north,
    required this.south,
    required this.east,
    required this.west,
  });

  final double north;
  final double south;
  final double east;
  final double west;

  double get latSpan => north - south;
  double get lngSpan => east - west;
  double get centerLat => (north + south) / 2;
  double get centerLng => (east + west) / 2;

  @override
  bool operator ==(Object other) =>
      other is GeoBox &&
      other.north == north &&
      other.south == south &&
      other.east == east &&
      other.west == west;

  @override
  int get hashCode => Object.hash(north, south, east, west);
}

/// All of Qatar, used when there is nothing to fit.
const qatarBox = GeoBox(north: 26.2, south: 24.45, east: 51.7, west: 50.7);

/// The rectangle around the jobs (with a margin), stretched so it fills a
/// drawing area of [width] x [height] pixels without distorting the map.
GeoBox fitHeatBox(GeoBox? extent, double width, double height) {
  var box = extent ?? qatarBox;
  var latSpan = math.max(box.latSpan * 1.3, 0.12);
  var lngSpan = math.max(box.lngSpan * 1.3, 0.12);
  final cLat = box.centerLat;
  final cLng = box.centerLng;
  final k = math.cos(cLat * math.pi / 180);
  if (width > 0 && height > 0) {
    final want = height / width; // latSpan / (lngSpan * k)
    final have = latSpan / (lngSpan * k);
    if (have < want) {
      latSpan = want * lngSpan * k;
    } else {
      lngSpan = latSpan / (want * k);
    }
  }
  return GeoBox(
    north: cLat + latSpan / 2,
    south: cLat - latSpan / 2,
    east: cLng + lngSpan / 2,
    west: cLng - lngSpan / 2,
  );
}

/// The smallest rectangle holding every point, or null when there are none.
GeoBox? heatExtent(Float64List points) {
  if (points.length < 3) return null;
  var n = -90.0, s = 90.0, e = -180.0, w = 180.0;
  for (var i = 0; i + 2 < points.length; i += 3) {
    final lat = points[i];
    final lng = points[i + 1];
    if (lat > n) n = lat;
    if (lat < s) s = lat;
    if (lng > e) e = lng;
    if (lng < w) w = lng;
  }
  return GeoBox(north: n, south: s, east: e, west: w);
}

/// Input for [buildHeatPixels]; plain values so it can run in an isolate.
class HeatGridRequest {
  const HeatGridRequest({
    required this.points,
    required this.box,
    required this.cols,
    required this.rows,
    required this.radiusCells,
  });

  final Float64List points;
  final GeoBox box;
  final int cols;
  final int rows;
  final double radiusCells;
}

/// Same bell shape as the website's layer: 1 at the centre, ~0.01 at the edge.
const heatFalloff = 4.5;

/// How far one group of jobs spreads, in grid cells: past a server square's
/// neighbours, so the heat stays one surface instead of separate dots.
double heatRadiusCells(double gridDeg, GeoBox box, int cols) {
  final cellDeg = box.lngSpan / cols;
  final g = gridDeg > 0 ? gridDeg : 0.004;
  return (g / cellDeg * 2.6).clamp(4.0, 12.0);
}

/// Density of the jobs over a [cols] x [rows] grid of the box, as RGBA
/// pixels (colour multiplied by opacity). The busiest cell is the top of
/// the scale, as on the website ("red is the busiest place in view").
Uint8List buildHeatPixels(HeatGridRequest req) {
  final cols = req.cols;
  final rows = req.rows;
  final grid = Float64List(cols * rows);
  final box = req.box;
  final r = req.radiusCells;
  final r2 = r * r;
  final k = heatFalloff / r2;
  final reach = r.ceil();
  final pts = req.points;
  var peak = 0.0;
  for (var i = 0; i + 2 < pts.length; i += 3) {
    final w = math.max(pts[i + 2], 0.0);
    if (w == 0) continue;
    final fx = (pts[i + 1] - box.west) / box.lngSpan * cols;
    final fy = (box.north - pts[i]) / box.latSpan * rows;
    final cx = fx.floor();
    final cy = fy.floor();
    for (var y = cy - reach; y <= cy + reach; y++) {
      if (y < 0 || y >= rows) continue;
      final dy = y + 0.5 - fy;
      for (var x = cx - reach; x <= cx + reach; x++) {
        if (x < 0 || x >= cols) continue;
        final dx = x + 0.5 - fx;
        final d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        final idx = y * cols + x;
        final v = grid[idx] + w * math.exp(-k * d2);
        grid[idx] = v;
        if (v > peak) peak = v;
      }
    }
  }
  final out = Uint8List(cols * rows * 4);
  if (peak <= 0) return out;
  for (var i = 0; i < grid.length; i++) {
    final v = grid[i];
    if (v <= 0) continue;
    final c = heatRampAt(v / peak);
    final a = c[3];
    out[i * 4] = (c[0] * a).round();
    out[i * 4 + 1] = (c[1] * a).round();
    out[i * 4 + 2] = (c[2] * a).round();
    out[i * 4 + 3] = (a * 255).round();
  }
  return out;
}

// --- Places for the drawn map ----------------------------------------------

class KnownPlace {
  const KnownPlace(this.name, this.lat, this.lng);
  final String name;
  final double lat;
  final double lng;
}

/// Well-known places, drawn on the map without Google Maps so the heat can
/// be read, and used to say which place a busy area is near.
const kKnownPlaces = <KnownPlace>[
  KnownPlace('Doha', 25.2854, 51.5310),
  KnownPlace('West Bay', 25.3220, 51.5280),
  KnownPlace('The Pearl', 25.3710, 51.5500),
  KnownPlace('Lusail', 25.4300, 51.4900),
  KnownPlace('Al Rayyan', 25.2919, 51.4244),
  KnownPlace('Education City', 25.3150, 51.4400),
  KnownPlace('Hamad Airport', 25.2731, 51.6081),
  KnownPlace('Al Wakrah', 25.1715, 51.6034),
  KnownPlace('Industrial Area', 25.1950, 51.4300),
  KnownPlace('Umm Salal', 25.4152, 51.4065),
  KnownPlace('Mesaieed', 24.9909, 51.5493),
  KnownPlace('Al Khor', 25.6839, 51.5058),
  KnownPlace('Ras Laffan', 25.9100, 51.5500),
  KnownPlace('Al Shamal', 26.1293, 51.2009),
  KnownPlace('Dukhan', 25.4248, 50.7856),
];

/// The known place within [maxKm] of a point, or null.
KnownPlace? nearestPlace(double lat, double lng, {double maxKm = 6}) {
  KnownPlace? best;
  var bestKm = maxKm;
  for (final p in kKnownPlaces) {
    final km = distanceMeters(lat, lng, p.lat, p.lng) / 1000;
    if (km < bestKm) {
      bestKm = km;
      best = p;
    }
  }
  return best;
}

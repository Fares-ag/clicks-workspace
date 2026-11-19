// The arithmetic behind the moving technician on the tracking map: where the
// van is between two position fixes, which way it faces, and how much of the
// route line is still ahead of it. No widgets here, so it can be tested.
import 'dart:math' as math;

import 'package:google_maps_flutter/google_maps_flutter.dart';

const double _earthRadiusM = 6371000;

double _rad(double deg) => deg * math.pi / 180;
double _deg(double rad) => rad * 180 / math.pi;

/// Metres between two points (haversine).
double metersBetween(LatLng a, LatLng b) {
  final dLat = _rad(b.latitude - a.latitude);
  final dLng = _rad(b.longitude - a.longitude);
  final h =
      math.pow(math.sin(dLat / 2), 2) +
      math.cos(_rad(a.latitude)) *
          math.cos(_rad(b.latitude)) *
          math.pow(math.sin(dLng / 2), 2);
  return 2 * _earthRadiusM * math.asin(math.min(1, math.sqrt(h)));
}

/// Compass direction of travel from [a] to [b]: 0 north, 90 east.
double bearingBetween(LatLng a, LatLng b) {
  final lat1 = _rad(a.latitude);
  final lat2 = _rad(b.latitude);
  final dLng = _rad(b.longitude - a.longitude);
  final y = math.sin(dLng) * math.cos(lat2);
  final x =
      math.cos(lat1) * math.sin(lat2) -
      math.sin(lat1) * math.cos(lat2) * math.cos(dLng);
  return (_deg(math.atan2(y, x)) + 360) % 360;
}

/// The point [t] (0 to 1) of the way from [a] to [b].
LatLng lerpLatLng(LatLng a, LatLng b, double t) => LatLng(
  a.latitude + (b.latitude - a.latitude) * t,
  a.longitude + (b.longitude - a.longitude) * t,
);

/// [t] of the way from heading [from] to heading [to], turning the short way
/// round (350 to 10 passes through north, not through south).
double lerpHeading(double from, double to, double t) {
  var delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return (from + delta * t + 360) % 360;
}

/// The closest point to [p] on the segment [a]–[b]. Distances here are a few
/// hundred metres at most, so flat arithmetic is accurate enough.
LatLng _closestOnSegment(LatLng p, LatLng a, LatLng b) {
  final scale = math.cos(_rad(p.latitude));
  final ax = (a.longitude - p.longitude) * scale;
  final ay = a.latitude - p.latitude;
  final bx = (b.longitude - p.longitude) * scale;
  final by = b.latitude - p.latitude;
  final dx = bx - ax;
  final dy = by - ay;
  final len2 = dx * dx + dy * dy;
  if (len2 == 0) return a;
  final t = (-(ax * dx + ay * dy) / len2).clamp(0.0, 1.0);
  return lerpLatLng(a, b, t);
}

/// Where [position] falls on [route]: the segment it is nearest to, the point
/// on that segment, and how far off the line it is.
({int segment, LatLng point, double meters}) nearestOnRoute(
  List<LatLng> route,
  LatLng position,
) {
  if (route.isEmpty) return (segment: 0, point: position, meters: 0);
  if (route.length == 1) {
    return (
      segment: 0,
      point: route.first,
      meters: metersBetween(position, route.first),
    );
  }
  var best = (segment: 0, point: route.first, meters: double.infinity);
  for (var i = 0; i < route.length - 1; i++) {
    final point = _closestOnSegment(position, route[i], route[i + 1]);
    final meters = metersBetween(position, point);
    if (meters < best.meters) best = (segment: i, point: point, meters: meters);
  }
  return best;
}

/// The part of [route] still ahead of [position], starting at the van itself,
/// so the line never runs behind it or starts in front of it.
List<LatLng> remainingRoute(List<LatLng> route, LatLng position) {
  if (route.length < 2) return [position, ...route];
  final nearest = nearestOnRoute(route, position);
  return [position, ...route.sublist(nearest.segment + 1)];
}

/// The way from [from] to [to] along [route]: used when both are on the
/// route and [to] is further along it, so the van follows the road round a
/// bend instead of cutting across it. Null when that is not the case (off
/// the route, going back, or the route doubles over itself here) and the van
/// should simply go straight.
List<LatLng>? pathAlongRoute(
  List<LatLng> route,
  LatLng from,
  LatLng to, {
  double tolerance = 45,
}) {
  if (route.length < 2) return null;
  final a = nearestOnRoute(route, from);
  final b = nearestOnRoute(route, to);
  if (a.meters > tolerance || b.meters > tolerance) return null;
  if (b.segment < a.segment) return null;
  if (b.segment == a.segment) {
    final start = route[a.segment];
    if (metersBetween(start, b.point) + 2 < metersBetween(start, a.point)) {
      return null;
    }
    return [from, b.point];
  }
  final path = [from, ...route.sublist(a.segment + 1, b.segment + 1), b.point];
  var length = 0.0;
  for (var i = 0; i < path.length - 1; i++) {
    length += metersBetween(path[i], path[i + 1]);
  }
  if (length > metersBetween(from, to) * 3 + 150) return null;
  return path;
}

/// A line the van glides along: a point and a direction for any share of the
/// way, measured by distance so the speed is even across short and long
/// pieces.
class GlidePath {
  GlidePath(List<LatLng> through) {
    for (final p in through) {
      if (points.isEmpty || metersBetween(points.last, p) > 0.3) points.add(p);
    }
    if (points.isEmpty) points.add(through.first);
    _reached.add(0);
    for (var i = 0; i < points.length - 1; i++) {
      _reached.add(_reached.last + metersBetween(points[i], points[i + 1]));
    }
  }

  final List<LatLng> points = [];
  final List<double> _reached = [];

  double get meters => _reached.last;

  /// Where the van is, and which way it faces, [t] (0 to 1) of the way along.
  /// No direction for a line too short to have one: the van keeps the one it
  /// had.
  ({LatLng point, double? bearing}) at(double t) {
    if (points.length < 2) return (point: points.first, bearing: null);
    final target = meters * t.clamp(0.0, 1.0);
    var i = 0;
    while (i < points.length - 2 && _reached[i + 1] < target) {
      i++;
    }
    final piece = _reached[i + 1] - _reached[i];
    final share = piece <= 0 ? 1.0 : (target - _reached[i]) / piece;
    return (
      point: lerpLatLng(points[i], points[i + 1], share.clamp(0.0, 1.0)),
      bearing: meters < 8 ? null : bearingBetween(points[i], points[i + 1]),
    );
  }
}

/// How long the van takes to glide to a new fix: about as long as fixes are
/// apart, so it reaches one as the next arrives and never stands still
/// between them.
Duration glideDuration(Duration? sinceLastFix) {
  const fallback = Duration(milliseconds: 5200);
  if (sinceLastFix == null) return fallback;
  final ms = (sinceLastFix.inMilliseconds * 1.05).round();
  return Duration(milliseconds: ms.clamp(2000, 8000));
}

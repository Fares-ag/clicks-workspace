import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';

/// How long the drive to a job is, in minutes.
///
/// Before the technician starts en route the app shows this and not the
/// place (see `JobReveal`). The answer comes from the same directions
/// service the live map uses; when that cannot be reached and the job has a
/// pin, it is worked out from the straight distance.
class JobEta {
  JobEta._();

  /// An answer is reused for this long, unless the technician has moved.
  static const Duration _keep = Duration(minutes: 3);
  static const double _movedMeters = 500;

  /// Straight distance to road distance, and an ordinary town speed.
  static const double _roadFactor = 1.4;
  static const double _metersPerMinute = 35000 / 60;

  static final Map<String, _Answer> _answers = {};

  /// Tests only: stands in for the directions call (seconds of driving).
  @visibleForTesting
  static Future<int?> Function(String origin, String destination)? debugSeconds;

  @visibleForTesting
  static void resetForTests() {
    _answers.clear();
    debugSeconds = null;
  }

  /// Minutes of driving from the technician to the job, or null when it
  /// cannot be told (no position, or no place on the job).
  static Future<int?> minutes({
    required String jobId,
    required double? techLat,
    required double? techLng,
    ({double lat, double lng})? pin,
    String address = '',
  }) async {
    if (techLat == null || techLng == null) return null;
    final place = address.trim();
    if (pin == null && place.isEmpty) return null;

    final origin = '$techLat,$techLng';
    final destination = pin != null ? '${pin.lat},${pin.lng}' : place;

    // Reused only for the same destination: the first news of a job carries
    // its address alone, and the answer for the address must not stand in
    // for the pin once the pin is known.
    final last = _answers[jobId];
    if (last != null &&
        last.destination == destination &&
        DateTime.now().difference(last.at) < _keep &&
        Geolocator.distanceBetween(techLat, techLng, last.lat, last.lng) <
            _movedMeters) {
      return last.minutes;
    }
    int? minutes;
    try {
      final seconds = await (debugSeconds ?? _drivingSeconds)(origin, destination);
      if (seconds != null && seconds >= 0) minutes = roundUp(seconds);
    } catch (_) {
      // Falls back to the straight distance below.
    }
    if (minutes == null && pin != null) {
      final meters =
          Geolocator.distanceBetween(techLat, techLng, pin.lat, pin.lng);
      minutes = (meters * _roadFactor / _metersPerMinute).ceil();
    }
    if (minutes == null) return null;
    if (minutes < 1) minutes = 1;
    _answers[jobId] =
        _Answer(minutes, techLat, techLng, DateTime.now(), destination);
    return minutes;
  }

  /// Whole minutes, rounded up: nine minutes and a few seconds is ten.
  static int roundUp(int seconds) => (seconds / 60).ceil();

  /// "12 min", "1 hr 5 min"; in Arabic "١٢ د", "١ س ٥ د".
  static String label(int minutes) {
    if (minutes < 60) return t('{minutes} min', {'minutes': minutes});
    final hours = minutes ~/ 60;
    final rest = minutes % 60;
    return rest == 0
        ? t('{hours} hr', {'hours': hours})
        : t('{hours} hr {minutes} min', {'hours': hours, 'minutes': rest});
  }


  static Future<int?> _drivingSeconds(String origin, String destination) async {
    final res = await DioHelper.getData(
      url: EndPoints.mapsDirections,
      query: {'origin': origin, 'destination': destination, 'mode': 'driving'},
    ).timeout(const Duration(seconds: 8));
    final data = res.data;
    if (res.statusCode != 200 || data is! Map) return null;
    final routes = data['routes'];
    if (routes is! List || routes.isEmpty) return null;
    final legs = routes.first is Map ? routes.first['legs'] : null;
    if (legs is! List || legs.isEmpty) return null;
    var total = 0;
    for (final leg in legs) {
      final value = leg is Map ? leg['duration'] : null;
      final seconds = value is Map ? value['value'] : null;
      if (seconds is! num) return null;
      total += seconds.toInt();
    }
    return total;
  }
}

class _Answer {
  const _Answer(this.minutes, this.lat, this.lng, this.at, this.destination);
  final String destination;
  final int minutes;
  final double lat;
  final double lng;
  final DateTime at;
}

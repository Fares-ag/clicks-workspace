import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:url_launcher/url_launcher.dart';

/// Parse job lat/lng from locationCoordinates or location string.
({double lat, double lng})? jobLatLngFromMap(Map<String, dynamic> job) {
  final coords = job['locationCoordinates'];
  if (coords is Map) {
    final c = coords['coordinates'];
    if (c is List && c.length >= 2) {
      final lng = (c[0] as num?)?.toDouble();
      final lat = (c[1] as num?)?.toDouble();
      if (lat != null && lng != null && !(lat == 0 && lng == 0)) {
        return (lat: lat, lng: lng);
      }
    }
  }
  final label = (job['location'] ?? '').toString().trim();
  final m = RegExp(
    r'(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)',
  ).firstMatch(label);
  if (m != null) {
    final lat = double.tryParse(m.group(1)!);
    final lng = double.tryParse(m.group(2)!);
    if (lat != null && lng != null) return (lat: lat, lng: lng);
  }
  return null;
}

/// Display job location as "lat, lng" when coordinates are known.
String formatJobLocationDisplayFromMap(Map<String, dynamic> job) {
  final ll = jobLatLngFromMap(job);
  if (ll != null) return '${ll.lat}, ${ll.lng}';
  final raw = (job['location'] ?? '').toString().trim();
  return raw.isEmpty ? 'Location not provided' : raw;
}

/// A job's place as the technician reads it. "Location not provided" is
/// also the value the code compares a place against (here, in the map and
/// in the job's state), so it stays English there and is put in the app's
/// language only where it is shown, through this. A real address or a pin
/// is returned as it is.
String jobLocationLabel(String location) =>
    location == 'Location not provided' ? t(location) : location;


/// Tests only: stands in for opening another app. Returns whether it opened.
Future<bool> Function(Uri uri)? debugMapsLauncher;

/// Every address handed to another app, newest last (tests read it).
final List<Uri> debugMapsOpened = [];

Future<bool> _open(Uri uri) async {
  debugMapsOpened.add(uri);
  final fake = debugMapsLauncher;
  if (fake != null) return fake(uri);
  try {
    return await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {
    return false;
  }
}

/// Starts turn-by-turn driving directions to the job, without a second tap:
/// Start En Route calls this (owner, 27 Nov 2026). Google Maps navigation
/// where the phone has it, else directions in whatever maps app opens.
Future<bool> startNavigationToJob(
  String location, {
  double? lat,
  double? lng,
}) async {
  final place = location.trim();
  final hasPin = lat != null && lng != null;
  if (!hasPin && (place.isEmpty || place == 'Location not provided')) {
    return false;
  }
  final destination = hasPin ? '$lat,$lng' : place;
  final encoded = Uri.encodeComponent(destination);
  // Android: straight into driving navigation.
  if (await _open(Uri.parse('google.navigation:q=$encoded&mode=d'))) {
    return true;
  }
  return _open(
    Uri.parse(
      'https://www.google.com/maps/dir/?api=1&destination=$encoded&travelmode=driving',
    ),
  );
}

/// Opens the job location in a maps/navigation app (Android "Open with" chooser).
Future<bool> openJobLocationInMaps(
  String location, {
  double? lat,
  double? lng,
}) async {
  final q = location.trim();
  if (q.isEmpty || q == 'Location not provided') return false;

  final Uri geoUri = (lat != null && lng != null)
      ? Uri.parse('geo:$lat,$lng?q=$lat,$lng(${Uri.encodeComponent(q)})')
      : Uri.parse('geo:0,0?q=${Uri.encodeComponent(q)}');

  if (await canLaunchUrl(geoUri)) {
    return launchUrl(geoUri, mode: LaunchMode.externalApplication);
  }

  final googleUri = Uri.parse(
    'https://www.google.com/maps/search/?api=1&query=${Uri.encodeComponent(q)}',
  );
  return launchUrl(googleUri, mode: LaunchMode.externalApplication);
}

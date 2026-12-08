/// Live map merge helpers — mirrors LiveMap/liveMapUtils.js
const locationStaleMs = 60000;

/// REST re-read once the live connection has been down 10 s or more.
const restPollMs = 8000;

/// REST re-read while the live connection is up (it keeps the feed honest).
const restResyncMs = 20000;

/// How long the connection must be down before the faster REST poll starts.
const socketDownPollMs = 10000;

/// A technician known only from live events is kept this long while REST
/// has not listed them yet (longer than two re-reads).
const socketOnlyGraceMs = 45000;

/// A snapshot that still lists a technician who just went Offline is
/// ignored for them this long.
const offlineEchoGuardMs = 30000;

DateTime? parseTs(dynamic value) {
  if (value == null) return null;
  return DateTime.tryParse(value.toString());
}

String? getTechLastLocationAt(Map<String, dynamic> tech) {
  return tech['lastLocationAt']?.toString() ??
      tech['_locationUpdatedAt']?.toString();
}

String? getTechLastHeartbeatAt(Map<String, dynamic> tech) {
  return tech['lastHeartbeatAt']?.toString() ??
      tech['_socketPresenceAt']?.toString();
}

bool _isTimestampStale(String? value, DateTime now) {
  final at = parseTs(value);
  if (at == null) return true;
  return now.difference(at).inMilliseconds >= locationStaleMs;
}

bool isTechGpsStale(Map<String, dynamic> tech, [DateTime? now]) {
  final ts = getTechLastLocationAt(tech);
  if (ts == null) return true;
  return _isTimestampStale(ts, now ?? DateTime.now());
}

bool isTechPresenceStale(Map<String, dynamic> tech, [DateTime? now]) {
  final clock = now ?? DateTime.now();
  if (tech['presenceStale'] == true) return true;
  final heard = getTechLastHeartbeatAt(tech);
  if (heard != null) return _isTimestampStale(heard, clock);
  if (tech['locationStale'] == true) return true;
  return isTechGpsStale(tech, clock);
}

bool isTechLocationStale(Map<String, dynamic> tech, [DateTime? now]) {
  return isTechPresenceStale(tech, now);
}

String formatLastSeen(Map<String, dynamic> tech, [DateTime? now]) {
  final ts = getTechLastLocationAt(tech);
  if (ts == null) return 'Unknown';
  final at = DateTime.tryParse(ts);
  if (at == null) return 'Unknown';
  final sec = (now ?? DateTime.now()).difference(at).inSeconds.clamp(0, 999999);
  if (sec < 60) return '${sec}s ago';
  if (sec < 3600) return '${sec ~/ 60}m ago';
  return '${sec ~/ 3600}h ago';
}

String formatPresenceLabel(Map<String, dynamic> tech, [DateTime? now]) {
  final clock = now ?? DateTime.now();
  if (isTechPresenceStale(tech, clock)) {
    return 'Disconnected · last GPS ${formatLastSeen(tech, clock)}';
  }
  if (isTechGpsStale(tech, clock)) {
    return 'Connected · GPS ${formatLastSeen(tech, clock)}';
  }
  return 'Live';
}

Map<String, dynamic> mergeApiTechnicianWithSocketState(
  Map<String, dynamic> apiTech,
  Map<String, dynamic>? existing, [
  DateTime? now,
]) {
  final id = apiTech['_id']?.toString() ?? apiTech['id']?.toString() ?? '';
  final lastHeartbeatAt = _newerIso(
    apiTech['lastHeartbeatAt'],
    _newerIso(existing?['lastHeartbeatAt'], existing?['_socketPresenceAt']),
  );
  final heartbeatAt = parseTs(lastHeartbeatAt);
  final clock = now ?? DateTime.now();
  final presenceStale =
      heartbeatAt == null
          ? apiTech['presenceStale'] == true
          : clock.difference(heartbeatAt).inMilliseconds >= locationStaleMs;

  final base =
      Map<String, dynamic>.from(apiTech)
        ..['_id'] = id
        ..['lastLocationAt'] = apiTech['lastLocationAt']
        ..['lastHeartbeatAt'] = lastHeartbeatAt
        ..['locationStale'] = apiTech['locationStale']
        ..['presenceStale'] = presenceStale;

  if (existing == null ||
      existing['_locationUpdatedAt'] == null ||
      existing['location'] == null) {
    return base;
  }

  final socketAt =
      parseTs(existing['lastLocationAt']) ??
      parseTs(existing['_locationUpdatedAt']);
  final apiAt = parseTs(apiTech['lastLocationAt']);

  if (socketAt == null) return base;
  if (apiAt != null && !apiAt.isBefore(socketAt)) return base;

  return {
    ...base,
    'location': existing['location'],
    '_locationUpdatedAt': existing['_locationUpdatedAt'],
    'lastLocationAt': existing['lastLocationAt'] ?? apiTech['lastLocationAt'],
    'lastHeartbeatAt': lastHeartbeatAt,
    'locationStale': existing['locationStale'] ?? apiTech['locationStale'],
    'presenceStale': presenceStale,
    '_socketPresenceAt': existing['_socketPresenceAt'],
  };
}

dynamic _newerIso(dynamic a, dynamic b) {
  final at = parseTs(a);
  final bt = parseTs(b);
  if (at == null) return b;
  if (bt == null) return a;
  return !at.isBefore(bt) ? a : b;
}

bool isSocketOnlyPreserved(
  Map<String, dynamic> tech,
  Set<String> apiIds, [
  DateTime? now,
]) {
  final id = tech['_id']?.toString() ?? '';
  if (apiIds.contains(id)) return false;
  final status = tech['currentStatus']?.toString() ?? '';
  if (status != 'Online' && status != 'On Job') return false;
  final presence = tech['_socketPresenceAt'] ?? tech['_locationUpdatedAt'];
  final at = parseTs(presence);
  if (at == null) return false;
  return (now ?? DateTime.now()).difference(at).inMilliseconds <
      socketOnlyGraceMs;
}

bool hasUsableLocation(Map<String, dynamic> tech) {
  final loc = tech['location'];
  if (loc is! Map) return false;
  final lat = (loc['latitude'] as num?)?.toDouble();
  final lng = (loc['longitude'] as num?)?.toDouble();
  if (lat == null || lng == null) return false;
  if (lat == 0 && lng == 0) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

Map<String, dynamic> buildLocationPatch(Map<String, dynamic> data) {
  final updatedAt =
      data['updatedAt']?.toString() ?? DateTime.now().toUtc().toIso8601String();
  return {
    'location': {
      'latitude': (data['latitude'] as num?)?.toDouble(),
      'longitude': (data['longitude'] as num?)?.toDouble(),
    },
    '_locationUpdatedAt': updatedAt,
    'lastLocationAt': data['lastLocationAt'] ?? updatedAt,
    'lastHeartbeatAt':
        data['lastHeartbeatAt'] ?? DateTime.now().toUtc().toIso8601String(),
    'locationStale': data['locationStale'] == true,
    'presenceStale': data['presenceStale'] == true,
    '_socketPresenceAt': DateTime.now().toUtc().toIso8601String(),
  };
}

/// Online or On Job: the only technicians the map shows.
bool isWorkingTech(Map<String, dynamic> tech) {
  final s = tech['currentStatus']?.toString();
  return s == 'Online' || s == 'On Job';
}

/// The "{n} disconnected" count beside the connection badge.
int countVisibleStaleTechnicians(
  Iterable<Map<String, dynamic>> techs, [
  DateTime? now,
]) =>
    techs.where((t) => isWorkingTech(t) && isTechPresenceStale(t, now)).length;

/// " · Disconnected", " · Connected" (GPS parked) or " · Live".
String presenceSuffix(Map<String, dynamic> tech, [DateTime? now]) {
  if (isTechPresenceStale(tech, now)) return 'Disconnected';
  if (isTechGpsStale(tech, now)) return 'Connected';
  return 'Live';
}

/// "Toyota Hilux - 123456", or "No vehicle assigned".
String techVehicleLine(Map<String, dynamic> tech) {
  final v = tech['vehicle'];
  if (v is! Map) return 'No vehicle assigned';
  String p(String k) => (v[k] ?? '').toString().trim();
  final name = [p('make'), p('model')].where((x) => x.isNotEmpty).join(' ');
  final plate = p('plateNumber');
  if (name.isEmpty && plate.isEmpty) return 'No vehicle assigned';
  return plate.isEmpty ? name : '$name - $plate';
}

/// One entry per vehicle in use, with its technician (the Vehicle panel).
List<
  ({
    String id,
    String make,
    String model,
    String plate,
    String techId,
    String techName,
  })
>
vehiclesOf(Iterable<Map<String, dynamic>> techs) {
  final out =
      <
        ({
          String id,
          String make,
          String model,
          String plate,
          String techId,
          String techName,
        })
      >[];
  final seen = <String>{};
  for (final t in techs) {
    final v = t['vehicle'];
    if (v is! Map) continue;
    final id = (v['_id'] ?? v['id'] ?? '').toString();
    if (id.isEmpty || !seen.add(id)) continue;
    out.add((
      id: id,
      make: (v['make'] ?? '').toString(),
      model: (v['model'] ?? '').toString(),
      plate: (v['plateNumber'] ?? '').toString(),
      techId: (t['_id'] ?? '').toString(),
      techName: '${t['firstName'] ?? ''} ${t['lastName'] ?? ''}'.trim(),
    ));
  }
  return out;
}

/// Was this technician reported Offline too recently to trust a snapshot
/// that still lists them?
bool isOfflineEcho(DateTime? wentOfflineAt, [DateTime? now]) =>
    wentOfflineAt != null &&
    (now ?? DateTime.now()).difference(wentOfflineAt).inMilliseconds <
        offlineEchoGuardMs;

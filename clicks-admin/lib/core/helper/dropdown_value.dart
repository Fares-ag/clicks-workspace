/// Dropdown helpers: a [DropdownButtonFormField] throws when its value is not
/// one of its items (QA-2, 15 Oct: crash when the assigned technician was not
/// in the list). Use these to keep the value safe.
library;

/// [value] when it is one of [options], otherwise null.
T? safeDropdownValue<T>(T? value, Iterable<T?> options) {
  if (value == null) return null;
  for (final o in options) {
    if (o == value) return value;
  }
  return null;
}

/// The id of an assigned technician, whether the server sent an id string or
/// a populated record.
String? assignedTechnicianId(dynamic raw) {
  if (raw == null) return null;
  if (raw is String) return raw.isEmpty ? null : raw;
  if (raw is Map) {
    final id = raw['_id'] ?? raw['id'];
    final s = id?.toString() ?? '';
    return s.isEmpty ? null : s;
  }
  final s = raw.toString();
  return s.isEmpty ? null : s;
}

import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../api/dio_helper.dart';
import '../auth/staff_countries.dart';

/// Where a map opens: the centre of the country the app works in, as head
/// office set it (GET /countries, `mapCenter`). Qatar when it is not known:
/// a missing or 0,0 centre, a failed list, or a Super Admin with several
/// countries and none chosen (they work in their own, usually Qatar).
///
/// Read once per country while the app runs, so a map is not pulled back to
/// the centre every time it redraws.
class CountryMapCenter {
  CountryMapCenter._();

  static const LatLng qatar = LatLng(25.276987, 51.520008);

  static final Map<String, LatLng> _known = {};

  static String _key() => StaffCountries.current()?.code ?? '';

  /// The centre known now, without waiting: the last one read for this
  /// country, or Qatar.
  static LatLng now() => _known[_key()] ?? qatar;

  /// The centre of the country the app works in. Asks the server the first
  /// time for each country; a failed answer is not remembered, so the next
  /// map tries again.
  static Future<LatLng> load() async {
    final key = _key();
    final seen = _known[key];
    if (seen != null) return seen;
    try {
      final res = await DioHelper.getData(url: '/countries');
      final data = res.data;
      if (!DioHelper.isOk(res) || data is! Map || data['countries'] is! List) {
        return qatar;
      }
      final list = (data['countries'] as List).whereType<Map>().toList();
      Map? pick;
      if (key.isNotEmpty) {
        for (final c in list) {
          if (c['code'] == key) {
            pick = c;
            break;
          }
        }
      } else if (list.length == 1) {
        pick = list.first;
      }
      final found = centreOf(pick?['mapCenter']) ?? qatar;
      _known[key] = found;
      return found;
    } catch (_) {
      return qatar;
    }
  }

  /// A usable centre from `{lat, lng}`, or null (missing, 0,0, out of range).
  static LatLng? centreOf(Object? value) {
    if (value is! Map) return null;
    final lat = value['lat'];
    final lng = value['lng'];
    if (lat is! num || lng is! num) return null;
    final la = lat.toDouble();
    final lo = lng.toDouble();
    if (la == 0 && lo == 0) return null;
    if (la.abs() > 90 || lo.abs() > 180) return null;
    return LatLng(la, lo);
  }

  /// Forgets what was read (sign-out, or a test).
  static void clear() => _known.clear();
}

import 'dart:async';

import 'package:clicks_user/features/welcome/logic/services/welcome_service.dart';
import 'package:geolocator/geolocator.dart';

/// Finds where the phone is, for the "Where should we come?" row of a
/// booking sheet. Null when it cannot be found; the customer then places a
/// pin on the map.
///
/// The sheet used to give the whole lookup twelve seconds, and that clock
/// was already running while the phone asked "Allow location?". A customer
/// who took a moment to answer, or whose phone needed a little longer for
/// its first fix, was told "We couldn't find where you are" straight after
/// allowing it, and nothing tried again.
///
/// Now the question is answered first, with no clock on it. Then the phone
/// gets [wait] to find itself, [attempts] times over; after a try that ran
/// out, the place the phone last knew is used if it has one.
Future<Position?> findPhonePosition({
  Future<void> Function() ensureAllowed = WelcomeService.ensureLocationAllowed,
  Future<Position> Function() currentFix = Geolocator.getCurrentPosition,
  Future<Position?> Function() lastKnown = Geolocator.getLastKnownPosition,
  Duration wait = const Duration(seconds: 12),
  int attempts = 2,
}) async {
  try {
    await ensureAllowed();
  } catch (_) {
    // Location is off, or the customer said no: the pin on the map it is.
    return null;
  }
  for (var attempt = 0; attempt < attempts; attempt++) {
    try {
      return await currentFix().timeout(wait);
    } catch (_) {
      try {
        final last = await lastKnown();
        if (last != null) return last;
      } catch (_) {
        // No remembered place either: try once more.
      }
    }
  }
  return null;
}

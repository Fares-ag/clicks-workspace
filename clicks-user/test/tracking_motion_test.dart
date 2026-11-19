import 'package:clicks_user/features/home/tracking_motion.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

void main() {
  const doha = LatLng(25.2854, 51.5310);

  group('bearingBetween', () {
    test('points north, east, south and west', () {
      expect(
        bearingBetween(doha, const LatLng(25.2954, 51.5310)),
        closeTo(0, 0.5),
      );
      expect(
        bearingBetween(doha, const LatLng(25.2854, 51.5410)),
        closeTo(90, 0.5),
      );
      expect(
        bearingBetween(doha, const LatLng(25.2754, 51.5310)),
        closeTo(180, 0.5),
      );
      expect(
        bearingBetween(doha, const LatLng(25.2854, 51.5210)),
        closeTo(270, 0.5),
      );
    });
  });

  group('lerpHeading', () {
    test('turns the short way through north', () {
      expect(lerpHeading(350, 10, 0.5), closeTo(0, 0.001));
      expect(lerpHeading(10, 350, 0.5), closeTo(0, 0.001));
    });

    test('starts and ends on the given headings', () {
      expect(lerpHeading(90, 180, 0), closeTo(90, 0.001));
      expect(lerpHeading(90, 180, 1), closeTo(180, 0.001));
    });
  });

  test('lerpLatLng is halfway at 0.5', () {
    final mid = lerpLatLng(doha, const LatLng(25.2954, 51.5410), 0.5);
    expect(mid.latitude, closeTo(25.2904, 1e-9));
    expect(mid.longitude, closeTo(51.5360, 1e-9));
  });

  test('metersBetween matches a known distance', () {
    // 0.01 degrees of latitude is about 1,112 m.
    expect(
      metersBetween(doha, const LatLng(25.2954, 51.5310)),
      closeTo(1112, 3),
    );
  });

  group('route', () {
    // East along a street, then north.
    const route = [
      LatLng(25.2800, 51.5000),
      LatLng(25.2800, 51.5100),
      LatLng(25.2800, 51.5200),
      LatLng(25.2900, 51.5200),
    ];

    test('a van on the line is zero metres off it', () {
      final at = nearestOnRoute(route, const LatLng(25.2800, 51.5150));
      expect(at.segment, 1);
      expect(at.meters, lessThan(1));
    });

    test('a van one street over is measured as off the line', () {
      final at = nearestOnRoute(route, const LatLng(25.2810, 51.5150));
      expect(at.meters, closeTo(111, 3));
    });

    test('the remaining line starts at the van and drops what is behind', () {
      const van = LatLng(25.2800, 51.5150);
      final rest = remainingRoute(route, van);
      expect(rest.first, van);
      expect(rest.skip(1), [route[2], route[3]]);
    });

    test('at the very start nothing is dropped but the first point', () {
      final rest = remainingRoute(route, route.first);
      expect(rest.length, route.length);
    });
  });

  group('following the road', () {
    // East along a street, then north.
    const route = [
      LatLng(25.2800, 51.5000),
      LatLng(25.2800, 51.5100),
      LatLng(25.2800, 51.5200),
      LatLng(25.2900, 51.5200),
    ];

    test('round a corner the path goes through the corner', () {
      const before = LatLng(25.2800, 51.5190);
      const after = LatLng(25.2810, 51.5200);
      final path = pathAlongRoute(route, before, after);
      expect(path, [before, route[2], after]);
    });

    test('a fix beside the road ends on the road', () {
      // About 20 m north of the street.
      final path = pathAlongRoute(
        route,
        const LatLng(25.2800, 51.5050),
        const LatLng(25.28018, 51.5080),
      );
      expect(path, isNotNull);
      expect(path!.last.latitude, closeTo(25.2800, 1e-6));
      expect(path.last.longitude, closeTo(51.5080, 1e-5));
    });

    test('off the route, or going back along it, the van goes straight', () {
      expect(
        pathAlongRoute(
          route,
          const LatLng(25.2800, 51.5050),
          const LatLng(25.2830, 51.5080),
        ),
        isNull,
      );
      expect(
        pathAlongRoute(
          route,
          const LatLng(25.2800, 51.5150),
          const LatLng(25.2800, 51.5050),
        ),
        isNull,
      );
    });

    test('the glide is even by distance and faces along each piece', () {
      // 100 m east, then about 300 m north.
      final path = GlidePath(const [
        LatLng(25.2800, 51.5190),
        LatLng(25.2800, 51.5200),
        LatLng(25.2827, 51.5200),
      ]);
      final early = path.at(0.1);
      expect(early.bearing, closeTo(90, 1));
      expect(early.point.latitude, closeTo(25.2800, 1e-9));
      final late = path.at(0.9);
      expect(late.bearing, closeTo(0, 1));
      expect(late.point.longitude, closeTo(51.5200, 1e-9));
      expect(path.at(1).point, const LatLng(25.2827, 51.5200));
    });

    test('a line too short to have a direction gives none', () {
      final path = GlidePath(const [
        LatLng(25.2800, 51.5190),
        LatLng(25.28001, 51.5190),
      ]);
      expect(path.at(0.5).bearing, isNull);
    });
  });

  group('glideDuration', () {
    test('follows the gap between fixes, a little longer', () {
      expect(glideDuration(const Duration(seconds: 5)).inMilliseconds, 5250);
    });

    test('stays within two and eight seconds', () {
      expect(
        glideDuration(const Duration(milliseconds: 300)).inMilliseconds,
        2000,
      );
      expect(glideDuration(const Duration(minutes: 2)).inMilliseconds, 8000);
    });

    test('uses about five seconds before the gap is known', () {
      expect(glideDuration(null).inMilliseconds, 5200);
    });
  });
}

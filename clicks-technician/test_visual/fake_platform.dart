// Stand-ins for the phone: GPS, plugin channels, fonts and the map.
import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';

import 'fake_server.dart';

/// GPS that always has a fix a few streets from the customer.
class FakeGeolocator extends GeolocatorPlatform {
  double lat = Sample.placeLat + 0.012;
  double lng = Sample.placeLng + 0.010;

  Position get _position => Position(
        latitude: lat,
        longitude: lng,
        timestamp: DateTime.now(),
        accuracy: 8,
        altitude: 10,
        altitudeAccuracy: 3,
        heading: 0,
        headingAccuracy: 1,
        speed: 0,
        speedAccuracy: 0,
      );

  @override
  Future<LocationPermission> checkPermission() async => LocationPermission.always;

  @override
  Future<LocationPermission> requestPermission() async =>
      LocationPermission.always;

  @override
  Future<bool> isLocationServiceEnabled() async => true;

  @override
  Future<Position?> getLastKnownPosition({
    bool forceLocationManager = false,
  }) async =>
      _position;

  @override
  Future<Position> getCurrentPosition({
    LocationSettings? locationSettings,
  }) async =>
      _position;

  @override
  Stream<Position> getPositionStream({LocationSettings? locationSettings}) =>
      const Stream<Position>.empty();

  @override
  Stream<ServiceStatus> getServiceStatusStream() =>
      const Stream<ServiceStatus>.empty();

  @override
  Future<LocationAccuracyStatus> getLocationAccuracy() async =>
      LocationAccuracyStatus.precise;

  @override
  Future<bool> openAppSettings() async => true;

  @override
  Future<bool> openLocationSettings() async => true;
}

/// Plugins with no phone behind them answer "nothing" instead of failing.
void mockPluginChannels() {
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  for (final name in const [
    'flutter_ringtone_player',
    'dexterous.com/flutter/local_notifications',
    'plugins.flutter.io/firebase_messaging',
    'plugins.flutter.io/url_launcher',
    'plugins.flutter.io/image_picker',
    'clicks_technician/maps_key',
    'clicks_technician/device',
    'clicks_technician/urgent_alarm',
    'sanad_alarm_volume',
  ]) {
    messenger.setMockMethodCallHandler(MethodChannel(name), (_) async => null);
  }
}

/// The app's own font, Roboto (the phone's system font, used where the app
/// names no font) and the Material icons. Without them every letter is a box.
Future<void> loadFonts({bool arabic = false}) async {
  // Poppins has no Arabic letters. On a phone the system's Arabic font fills
  // in; a test has no such fallback and drew every Arabic word as a row of
  // boxes. For Arabic pictures a Windows font that has both scripts stands
  // in for Poppins, so the words can be read. Letter shapes on a phone will
  // differ a little; layout and wording are what these pictures show.
  const windowsFonts = r'C:\Windows\Fonts';
  final standIn = arabic &&
      File('$windowsFonts\\segoeui.ttf').existsSync() &&
      File('$windowsFonts\\segoeuib.ttf').existsSync();
  final poppins = FontLoader('Poppins');
  if (standIn) {
    Future<ByteData> windows(String name) async => ByteData.sublistView(
        File('$windowsFonts\\$name').readAsBytesSync());
    poppins
      ..addFont(windows('segoeui.ttf'))
      ..addFont(windows('segoeuib.ttf'));
  } else {
    for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
      poppins.addFont(rootBundle.load('assets/fonts/Poppins-$weight.ttf'));
    }
  }
  await poppins.load();

  final flutterRoot = Platform.environment['FLUTTER_ROOT'] ?? '';
  final fonts = '$flutterRoot/bin/cache/artifacts/material_fonts';
  Future<ByteData> file(String name) async =>
      ByteData.sublistView(File('$fonts/$name').readAsBytesSync());

  final roboto = FontLoader('Roboto');
  for (final weight in ['regular', 'medium', 'bold', 'light', 'black']) {
    if (File('$fonts/roboto-$weight.ttf').existsSync()) {
      roboto.addFont(file('roboto-$weight.ttf'));
    }
  }
  await roboto.load();

  final icons = FontLoader('MaterialIcons')
    ..addFont(file('materialicons-regular.otf'));
  await icons.load();
}

/// A drawn street map with the drive on it: what the screen looks like
/// around the real map (streets, a park, the technician's dot, the route and
/// the customer's pin).
const double _mapTilt = -0.2;
const double _mapCellW = 100;
const double _mapCellH = 110;
const Offset _mapOrigin = Offset(-40, 60);

/// A street corner (in street-grid steps) as a point on the screen.
Offset _mapPoint(double i, double j) {
  final x = i * _mapCellW, y = j * _mapCellH;
  return Offset(
    x * math.cos(_mapTilt) - y * math.sin(_mapTilt) + _mapOrigin.dx,
    x * math.sin(_mapTilt) + y * math.cos(_mapTilt) + _mapOrigin.dy,
  );
}

/// The drive: from the technician along two streets to the customer.
const List<List<double>> _mapDrive = [
  [0.6, 1],
  [3, 1],
  [3, 2.3],
];

/// True while the technician stands at the customer's (the arrived screen).
bool mapTechAtPin = false;

Widget mapStandIn(BuildContext context) {
  // Only drawn from Start En Route on: before that the app shows no map.
  final to = _mapPoint(_mapDrive.last[0], _mapDrive.last[1]);
  final from = mapTechAtPin
      ? to + const Offset(-20, 8)
      : _mapPoint(_mapDrive.first[0], _mapDrive.first[1]);
  return CustomPaint(
    painter: _MapPainter(drive: !mapTechAtPin),
    child: Stack(
      children: [
        // White behind the pin's eye, so the route does not show through it.
        Positioned(
          left: to.dx - 8,
          top: to.dy - 34,
          child: Container(
            width: 16,
            height: 16,
            decoration: const BoxDecoration(
              color: Colors.white,
              shape: BoxShape.circle,
            ),
          ),
        ),
        Positioned(
          left: to.dx - 22,
          top: to.dy - 41,
          child: Icon(
            Icons.location_on,
            size: 44,
            color: ColorsManager.mainColor,
          ),
        ),
        Positioned(
          left: from.dx - 11,
          top: from.dy - 11,
          child: Container(
            width: 22,
            height: 22,
            decoration: BoxDecoration(
              color: const Color(0xFF1E88E5),
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white, width: 3),
            ),
          ),
        ),
      ],
    ),
  );
}

class _MapPainter extends CustomPainter {
  _MapPainter({required this.drive});

  /// Whether the drive is still ahead (drawn as a line).
  final bool drive;

  @override
  void paint(Canvas canvas, Size size) {
    // Streets are what is left between the blocks.
    canvas.drawRect(Offset.zero & size, Paint()..color = Colors.white);
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    canvas.translate(_mapOrigin.dx, _mapOrigin.dy);
    canvas.rotate(_mapTilt);
    final block = Paint()..color = const Color(0xFFECE8E1);
    final park = Paint()..color = const Color(0xFFCFE6C8);
    final water = Paint()..color = const Color(0xFFB9D9F0);
    const parks = {'0,2', '1,2', '4,4', '2,6'};
    for (var i = -3; i < 8; i++) {
      for (var j = -3; j < 12; j++) {
        // A wider avenue every third street.
        final left = i * _mapCellW + (i % 3 == 0 ? 9.0 : 5.0);
        final top = j * _mapCellH + (j % 3 == 1 ? 9.0 : 5.0);
        final rect = Rect.fromLTRB(
          left,
          top,
          (i + 1) * _mapCellW - 5,
          (j + 1) * _mapCellH - 5,
        );
        final paint = j < -1
            ? water
            : parks.contains('$i,$j')
                ? park
                : block;
        canvas.drawRRect(
          RRect.fromRectAndRadius(rect, const Radius.circular(5)),
          paint,
        );
        // Most blocks are split by a lane.
        if (paint == block && (i + j) % 2 == 0) {
          canvas.drawRect(
            Rect.fromLTWH(rect.left, rect.center.dy - 2, rect.width, 4),
            Paint()..color = Colors.white,
          );
        }
      }
    }
    canvas.restore();

    if (!drive) return;
    final route = Path();
    for (var k = 0; k < _mapDrive.length; k++) {
      final p = _mapPoint(_mapDrive[k][0], _mapDrive[k][1]);
      if (k == 0) {
        route.moveTo(p.dx, p.dy);
      } else {
        route.lineTo(p.dx, p.dy);
      }
    }
    Paint line(Color color, double width) => Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(route, line(Colors.white, 10));
    canvas.drawPath(route, line(ColorsManager.mainColor, 5));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

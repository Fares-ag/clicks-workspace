// Stand-ins for the phone: GPS, plugin channels, fonts and the map.
import 'dart:async';
import 'dart:io';

import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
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

/// A flat light map: what the screen looks like around the real map.
Widget mapStandIn(BuildContext context) {
  // Before Start En Route the real map draws no customer pin; neither does
  // this one.
  final owner = context.widget;
  final hidePin = owner is LiveJobMap && owner.hideDestination;
  return CustomPaint(
    painter: _MapPainter(),
    child: Stack(
      children: [
        if (!hidePin)
        Align(
          alignment: const Alignment(0.15, -0.35),
          child: Icon(
            Icons.location_on,
            size: 44,
            color: ColorsManager.mainColor,
          ),
        ),
        Align(
          alignment: const Alignment(-0.45, -0.62),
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
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFFE6EDE4));
    final road = Paint()
      ..color = Colors.white
      ..strokeWidth = 10;
    canvas.drawLine(Offset(0, size.height * 0.22),
        Offset(size.width, size.height * 0.30), road);
    canvas.drawLine(Offset(size.width * 0.35, 0),
        Offset(size.width * 0.55, size.height), road);
    canvas.drawLine(Offset(0, size.height * 0.48),
        Offset(size.width, size.height * 0.40), road..strokeWidth = 6);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

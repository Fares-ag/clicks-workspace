// The tracking screen on a real device with a van that drives itself, to
// LOOK at how it moves on the real map. A tool, not part of the app: it is a
// separate entry point and is never in a store build.
//
//   flutter build apk --release -t test_visual/tracking_demo.dart \
//     --dart-define=GOOGLE_MAPS_API_KEY=<key> --target-platform android-x64
//
// (Release-signed, because the Maps key only answers the app's own signature.)
// The van follows the real driving route to the customer's point and reports
// a position every 4 seconds, as a technician's phone does. No server is
// involved; the screen's own requests fail quietly, as they do offline.
import 'dart:async';

import 'package:clicks_user/core/config/app_config.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/features/home/technician_tracking_screen.dart';
import 'package:clicks_user/features/home/tracking_motion.dart';
import 'package:clicks_user/features/main/ui/cubit/home_cubit.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_polyline_points/flutter_polyline_points.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

const _jobId = 'demo-job';
const _customer = LatLng(25.2854, 51.5310);
const _start = LatLng(25.2990, 51.5130);

/// Metres driven between two reports (4 s at about 70 km/h, so the movement
/// is easy to see on a phone-sized map).
const double _stepMeters = 80;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await EasyLocalization.ensureInitialized();
  try {
    await CacheHelper.init();
  } catch (_) {}
  final sos = SosCubit(CustomerSocketService());
  runApp(
    EasyLocalization(
      supportedLocales: const [Locale('en'), Locale('ar')],
      path: 'assets/translations',
      fallbackLocale: const Locale('en'),
      startLocale: const Locale('en'),
      saveLocale: false,
      child: _Demo(sos),
    ),
  );
  unawaited(_drive(sos));
}

/// Walks the driving route and reports a position every 4 seconds.
Future<void> _drive(SosCubit sos) async {
  await Future<void>.delayed(const Duration(seconds: 6));
  var route = <LatLng>[_start, _customer];
  try {
    final result = await PolylinePoints().getRouteBetweenCoordinates(
      googleApiKey: AppConfig.googleMapsApiKey,
      request: PolylineRequest(
        origin: PointLatLng(_start.latitude, _start.longitude),
        destination: PointLatLng(_customer.latitude, _customer.longitude),
        mode: TravelMode.driving,
      ),
    );
    if (result.points.length >= 2) {
      route = [for (final p in result.points) LatLng(p.latitude, p.longitude)];
    }
  } catch (_) {}

  var segment = 0;
  var position = route.first;
  Timer.periodic(const Duration(seconds: 4), (timer) {
    var left = _stepMeters;
    while (left > 0 && segment < route.length - 1) {
      final next = route[segment + 1];
      final gap = metersBetween(position, next);
      if (gap <= left) {
        position = next;
        left -= gap;
        segment++;
      } else {
        position = lerpLatLng(position, next, left / gap);
        left = 0;
      }
    }
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    sos.emit(LocationUpdated(position.latitude, position.longitude, 0, _jobId));
    if (segment >= route.length - 1) timer.cancel();
  });
}

class _Demo extends StatelessWidget {
  const _Demo(this.sos);
  final SosCubit sos;

  @override
  Widget build(BuildContext context) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      minTextAdapt: true,
      builder: (_, __) => MultiBlocProvider(
        providers: [
          BlocProvider(create: (_) => SettingsCubit()),
          BlocProvider(create: (_) => MyCarsCubit()),
          BlocProvider(create: (_) => MembershipCubit()),
          BlocProvider.value(value: sos),
          BlocProvider(create: (_) => HomeCubit()),
        ],
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          localizationsDelegates: context.localizationDelegates,
          supportedLocales: context.supportedLocales,
          locale: context.locale,
          theme: ThemeData(
            fontFamily: 'HelveticaNeue',
            scaffoldBackgroundColor: Colors.white,
            primaryColor: Colors.white,
            canvasColor: ColorsManager.mainColor,
          ),
          home: TechnicianTrackingScreen(
            args: TrackingArgs(
              jobId: _jobId,
              techInfo: const {
                'name': 'Khalid Hassan',
                'phone': '+974 5512 3456',
                'rating': 4.8,
              },
              customerLat: _customer.latitude,
              customerLng: _customer.longitude,
              initialPhase: 'en_route',
              techLat: _start.latitude,
              techLng: _start.longitude,
            ),
          ),
        ),
      ),
    );
  }
}

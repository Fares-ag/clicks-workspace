import 'package:flutter/material.dart';

import '../../features/auth/login_screen.dart';
import '../../features/home/home_screen.dart';
import '../../features/jobs/job_detail_screen.dart';
import '../../features/jobs/new_job_screen.dart';
import '../../features/splash/splash_screen.dart';
import '../motion/app_page_route.dart';
import 'routes.dart';

class AppRouter {
  static Route<dynamic> onGenerateRoute(RouteSettings settings) {
    switch (settings.name) {
      // Splash, sign-in and Home replace each other, so they dissolve.
      case Routes.splash:
        return AppPageRoute.fade(
          page: const SplashScreen(),
          settings: settings,
        );
      case Routes.login:
        return AppPageRoute.fade(page: const LoginScreen(), settings: settings);
      case Routes.home:
        return AppPageRoute.fade(page: const HomeScreen(), settings: settings);
      // Pages opened on top of Home travel a few pixels as they fade in.
      case Routes.newJob:
        return AppPageRoute(page: const NewJobScreen(), settings: settings);
      case Routes.jobDetail:
        final id = settings.arguments?.toString() ?? '';
        return AppPageRoute(
          page: JobDetailScreen(jobId: id),
          settings: settings,
        );
      default:
        return AppPageRoute.fade(
          page: const SplashScreen(),
          settings: settings,
        );
    }
  }
}

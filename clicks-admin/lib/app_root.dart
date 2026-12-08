import 'package:flutter/material.dart';

import 'core/helper/app_navigator.dart';
import 'core/routing/app_router.dart';
import 'core/routing/routes.dart';
import 'core/theme/app_theme.dart';
import 'features/main/dispatch_notification_overlay.dart';

class AppRoot extends StatelessWidget {
  const AppRoot({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Sanad Admin',
      debugShowCheckedModeBanner: false,
      navigatorKey: navigatorKey,
      navigatorObservers: [routeHistory],
      theme: AppTheme.light(),
      initialRoute: Routes.splash,
      onGenerateRoute: AppRouter.onGenerateRoute,
      // Alerts sit above every screen, so a new SOS shows wherever the
      // dispatcher is (the old pop-up lived inside one screen's frame).
      builder:
          (context, child) => Stack(
            children: [if (child != null) child, const DispatchAlertOverlay()],
          ),
    );
  }
}

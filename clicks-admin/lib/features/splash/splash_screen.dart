import 'package:flutter/material.dart';
import '../../core/api/dio_helper.dart';
import '../../core/helper/assets_manager.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/session/dispatch_session.dart';
import '../main/dispatch_notification_overlay.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/notifications/admin_notification_service.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  @override
  void initState() {
    super.initState();
    _boot();
  }

  Future<void> _boot() async {
    await Future.delayed(const Duration(milliseconds: 500));
    if (!mounted) return;

    final token = CacheHelper.getAuthToken();
    if (token == null || token.isEmpty) {
      _go(Routes.login);
      return;
    }

    // DioHelper renews an expired token by itself and signs out (to the login
    // screen) only when the refresh token is refused.
    final res = await DioHelper.getData(url: EndPoints.me);
    if (!mounted) return;
    if (res.statusCode == 401 || res.statusCode == 403) {
      await CacheHelper.clear();
      if (!mounted) return;
      _go(Routes.login);
      return;
    }
    if (DioHelper.isOk(res) && res.data is Map) {
      final user = (res.data as Map)['user'];
      if (user is Map) {
        await CacheHelper.setUserProfile(
          user.map((k, v) => MapEntry(k.toString(), v)),
        );
      }
    }
    // Offline: carry on with the stored profile; the session reconnects.
    final role = AdminRoles.currentRole();
    if (!AdminRoles.canUseApp(role)) {
      await CacheHelper.clear();
      if (!mounted) return;
      _go(Routes.login);
      return;
    }
    if (AdminRoles.isOpsRole(role)) await DispatchSession.instance.start();
    if (!mounted) return;
    _go(AdminRoles.homePathForRole(role));

    // A notification tapped while the app was closed.
    final pending = AdminNotificationService.instance.pendingOpen;
    if (pending != null) {
      AdminNotificationService.instance.pendingOpen = null;
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => openAlertPayload(pending),
      );
    }
  }

  void _go(String route) {
    Navigator.of(context).pushNamedAndRemoveUntil(route, (_) => false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.surface,
      body: Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 32),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Image.asset(
                AssetsManager.brandLogo,
                height: 34,
                fit: BoxFit.contain,
              ),
              const SizedBox(height: 28),
              Text(
                'Sanad Admin',
                style: AdminTypography.body.copyWith(
                  color: AppColors.muted,
                  letterSpacing: 0.5,
                ),
              ),
              const SizedBox(height: 32),
              const SizedBox(
                width: 28,
                height: 28,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: AppColors.primary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

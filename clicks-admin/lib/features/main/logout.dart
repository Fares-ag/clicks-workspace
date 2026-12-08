import 'package:flutter/material.dart';

import '../../core/helper/app_navigator.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/routing/routes.dart';
import '../../core/session/dispatch_session.dart';

/// Asks, then signs out: live alerts stop, the remembered data is cleared
/// and the sign-in page opens.
Future<void> confirmLogout(BuildContext context) async {
  final ok = await showDialog<bool>(
    context: context,
    builder:
        (ctx) => AlertDialog(
          title: const Text('Log out?'),
          content: const Text(
            'This phone will stop receiving SOS and booking alerts until you sign in again.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Log out'),
            ),
          ],
        ),
  );
  if (ok != true) return;
  await DispatchSession.instance.stop();
  await CacheHelper.clear();
  navigatorKey.currentState?.pushNamedAndRemoveUntil(
    Routes.login,
    (_) => false,
  );
}

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'admin_api.dart';

/// Round photo, or initials when there is none (or it does not load).
class AdminAvatar extends StatelessWidget {
  const AdminAvatar({super.key, required this.admin, this.size = 44});
  final Map<String, dynamic> admin;
  final double size;

  @override
  Widget build(BuildContext context) {
    final url = adminPhotoUrl(admin);
    final initials = Center(
      child: Text(
        adminInitials(admin),
        style: AdminTypography.body.copyWith(
          color: AppColors.primary,
          fontWeight: FontWeight.w700,
          fontSize: size * 0.36,
        ),
      ),
    );
    return Container(
      width: size,
      height: size,
      clipBehavior: Clip.antiAlias,
      decoration: const BoxDecoration(
        shape: BoxShape.circle,
        color: AppColors.primaryTint,
      ),
      child:
          url == null
              ? initials
              : Image.network(
                url,
                fit: BoxFit.cover,
                cacheWidth: (size * 3).round(),
                errorBuilder: (_, __, ___) => initials,
              ),
    );
  }
}

/// Asks, then switches an admin on or off. Returns the new state when the
/// server took it, or null.
Future<bool?> setAdminActive(
  BuildContext context,
  Map<String, dynamic> admin,
  bool active,
) async {
  final id = (admin['_id'] ?? admin['id'])?.toString() ?? '';
  if (id.isEmpty) return null;
  final name = adminName(admin);
  final self = id == currentAdminId();
  final ok = await confirmAction(
    context,
    title: active ? 'Activate $name?' : 'Deactivate $name?',
    message:
        active
            ? '$name will be able to sign in again.'
            : self
            ? 'This is your own account. You will be signed out and will not '
                'be able to sign in again until another admin activates you.'
            : '$name will be signed out and will not be able to sign in '
                'until activated again.',
    confirm: active ? 'Activate' : 'Deactivate',
    danger: !active,
  );
  if (!ok || !context.mounted) return null;
  final res = await DioHelper.putData(
    url: AdminApi.status(id),
    data: {'isActive': active},
  );
  if (!context.mounted) return null;
  final done = reportResult(
    context,
    res,
    success: active ? '$name activated' : '$name deactivated',
  );
  return done ? active : null;
}

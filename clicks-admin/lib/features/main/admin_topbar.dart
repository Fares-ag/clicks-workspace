import 'package:flutter/material.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/navigation/admin_nav_config.dart';
import '../../core/session/dispatch_session.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';

class AdminTopBar extends StatelessWidget implements PreferredSizeWidget {
  const AdminTopBar({
    super.key,
    required this.currentPath,
    required this.role,
    required this.userName,
    this.onMenuTap,
    this.onBack,
    this.onSosTap,
    this.actions,
  });

  final String currentPath;
  final String? role;
  final String userName;
  final VoidCallback? onMenuTap;
  final VoidCallback? onBack;

  /// Shortcut to the SOS Inbox, shown with the open SOS count.
  final VoidCallback? onSosTap;
  final List<Widget>? actions;

  @override
  Size get preferredSize => const Size.fromHeight(64);

  String get _initials {
    final parts = userName.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty || userName.isEmpty) return 'A';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      elevation: 0,
      child: Container(
        height: 64,
        decoration: const BoxDecoration(
          border: Border(bottom: BorderSide(color: AppColors.border)),
        ),
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        child: Row(
          children: [
            if (onBack != null)
              IconButton(
                icon: const Icon(Icons.arrow_back_rounded),
                tooltip: 'Back',
                onPressed: onBack,
              )
            else if (onMenuTap != null)
              IconButton(
                icon: const Icon(Icons.menu_rounded),
                tooltip: 'Menu',
                onPressed: onMenuTap,
              ),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // The frame keeps the top bar when the page changes: the
                  // old name fades out, then the new one fades in (never
                  // both at once, which read as a smudge).
                  AnimatedSwitcher(
                    duration: const Duration(milliseconds: 240),
                    switchInCurve: const Interval(
                      0.45,
                      1,
                      curve: Curves.easeOut,
                    ),
                    switchOutCurve: const Interval(
                      0.55,
                      1,
                      curve: Curves.easeIn,
                    ),
                    layoutBuilder:
                        (current, previous) => Stack(
                          alignment: Alignment.centerLeft,
                          children: [...previous, if (current != null) current],
                        ),
                    child: Text(
                      titleForPath(currentPath),
                      key: ValueKey(titleForPath(currentPath)),
                      style: AdminTypography.heading,
                    ),
                  ),
                  Text(
                    // "Job Dispatcher · Egypt" for a login in several
                    // countries.
                    StaffCountries.withCountry(AdminRoles.displayName(role)),
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
            if (actions != null) ...actions!,
            if (onSosTap != null)
              ValueListenableBuilder<DispatchCounts>(
                valueListenable: DispatchSession.instance.counts,
                builder:
                    (context, counts, _) =>
                        _SosButton(count: counts.sos, onTap: onSosTap!),
              ),
            if (MediaQuery.sizeOf(context).width >= 600) ...[
              const SizedBox(width: AppSpacing.sm),
              _UserChip(initials: _initials, userName: userName, role: role),
            ],
          ],
        ),
      ),
    );
  }
}

class _SosButton extends StatelessWidget {
  const _SosButton({required this.count, required this.onTap});
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final active = count > 0;
    return Padding(
      padding: const EdgeInsets.only(left: AppSpacing.sm),
      child: Material(
        color: active ? AppColors.primary : AppColors.pageBackground,
        borderRadius: BorderRadius.circular(999),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(999),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: active ? AppColors.primary : AppColors.border,
              ),
            ),
            child: Text(
              active ? 'SOS $count' : 'SOS',
              style: AdminTypography.caption.copyWith(
                fontWeight: FontWeight.w700,
                color: active ? Colors.white : AppColors.textMuted,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _UserChip extends StatelessWidget {
  const _UserChip({
    required this.initials,
    required this.userName,
    required this.role,
  });

  final String initials;
  final String userName;
  final String? role;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: AppColors.pageBackground,
        borderRadius: BorderRadius.circular(AppRadii.lg),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          CircleAvatar(
            radius: 16,
            backgroundColor: AppColors.navHighlight,
            child: Text(
              initials,
              style: AdminTypography.caption.copyWith(
                color: AppColors.primary,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Text(
            userName.isEmpty ? 'Admin' : userName,
            style: AdminTypography.caption.copyWith(
              fontWeight: FontWeight.w600,
              color: AppColors.textPrimary,
            ),
          ),
        ],
      ),
    );
  }
}

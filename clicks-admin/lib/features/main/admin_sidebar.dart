import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/helper/assets_manager.dart';
import '../../core/navigation/admin_nav_config.dart';
import '../../core/session/dispatch_session.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/components/primary_button.dart';

class AdminSidebar extends StatefulWidget {
  const AdminSidebar({
    super.key,
    required this.currentPath,
    required this.role,
    required this.onNavigate,
    required this.onLogout,
    this.isDrawer = false,
  });

  final String currentPath;
  final String? role;
  final ValueChanged<String> onNavigate;
  final VoidCallback onLogout;
  final bool isDrawer;

  static const sidebarWidth = 292.0;

  @override
  State<AdminSidebar> createState() => _AdminSidebarState();
}

class _AdminSidebarState extends State<AdminSidebar> {
  /// Open groups, kept while the app runs (the website keeps them too).
  static final Set<String> _open = {'dispatch'};

  bool _isActive(String path) =>
      widget.currentPath == path || widget.currentPath.startsWith('$path/');

  @override
  void initState() {
    super.initState();
    // The group holding the page on screen is always open.
    for (final s in kAdminNavSections) {
      if (s.items.any((i) => _isActive(i.path))) _open.add(s.id);
    }
  }

  @override
  Widget build(BuildContext context) {
    final sections = AdminRoles.filterNavSections(
      kAdminNavSections,
      widget.role,
    );
    // One group only (the support role): no headings needed.
    final flat = sections.where((s) => s.label != null).length <= 1;

    return Material(
      elevation: widget.isDrawer ? 16 : 0,
      shadowColor: const Color(0x2E101828),
      child: Container(
        width: AdminSidebar.sidebarWidth,
        decoration: AppDecorations.sidebar(),
        child: Column(
          children: [
            Container(
              height: 104,
              alignment: Alignment.center,
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
              decoration: const BoxDecoration(
                border: Border(bottom: BorderSide(color: AppColors.border)),
              ),
              child: GestureDetector(
                onTap:
                    () => widget.onNavigate(
                      AdminRoles.homePathForRole(widget.role),
                    ),
                child: Image.asset(
                  AssetsManager.brandLogo,
                  height: 24,
                  fit: BoxFit.contain,
                ),
              ),
            ),
            Expanded(
              child: ValueListenableBuilder<DispatchCounts>(
                valueListenable: DispatchSession.instance.counts,
                builder:
                    (context, counts, _) => ListView(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      children: [
                        for (final section in sections) ...[
                          if (section.label != null && !flat)
                            _GroupHeader(
                              label: section.label!,
                              open: _open.contains(section.id),
                              count: section.items.fold<int>(
                                0,
                                (sum, i) => sum + counts.badgeFor(i.badge),
                              ),
                              onTap:
                                  () => setState(() {
                                    if (!_open.remove(section.id)) {
                                      _open.add(section.id);
                                    }
                                  }),
                            ),
                          if (section.label == null ||
                              flat ||
                              _open.contains(section.id))
                            for (final item in section.items)
                              _NavTile(
                                item: item,
                                active: _isActive(item.path),
                                badgeCount: counts.badgeFor(item.badge),
                                onTap: () => widget.onNavigate(item.path),
                              ),
                        ],
                      ],
                    ),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(
                20,
                0,
                20,
                20 + MediaQuery.paddingOf(context).bottom,
              ),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.pageBackground,
                  borderRadius: BorderRadius.circular(AppRadii.lg),
                  border: Border.all(color: AppColors.border),
                ),
                child: PrimaryButton(
                  label: 'Logout',
                  outlined: true,
                  onPressed: widget.onLogout,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _GroupHeader extends StatelessWidget {
  const _GroupHeader({
    required this.label,
    required this.open,
    required this.count,
    required this.onTap,
  });

  final String label;
  final bool open;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(AppRadii.md),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(AppSpacing.md, 14, AppSpacing.sm, 6),
        child: Row(
          children: [
            Expanded(
              child: Text(
                label.toUpperCase(),
                style: AdminTypography.caption.copyWith(
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.8,
                  color: AppColors.textMuted,
                ),
              ),
            ),
            if (count > 0 && !open)
              Container(
                margin: const EdgeInsets.only(right: 6),
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: AppColors.danger,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  count > 99 ? '99+' : '$count',
                  style: AdminTypography.caption.copyWith(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                    fontSize: 11,
                    height: 1,
                  ),
                ),
              ),
            AnimatedRotation(
              turns: open ? 0.5 : 0,
              duration: const Duration(milliseconds: 180),
              child: const Icon(
                Icons.expand_more,
                size: 20,
                color: AppColors.textMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NavTile extends StatefulWidget {
  const _NavTile({
    required this.item,
    required this.active,
    required this.badgeCount,
    required this.onTap,
  });

  final AdminNavItem item;
  final bool active;
  final int badgeCount;
  final VoidCallback onTap;

  @override
  State<_NavTile> createState() => _NavTileState();
}

class _NavTileState extends State<_NavTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final active = widget.active;
    Color bg = Colors.transparent;
    if (active) {
      bg = AppColors.navHighlight;
    } else if (_hovered) {
      bg = AppColors.selection;
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.xs),
      child: MouseRegion(
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: bg,
          borderRadius: BorderRadius.circular(AppRadii.md),
          child: InkWell(
            onTap: widget.onTap,
            borderRadius: BorderRadius.circular(AppRadii.md),
            hoverColor: Colors.transparent,
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: 10,
              ),
              child: Row(
                children: [
                  SvgPicture.asset(
                    widget.item.iconAsset,
                    width: 22,
                    height: 22,
                    colorFilter: ColorFilter.mode(
                      active || _hovered
                          ? AppColors.primary
                          : AppColors.textMuted,
                      BlendMode.srcIn,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Text(
                      widget.item.label,
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w500,
                        color:
                            active || _hovered
                                ? AppColors.primary
                                : AppColors.textMuted,
                      ),
                    ),
                  ),
                  if (widget.badgeCount > 0)
                    Container(
                      constraints: const BoxConstraints(minWidth: 20),
                      height: 20,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      decoration: BoxDecoration(
                        color: AppColors.danger,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        widget.badgeCount > 99 ? '99+' : '${widget.badgeCount}',
                        style: AdminTypography.caption.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                          fontSize: 11,
                          height: 1,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/components/app_list.dart';
import '../../core/navigation/admin_nav_config.dart';
import '../../core/routing/routes.dart';
import '../../core/session/dispatch_session.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

/// One button of the bottom tab bar.
class AdminTab {
  const AdminTab({
    required this.label,
    required this.svg,
    required this.path,
    this.badge,
  });

  final String label;
  final String svg;
  final String path;

  /// Which live count shows on it (DispatchCounts.badgeFor).
  final String? badge;
}

const _icons = 'assets/icons/nav';

/// The pages a dispatcher lives on, in the order of the chosen design.
const _mainTabs = <AdminTab>[
  AdminTab(label: 'Home', svg: '$_icons/house.svg', path: '/dashboard'),
  AdminTab(
    label: 'SOS',
    svg: '$_icons/siren.svg',
    path: Routes.sos,
    badge: 'sos',
  ),
  AdminTab(label: 'Jobs', svg: '$_icons/briefcase.svg', path: Routes.jobs),
  AdminTab(label: 'Map', svg: '$_icons/map.svg', path: Routes.liveMap),
];

const moreTab = AdminTab(
  label: 'More',
  svg: '$_icons/layout-grid.svg',
  path: Routes.more,
);

/// Short names for the pages of a role that has none of the main tabs
/// (the Mobile Support Specialist).
const _shortLabels = <String, String>{
  '/onboarding': 'Onboarding',
  '/support-tickets': 'Tickets',
};

/// The tabs this role sees: the main pages it may open, then More. A role
/// that may open none of them gets its own pages as tabs.
List<AdminTab> tabsForRole(String? role) {
  final main = [
    for (final t in _mainTabs)
      if (AdminRoles.canAccessPath(role, t.path)) t,
  ];
  if (main.length < 2) {
    final own = AdminRoles.filterNavItems(kAdminNavItems, role);
    main
      ..clear()
      ..addAll([
        for (final item in own.take(4))
          AdminTab(
            label: _shortLabels[item.path] ?? item.label,
            svg: item.iconAsset,
            path: item.path,
            badge: item.badge,
          ),
      ]);
  }
  return [...main, moreTab];
}

/// The tab a page belongs to: its own tab, else More (every other page is
/// opened from More).
String tabPathFor(String path, List<AdminTab> tabs) {
  final p = path.split('?').first;
  for (final t in tabs) {
    if (t.path == Routes.more) continue;
    if (p == t.path || p.startsWith('${t.path}/')) return t.path;
  }
  return Routes.more;
}

/// The pages under More for this role (every menu page that is not a tab).
List<AdminNavSection> moreSectionsForRole(String? role) {
  final tabs = {for (final t in tabsForRole(role)) t.path};
  return [
    for (final s in AdminRoles.filterNavSections(kAdminNavSections, role))
      if (s.items.any((i) => !tabs.contains(i.path)))
        AdminNavSection(
          id: s.id,
          label: s.label,
          items: [
            for (final i in s.items)
              if (!tabs.contains(i.path)) i,
          ],
        ),
  ];
}

/// The bottom tab bar (the chosen design, version 1). It shows on the menu
/// pages and on details pages, and stays still while a details page slides
/// over or away: both pages hold it under the same [Hero] tag, and a hero
/// flying to where it already is does not move.
class AdminTabBar extends StatelessWidget {
  const AdminTabBar({
    super.key,
    required this.currentPath,
    required this.role,
    required this.onSelect,
  });

  final String currentPath;
  final String? role;
  final ValueChanged<String> onSelect;

  static const heroTag = 'sanad-admin-tab-bar';

  /// Height above the phone's own bottom edge.
  static const barHeight = 58.0;

  @override
  Widget build(BuildContext context) {
    final tabs = tabsForRole(role);
    final active = tabPathFor(currentPath, tabs);
    final more = moreSectionsForRole(role);
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Hero(
      tag: heroTag,
      child: Material(
        color: Colors.white,
        child: Container(
          height: barHeight + bottom,
          padding: EdgeInsets.only(bottom: bottom),
          decoration: const BoxDecoration(
            border: Border(top: BorderSide(color: Color(0xFFE5E7EB))),
          ),
          child: ValueListenableBuilder<DispatchCounts>(
            valueListenable: DispatchSession.instance.counts,
            builder: (context, counts, _) {
              int countFor(AdminTab t) {
                if (t.path != Routes.more) return counts.badgeFor(t.badge);
                // More shows what waits on the pages inside it.
                var n = 0;
                for (final s in more) {
                  for (final i in s.items) {
                    n += counts.badgeFor(i.badge);
                  }
                }
                return n;
              }

              return Row(
                children: [
                  for (final t in tabs)
                    Expanded(
                      child: _TabButton(
                        tab: t,
                        active: t.path == active,
                        count: countFor(t),
                        onTap: () => onSelect(t.path),
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({
    required this.tab,
    required this.active,
    required this.count,
    required this.onTap,
  });

  final AdminTab tab;
  final bool active;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = active ? AppColors.primary : AppColors.greyText;
    return Semantics(
      button: true,
      selected: active,
      label: count > 0 ? '${tab.label}, $count waiting' : tab.label,
      excludeSemantics: true,
      child: InkResponse(
        onTap: onTap,
        radius: 36,
        highlightShape: BoxShape.circle,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 160),
                  child: SvgPicture.asset(
                    tab.svg,
                    key: ValueKey(active),
                    width: 25,
                    height: 25,
                    colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
                  ),
                ),
                if (count > 0)
                  Positioned(
                    top: -5,
                    left: 15,
                    child: CountBadge(count, ring: true),
                  ),
              ],
            ),
            const SizedBox(height: 3),
            Text(
              tab.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AdminTypography.caption.copyWith(
                fontSize: 11.5,
                height: 1.2,
                fontWeight: FontWeight.w600,
                color: color,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

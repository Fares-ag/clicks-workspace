import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/navigation/admin_nav_config.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

/// The small grey line above the page name: the role, and on the Dashboard
/// today's date too ("Super Admin · Friday 5 Dec", design version 7).
String headerRoleLine(String role, {required bool dated, DateTime? now}) =>
    dated
        ? '$role · ${DateFormat('EEEE d MMM').format(now ?? DateTime.now())}'
        : role;

/// The top of a tab page (the chosen design, version 1): the role in small
/// grey words (with the country, for a login in several: "Job Dispatcher ·
/// Egypt"), the page name large and bold under it, buttons at the right.
class AdminLargeHeader extends StatelessWidget {
  const AdminLargeHeader({
    super.key,
    required this.currentPath,
    required this.role,
    this.actions = const [],
    this.showRole = true,
  });

  /// The page whose role line carries today's date.
  static const datedPath = '/dashboard';

  final String currentPath;
  final String? role;
  final List<Widget> actions;
  final bool showRole;

  @override
  Widget build(BuildContext context) {
    final title = titleForPath(currentPath);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 12, 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (showRole)
                  _RoleLine(
                    role: StaffCountries.withCountry(
                      AdminRoles.displayName(role),
                    ),
                    dated: currentPath == datedPath,
                  ),
                // The frame keeps the header when the page changes: the old
                // name fades out, then the new one fades in (never both at
                // once, which read as a smudge).
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 240),
                  switchInCurve: const Interval(0.45, 1, curve: Curves.easeOut),
                  switchOutCurve: const Interval(0.55, 1, curve: Curves.easeIn),
                  layoutBuilder:
                      (current, previous) => Stack(
                        alignment: Alignment.centerLeft,
                        children: [...previous, if (current != null) current],
                      ),
                  child: Text(
                    title,
                    key: ValueKey(title),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AdminTypography.pageTitle.copyWith(
                      fontSize: 30,
                      height: 1.2,
                      letterSpacing: -0.4,
                      fontWeight: FontWeight.w700,
                      color: const Color(0xFF111827),
                    ),
                  ),
                ),
              ],
            ),
          ),
          for (final a in actions)
            Padding(
              padding: const EdgeInsets.only(left: 8, bottom: 2),
              child: a,
            ),
        ],
      ),
    );
  }
}

/// The role line. With the date, it turns the page at midnight on its own
/// (dispatch runs through the night with the app open).
class _RoleLine extends StatefulWidget {
  const _RoleLine({required this.role, required this.dated});

  final String role;
  final bool dated;

  @override
  State<_RoleLine> createState() => _RoleLineState();
}

class _RoleLineState extends State<_RoleLine> {
  Timer? _midnight;

  @override
  void initState() {
    super.initState();
    _schedule();
  }

  @override
  void didUpdateWidget(_RoleLine oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.dated != widget.dated) _schedule();
  }

  void _schedule() {
    _midnight?.cancel();
    _midnight = null;
    if (!widget.dated) return;
    final now = DateTime.now();
    final next = DateTime(now.year, now.month, now.day + 1);
    // A second past midnight, so the new day has surely begun.
    _midnight = Timer(next.difference(now) + const Duration(seconds: 1), () {
      if (!mounted) return;
      setState(() {});
      _schedule();
    });
  }

  @override
  void dispose() {
    _midnight?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Text(
      headerRoleLine(widget.role, dated: widget.dated),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: AdminTypography.body.copyWith(
        fontSize: 13.5,
        height: 1.3,
        fontWeight: FontWeight.w500,
        color: AppColors.greyText,
      ),
    );
  }
}

/// The top of a details page: a red "‹ Jobs" back button (the page under
/// it), the page name in the middle, buttons at the right.
class AdminNavBar extends StatelessWidget {
  const AdminNavBar({
    super.key,
    required this.title,
    required this.backLabel,
    required this.onBack,
    this.actions = const [],
  });

  final String title;
  final String backLabel;
  final VoidCallback onBack;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    // NavigationToolbar centres the title when it fits between the back
    // button and the buttons at the right, and moves it aside when not, so
    // the two never overlap.
    return SizedBox(
      height: 52,
      child: NavigationToolbar(
        middleSpacing: 8,
        middle: Text(
          title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          textAlign: TextAlign.center,
          style: AdminTypography.body.copyWith(
            fontSize: 17,
            height: 1.2,
            fontWeight: FontWeight.w700,
            color: const Color(0xFF111827),
          ),
        ),
        leading: Semantics(
          button: true,
          label: 'Back to $backLabel',
          onTap: onBack,
          excludeSemantics: true,
          child: InkWell(
            onTap: onBack,
            borderRadius: BorderRadius.circular(12),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 48, maxWidth: 124),
              child: Padding(
                padding: const EdgeInsets.only(left: 6, right: 8),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.chevron_left_rounded,
                      size: 32,
                      color: AppColors.primary,
                    ),
                    Flexible(
                      child: Text(
                        backLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AdminTypography.body.copyWith(
                          fontSize: 16.5,
                          height: 1.2,
                          color: AppColors.primary,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        trailing:
            actions.isEmpty
                ? null
                : Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: Row(mainAxisSize: MainAxisSize.min, children: actions),
                ),
      ),
    );
  }
}

/// A round button for a header: white with a dark icon, or red with a
/// white one for the page's main action ("+" for a new lead).
class HeaderButton extends StatelessWidget {
  const HeaderButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.primary = false,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onPressed;
  final bool primary;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: primary ? AppColors.primary : Colors.white,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onPressed,
          child: SizedBox(
            width: 42,
            height: 42,
            child: Icon(
              icon,
              size: 24,
              color: primary ? Colors.white : const Color(0xFF111827),
            ),
          ),
        ),
      ),
    );
  }
}

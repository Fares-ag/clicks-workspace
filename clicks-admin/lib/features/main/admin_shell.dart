import 'package:flutter/material.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/helper/app_navigator.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/navigation/admin_nav_config.dart';
import '../../core/routing/routes.dart';
import '../../core/session/dispatch_session.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'admin_header.dart';
import 'admin_sidebar.dart';
import 'admin_tab_bar.dart';
import 'admin_topbar.dart';
import 'logout.dart';
import 'main_frame.dart';

/// Page frame (the chosen design, version 1, on a phone): a large title on
/// tab pages, a "‹ Back" bar on details pages, the bottom tab bar, and the
/// "no connection" strip. A wide screen (a tablet) keeps the website's side
/// menu and top bar.
///
/// The frame does not own the live connection: that belongs to
/// [DispatchSession], so changing screens cannot cut live updates.
class AdminShell extends StatefulWidget {
  const AdminShell({
    super.key,
    required this.currentPath,
    required this.child,
    this.topBarActions,
    this.showTopBar = true,
    this.showTabBar = true,
    this.onSwitchPage,
    this.onPageAdded,
  });

  final String currentPath;
  final Widget child;
  final List<Widget>? topBarActions;

  /// False on forms: they draw their own header.
  final bool showTopBar;

  /// False on forms: a tab tap would throw away what was typed.
  final bool showTabBar;

  /// Set by the frame that holds the menu pages: a tab or menu tap changes
  /// the page inside it instead of opening a new screen.
  final void Function(String path)? onSwitchPage;

  /// Set by the frame: after a header button's form closes, the page under
  /// it reloads (a new lead shows in the list).
  final VoidCallback? onPageAdded;

  /// From this width (a tablet) the side menu shows instead of the tab bar.
  static const wideBreakpoint = 900.0;

  @override
  State<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends State<AdminShell> {
  Map<String, dynamic>? get _user => CacheHelper.getUserProfileSync();

  /// The role in the country the app works in.
  String? get _role => AdminRoles.currentRole();
  String get _userName {
    final u = _user;
    if (u == null) return '';
    final name = '${u['firstName'] ?? ''} ${u['lastName'] ?? ''}'.trim();
    return name.isNotEmpty ? name : (u['email']?.toString() ?? '');
  }

  void _navigate(String path) {
    if (widget.currentPath == path) return;
    final switchPage = widget.onSwitchPage;
    if (switchPage != null) {
      switchPage(path);
    } else {
      openMenuPage(path);
    }
  }

  /// The name on a details page's back button: the page under it.
  String _backLabel() {
    final below = routeHistory.below(ModalRoute.of(context));
    String? path;
    if (below is MainFrameRoute) {
      path = below.frameKey.currentState?.currentPath ?? below.settings.name;
    } else {
      path = below?.settings.name;
    }
    if (path == null) return 'Back';
    final p = path.split('?').first;
    // A tab page goes by its tab's short name ("‹ Jobs", not the website's
    // "Job Management"); any other page by its title when that is short.
    for (final t in tabsForRole(_role)) {
      if (t.path == p) return t.label;
    }
    final title = titleForPath(p);
    return title.length > 12 ? 'Back' : title;
  }

  /// The page's main "add" button, in the header (it was a floating button
  /// that covered the top card's buttons).
  List<Widget> _headerActions(String path) {
    if (path == Routes.jobs || path == Routes.leads) {
      return [
        HeaderButton(
          icon: Icons.add_rounded,
          tooltip: 'Add New Lead',
          primary: true,
          onPressed: () async {
            await Navigator.of(context).pushNamed(Routes.leadNew);
            widget.onPageAdded?.call();
          },
        ),
      ];
    }
    return const [];
  }

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final wide = width >= AdminShell.wideBreakpoint;
    final canPop = Navigator.of(context).canPop();
    final path = widget.currentPath;
    final role = _role;

    // Android Back on a menu page: a page opened from More goes back to
    // More, any other page to the role's home page; only Back on the home
    // page leaves the app.
    final home = AdminRoles.homePathForRole(role);
    final tabs = tabsForRole(role);
    String? backTo;
    if (!canPop && path != home) {
      final isTab = tabs.any((t) => t.path == path);
      backTo = !wide && !isTab ? Routes.more : home;
    }

    Widget? header;
    if (wide) {
      if (widget.showTopBar) {
        header = AdminTopBar(
          currentPath: path,
          role: role,
          userName: _userName,
          onBack: canPop ? () => Navigator.of(context).maybePop() : null,
          onSosTap:
              path == Routes.sos || !AdminRoles.isOpsRole(role)
                  ? null
                  : () => _navigate(Routes.sos),
          actions: widget.topBarActions,
        );
      }
    } else if (!widget.showTopBar) {
      header = null;
    } else if (canPop) {
      header = AdminNavBar(
        title: titleForPath(path),
        backLabel: _backLabel(),
        onBack: () => Navigator.of(context).maybePop(),
        actions: widget.topBarActions ?? const [],
      );
    } else if (path != Routes.liveMap) {
      // The Live Map fills the page; every other tab page gets the title.
      header = AdminLargeHeader(
        currentPath: path,
        role: role,
        showRole: path != Routes.more,
        actions: [...?widget.topBarActions, ..._headerActions(path)],
      );
    }

    return PopScope(
      canPop: backTo == null,
      onPopInvokedWithResult: (didPop, _) {
        // Only when this shell held Back itself. On a form page the form's
        // guard holds it and decides; going home here as well emptied the
        // navigator (a red error screen).
        if (didPop || backTo == null) return;
        _navigate(backTo);
      },
      child: Scaffold(
        backgroundColor: AppColors.pageBackground,
        bottomNavigationBar:
            !wide && widget.showTabBar
                ? AdminTabBar(
                  currentPath: path,
                  role: role,
                  onSelect: _navigate,
                )
                : null,
        body: SafeArea(
          bottom: false,
          child: Row(
            children: [
              if (wide)
                AdminSidebar(
                  currentPath: path,
                  role: role,
                  onNavigate: _navigate,
                  onLogout: () => confirmLogout(context),
                ),
              Expanded(
                child: Column(
                  children: [
                    if (header != null) header,
                    const _ConnectionStrip(),
                    Expanded(child: widget.child),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ConnectionStrip extends StatelessWidget {
  const _ConnectionStrip();

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<bool>(
      valueListenable: DispatchSession.instance.connected,
      builder: (context, ok, _) {
        if (ok) return const SizedBox.shrink();
        return Container(
          width: double.infinity,
          margin: const EdgeInsets.fromLTRB(16, 2, 16, 6),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: const Color(0xFFFFF7E6),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Row(
            children: [
              const Icon(
                Icons.wifi_off_rounded,
                size: 16,
                color: Color(0xFF7C4A03),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Reconnecting… lists may be out of date.',
                  style: AdminTypography.caption.copyWith(
                    fontSize: 13,
                    color: const Color(0xFF7C4A03),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

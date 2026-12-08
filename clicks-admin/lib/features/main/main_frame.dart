import 'package:flutter/material.dart';

import '../../core/helper/app_navigator.dart';
import '../../core/navigation/admin_nav_config.dart';
import '../../core/routing/app_router.dart';
import '../../core/routing/routes.dart';
import 'admin_shell.dart';

/// True for a page reached from the tab bar or More (no search part).
bool isMenuPath(String path) =>
    path == Routes.more || kAdminNavItems.any((i) => i.path == path);

/// The route that holds the menu pages. They share one frame: the top bar
/// and the menu stay put and only the page under them changes, so moving
/// between menu pages feels like one screen rather than a new one each time.
class MainFrameRoute extends MaterialPageRoute<void> {
  MainFrameRoute(String path) : this._(path, GlobalKey<MainFrameState>());

  MainFrameRoute._(String path, GlobalKey<MainFrameState> key)
    : frameKey = key,
      super(
        settings: RouteSettings(name: path),
        builder: (_) => MainFrame(key: key, initialPath: path),
      );

  final GlobalKey<MainFrameState> frameKey;
}

/// Opens a menu page from anywhere (an alert, the SOS button on a details
/// page): closes the pages on top of the frame and changes the page in it.
/// With no frame open, starts one.
void openMenuPage(String path) {
  final nav = navigatorKey.currentState;
  if (nav == null) return;
  MainFrameRoute? frame;
  if (isMenuPath(path)) {
    nav.popUntil((r) {
      if (r is MainFrameRoute) {
        frame = r;
        return true;
      }
      return r.isFirst;
    });
  }
  final state = frame?.frameKey.currentState;
  if (state != null) {
    state.switchTo(path);
    return;
  }
  nav.pushNamedAndRemoveUntil(path, (_) => false);
}

class MainFrame extends StatefulWidget {
  const MainFrame({super.key, required this.initialPath});

  final String initialPath;

  /// Tests put plain pages here instead of the real ones.
  @visibleForTesting
  static Widget Function(String path)? debugPageFor;

  @override
  State<MainFrame> createState() => MainFrameState();
}

class MainFrameState extends State<MainFrame>
    with SingleTickerProviderStateMixin {
  // The old page fades out quickly, then the new one is built (while the
  // area is empty, so building it never shows as a stutter) and fades in.
  static const _fadeOut = Duration(milliseconds: 110);
  static const _fadeIn = Duration(milliseconds: 220);

  /// The page asked for: the menu and the title show it at once.
  late String _target = widget.initialPath;

  /// The page drawn under the top bar.
  late String _shown = widget.initialPath;

  /// True while the new page fades in (it also rises a few pixels).
  bool _entering = false;

  /// Changes when the page is built afresh (after a header button's form).
  int _generation = 0;

  late final AnimationController _fade = AnimationController(
    vsync: this,
    value: 1,
  );

  String get currentPath => _target;

  Future<void> switchTo(String path) async {
    if (path == _target) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _target = path;
      _entering = path == _shown;
    });
    if (path == _shown) {
      // Back to the page that was fading out: bring it straight back.
      await _run(1, _fadeIn);
      return;
    }
    if (!await _run(0, _fadeOut)) return;
    if (!mounted || _target != path) return;
    setState(() {
      _shown = path;
      _entering = true;
    });
    await _run(1, _fadeIn);
  }

  /// Builds the page on screen afresh, so it loads again (it shows what it
  /// remembered at once, then the new answer).
  void reloadPage() {
    if (mounted) setState(() => _generation++);
  }

  /// False when a newer change took over part way.
  Future<bool> _run(double to, Duration d) async {
    try {
      await _fade
          .animateTo(
            to,
            duration: d,
            curve: to == 0 ? Curves.easeIn : Curves.easeOutCubic,
          )
          .orCancel;
      return true;
    } on TickerCanceled {
      return false;
    }
  }

  @override
  void dispose() {
    _fade.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AdminShell(
      currentPath: _target,
      onSwitchPage: switchTo,
      onPageAdded: reloadPage,
      child: ClipRect(
        child: AnimatedBuilder(
          animation: _fade,
          child: KeyedSubtree(
            key: ValueKey('$_shown#$_generation'),
            child: (MainFrame.debugPageFor ?? AppRouter.menuPage)(_shown),
          ),
          builder: (context, page) {
            final v = _fade.value;
            return IgnorePointer(
              // No taps on a page that is leaving.
              ignoring: !_entering && v < 1,
              child: Opacity(
                opacity: v,
                child: Transform.translate(
                  offset: Offset(0, _entering ? (1 - v) * 12 : 0),
                  child: page,
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

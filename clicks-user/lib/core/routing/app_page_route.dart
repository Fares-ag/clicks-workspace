import 'package:flutter/material.dart';

import 'app_motion.dart';

/// Push/pop transition for secondary pages and the sign-in flow.
///
/// A quiet shared-axis move: the page fades in while travelling a few pixels
/// along the reading direction, and the page underneath eases the other way.
/// It used to be a 3% slide with the page already 92% opaque on its first
/// frame, which read as a hard cut followed by a nudge.
///
/// The travel is in pixels, not a fraction of the width, so it is the same
/// small distance on a phone and a tablet. It mirrors in RTL and is removed
/// altogether under reduced motion, leaving a short crossfade.
class AppPageRoute<T> extends PageRouteBuilder<T> {
  AppPageRoute({
    required Widget page,
    super.settings,
    super.fullscreenDialog,
    this.travels = true,
  }) : super(
          opaque: true,
          barrierDismissible: false,
          pageBuilder: (context, animation, secondaryAnimation) => page,
          transitionsBuilder: _transition,
          transitionDuration: AppMotion.page,
          reverseTransitionDuration: AppMotion.pageReverse,
        );

  /// Home is the canvas everything else sits on: it fades, it never
  /// travels. Coming back to it from the live job is the reverse of how the
  /// live job opened.
  AppPageRoute.fade({
    required Widget page,
    RouteSettings? settings,
  }) : this(page: page, settings: settings, travels: false);

  /// False for a plain crossfade with no movement.
  final bool travels;

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    if (!travels) {
      return FadeTransition(
        opacity: CurvedAnimation(
          parent: animation,
          curve: AppMotion.enter,
          reverseCurve: AppMotion.exit,
        ),
        child: child,
      );
    }
    return super.buildTransitions(context, animation, secondaryAnimation, child);
  }

  @override
  Duration get transitionDuration => AppMotion.of(AppMotion.page);

  @override
  Duration get reverseTransitionDuration => AppMotion.of(AppMotion.pageReverse);

  static Widget _transition(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final entering = CurvedAnimation(
      parent: animation,
      curve: AppMotion.enter,
      reverseCurve: AppMotion.exit,
    );
    if (AppMotion.reduced) {
      return FadeTransition(opacity: entering, child: child);
    }
    final covered = CurvedAnimation(
      parent: secondaryAnimation,
      curve: AppMotion.enter,
      reverseCurve: AppMotion.exit,
    );
    final sign = Directionality.of(context) == TextDirection.rtl ? -1.0 : 1.0;
    return FadeTransition(
      opacity: entering,
      child: AnimatedBuilder(
        animation: Listenable.merge([entering, covered]),
        builder: (context, child) {
          final dx = sign *
              (AppMotion.pageShift * (1 - entering.value) -
                  AppMotion.pageShift * 0.5 * covered.value);
          return Transform.translate(offset: Offset(dx, 0), child: child);
        },
        child: child,
      ),
    );
  }
}

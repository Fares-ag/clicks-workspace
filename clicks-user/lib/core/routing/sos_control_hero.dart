import 'package:flutter/material.dart';

/// The SOS control is one object: the button on Home and the countdown ring
/// on the waiting phase are the same thing in two states.
///
/// Wrapping both in this makes the button travel to where the ring sits and
/// turn into it while the live-job screen fades in, so the tap *becomes* the
/// waiting state instead of being answered by a new page. Going back plays
/// the same move in reverse.
///
/// It changes nothing at rest: a Hero draws its child exactly where it was.
class SosControlHero extends StatelessWidget {
  const SosControlHero({super.key, required this.child});

  final Widget child;

  static const String tag = 'live-job.sos-control';

  @override
  Widget build(BuildContext context) {
    return Hero(
      tag: tag,
      flightShuttleBuilder: _shuttle,
      child: child,
    );
  }

  /// Both states are drawn during the flight and cross-fade, so the button
  /// does not snap into a ring on the first frame.
  static Widget _shuttle(
    BuildContext flightContext,
    Animation<double> animation,
    HeroFlightDirection direction,
    BuildContext fromHeroContext,
    BuildContext toHeroContext,
  ) {
    final from = (fromHeroContext.widget as Hero).child;
    final to = (toHeroContext.widget as Hero).child;
    // The route animation runs 0→1 on a push and 1→0 on a pop.
    final pushing = direction == HeroFlightDirection.push;
    final Animation<double> fromOpacity =
        pushing ? ReverseAnimation(animation) : animation;
    final Animation<double> toOpacity =
        pushing ? animation : ReverseAnimation(animation);

    Widget fitted(BuildContext heroContext, Widget hero) {
      return InheritedTheme.captureAll(
        heroContext,
        FittedBox(fit: BoxFit.contain, child: hero),
      );
    }

    // Outside any Scaffold while in flight: without a Material, text falls
    // back to the debug style.
    return Material(
      type: MaterialType.transparency,
      child: Stack(
        fit: StackFit.expand,
        children: [
          FadeTransition(
            opacity: fromOpacity,
            child: fitted(fromHeroContext, from),
          ),
          FadeTransition(
            opacity: toOpacity,
            child: fitted(toHeroContext, to),
          ),
        ],
      ),
    );
  }
}

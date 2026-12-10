import 'package:flutter/material.dart';

import 'app_motion.dart';

/// Crossfades whatever it is given whenever the child's key changes.
///
/// Used where a spinner hands over to loaded content, and where a number
/// changes in place: the old one dissolves into the new one instead of being
/// cut. A child with the same key is simply updated, with no animation.
class ContentSwitcher extends StatelessWidget {
  const ContentSwitcher({
    super.key,
    required this.child,
    this.alignment = Alignment.topCenter,
  });

  final Widget child;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: AppMotion.of(AppMotion.content),
      switchInCurve: AppMotion.enter,
      switchOutCurve: AppMotion.exit,
      layoutBuilder: (current, previous) => Stack(
        alignment: alignment,
        children: [...previous, if (current != null) current],
      ),
      child: child,
    );
  }
}

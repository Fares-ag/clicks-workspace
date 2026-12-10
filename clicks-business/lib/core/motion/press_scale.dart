import 'package:flutter/material.dart';

import 'app_motion.dart';

/// Press feedback: the control shrinks a touch the moment a finger lands on
/// it, and springs back when the finger leaves.
///
/// It reacts on pointer-DOWN, not on release: the point is to answer the
/// touch before the action happens. It watches raw pointer events through a
/// [Listener], so it never competes with the child's own tap handling, and it
/// can wrap any existing button or card without changing how it works or
/// looks at rest.
class PressScale extends StatefulWidget {
  const PressScale({
    super.key,
    required this.child,
    this.enabled = true,
    this.scale = AppMotion.pressScale,
  });

  final Widget child;
  final bool enabled;
  final double scale;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;

  void _set(bool down) {
    if (!widget.enabled || _down == down || !mounted) return;
    setState(() => _down = down);
  }

  @override
  Widget build(BuildContext context) {
    final pressed = _down && widget.enabled;
    return Listener(
      onPointerDown: (_) => _set(true),
      onPointerUp: (_) => _set(false),
      onPointerCancel: (_) => _set(false),
      child: AnimatedScale(
        scale: pressed && !AppMotion.reduced ? widget.scale : 1,
        // Fast in so it tracks the finger, slower out so the release settles.
        duration: pressed ? AppMotion.pressIn : AppMotion.pressOut,
        curve: pressed ? Curves.easeOut : AppMotion.enter,
        child: widget.child,
      ),
    );
  }
}

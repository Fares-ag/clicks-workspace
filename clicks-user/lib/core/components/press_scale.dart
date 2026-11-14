import 'package:clicks_user/core/routing/app_motion.dart';
import 'package:flutter/material.dart';

/// Press feedback: the control shrinks a touch the moment a finger lands on
/// it, and springs back when the finger leaves.
///
/// It reacts on pointer-DOWN, not on release — the point is to answer the
/// touch before the action happens. It watches raw pointer events through a
/// [Listener], so it never competes with the child's own tap handling, and it
/// can wrap any existing button without changing how that button works or
/// looks at rest.
///
/// Give [onTap] only when the child has no tap handler of its own.
class PressScale extends StatefulWidget {
  const PressScale({
    super.key,
    required this.child,
    this.onTap,
    this.enabled = true,
    this.scale = AppMotion.pressScale,
  });

  final Widget child;
  final VoidCallback? onTap;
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
    Widget child = AnimatedScale(
      scale: pressed && !AppMotion.reduced ? widget.scale : 1,
      // Fast in so it tracks the finger, slower out so the release settles.
      duration: pressed ? AppMotion.pressIn : AppMotion.pressOut,
      curve: pressed ? Curves.easeOut : AppMotion.enter,
      child: widget.child,
    );
    if (widget.onTap != null) {
      // Default hit testing on purpose: a round button stays round to touch.
      child = GestureDetector(
        onTap: widget.enabled ? widget.onTap : null,
        child: child,
      );
    }
    return Listener(
      onPointerDown: (_) => _set(true),
      onPointerUp: (_) => _set(false),
      onPointerCancel: (_) => _set(false),
      child: child,
    );
  }
}

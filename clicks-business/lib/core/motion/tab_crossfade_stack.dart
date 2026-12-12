import 'package:flutter/material.dart';

import 'app_motion.dart';

/// An [IndexedStack] that crossfades.
///
/// Like IndexedStack, every child stays mounted, so each tab keeps its scroll
/// offset and state and is never rebuilt by a tap. The only difference is the
/// change itself: the tab being left and the tab being opened are both drawn
/// for [AppMotion.tab] and dissolve into each other. Nothing slides.
///
/// Under reduced motion the change is instant, exactly as IndexedStack.
class TabCrossfadeStack extends StatefulWidget {
  const TabCrossfadeStack({
    super.key,
    required this.index,
    required this.children,
  });

  final int index;
  final List<Widget> children;

  @override
  State<TabCrossfadeStack> createState() => _TabCrossfadeStackState();
}

class _TabCrossfadeStackState extends State<TabCrossfadeStack>
    with SingleTickerProviderStateMixin {
  // Made in initState, not lazily: a lazy controller first touched in
  // dispose() (Home closed before any tab change, e.g. Log out from the
  // dashboard) would be created on a widget that is already leaving.
  late final AnimationController _controller;

  /// The tab being left while a change is in flight, otherwise null.
  int? _leaving;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: AppMotion.tab,
      value: 1,
    )..addStatusListener(_onStatus);
  }

  void _onStatus(AnimationStatus status) {
    if (status == AnimationStatus.completed && _leaving != null && mounted) {
      setState(() => _leaving = null);
    }
  }

  @override
  void didUpdateWidget(TabCrossfadeStack oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.index == widget.index) return;
    if (AppMotion.reduced) {
      _leaving = null;
      _controller.value = 1;
      return;
    }
    // A tap during a fade just starts the next one from where things are.
    _leaving = oldWidget.index;
    _controller.forward(from: 0);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final current = widget.index;
    final leaving = _leaving;
    return Stack(
      fit: StackFit.expand,
      children: [
        for (var i = 0; i < widget.children.length; i++)
          _tab(i, current, leaving),
      ],
    );
  }

  Widget _tab(int i, int current, int? leaving) {
    final isCurrent = i == current;
    final isLeaving = leaving != null && i == leaving;

    // Children paint in list order, so whichever of the two tabs sits later
    // in the list is the one on top; that is the one that fades: in if it is
    // the tab being opened, out if it is the tab being left.
    Animation<double> opacity = kAlwaysCompleteAnimation;
    if (leaving != null) {
      if (isCurrent && current > leaving) {
        opacity = _controller.drive(CurveTween(curve: AppMotion.enter));
      } else if (isLeaving && leaving > current) {
        opacity = ReverseAnimation(
          _controller.drive(CurveTween(curve: AppMotion.enter)),
        );
      }
    }

    final visible = isCurrent || isLeaving;
    return Offstage(
      key: ValueKey<int>(i),
      offstage: !visible,
      child: TickerMode(
        enabled: visible,
        child: IgnorePointer(
          // Only the tab being opened takes touches, from its first frame.
          ignoring: !isCurrent,
          child: ExcludeFocus(
            excluding: !isCurrent,
            child: FadeTransition(opacity: opacity, child: widget.children[i]),
          ),
        ),
      ),
    );
  }
}

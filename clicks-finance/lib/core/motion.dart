import 'package:flutter/material.dart';

/// Timings and curves for every change on screen, in one place: the same
/// values as the customer, technician and business apps, so the apps feel
/// like one product. Everything is movement and fading only, and all of it
/// becomes an instant change when the phone asks for reduced motion.
class Motion {
  Motion._();

  /// Home / Requests / More.
  static const tab = Duration(milliseconds: 150);

  /// How far a page travels while it fades in, in logical pixels.
  static const pageShift = 18.0;

  /// Loaded content replacing a spinner, a figure changing in place.
  static const content = Duration(milliseconds: 200);

  /// Cards and rows arriving on a page, one after the other.
  static const enter = Duration(milliseconds: 260);
  static const enterStep = Duration(milliseconds: 40);
  static const enterRise = 12.0;

  /// A bar filling to its share.
  static const fill = Duration(milliseconds: 520);

  /// Finger down on a button or a card.
  static const pressScale = 0.97;
  static const pressIn = Duration(milliseconds: 90);
  static const pressOut = Duration(milliseconds: 180);

  static const easeOut = Curves.easeOutCubic;
  static const easeIn = Curves.easeInCubic;

  /// The phone's "remove animations" setting.
  static bool get reduced => WidgetsBinding.instance.platformDispatcher.accessibilityFeatures.disableAnimations;

  static Duration of(Duration d) => reduced ? Duration.zero : d;
}

/// Press feedback: the control shrinks a touch the moment a finger lands on
/// it and settles back when the finger leaves. It listens to raw pointers,
/// so it never competes with the child's own tap handling.
class PressScale extends StatefulWidget {
  const PressScale({super.key, required this.child, this.enabled = true, this.scale = Motion.pressScale});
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
        scale: pressed && !Motion.reduced ? widget.scale : 1,
        duration: pressed ? Motion.pressIn : Motion.pressOut,
        curve: pressed ? Curves.easeOut : Motion.easeOut,
        child: widget.child,
      ),
    );
  }
}

/// Crossfades its child whenever the child's key changes: a spinner hands
/// over to the content, a figure dissolves into the new one.
class ContentSwitcher extends StatelessWidget {
  const ContentSwitcher({super.key, required this.child, this.alignment = AlignmentDirectional.topStart});
  final Widget child;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: Motion.of(Motion.content),
    switchInCurve: Motion.easeOut,
    switchOutCurve: Motion.easeIn,
    layoutBuilder: (current, previous) => Stack(alignment: alignment, children: [...previous, ?current]),
    child: child,
  );
}

/// Fades in while rising a few pixels, once, when first shown. [index] sets
/// its turn, so the cards of a page arrive one after the other.
class Enter extends StatefulWidget {
  const Enter({super.key, required this.child, this.index = 0});
  final Widget child;
  final int index;

  @override
  State<Enter> createState() => _EnterState();
}

class _EnterState extends State<Enter> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: Motion.enter);
  late final Animation<double> _a = CurvedAnimation(parent: _c, curve: Motion.easeOut);

  @override
  void initState() {
    super.initState();
    if (Motion.reduced) {
      _c.value = 1;
      return;
    }
    final wait = Motion.enterStep * widget.index.clamp(0, 8);
    if (wait == Duration.zero) {
      _c.forward();
    } else {
      Future<void>.delayed(wait, () {
        if (mounted) _c.forward();
      });
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
    opacity: _a,
    child: AnimatedBuilder(
      animation: _a,
      builder: (context, child) => Transform.translate(offset: Offset(0, Motion.enterRise * (1 - _a.value)), child: child),
      child: widget.child,
    ),
  );
}

/// An [IndexedStack] that crossfades. Every tab stays mounted and keeps its
/// place; only the change itself differs: the tab being left and the tab
/// being opened dissolve into each other. Nothing slides.
class TabCrossfadeStack extends StatefulWidget {
  const TabCrossfadeStack({super.key, required this.index, required this.children});
  final int index;
  final List<Widget> children;

  @override
  State<TabCrossfadeStack> createState() => _TabCrossfadeStackState();
}

class _TabCrossfadeStackState extends State<TabCrossfadeStack> with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  int? _leaving;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(vsync: this, duration: Motion.tab, value: 1)..addStatusListener(_onStatus);
  }

  void _onStatus(AnimationStatus status) {
    if (status == AnimationStatus.completed && _leaving != null && mounted) setState(() => _leaving = null);
  }

  @override
  void didUpdateWidget(TabCrossfadeStack oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.index == widget.index) return;
    if (Motion.reduced) {
      _leaving = null;
      _controller.value = 1;
      return;
    }
    _leaving = oldWidget.index;
    _controller.forward(from: 0);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [for (var i = 0; i < widget.children.length; i++) _tab(i, widget.index, _leaving)],
  );

  Widget _tab(int i, int current, int? leaving) {
    final isCurrent = i == current;
    final isLeaving = leaving != null && i == leaving;
    // Children paint in order, so the later of the two tabs is on top and is
    // the one that fades: in if it is being opened, out if it is being left.
    Animation<double> opacity = kAlwaysCompleteAnimation;
    if (leaving != null) {
      if (isCurrent && current > leaving) {
        opacity = _controller.drive(CurveTween(curve: Motion.easeOut));
      } else if (isLeaving && leaving > current) {
        opacity = ReverseAnimation(_controller.drive(CurveTween(curve: Motion.easeOut)));
      }
    }
    final visible = isCurrent || isLeaving;
    return Offstage(
      key: ValueKey<int>(i),
      offstage: !visible,
      child: TickerMode(
        enabled: visible,
        child: IgnorePointer(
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

/// Every page opened on top of the tabs: it fades in while travelling a few
/// pixels along the reading direction, and the page underneath eases the
/// other way. Mirrors in Arabic; a plain fade under reduced motion.
class SanadPageTransitions extends PageTransitionsBuilder {
  const SanadPageTransitions();

  @override
  Widget buildTransitions<T>(PageRoute<T> route, BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation, Widget child) {
    final entering = CurvedAnimation(parent: animation, curve: Motion.easeOut, reverseCurve: Motion.easeIn);
    if (Motion.reduced) return FadeTransition(opacity: entering, child: child);
    final covered = CurvedAnimation(parent: secondaryAnimation, curve: Motion.easeOut, reverseCurve: Motion.easeIn);
    final sign = Directionality.of(context) == TextDirection.rtl ? -1.0 : 1.0;
    return FadeTransition(
      opacity: entering,
      child: AnimatedBuilder(
        animation: Listenable.merge([entering, covered]),
        builder: (context, child) {
          final dx = sign * (Motion.pageShift * (1 - entering.value) - Motion.pageShift * 0.5 * covered.value);
          return Transform.translate(offset: Offset(dx, 0), child: child);
        },
        child: child,
      ),
    );
  }
}

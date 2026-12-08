import 'package:flutter/material.dart';

/// How a details page (a job, a lead, a technician …) opens over the page
/// it came from: it slides in from the right while the page behind moves a
/// little left and dims, and Back reverses it. Quicker than Android's
/// default (450 ms), which also slid the whole frame for every menu tap.
class SanadPageTransitionsBuilder extends PageTransitionsBuilder {
  const SanadPageTransitionsBuilder();

  @override
  Duration get transitionDuration => const Duration(milliseconds: 300);

  @override
  Duration get reverseTransitionDuration => const Duration(milliseconds: 250);

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    return _SlideOver(
      animation: animation,
      secondaryAnimation: secondaryAnimation,
      child: child,
    );
  }
}

class _SlideOver extends StatefulWidget {
  const _SlideOver({
    required this.animation,
    required this.secondaryAnimation,
    required this.child,
  });

  final Animation<double> animation;
  final Animation<double> secondaryAnimation;
  final Widget child;

  @override
  State<_SlideOver> createState() => _SlideOverState();
}

class _SlideOverState extends State<_SlideOver> {
  // Eases out both ways: the page starts moving at once on open and on Back.
  late CurvedAnimation _in;
  late CurvedAnimation _under;

  static final _inOffset = Tween(begin: const Offset(1, 0), end: Offset.zero);
  static final _underOffset = Tween(
    begin: Offset.zero,
    end: const Offset(-0.25, 0),
  );
  static final _shade = DecorationTween(
    begin: const BoxDecoration(color: Color(0x00101828)),
    end: const BoxDecoration(color: Color(0x1A101828)),
  );

  CurvedAnimation _curve(Animation<double> a) => CurvedAnimation(
    parent: a,
    curve: Curves.easeOutCubic,
    reverseCurve: Curves.easeInCubic,
  );

  @override
  void initState() {
    super.initState();
    _in = _curve(widget.animation);
    _under = _curve(widget.secondaryAnimation);
  }

  @override
  void didUpdateWidget(_SlideOver old) {
    super.didUpdateWidget(old);
    if (old.animation != widget.animation) {
      _in.dispose();
      _in = _curve(widget.animation);
    }
    if (old.secondaryAnimation != widget.secondaryAnimation) {
      _under.dispose();
      _under = _curve(widget.secondaryAnimation);
    }
  }

  @override
  void dispose() {
    _in.dispose();
    _under.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SlideTransition(
      position: _inOffset.animate(_in),
      child: SlideTransition(
        position: _underOffset.animate(_under),
        child: DecoratedBoxTransition(
          position: DecorationPosition.foreground,
          decoration: _shade.animate(_under),
          child: widget.child,
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';

/// A piece of identity that survives a change of phase on the live-job
/// screen — the technician, for one.
///
/// When the phase changes and both the old and the new phase contain a
/// [LiveShared] with the same [tag], that element is not faded out and back
/// in with the rest of the screen: it travels from where it was to where it
/// now sits. The customer keeps their eye on one thing while everything
/// around it changes.
///
/// It is inert at rest and outside the live-job screen: the child is drawn
/// exactly where and how it always was.
class LiveShared extends StatefulWidget {
  const LiveShared({super.key, required this.tag, required this.child});

  final Object tag;
  final Widget child;

  /// The assigned technician's photo.
  static const String technician = 'live-job.technician';

  @override
  State<LiveShared> createState() => LiveSharedState();
}

class LiveSharedState extends State<LiveShared> {
  LiveSharedScope? _scope;

  /// True while a copy of this element is in flight.
  final ValueNotifier<bool> hidden = ValueNotifier<bool>(false);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final scope = LiveSharedScope.maybeOf(context);
    if (!identical(scope, _scope)) {
      _scope?.host.unregisterShared(_scope!.layerId, this);
      _scope = scope;
      scope?.host.registerShared(scope.layerId, this);
    }
  }

  @override
  void dispose() {
    _scope?.host.unregisterShared(_scope!.layerId, this);
    hidden.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<bool>(
      valueListenable: hidden,
      // Opacity 1 adds no layer and changes nothing; 0 keeps the space.
      builder: (context, isHidden, child) =>
          Opacity(opacity: isHidden ? 0 : 1, child: child),
      child: widget.child,
    );
  }
}

/// Implemented by the live-job screen.
abstract class LiveSharedHost {
  void registerShared(int layerId, LiveSharedState element);
  void unregisterShared(int layerId, LiveSharedState element);
}

/// Tells the [LiveShared] widgets of one phase which phase they belong to.
class LiveSharedScope extends InheritedWidget {
  const LiveSharedScope({
    super.key,
    required this.host,
    required this.layerId,
    required super.child,
  });

  final LiveSharedHost host;
  final int layerId;

  static LiveSharedScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<LiveSharedScope>();

  @override
  bool updateShouldNotify(LiveSharedScope oldWidget) =>
      !identical(host, oldWidget.host) || layerId != oldWidget.layerId;
}

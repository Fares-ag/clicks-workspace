import 'package:clicks_user/features/home/finding_technician_screen.dart';
import 'package:clicks_user/features/home/in_call_screen.dart';
import 'package:clicks_user/features/home/job_in_progress_screen.dart';
import 'package:clicks_user/features/home/payment_hold_screen.dart';
import 'package:clicks_user/features/home/technician_tracking_screen.dart';
import 'package:clicks_user/features/home/timer_sos_screen.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'app_motion.dart';
import 'live_shared.dart';
import 'routes.dart';

/// The live rescue is ONE screen.
///
/// Waiting, in call, finding a technician, tracking, job in progress and
/// payment used to be seven routes pushed one over the other; every status
/// change turned a page. They are now phases of a single route. The route
/// names and their arguments are unchanged — session resume, notifications
/// and every `context.offNamed(Routes.x)` in the app keep working — but
/// asking for a live route while this screen is on top changes the phase in
/// place instead of pushing.
///
/// Each phase is the screen widget that existed before, untouched, so a still
/// of any phase is pixel-for-pixel what it was.
class LiveJobPhases {
  LiveJobPhases._();

  static const Set<String> names = {
    Routes.timerSos,
    Routes.inCall,
    Routes.findingTechnician,
    Routes.technicianTracking,
    Routes.jobInProgress,
    Routes.paymentHold,
    Routes.serviceWaiting,
  };

  static bool isLive(String? name) => name != null && names.contains(name);

  /// Phases drawn by the platform (the map). They are never faded or scaled
  /// themselves — see [_LiveJobShellState._layer].
  static bool hasPlatformView(String name) => name == Routes.technicianTracking;

  /// Tests swap the real screens (which need the socket, the cubits and the
  /// map) for stand-ins, to exercise the shell on its own.
  @visibleForTesting
  static Widget Function(String name, Object? arguments)? debugBuildOverride;

  /// The screen for [name], built from the same arguments the named route
  /// has always taken.
  static Widget build(String name, Object? arguments) {
    final override = debugBuildOverride;
    if (override != null) return override(name, arguments);
    switch (name) {
      case Routes.timerSos:
        final args = arguments;
        return TimerSosScreen(
          isEmergency:
              args is Map ? args['isEmergency'] as bool? ?? true : true,
          serviceType: args is Map ? args['serviceType'] as String? : null,
          serviceLabel: args is Map ? args['serviceLabel'] as String? : null,
        );
      case Routes.inCall:
        return InCallWithDispatcherScreen();
      case Routes.findingTechnician:
        return FindingTechnicianScreen(args: arguments as FindingTechnicianArgs);
      case Routes.technicianTracking:
        return TechnicianTrackingScreen(args: arguments as TrackingArgs);
      case Routes.jobInProgress:
        return JobInProgressScreen(args: arguments as JobProgressArgs);
      case Routes.paymentHold:
        return PaymentHoldScreen(args: arguments as PaymentHoldArgs);
      case Routes.serviceWaiting:
        return ServiceWaitingScreen(args: arguments as ServiceWaitingArgs);
    }
    throw ArgumentError.value(name, 'name', 'not a live job phase');
  }
}

/// Opens (and leaves) the live-job screen with a plain fade. No slide: the
/// SOS control flies from Home into the waiting ring (a Hero), and a slide
/// underneath it would fight that.
class LiveJobShellRoute<T> extends PageRouteBuilder<T> {
  LiveJobShellRoute({required Widget shell, super.settings})
      : super(
          opaque: true,
          pageBuilder: (context, animation, secondaryAnimation) => shell,
          transitionsBuilder: (context, animation, secondaryAnimation, child) {
            return FadeTransition(
              opacity: CurvedAnimation(
                parent: animation,
                curve: AppMotion.enter,
                reverseCurve: AppMotion.exit,
              ),
              child: child,
            );
          },
          transitionDuration: AppMotion.shell,
          reverseTransitionDuration: AppMotion.shellReverse,
        );

  @override
  Duration get transitionDuration => AppMotion.of(AppMotion.shell);

  @override
  Duration get reverseTransitionDuration =>
      AppMotion.of(AppMotion.shellReverse);
}

class LiveJobShell extends StatefulWidget {
  const LiveJobShell({
    super.key,
    required this.initialPhase,
    this.initialArguments,
    this.wrap,
  });

  final String initialPhase;
  final Object? initialArguments;

  /// Applied to every phase (the router's responsive wrapper).
  final Widget Function(Widget screen)? wrap;

  static final List<_LiveJobShellState> _mounted = <_LiveJobShellState>[];

  /// Change phase in place when the live-job screen is the route on top.
  ///
  /// Returns false — and does nothing — when [routeName] is not a live phase
  /// or no live-job screen is on top; the caller then navigates as it always
  /// did. [navigator] is the navigator the caller would have pushed on.
  static bool switchPhase(
    NavigatorState navigator,
    String routeName,
    Object? arguments,
  ) {
    if (!LiveJobPhases.isLive(routeName)) return false;
    for (final shell in _mounted.reversed) {
      if (!shell.mounted) continue;
      final route = ModalRoute.of(shell.context);
      if (route == null || !route.isCurrent) continue;
      if (route.navigator != navigator) continue;
      shell._switchTo(routeName, arguments);
      return true;
    }
    return false;
  }

  /// The phase currently shown by the live-job screen on top, if any.
  @visibleForTesting
  static String? get currentPhase {
    for (final shell in _mounted.reversed) {
      if (shell.mounted) return shell._layers.last.name;
    }
    return null;
  }

  @override
  State<LiveJobShell> createState() => _LiveJobShellState();
}

class _PhaseLayer {
  _PhaseLayer({
    required this.id,
    required this.name,
    required this.child,
    required this.controller,
  });

  final int id;
  final String name;
  final Widget child;

  /// On the phase's own box, inside any scale applied while it arrives, so
  /// positions measured against it are the positions at rest.
  final GlobalKey boxKey = GlobalKey();

  /// 0 → 1 while this phase arrives. Stays at 1 afterwards.
  final AnimationController controller;

  late final Animation<double> arrive = CurvedAnimation(
    parent: controller,
    curve: AppMotion.enter,
  );
}

/// One shared element travelling between two phases.
class _Flight {
  _Flight({
    required this.from,
    required this.to,
    required this.fromChild,
    required this.toChild,
    required this.animation,
  });

  final Rect from;
  final Rect to;
  final Widget fromChild;
  final Widget toChild;
  final Animation<double> animation;
}

class _LiveJobShellState extends State<LiveJobShell>
    with TickerProviderStateMixin
    implements LiveSharedHost {
  /// Bottom to top in arrival order; the last one is the phase in charge.
  /// More than one only while a change is in flight.
  final List<_PhaseLayer> _layers = <_PhaseLayer>[];
  int _nextId = 0;

  /// Shared elements currently mounted, by phase.
  final Map<int, Set<LiveSharedState>> _shared = <int, Set<LiveSharedState>>{};
  final List<_Flight> _flights = <_Flight>[];

  @override
  void registerShared(int layerId, LiveSharedState element) {
    (_shared[layerId] ??= <LiveSharedState>{}).add(element);
  }

  @override
  void unregisterShared(int layerId, LiveSharedState element) {
    final set = _shared[layerId];
    if (set == null) return;
    set.remove(element);
    if (set.isEmpty) _shared.remove(layerId);
  }

  /// Where [element] sits on this screen when its phase is at rest.
  Rect? _restingRect(_PhaseLayer layer, LiveSharedState element) {
    if (!element.mounted) return null;
    final box = element.context.findRenderObject();
    final layerBox = layer.boxKey.currentContext?.findRenderObject();
    if (box is! RenderBox || layerBox is! RenderBox) return null;
    if (!box.attached || !box.hasSize || !layerBox.attached) return null;
    return box.localToGlobal(Offset.zero, ancestor: layerBox) & box.size;
  }

  /// Start a flight for every shared element present both in [departures]
  /// (measured before the change) and in the phase that was just laid out.
  void _launchFlights(
    _PhaseLayer layer,
    Map<Object, (Rect, LiveSharedState)> departures,
  ) {
    if (!mounted || !_layers.contains(layer) || departures.isEmpty) return;
    if (layer.controller.isCompleted) return;
    final arrivals = _shared[layer.id];
    if (arrivals == null) return;
    final flights = <_Flight>[];
    for (final arrival in arrivals) {
      final departure = departures[arrival.widget.tag];
      if (departure == null) continue;
      final to = _restingRect(layer, arrival);
      final source = departure.$2;
      if (to == null || !source.mounted) continue;
      flights.add(
        _Flight(
          from: departure.$1,
          to: to,
          fromChild: InheritedTheme.captureAll(
            source.context,
            source.widget.child,
          ),
          toChild: InheritedTheme.captureAll(
            arrival.context,
            arrival.widget.child,
          ),
          animation: layer.arrive,
        ),
      );
      source.hidden.value = true;
      arrival.hidden.value = true;
    }
    if (flights.isNotEmpty) setState(() => _flights.addAll(flights));
  }

  /// The change has landed: the travelling copies go, the real ones return.
  void _endFlights() {
    _flights.clear();
    for (final elements in _shared.values) {
      for (final element in elements) {
        if (element.mounted) element.hidden.value = false;
      }
    }
  }

  @override
  void initState() {
    super.initState();
    LiveJobShell._mounted.add(this);
    _layers.add(
      _newLayer(widget.initialPhase, widget.initialArguments)
        ..controller.value = 1,
    );
  }

  @override
  void dispose() {
    LiveJobShell._mounted.remove(this);
    for (final layer in _layers) {
      layer.controller.dispose();
    }
    super.dispose();
  }

  _PhaseLayer _newLayer(String name, Object? arguments) {
    final screen = LiveJobPhases.build(name, arguments);
    return _PhaseLayer(
      id: _nextId++,
      name: name,
      child: widget.wrap?.call(screen) ?? screen,
      controller: AnimationController(
        vsync: this,
        duration: AppMotion.of(AppMotion.phase),
      ),
    );
  }

  void _switchTo(String name, Object? arguments) {
    // Where the shared elements are now, before anything moves.
    final departures = <Object, (Rect, LiveSharedState)>{};
    if (!AppMotion.reduced) {
      final leaving = _layers.last;
      for (final element in _shared[leaving.id] ?? const <LiveSharedState>{}) {
        final rect = _restingRect(leaving, element);
        if (rect != null) departures[element.widget.tag] = (rect, element);
      }
    }

    final layer = _newLayer(name, arguments);
    setState(() => _layers.add(layer));
    if (departures.isNotEmpty) {
      // The new phase has to be laid out before we know where they land.
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => _launchFlights(layer, departures),
      );
    }
    // The new phase is live from its first frame; the one it replaces stays
    // mounted underneath only until the dissolve ends, exactly as a replaced
    // route used to. A further change arriving meanwhile simply stacks on
    // top — nothing waits for an animation to finish.
    layer.controller.forward().whenCompleteOrCancel(() {
      if (!mounted || !identical(_layers.last, layer)) return;
      final gone = _layers.sublist(0, _layers.length - 1);
      setState(() {
        _layers.removeRange(0, _layers.length - 1);
        _endFlights();
      });
      for (final old in gone) {
        old.controller.dispose();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    // Paint order. Arrival order, except that a map arriving goes in BENEATH
    // the phase it replaces (see [_layer]).
    final painted = <Widget>[];
    for (var i = 0; i < _layers.length; i++) {
      final built = _layer(i);
      if (i > 0 && LiveJobPhases.hasPlatformView(_layers[i].name)) {
        painted.insert(painted.length - 1, built);
      } else {
        painted.add(built);
      }
    }
    return Stack(
      fit: StackFit.expand,
      children: [
        ...painted,
        for (final flight in _flights) _flightWidget(flight),
      ],
    );
  }

  /// A shared element in transit: drawn above both phases, moving and
  /// resizing from its old place to its new one while its two states
  /// cross-fade. Transform and opacity only.
  Widget _flightWidget(_Flight flight) {
    Widget fitted(Widget child) =>
        FittedBox(fit: BoxFit.contain, child: child);
    return AnimatedBuilder(
      animation: flight.animation,
      builder: (context, child) {
        final rect = Rect.lerp(flight.from, flight.to, flight.animation.value)!;
        return Positioned.fromRect(rect: rect, child: child!);
      },
      child: IgnorePointer(
        child: Material(
          type: MaterialType.transparency,
          child: Stack(
            fit: StackFit.expand,
            children: [
              FadeTransition(
                opacity: ReverseAnimation(flight.animation),
                child: fitted(flight.fromChild),
              ),
              FadeTransition(
                opacity: flight.animation,
                child: fitted(flight.toChild),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// One phase in the stack.
  ///
  /// Normally the arriving phase sits on top and fades in, starting a hair
  /// smaller than its final size. The map phase is drawn by the platform,
  /// where opacity and scale are expensive and can flicker, so there the
  /// roles swap: the map goes in underneath at full strength and the phase it
  /// replaces fades away above it. Both read as the same dissolve.
  Widget _layer(int index) {
    final layer = _layers[index];
    final isTop = index == _layers.length - 1;
    final next = isTop ? null : _layers[index + 1];
    final revealsNext =
        next != null && LiveJobPhases.hasPlatformView(next.name);
    final arrivesUnderneath =
        index > 0 && LiveJobPhases.hasPlatformView(layer.name);

    Animation<double> opacity = kAlwaysCompleteAnimation;
    Animation<double> scale = kAlwaysCompleteAnimation;
    if (revealsNext) {
      opacity = ReverseAnimation(next.arrive);
    } else if (index > 0 && !arrivesUnderneath) {
      opacity = layer.arrive;
      scale = Tween<double>(begin: AppMotion.enterScale, end: 1)
          .animate(layer.arrive);
    }

    Widget child = FadeTransition(
      opacity: opacity,
      child: ScaleTransition(
        scale: scale,
        child: KeyedSubtree(
          key: layer.boxKey,
          child: LiveSharedScope(
            host: this,
            layerId: layer.id,
            child: layer.child,
          ),
        ),
      ),
    );
    // Only the phase in charge takes touches, focus and screen-reader focus.
    child = IgnorePointer(
      ignoring: !isTop,
      child: ExcludeSemantics(
        excluding: !isTop,
        child: ExcludeFocus(excluding: !isTop, child: child),
      ),
    );

    return KeyedSubtree(key: ValueKey<int>(layer.id), child: child);
  }
}

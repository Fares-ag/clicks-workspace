import 'dart:async';

import 'package:flutter/material.dart';

import '../widgets/ui.dart' show HqPage;
import 'api.dart';
import 'scope.dart';

typedef LiveLoad = Future<Object?> Function(Api api);
typedef LiveBuild = Widget Function(BuildContext context, Object? data, LiveState state);

/// Loads one server answer, keeps it fresh at the website's pace, and keeps
/// the last good answer on screen (and, with [keepAs], on the phone) when
/// the connection drops.
class Live extends StatefulWidget {
  const Live({super.key, required this.load, required this.builder, this.args, this.every, this.keepAs, this.skeleton, this.title});

  final LiveLoad load;
  final LiveBuild builder;

  /// When these change (period, country) the answer is loaded again.
  final Object? args;
  final Duration? every;
  final String? keepAs;
  final Widget? skeleton;

  /// For a whole screen: while there is nothing to show yet (or it failed),
  /// show the wait or the problem on a page with this title and a back arrow.
  final String? title;

  @override
  State<Live> createState() => LiveState();
}

class LiveState extends State<Live> with WidgetsBindingObserver {
  Object? data;
  ApiError? error;
  bool loading = false;

  /// When [data] came from the phone's saved copy, the time it was taken.
  DateTime? savedAt;
  DateTime? loadedAt;
  Timer? _timer;
  int _ticket = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _start();
  }

  Future<void> _start() async {
    final key = widget.keepAs;
    if (key != null) {
      final kept = await context.session.kept('$key:${widget.args}');
      if (kept != null && mounted && data == null) {
        setState(() {
          data = kept.data;
          savedAt = kept.at;
        });
      }
    }
    await reload();
    _arm();
  }

  void _arm() {
    _timer?.cancel();
    final every = widget.every;
    if (every != null) _timer = Timer.periodic(every, (_) => reload(quiet: true));
  }

  @override
  void didUpdateWidget(covariant Live oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.args != widget.args) {
      setState(() {
        data = null;
        savedAt = null;
      });
      reload();
    }
    if (oldWidget.every != widget.every) _arm();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      reload(quiet: true);
      _arm();
    } else if (state == AppLifecycleState.paused) {
      _timer?.cancel();
    }
  }

  Future<void> reload({bool quiet = false}) async {
    if (!mounted) return;
    final ticket = ++_ticket;
    if (!quiet) setState(() => loading = true);
    try {
      final res = await widget.load(context.api);
      if (!mounted || ticket != _ticket) return;
      setState(() {
        data = res;
        error = null;
        savedAt = null;
        loadedAt = DateTime.now();
        loading = false;
      });
      final key = widget.keepAs;
      if (key != null) context.session.keep('$key:${widget.args}', res);
    } on ApiError catch (e) {
      if (!mounted || ticket != _ticket) return;
      setState(() {
        error = e;
        loading = false;
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Widget child;
    if (data == null && error != null) {
      child = _Problem(error: error!, onRetry: reload, key: const ValueKey('problem'));
    } else if (data == null) {
      child = KeyedSubtree(key: const ValueKey('wait'), child: widget.skeleton ?? const _Wait());
    } else {
      child = KeyedSubtree(key: const ValueKey('data'), child: widget.builder(context, data, this));
    }
    final title = widget.title;
    if (title != null && data == null) {
      return HqPage(key: const ValueKey('page'), title: title, children: [child]);
    }
    return AnimatedSwitcher(duration: const Duration(milliseconds: 260), switchInCurve: Curves.easeOutCubic, child: child);
  }
}

class _Wait extends StatelessWidget {
  const _Wait();
  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.symmetric(vertical: 60),
    child: Center(child: SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 3))),
  );
}

class _Problem extends StatelessWidget {
  const _Problem({super.key, required this.error, required this.onRetry});
  final ApiError error;
  final Future<void> Function({bool quiet}) onRetry;

  @override
  Widget build(BuildContext context) {
    final offline = error.offline;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 12),
      child: Column(
        children: [
          Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(color: offline ? const Color(0xFFF2F4F7) : const Color(0xFFFEF3F2), borderRadius: BorderRadius.circular(20)),
            child: Icon(
              offline ? Icons.wifi_off_rounded : Icons.error_outline_rounded,
              size: 30,
              color: offline ? const Color(0xFF5B6472) : const Color(0xFFB42318),
            ),
          ),
          const SizedBox(height: 16),
          Text(offline ? 'No connection' : 'Could not load this', style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text(error.message, style: Theme.of(context).textTheme.bodySmall, textAlign: TextAlign.center),
          const SizedBox(height: 18),
          SizedBox(
            width: 180,
            child: FilledButton(onPressed: () => onRetry(), child: const Text('Try again')),
          ),
        ],
      ),
    );
  }
}

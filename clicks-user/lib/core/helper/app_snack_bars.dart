import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'app_context.dart';

enum SnackBarType { success, error, warning, info }

class SnackBarMessage {
  final String message;
  final SnackBarType type;
  final Duration? duration;

  SnackBarMessage({
    required this.message,
    required this.type,
    this.duration,
  });

  // Override equality operator to compare snack bar messages
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
          other is SnackBarMessage &&
              message == other.message &&
              type == other.type;

  @override
  int get hashCode => message.hashCode ^ type.hashCode;
}

/// App-wide messages ("Saved", "We couldn't send your SOS…").
///
/// They are drawn on the root overlay, above every route. They used to be
/// ordinary snack bars on the page's Scaffold, which sits *under* a modal
/// bottom sheet: an SOS refused while the vehicle sheet was open, a booking
/// error, a duplicate plate — the customer saw the spinner stop and nothing
/// else. A message shows at the top so it never covers the sheet's buttons.
class AppSnackBars {
  static const _defaultDuration = Duration(seconds: 3);

  static OverlayEntry? _entry;
  static Timer? _timer;
  static SnackBarMessage? _showing;

  /// The message on screen now, if any (for tests).
  static SnackBarMessage? get showing => _showing;

  /// Displays a success message
  static void successSnackBar(
      String message, {
        Duration duration = _defaultDuration,
        String? actionLabel,
        VoidCallback? onAction,
      }) {
    _show(
      SnackBarMessage(message: message, type: SnackBarType.success),
      duration: duration,
      actionLabel: actionLabel,
      onAction: onAction,
    );
  }

  /// Displays an error message
  static void errorSnackBar(
      String message, {
        Duration duration = _defaultDuration,
        String? actionLabel,
        VoidCallback? onAction,
      }) {
    _show(
      SnackBarMessage(message: message, type: SnackBarType.error),
      duration: duration,
      actionLabel: actionLabel,
      onAction: onAction,
    );
  }

  static void _show(
      SnackBarMessage message, {
        required Duration duration,
        String? actionLabel,
        VoidCallback? onAction,
      }) {
    if (message.message.trim().isEmpty) return;
    final overlay = AppContext.navigatorKey.currentState?.overlay;
    if (overlay == null) return;

    // The same message again (a double tap): keep it up, restart its clock.
    // A different one replaces it at once — the newest is what matters.
    _timer?.cancel();
    if (_showing != message || _entry == null) {
      _removeEntry();
      _showing = message;
      final entry = OverlayEntry(
        builder: (context) => _AppMessageBanner(
          message: message,
          actionLabel: actionLabel,
          onAction: onAction,
          onDismiss: clear,
        ),
      );
      _entry = entry;
      // Inserting during a build (a BlocListener firing in the same frame as
      // a route change) is not allowed; wait for the frame to finish.
      void insert() {
        if (_entry != entry || !overlay.mounted) return;
        overlay.insert(entry);
      }

      final phase = SchedulerBinding.instance.schedulerPhase;
      if (phase == SchedulerPhase.idle ||
          phase == SchedulerPhase.postFrameCallbacks) {
        insert();
      } else {
        WidgetsBinding.instance.addPostFrameCallback((_) => insert());
      }
    }
    _timer = Timer(message.duration ?? duration, clear);
  }

  static void _removeEntry() {
    final entry = _entry;
    _entry = null;
    if (entry != null && entry.mounted) entry.remove();
  }

  /// Removes the message on screen, if any.
  static void clear() {
    _timer?.cancel();
    _timer = null;
    _showing = null;
    _removeEntry();
  }

  static Color colorFor(SnackBarType type) {
    switch (type) {
      case SnackBarType.success:
        return Colors.green;
      case SnackBarType.error:
        return Colors.red;
      case SnackBarType.warning:
        return Colors.orange;
      case SnackBarType.info:
        return Colors.blue;
    }
  }
}

class _AppMessageBanner extends StatelessWidget {
  const _AppMessageBanner({
    required this.message,
    required this.onDismiss,
    this.actionLabel,
    this.onAction,
  });

  final SnackBarMessage message;
  final VoidCallback onDismiss;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top + 12;
    final hasAction = actionLabel != null && onAction != null;
    return Positioned(
      top: top,
      left: 16,
      right: 16,
      child: Semantics(
        liveRegion: true,
        container: true,
        child: Material(
          color: AppSnackBars.colorFor(message.type),
          elevation: 6,
          borderRadius: BorderRadius.circular(8),
          child: InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: onDismiss,
            child: Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(16, 12, 8, 12),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      message.message,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        height: 1.35,
                      ),
                    ),
                  ),
                  if (hasAction)
                    TextButton(
                      onPressed: () {
                        onDismiss();
                        onAction!();
                      },
                      style: TextButton.styleFrom(foregroundColor: Colors.white),
                      child: Text(actionLabel!),
                    )
                  else
                    const SizedBox(width: 8),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

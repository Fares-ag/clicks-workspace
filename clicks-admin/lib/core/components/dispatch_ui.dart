import 'package:dio/dio.dart';
import 'package:flutter/gestures.dart' show kTouchSlop;
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/dio_helper.dart';
import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';
import '../theme/app_decorations.dart';
import '../theme/app_spacing.dart';

void showToast(BuildContext context, String message, {bool error = false}) {
  final messenger = ScaffoldMessenger.maybeOf(context);
  if (messenger == null) return;
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: error ? AppColors.danger : null,
      ),
    );
}

/// Shows the server's answer: [success] when it worked, its message if not.
/// Returns true when it worked.
bool reportResult(
  BuildContext context,
  Response res, {
  String? success,
  String failure = 'That did not work',
}) {
  if (!context.mounted) return DioHelper.isOk(res);
  if (DioHelper.isOk(res)) {
    if (success != null) showToast(context, success);
    return true;
  }
  showToast(context, DioHelper.errorMessage(res) ?? failure, error: true);
  return false;
}

Future<void> callNumber(BuildContext context, String? phone) async {
  final p = (phone ?? '').replaceAll(RegExp(r'[^\d+]'), '');
  if (p.isEmpty) {
    showToast(context, 'No phone number on record', error: true);
    return;
  }
  final ok = await launchUrl(Uri(scheme: 'tel', path: p));
  if (!ok && context.mounted) {
    showToast(context, 'This phone cannot place calls', error: true);
  }
}

Future<void> openWhatsApp(
  BuildContext context,
  String? phone, {
  String? text,
}) async {
  final p = (phone ?? '').replaceAll(RegExp(r'\D'), '');
  if (p.isEmpty) {
    showToast(context, 'No phone number on record', error: true);
    return;
  }
  final uri = Uri.parse(
    'https://wa.me/$p${text == null ? '' : '?text=${Uri.encodeComponent(text)}'}',
  );
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    showToast(context, 'WhatsApp did not open', error: true);
  }
}

/// Opens Google Maps (or the phone's map app) on a point or a search.
Future<void> openMaps(
  BuildContext context, {
  double? lat,
  double? lng,
  String? query,
  String? url,
}) async {
  Uri? uri;
  if (url != null && url.startsWith('http')) {
    uri = Uri.parse(url);
  } else if (lat != null && lng != null) {
    uri = Uri.parse(
      'https://www.google.com/maps/search/?api=1&query=$lat,$lng',
    );
  } else if (query != null && query.trim().isNotEmpty) {
    final q = query.trim();
    uri =
        q.startsWith('http')
            ? Uri.parse(q)
            : Uri.parse(
              'https://www.google.com/maps/search/?api=1&query=${Uri.encodeComponent(q)}',
            );
  }
  if (uri == null) {
    showToast(context, 'No location on record', error: true);
    return;
  }
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    showToast(context, 'Maps did not open', error: true);
  }
}

Future<bool> confirmAction(
  BuildContext context, {
  required String title,
  String? message,
  String confirm = 'Confirm',
  String cancel = 'Back',
  bool danger = false,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder:
        (ctx) => AlertDialog(
          title: Text(title),
          content: message == null ? null : Text(message),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(cancel),
            ),
            FilledButton(
              style:
                  danger
                      ? FilledButton.styleFrom(
                        backgroundColor: AppColors.danger,
                      )
                      : null,
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(confirm),
            ),
          ],
        ),
  );
  return ok == true;
}

/// Asks before a form is left by the phone's back button, the header arrow
/// or Cancel, so a slip of the thumb does not throw away what was typed.
/// A save leaves with Navigator.pop, which does not ask.
///
/// A form nobody has touched yet (opened, then Back) is left without asking.
/// Any tap inside it counts as touching it: a text box, a list, a picker.
/// Scrolling does not, nor does the tap on the arrow or Cancel that leaves.
class LeaveFormGuard extends StatefulWidget {
  const LeaveFormGuard({super.key, required this.child});
  final Widget child;

  @override
  State<LeaveFormGuard> createState() => _LeaveFormGuardState();
}

class _LeaveFormGuardState extends State<LeaveFormGuard> {
  bool _asking = false;
  bool _touched = false;
  Offset? _downAt;

  void _pointerUp(PointerUpEvent e) {
    final down = _downAt;
    _downAt = null;
    if (_touched || down == null) return;
    if ((e.position - down).distance > kTouchSlop) return; // a scroll
    // Only after this tap has been handled: when it is the tap on the arrow
    // or Cancel, the leave check runs first and still sees an untouched form.
    WidgetsBinding.instance.addPostFrameCallback((_) => _touched = true);
    WidgetsBinding.instance.scheduleFrame();
  }

  Future<void> _ask() async {
    if (!_touched) {
      Navigator.of(context).pop();
      return;
    }
    if (_asking) return;
    _asking = true;
    final leave = await confirmAction(
      context,
      title: 'Leave this form?',
      message: 'What you entered here is not saved.',
      confirm: 'Leave',
      cancel: 'Stay',
      danger: true,
    );
    _asking = false;
    if (leave && mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _ask();
      },
      child: Listener(
        onPointerDown: (e) => _downAt = e.position,
        onPointerUp: _pointerUp,
        onPointerCancel: (_) => _downAt = null,
        child: widget.child,
      ),
    );
  }
}

/// Asks for a text (reason, note). Returns null when cancelled.
Future<String?> askText(
  BuildContext context, {
  required String title,
  required String label,
  String confirm = 'Save',
  bool required = true,
  String? initial,
  String? hint,
  int maxLines = 3,
  TextInputType? keyboardType,
}) {
  return showDialog<String>(
    context: context,
    builder:
        (ctx) => _AskTextDialog(
          title: title,
          label: label,
          confirm: confirm,
          required: required,
          initial: initial,
          hint: hint,
          maxLines: maxLines,
          keyboardType: keyboardType,
        ),
  );
}

class _AskTextDialog extends StatefulWidget {
  const _AskTextDialog({
    required this.title,
    required this.label,
    required this.confirm,
    required this.required,
    this.initial,
    this.hint,
    this.maxLines = 3,
    this.keyboardType,
  });

  final String title;
  final String label;
  final String confirm;
  final bool required;
  final String? initial;
  final String? hint;
  final int maxLines;
  final TextInputType? keyboardType;

  @override
  State<_AskTextDialog> createState() => _AskTextDialogState();
}

class _AskTextDialogState extends State<_AskTextDialog> {
  late final _ctrl = TextEditingController(text: widget.initial ?? '');
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit() {
    final text = _ctrl.text.trim();
    if (widget.required && text.isEmpty) {
      setState(() => _error = 'Required');
      return;
    }
    Navigator.pop(context, text);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: TextField(
        controller: _ctrl,
        autofocus: true,
        maxLines: widget.maxLines,
        minLines: 1,
        keyboardType: widget.keyboardType,
        decoration: InputDecoration(
          labelText: widget.label,
          hintText: widget.hint,
          errorText: _error,
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(onPressed: _submit, child: Text(widget.confirm)),
      ],
    );
  }
}

/// White card as on the website, optionally tappable.
class DispatchCard extends StatelessWidget {
  const DispatchCard({
    super.key,
    required this.child,
    this.onTap,
    this.highlight = false,
  });

  final Widget child;
  final VoidCallback? onTap;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: Ink(
        decoration: AppDecorations.card().copyWith(
          border: Border.all(
            color: highlight ? AppColors.primary : AppColors.cardEdge,
            width: highlight ? 1.5 : 1,
          ),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppRadii.card),
          child: Padding(padding: const EdgeInsets.all(16), child: child),
        ),
      ),
    );
  }
}

/// Small icon + text line inside a card.
class InfoLine extends StatelessWidget {
  const InfoLine(
    this.icon,
    this.text, {
    super.key,
    this.color,
    this.bold = false,
  });
  final IconData icon;
  final String text;
  final Color? color;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    if (text.trim().isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(icon, size: 16, color: color ?? AppColors.greyText),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: AdminTypography.body.copyWith(
                fontSize: 14,
                height: 1.35,
                color: color ?? const Color(0xFF374151),
                fontWeight: bold ? FontWeight.w600 : null,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Row of small buttons that wraps on narrow phones.
class CardActions extends StatelessWidget {
  const CardActions({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.sm),
      child: Wrap(spacing: 8, runSpacing: 8, children: children),
    );
  }
}

class SmallAction extends StatelessWidget {
  const SmallAction({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.primary = false,
    this.loading = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool primary;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final child =
        loading
            ? const SizedBox(
              width: 16,
              height: 16,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
            : Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 16),
                  const SizedBox(width: 6),
                ],
                Text(label),
              ],
            );
    // The app look: 44 tall, round corners; the main action red, the others
    // soft grey with dark words (the theme's outlined button).
    final style = ButtonStyle(
      minimumSize: const WidgetStatePropertyAll(Size(0, 44)),
      padding: const WidgetStatePropertyAll(
        EdgeInsets.symmetric(horizontal: 14),
      ),
      shape: WidgetStatePropertyAll(
        RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
    final press = loading ? null : onPressed;
    return primary
        ? FilledButton(onPressed: press, style: style, child: child)
        : OutlinedButton(onPressed: press, style: style, child: child);
  }
}

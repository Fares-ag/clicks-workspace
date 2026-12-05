import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme.dart';

/// The PIN screens: the red header with the app's mark, the words and six
/// places, then a number pad drawn in the app on a white sheet. Give it a new
/// key to start again with no digits.
class PinPad extends StatefulWidget {
  const PinPad({
    super.key,
    required this.title,
    required this.text,
    required this.onDone,
    this.error,
    this.onFingerprint,
    this.footer,
    this.length = 6,
  });
  final String title;
  final String text;
  final ValueChanged<String> onDone;

  /// Said under the places when the last PIN was wrong.
  final String? error;

  /// Shows the fingerprint key, bottom left.
  final VoidCallback? onFingerprint;
  final Widget? footer;
  final int length;

  @override
  State<PinPad> createState() => _PinPadState();
}

class _PinPadState extends State<PinPad> {
  String _pin = '';

  void _digit(String d) {
    if (_pin.length >= widget.length) return;
    HapticFeedback.lightImpact();
    setState(() => _pin += d);
    if (_pin.length == widget.length) {
      final pin = _pin;
      Future<void>.delayed(const Duration(milliseconds: 120), () {
        if (mounted) widget.onDone(pin);
      });
    }
  }

  void _back({bool all = false}) {
    if (_pin.isEmpty) return;
    HapticFeedback.selectionClick();
    setState(() => _pin = all ? '' : _pin.substring(0, _pin.length - 1));
  }

  @override
  Widget build(BuildContext context) {
    final pad = MediaQuery.paddingOf(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Scaffold(
        backgroundColor: Colors.white,
        body: LayoutBuilder(
          builder: (context, box) {
            // The keys are 84 across on a tall phone and shrink on a short one.
            final key = ((box.maxHeight - pad.top - pad.bottom - 400) / 4.7).clamp(58.0, 84.0);
            final gap = math.min(14.0, key * 0.17);
            return Stack(
              children: [
                const Positioned.fill(
                  child: DecoratedBox(decoration: BoxDecoration(gradient: Hq.headerGradient)),
                ),
                Positioned(
                  right: -150,
                  top: -170,
                  child: Container(
                    width: 340,
                    height: 340,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.07)),
                  ),
                ),
                Column(
                  children: [
                    Expanded(
                      child: SingleChildScrollView(
                        padding: EdgeInsets.fromLTRB(28, pad.top + 24, 28, 28),
                        child: Column(
                          children: [
                            const _AppIcon(),
                            const SizedBox(height: 20),
                            Text(
                              widget.title,
                              textAlign: TextAlign.center,
                              style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w600, height: 1.3, color: Colors.white),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              widget.text,
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 15, height: 1.5, color: Colors.white.withValues(alpha: 0.84)),
                            ),
                            const SizedBox(height: 26),
                            Semantics(
                              label: 'PIN, ${_pin.length} of ${widget.length} digits',
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  for (var i = 0; i < widget.length; i++)
                                    AnimatedContainer(
                                      duration: const Duration(milliseconds: 140),
                                      margin: const EdgeInsets.symmetric(horizontal: 11),
                                      width: 18,
                                      height: 18,
                                      decoration: BoxDecoration(
                                        shape: BoxShape.circle,
                                        color: i < _pin.length ? Colors.white : Colors.transparent,
                                        border: Border.all(
                                          color: i < _pin.length || i == _pin.length ? Colors.white : Colors.white.withValues(alpha: 0.55),
                                          width: 2,
                                        ),
                                        boxShadow: i == _pin.length
                                            ? [BoxShadow(color: Colors.white.withValues(alpha: 0.16), spreadRadius: 5)]
                                            : null,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            if (widget.error != null) ...[
                              const SizedBox(height: 18),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(14)),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const Icon(Icons.error_outline_rounded, color: Colors.white, size: 18),
                                    const SizedBox(width: 8),
                                    Flexible(
                                      child: Text(
                                        widget.error!,
                                        style: const TextStyle(fontSize: 13.5, height: 1.4, color: Colors.white, fontWeight: FontWeight.w500),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                    Container(
                      width: double.infinity,
                      padding: EdgeInsets.fromLTRB(24, 28, 24, pad.bottom + 8),
                      decoration: const BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
                        boxShadow: [BoxShadow(color: Color(0x1A3C0A0A), blurRadius: 22, offset: Offset(0, -6))],
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (final row in const [
                            [('1', ''), ('2', 'ABC'), ('3', 'DEF')],
                            [('4', 'GHI'), ('5', 'JKL'), ('6', 'MNO')],
                            [('7', 'PQRS'), ('8', 'TUV'), ('9', 'WXYZ')],
                          ]) ...[
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [for (final (d, letters) in row) _Key(size: key, digit: d, letters: letters, onTap: () => _digit(d))],
                            ),
                            SizedBox(height: gap),
                          ],
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                            children: [
                              if (widget.onFingerprint != null)
                                _Key(
                                  size: key,
                                  icon: Icons.fingerprint_rounded,
                                  label: 'Unlock with fingerprint or face',
                                  tint: true,
                                  onTap: widget.onFingerprint!,
                                )
                              else
                                SizedBox(width: key, height: key),
                              _Key(size: key, digit: '0', letters: '', onTap: () => _digit('0')),
                              _Key(
                                size: key,
                                icon: Icons.backspace_outlined,
                                label: 'Delete',
                                plain: true,
                                onTap: _back,
                                onLongPress: () => _back(all: true),
                              ),
                            ],
                          ),
                          if (widget.footer != null) ...[const SizedBox(height: 10), widget.footer!],
                        ],
                      ),
                    ),
                  ],
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _AppIcon extends StatelessWidget {
  const _AppIcon();
  @override
  Widget build(BuildContext context) => Container(
    width: 72,
    height: 72,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(22),
      gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFFB62C2C), Color(0xFF6E1515)]),
      border: Border.all(color: Colors.white.withValues(alpha: 0.35), width: 1.5),
      boxShadow: const [BoxShadow(color: Color(0x59280000), blurRadius: 26, offset: Offset(0, 12))],
    ),
    child: const Text(
      'HQ',
      style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, letterSpacing: 0.5, color: Colors.white),
    ),
  );
}

class _Key extends StatelessWidget {
  const _Key({
    required this.size,
    required this.onTap,
    this.digit,
    this.letters = '',
    this.icon,
    this.label,
    this.tint = false,
    this.plain = false,
    this.onLongPress,
  });
  final double size;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;
  final String? digit;
  final String letters;
  final IconData? icon;
  final String? label;
  final bool tint;
  final bool plain;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label ?? digit,
    excludeSemantics: true,
    child: Material(
      color: plain ? Colors.transparent : (tint ? Hq.redTint : Hq.surf),
      shape: const CircleBorder(),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        onLongPress: onLongPress,
        child: SizedBox(
          width: size,
          height: size,
          child: icon != null
              ? Icon(icon, size: size * (tint ? 0.42 : 0.36), color: tint ? Hq.red : Hq.ink)
              : Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      digit!,
                      style: TextStyle(fontSize: size * 0.36, fontWeight: FontWeight.w500, height: 1.15, color: Hq.ink),
                    ),
                    Text(
                      letters.isEmpty ? ' ' : letters,
                      style: TextStyle(
                        fontSize: math.max(9.5, size * 0.125),
                        fontWeight: FontWeight.w600,
                        letterSpacing: 1.6,
                        height: 1.2,
                        color: const Color(0xFF98A0AB),
                      ),
                    ),
                  ],
                ),
        ),
      ),
    ),
  );
}

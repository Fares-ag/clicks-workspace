import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/config.dart';
import '../core/motion.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import 'ui.dart';

/// The PIN screens, on the brand's red (as the head office app's keypad):
/// the white Sanad RSA logo, the words, four dots, and a number pad drawn in
/// the app. Give it a new key to start again
/// with no digits.
class PinPad extends StatefulWidget {
  const PinPad({super.key, required this.title, required this.text, required this.onDone, this.error, this.onFingerprint, this.footer});
  final String title;
  final String text;
  final ValueChanged<String> onDone;

  /// Said under the dots when the last PIN was wrong.
  final String? error;

  /// Shows the fingerprint key, bottom left.
  final VoidCallback? onFingerprint;
  final Widget? footer;

  @override
  State<PinPad> createState() => _PinPadState();
}

class _PinPadState extends State<PinPad> {
  String _pin = '';
  static const _length = Config.pinLength;

  void _digit(String d) {
    if (_pin.length >= _length) return;
    HapticFeedback.lightImpact();
    setState(() => _pin += d);
    if (_pin.length == _length) {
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
    final w = context.w;
    final pad = MediaQuery.paddingOf(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Scaffold(
        backgroundColor: Jy.redDark,
        body: DecoratedBox(
          decoration: const BoxDecoration(
            gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF981F1F), Color(0xFF741818), Color(0xFF5C1515)]),
          ),
          child: LayoutBuilder(
          builder: (context, box) {
            // The keys are 76 across on a tall phone and shrink on a short one.
            final key = ((box.maxHeight - pad.top - pad.bottom - 380) / 4.9).clamp(56.0, 76.0);
            final gap = math.min(16.0, key * 0.2);
            return Column(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    padding: EdgeInsets.fromLTRB(28, pad.top + 40, 28, 16),
                    child: Column(
                      children: [
                        const SanadLogo(height: 30),
                        const SizedBox(height: 26),
                        Text(
                          widget.title,
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, height: 1.3, color: Colors.white),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          widget.text,
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 14, height: 1.5, color: Colors.white.withValues(alpha: 0.86)),
                        ),
                        const SizedBox(height: 26),
                        Semantics(
                          label: w.pinProgress(_pin.length, _length),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            textDirection: TextDirection.ltr,
                            children: [
                              for (var i = 0; i < _length; i++)
                                AnimatedContainer(
                                  duration: const Duration(milliseconds: 140),
                                  margin: const EdgeInsets.symmetric(horizontal: 12),
                                  width: 16,
                                  height: 16,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: i < _pin.length ? Colors.white : Colors.transparent,
                                    border: Border.all(color: Colors.white.withValues(alpha: i <= _pin.length ? 1 : 0.5), width: 2),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        if (widget.error != null) ...[
                          const SizedBox(height: 18),
                          NoteBox(widget.error!, tone: Tone.bad, icon: Icons.error_outline_rounded),
                        ],
                      ],
                    ),
                  ),
                ),
                Padding(
                  padding: EdgeInsets.fromLTRB(28, 8, 28, pad.bottom + 12),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (final row in const [
                        ['1', '2', '3'],
                        ['4', '5', '6'],
                        ['7', '8', '9'],
                      ]) ...[
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                          textDirection: TextDirection.ltr,
                          children: [for (final d in row) _Key(size: key, digit: d, shown: w.digits(d), onTap: () => _digit(d))],
                        ),
                        SizedBox(height: gap),
                      ],
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                        textDirection: TextDirection.ltr,
                        children: [
                          if (widget.onFingerprint != null)
                            _Key(size: key, icon: Icons.fingerprint_rounded, label: w.fingerprint, tint: true, onTap: widget.onFingerprint!)
                          else
                            SizedBox(width: key, height: key),
                          _Key(size: key, digit: '0', shown: w.digits('0'), onTap: () => _digit('0')),
                          _Key(
                            size: key,
                            icon: Icons.backspace_outlined,
                            label: w.deleteKey,
                            plain: true,
                            onTap: _back,
                            onLongPress: () => _back(all: true),
                          ),
                        ],
                      ),
                      if (widget.footer != null) ...[
                        const SizedBox(height: 8),
                        // On red, the link under the keys is white.
                        TextButtonTheme(
                          data: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size(48, 44))),
                          child: widget.footer!,
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            );
          },
          ),
        ),
      ),
    );
  }
}

class _Key extends StatelessWidget {
  const _Key({required this.size, required this.onTap, this.digit, this.shown, this.icon, this.label, this.tint = false, this.plain = false, this.onLongPress});
  final double size;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;
  final String? digit;
  final String? shown;
  final IconData? icon;
  final String? label;
  final bool tint;
  final bool plain;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label ?? digit,
    excludeSemantics: true,
    child: PressScale(
      scale: 0.93,
      child: Material(
        color: plain ? Colors.transparent : (tint ? Colors.white : Colors.white.withValues(alpha: 0.14)),
        shape: CircleBorder(side: plain || tint ? BorderSide.none : BorderSide(color: Colors.white.withValues(alpha: 0.28))),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          key: digit == null ? null : ValueKey('pin-$digit'),
          onTap: onTap,
          onLongPress: onLongPress,
          splashColor: Colors.white24,
          child: SizedBox(
            width: size,
            height: size,
            child: Center(
              child: icon != null
                  ? Icon(icon, size: size * (tint ? 0.42 : 0.34), color: tint ? Jy.red : Colors.white)
                  : Text(
                      shown ?? digit!,
                      style: TextStyle(fontSize: size * 0.36, fontWeight: FontWeight.w500, color: Colors.white),
                    ),
            ),
          ),
        ),
      ),
    ),
  );
}

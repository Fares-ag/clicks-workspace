import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';

/// The “Switch To Offline / Online” slider: drag the red knob across.
///
/// It slides the way the language reads: left to right in English, right
/// to left in Arabic, where the knob starts on the right.
class SlideStatusToggle extends StatefulWidget {
  const SlideStatusToggle({
    super.key,
    required this.isOnline,
    required this.enabled,
    required this.loading,
    required this.onCompleted,
    this.onlineLabel = 'Switch To Offline',
    this.offlineLabel = 'Switch To Online',
  });

  final bool isOnline;
  final bool enabled;
  final bool loading;
  final VoidCallback onCompleted;
  final String onlineLabel;
  final String offlineLabel;

  @override
  State<SlideStatusToggle> createState() => _SlideStatusToggleState();
}

class _SlideStatusToggleState extends State<SlideStatusToggle> {
  double _drag = 0;

  @override
  void didUpdateWidget(covariant SlideStatusToggle oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.isOnline != widget.isOnline ||
        oldWidget.loading != widget.loading) {
      _drag = 0;
    }
  }

  @override
  Widget build(BuildContext context) {
    final label =
        t(widget.isOnline ? widget.onlineLabel : widget.offlineLabel);
    final rtl = Directionality.of(context) == TextDirection.rtl;
    return LayoutBuilder(
      builder: (context, constraints) {
        // The track fills the width it is given. It used to shrink to its
        // label, so the knob could be dragged past the end of the white pill.
        final trackW = constraints.maxWidth;
        const knob = 46.0;
        const pad = 6.0;
        final maxDrag = (trackW - knob - pad * 2).clamp(0.0, double.infinity);
        final progress = maxDrag <= 0 ? 0.0 : (_drag / maxDrag).clamp(0.0, 1.0);

        void onUpdate(DragUpdateDetails d) {
          if (!widget.enabled || widget.loading) return;
          final moved = rtl ? -d.delta.dx : d.delta.dx;
          setState(() => _drag = (_drag + moved).clamp(0.0, maxDrag));
        }

        void onEnd(DragEndDetails _) {
          if (!widget.enabled || widget.loading) return;
          if (progress >= 0.65) widget.onCompleted();
          setState(() => _drag = 0);
        }

        return Opacity(
          opacity: widget.enabled && !widget.loading ? 1 : 0.55,
          child: GestureDetector(
            onHorizontalDragUpdate: onUpdate,
            onHorizontalDragEnd: onEnd,
            child: Container(
              width: trackW.isFinite ? trackW : null,
              height: knob + pad * 2,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(SanadRadius.round),
                border: Border.all(color: SanadColors.line),
              ),
              child: Stack(
                alignment: AlignmentDirectional.centerStart,
                children: [
                  Padding(
                    padding: const EdgeInsetsDirectional.only(
                      start: pad + knob + 12,
                      end: 44,
                    ),
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontFamily: 'Poppins',
                        color: SanadColors.ink,
                        fontWeight: FontWeight.w600,
                        fontSize: 16,
                      ),
                    ),
                  ),
                  if (widget.loading)
                    const PositionedDirectional(
                      end: 16,
                      child: SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: SanadColors.red,
                        ),
                      ),
                    ),
                  PositionedDirectional(
                    start: pad + _drag,
                    child: Container(
                      width: knob,
                      height: knob,
                      decoration: const BoxDecoration(
                        color: SanadColors.red,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(
                        Icons.chevron_right_rounded,
                        color: Colors.white,
                        size: 28,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

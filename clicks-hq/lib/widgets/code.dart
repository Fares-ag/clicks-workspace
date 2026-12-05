import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme.dart';

/// Six boxes for a sign-in code or a PIN, typed with the phone's number pad.
/// [hidden] shows dots instead of digits (PIN).
class CodeBoxes extends StatefulWidget {
  const CodeBoxes({super.key, required this.onDone, this.length = 6, this.hidden = false, this.error = false, this.controller});
  final ValueChanged<String> onDone;
  final int length;
  final bool hidden;
  final bool error;
  final TextEditingController? controller;

  @override
  State<CodeBoxes> createState() => _CodeBoxesState();
}

class _CodeBoxesState extends State<CodeBoxes> {
  late final TextEditingController _c = widget.controller ?? TextEditingController();
  final _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    _c.addListener(_changed);
  }

  void _changed() {
    setState(() {});
    if (_c.text.length == widget.length) widget.onDone(_c.text);
  }

  @override
  void dispose() {
    _c.removeListener(_changed);
    if (widget.controller == null) _c.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = _c.text;
    return Semantics(
      label: '${widget.hidden ? 'PIN' : 'Code'}, ${text.length} of ${widget.length} digits',
      child: GestureDetector(
        onTap: () => _focus.requestFocus(),
        child: Stack(
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                for (var i = 0; i < widget.length; i++)
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 160),
                    width: 48,
                    height: 58,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        width: i == text.length && _focus.hasFocus ? 2 : 1.2,
                        color: widget.error ? Hq.bad : (i < text.length || (i == text.length && _focus.hasFocus) ? Hq.red : const Color(0xFFD0D5DD)),
                      ),
                    ),
                    child: i < text.length
                        ? (widget.hidden
                              ? Container(
                                  width: 12,
                                  height: 12,
                                  decoration: const BoxDecoration(color: Hq.ink, shape: BoxShape.circle),
                                )
                              : Text(
                                  text[i],
                                  style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Hq.ink),
                                ))
                        : null,
                  ),
              ],
            ),
            Positioned.fill(
              child: Opacity(
                opacity: 0,
                child: TextField(
                  controller: _c,
                  focusNode: _focus,
                  autofocus: true,
                  keyboardType: TextInputType.number,
                  autofillHints: widget.hidden ? null : const [AutofillHints.oneTimeCode],
                  maxLength: widget.length,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  showCursor: false,
                  enableInteractiveSelection: false,
                  decoration: const InputDecoration(counterText: '', border: InputBorder.none, filled: false),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

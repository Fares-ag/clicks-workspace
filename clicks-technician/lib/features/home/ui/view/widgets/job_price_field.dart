import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The job price on the Active Job sheet; editable from Arrived until paid.
///
/// The screen above redraws on every GPS move, on the session refresh and on
/// each connection change. The box used to refill itself with the saved price
/// on each of those, wiping what the technician was typing, and a save then
/// sent the old price or the old and new digits run together. The box now
/// leaves the technician's typing alone and takes the saved price only when
/// nothing is being typed.
class JobPriceField extends StatefulWidget {
  const JobPriceField({
    super.key,
    required this.savedPrice,
    required this.canEdit,
    required this.onSave,
    required this.onNotice,
    this.draft,
  });

  /// The price the job carries now.
  final double? savedPrice;

  final bool canEdit;

  /// Saves the price. Null when saved, otherwise the reason it was not.
  final Future<String?> Function(double price) onSave;

  final void Function(String message, {required bool isError}) onNotice;

  final PriceDraftController? draft;

  @override
  State<JobPriceField> createState() => _JobPriceFieldState();
}

class _JobPriceFieldState extends State<JobPriceField> {
  late final TextEditingController _ctrl;
  final FocusNode _focus = FocusNode();
  bool _saving = false;

  /// What the box was last filled with from the saved price.
  late String _synced;

  /// The price this box has just saved, until the screen above catches up.
  /// Without it the box would fall back to the old price for a moment.
  double? _justSaved;

  double? get _savedPrice => _justSaved ?? widget.savedPrice;

  @override
  void initState() {
    super.initState();
    _synced = PriceInput.format(widget.savedPrice);
    _ctrl = TextEditingController(text: _synced);
    _focus.addListener(_onFocusChange);
    widget.draft?.attach(_flushDraft);
  }

  @override
  void didUpdateWidget(covariant JobPriceField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.draft != widget.draft) {
      oldWidget.draft?.detach(_flushDraft);
      widget.draft?.attach(_flushDraft);
    }
    if (oldWidget.savedPrice != widget.savedPrice) _justSaved = null;
    _takeSavedPrice();
  }

  @override
  void dispose() {
    widget.draft?.detach(_flushDraft);
    _focus.removeListener(_onFocusChange);
    _focus.dispose();
    _ctrl.dispose();
    super.dispose();
  }

  /// A price is typed that the job does not carry yet.
  bool get _hasDraft {
    final typed = _ctrl.text.trim();
    if (typed.isEmpty || typed == _synced) return false;
    return PriceInput.parse(typed) != _savedPrice;
  }

  /// Refill from the saved price, unless the technician is typing or has
  /// typed a price that is not saved yet.
  void _takeSavedPrice() {
    if (_saving || _focus.hasFocus || _hasDraft) return;
    final next = PriceInput.format(_savedPrice);
    if (_ctrl.text != next) _ctrl.text = next;
    _synced = next;
  }

  void _onFocusChange() {
    if (_focus.hasFocus) {
      // Typing replaces the old price instead of joining it.
      _ctrl.selection = TextSelection(
        baseOffset: 0,
        extentOffset: _ctrl.text.length,
      );
    } else {
      _takeSavedPrice();
    }
    if (mounted) setState(() {});
  }

  Future<bool> _flushDraft() async {
    if (!widget.canEdit || !_hasDraft) {
      // An emptied box is not a price: put the saved one back.
      if (!_focus.hasFocus && _ctrl.text.trim().isEmpty) _takeSavedPrice();
      return true;
    }
    return _save(asked: false);
  }

  /// [asked] is true when the technician pressed Save; false when Start Job or
  /// Collect Payment is saving a typed price first.
  Future<bool> _save({required bool asked}) async {
    if (!widget.canEdit || _saving) return false;
    final parsed = PriceInput.parse(_ctrl.text);
    if (parsed == null) {
      widget.onNotice(
        'Enter the price in digits, for example 150 or 150.50',
        isError: true,
      );
      _focus.requestFocus();
      return false;
    }
    if (parsed > PriceInput.max) {
      widget.onNotice(
        'Price cannot be more than QAR ${PriceInput.format(PriceInput.max)}',
        isError: true,
      );
      _focus.requestFocus();
      return false;
    }
    final text = PriceInput.format(parsed);
    if (parsed == _savedPrice) {
      _ctrl.text = text;
      _synced = text;
      _focus.unfocus();
      if (asked) widget.onNotice('Price is already QAR $text', isError: false);
      return true;
    }
    setState(() => _saving = true);
    final problem = await widget.onSave(parsed);
    if (!mounted) return problem == null;
    setState(() => _saving = false);
    if (problem != null) {
      widget.onNotice(problem, isError: true);
      return false;
    }
    _justSaved = parsed;
    _ctrl.text = text;
    _synced = text;
    _focus.unfocus();
    widget.onNotice('Price updated to QAR $text', isError: false);
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final price = widget.savedPrice;
    if (price == null && !widget.canEdit) return const SizedBox.shrink();

    final priceStyle = TextStyles.font16RegularBlack.copyWith(
      fontSize: 32.sp,
      fontWeight: FontWeight.w800,
      color: ColorsManager.mainColor,
      height: 1.1,
    );
    final unsaved = widget.canEdit && !_focus.hasFocus && _hasDraft;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Price',
          style: TextStyles.font12RegularGrey.copyWith(
            fontWeight: FontWeight.w700,
            color: const Color(0xFF667085),
          ),
        ),
        SizedBox(height: 6.h),
        if (widget.canEdit)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: TextField(
                  controller: _ctrl,
                  focusNode: _focus,
                  enabled: !_saving,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  inputFormatters: PriceInput.formatters,
                  textInputAction: TextInputAction.done,
                  onSubmitted: (_) => _save(asked: true),
                  style: priceStyle.copyWith(color: const Color(0xFF101828)),
                  decoration: InputDecoration(
                    prefixText: 'QAR ',
                    prefixStyle: priceStyle.copyWith(
                      color: ColorsManager.mainColor,
                    ),
                    isDense: true,
                    contentPadding:
                        EdgeInsets.symmetric(horizontal: 12.w, vertical: 10.h),
                    filled: true,
                    fillColor: const Color(0xFFF9FAFB),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12.r),
                      borderSide: const BorderSide(color: Color(0xFFD0D5DD)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12.r),
                      borderSide: BorderSide(
                        color: unsaved
                            ? const Color(0xFFF79009)
                            : const Color(0xFFD0D5DD),
                      ),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12.r),
                      borderSide: BorderSide(color: ColorsManager.mainColor),
                    ),
                  ),
                ),
              ),
              SizedBox(width: 8.w),
              TextButton(
                onPressed: _saving ? null : () => _save(asked: true),
                child: _saving
                    ? SizedBox(
                        width: 18.w,
                        height: 18.w,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: ColorsManager.mainColor,
                        ),
                      )
                    : Text(
                        'Save',
                        style: TextStyles.font14RegularGrey.copyWith(
                          color: ColorsManager.mainColor,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
              ),
            ],
          )
        else if (price != null)
          Text('QAR ${PriceInput.format(price)}', style: priceStyle),
        if (widget.canEdit) ...[
          SizedBox(height: 4.h),
          Text(
            unsaved
                ? 'Not saved yet. Tap Save.'
                : 'Adjust before collecting payment',
            style: TextStyles.font12RegularGrey.copyWith(
              color: unsaved
                  ? const Color(0xFFB54708)
                  : const Color(0xFF98A2B3),
              fontWeight: unsaved ? FontWeight.w600 : null,
            ),
          ),
        ],
      ],
    );
  }
}

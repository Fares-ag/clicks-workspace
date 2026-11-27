import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import '../../../../../core/config/tech_market.dart';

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
        t('Enter the price in digits, for example 150 or 150.50'),
        isError: true,
      );
      _focus.requestFocus();
      return false;
    }
    if (parsed > PriceInput.max) {
      widget.onNotice(
        t('Price cannot be more than {amount}',
            {'amount': money(PriceInput.format(PriceInput.max))}),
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
      if (asked) {
        widget.onNotice(
          t('Price is already {amount}', {'amount': money(text)}),
          isError: false,
        );
      }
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
    widget.onNotice(
      t('Price updated to {amount}', {'amount': money(text)}),
      isError: false,
    );
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final price = widget.savedPrice;
    if (price == null && !widget.canEdit) return const SizedBox.shrink();

    TextStyle text(double size, FontWeight weight, Color color) => TextStyle(
          fontFamily: 'Poppins',
          fontSize: size.sp,
          fontWeight: weight,
          color: color,
        );
    // Big, bold and red: the number the technician collects.
    final priceStyle = text(32, FontWeight.w800, SanadColors.red)
        .copyWith(height: 1.1, letterSpacing: -0.3);
    final boxStyle = text(28, FontWeight.w800, SanadColors.ink)
        .copyWith(height: 1.15);
    final unsaved = widget.canEdit && !_focus.hasFocus && _hasDraft;
    final radius = BorderRadius.circular(SanadRadius.field.r);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(t('Price'), style: text(12, FontWeight.w700, SanadColors.muted)),
        SizedBox(height: 6.h),
        if (widget.canEdit)
          Row(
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
                  style: boxStyle,
                  decoration: InputDecoration(
                    // The currency stands before the number in English
                    // ("QAR 150") and after it in Arabic ("150 ر.ق").
                    prefixText: appIsArabic ? null : '${TechMarket.currency} ',
                    prefixStyle: boxStyle.copyWith(color: SanadColors.red),
                    suffixText: appIsArabic
                        ? arabicCurrency(TechMarket.currency)
                        : null,
                    suffixStyle: boxStyle.copyWith(color: SanadColors.red),
                    isDense: true,
                    contentPadding:
                        EdgeInsets.symmetric(horizontal: 14.w, vertical: 11.h),
                    filled: true,
                    fillColor: SanadColors.card,
                    border: OutlineInputBorder(
                      borderRadius: radius,
                      borderSide: const BorderSide(color: SanadColors.fieldLine),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: radius,
                      borderSide: BorderSide(
                        color: unsaved
                            ? SanadColors.amber
                            : SanadColors.fieldLine,
                      ),
                    ),
                    disabledBorder: OutlineInputBorder(
                      borderRadius: radius,
                      borderSide: const BorderSide(color: SanadColors.fieldLine),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: radius,
                      borderSide:
                          const BorderSide(color: SanadColors.red, width: 1.5),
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
                        child: const CircularProgressIndicator(
                          strokeWidth: 2,
                          color: SanadColors.red,
                        ),
                      )
                    : Text(
                        t('Save'),
                        style: text(15, FontWeight.w700, SanadColors.red),
                      ),
              ),
            ],
          )
        else if (price != null)
          Text(money(PriceInput.format(price)), style: priceStyle),
        if (widget.canEdit) ...[
          SizedBox(height: 6.h),
          Text(
            unsaved
                ? t('Not saved yet. Tap Save.')
                : t('Adjust before collecting payment'),
            style: text(
              12,
              unsaved ? FontWeight.w600 : FontWeight.w400,
              unsaved ? SanadColors.amber : SanadColors.faint,
            ),
          ),
        ],
      ],
    );
  }
}

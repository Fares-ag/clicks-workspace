import 'package:clicks_user/core/components/clicks_app_header.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import 'saved_cards.dart';

/// Settings > Payment cards: the cards the customer kept on SkipCash's
/// payment page, and removing one. A card is added by ticking "Save Card"
/// while paying, never by typing a number into the app.
class PaymentCardsScreen extends StatefulWidget {
  const PaymentCardsScreen({super.key, this.load, this.remove});

  /// Replaceable for tests and screenshots.
  final Future<List<SavedCard>> Function()? load;
  final Future<List<SavedCard>?> Function(String id)? remove;

  @override
  State<PaymentCardsScreen> createState() => _PaymentCardsScreenState();
}

class _PaymentCardsScreenState extends State<PaymentCardsScreen> {
  List<SavedCard>? _cards;
  var _failed = false;
  String? _removing;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _failed = false);
    try {
      final cards = await (widget.load ?? SavedCardsApi.list)();
      if (!mounted) return;
      setState(() => _cards = cards);
    } catch (_) {
      if (!mounted) return;
      setState(() => _failed = true);
    }
  }

  Future<void> _confirmRemove(SavedCard card) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: Colors.white,
        title: Text('cards.remove_title'.tr()),
        content: Text(
          'cards.remove_body'.tr(namedArgs: {'card': card.label}),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text('common.cancel'.tr()),
          ),
          TextButton(
            key: const Key('confirm_remove_card'),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(
              'cards.remove'.tr(),
              style: const TextStyle(color: ColorsManager.mainColor),
            ),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _removing = card.id);
    final left = await (widget.remove ?? SavedCardsApi.remove)(card.id);
    if (!mounted) return;
    setState(() {
      _removing = null;
      if (left != null) _cards = left;
    });
    if (left == null) {
      AppSnackBars.errorSnackBar('cards.remove_failed'.tr());
    } else {
      AppSnackBars.successSnackBar('cards.removed'.tr());
    }
  }

  Widget _note(String text) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(Icons.lock_outline, size: 18.sp, color: ColorsManager.mainColor),
        SizedBox(width: 8.w),
        Expanded(
          child: Text(
            text,
            style: TextStyles.font13Regular.copyWith(
              color: const Color(0xFF667085),
              height: 1.45,
            ),
          ),
        ),
      ],
    );
  }

  Widget _empty() {
    return ListView(
      padding: EdgeInsets.fromLTRB(24.w, 48.h, 24.w, 24.h),
      children: [
        Icon(Icons.credit_card_off_outlined,
            size: 44.sp, color: const Color(0xFF98A2B3)),
        SizedBox(height: 16.h),
        Text(
          'cards.none_title'.tr(),
          textAlign: TextAlign.center,
          style: TextStyles.font18Bold.copyWith(color: const Color(0xFF101828)),
        ),
        SizedBox(height: 8.h),
        Text(
          'cards.none_body'.tr(),
          textAlign: TextAlign.center,
          style: TextStyles.font14Regular.copyWith(
            color: const Color(0xFF475467),
            height: 1.5,
          ),
        ),
      ],
    );
  }

  Widget _error() {
    return Center(
      child: Padding(
        padding: EdgeInsets.all(24.w),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'cards.load_failed'.tr(),
              textAlign: TextAlign.center,
              style: TextStyles.font14Regular.copyWith(
                color: const Color(0xFF475467),
              ),
            ),
            SizedBox(height: 12.h),
            OutlinedButton(
              onPressed: _load,
              style: OutlinedButton.styleFrom(
                foregroundColor: ColorsManager.mainColor,
                side: const BorderSide(color: ColorsManager.mainColor),
                minimumSize: Size(0, 44.h),
              ),
              child: Text('settings.try_again'.tr()),
            ),
          ],
        ),
      ),
    );
  }

  Widget _list(List<SavedCard> cards) {
    return ListView(
      padding: EdgeInsets.fromLTRB(16.w, 16.h, 16.w, 24.h),
      children: [
        for (final card in cards) ...[
          PaymentOptionRow(
            key: Key('card_row_${card.id}'),
            icon: Icons.credit_card,
            title: card.label,
            subtitle: card.expiryLine,
            muted: card.expired,
            trailing: _removing == card.id
                ? Padding(
                    padding: EdgeInsetsDirectional.only(end: 14.w),
                    child: SizedBox(
                      width: 18.w,
                      height: 18.w,
                      child: const CircularProgressIndicator(strokeWidth: 2),
                    ),
                  )
                : TextButton(
                    key: Key('remove_card_${card.id}'),
                    onPressed:
                        _removing == null ? () => _confirmRemove(card) : null,
                    style: TextButton.styleFrom(
                      foregroundColor: ColorsManager.mainColor,
                      minimumSize: Size(44.w, 44.h),
                    ),
                    child: Text('cards.remove'.tr()),
                  ),
          ),
          SizedBox(height: 8.h),
        ],
        SizedBox(height: 8.h),
        _note('cards.footer'.tr()),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final cards = _cards;
    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: ClicksAppHeader(
        title: 'cards.title'.tr(),
        automaticallyImplyLeading: true,
      ),
      body: _failed
          ? _error()
          : cards == null
              ? const Center(child: CircularProgressIndicator())
              : cards.isEmpty
                  ? _empty()
                  : _list(cards),
    );
  }
}

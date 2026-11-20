import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// A card the customer kept on SkipCash's payment page ("Save Card").
///
/// The app only ever has the brand, the last four digits and the expiry:
/// the card number stays with SkipCash, and the server keeps SkipCash's
/// token for it. Paying with a saved card still opens SkipCash's page, on
/// the bank's one-time-code step.
class SavedCard {
  const SavedCard({
    required this.id,
    this.brand = '',
    this.last4 = '',
    this.expiry = '',
    this.expired = false,
  });

  final String id;

  /// "visa", "mastercard", "amex" or empty when SkipCash did not say.
  final String brand;
  final String last4;

  /// "MM/YYYY", or empty when SkipCash did not say.
  final String expiry;
  final bool expired;

  static SavedCard? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString() ?? '';
    if (id.isEmpty) return null;
    return SavedCard(
      id: id,
      brand: raw['brand']?.toString() ?? '',
      last4: raw['last4']?.toString() ?? '',
      expiry: raw['expiry']?.toString() ?? '',
      expired: raw['expired'] == true,
    );
  }

  String get brandName => switch (brand) {
        'visa' => 'cards.brand_visa'.tr(),
        'mastercard' => 'cards.brand_mastercard'.tr(),
        'amex' => 'cards.brand_amex'.tr(),
        _ => 'cards.brand_card'.tr(),
      };

  /// "Visa ending 1111". The digits stay as printed on the card in every
  /// language, so the customer can match them to the card in their hand.
  String get label => last4.isEmpty
      ? brandName
      : 'cards.ending'.tr(namedArgs: {'brand': brandName, 'last4': last4});

  /// "Expires 03/2031" / "Expired 03/2024"; null when the expiry is unknown.
  String? get expiryLine {
    if (expiry.isEmpty) return null;
    return (expired ? 'cards.expired' : 'cards.expires')
        .tr(namedArgs: {'date': expiry});
  }
}

class SavedCardsApi {
  SavedCardsApi._();

  static List<SavedCard> _parse(dynamic data) {
    if (data is! Map || data['cards'] is! List) return const [];
    return (data['cards'] as List)
        .map(SavedCard.fromJson)
        .whereType<SavedCard>()
        .toList();
  }

  /// Every saved card, newest use first. Throws when the list cannot be read.
  static Future<List<SavedCard>> list() async {
    final response = await DioHelper.getData(
      url: EndPoints.paymentCards,
      auth: true,
    );
    if (response.statusCode != 200) {
      throw Exception('cards.load_failed'.tr());
    }
    return _parse(response.data);
  }

  /// The cards that can be paid with now. Never throws: a customer must
  /// always be able to pay on the ordinary page when the list cannot be read.
  static Future<List<SavedCard>> usable() async {
    try {
      final cards = await list().timeout(const Duration(seconds: 6));
      return cards.where((c) => !c.expired).toList();
    } catch (_) {
      return const [];
    }
  }

  /// Removes a card and returns the list that is left; null when it failed.
  static Future<List<SavedCard>?> remove(String id) async {
    try {
      final response = await DioHelper.deleteData(
        url: EndPoints.paymentCard(id),
        auth: true,
      );
      if (response.statusCode != 200) return null;
      return _parse(response.data);
    } catch (_) {
      return null;
    }
  }
}

/// How the customer chose to pay: a saved card, or SkipCash's ordinary page
/// (a new card, and whatever else that page offers on this phone).
class PaymentChoice {
  const PaymentChoice.page() : card = null;
  const PaymentChoice.saved(SavedCard this.card);

  final SavedCard? card;
  String? get cardId => card?.id;

  /// The line under the title on the payment page for a saved card.
  String? get checkoutNote {
    final chosen = card;
    if (chosen == null) return null;
    return '${chosen.label}. ${'cards.bank_code_note'.tr()}';
  }
}

/// Asks how to pay, when there is something to ask: saved cards switched on
/// and the customer has at least one. Otherwise answers "the ordinary page"
/// without showing anything. Null means the customer closed the sheet.
Future<PaymentChoice?> choosePayment(BuildContext context) async {
  if (!PublicConfig.savedCards) return const PaymentChoice.page();
  final cards = await SavedCardsApi.usable();
  if (!context.mounted) return null;
  if (cards.isEmpty) return const PaymentChoice.page();
  return showPaymentChoiceSheet(context, cards);
}

Future<PaymentChoice?> showPaymentChoiceSheet(
  BuildContext context,
  List<SavedCard> cards,
) {
  return showModalBottomSheet<PaymentChoice>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
    ),
    builder: (_) => PaymentChoiceSheet(cards: cards),
  );
}

class PaymentChoiceSheet extends StatelessWidget {
  const PaymentChoiceSheet({super.key, required this.cards});

  final List<SavedCard> cards;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 16.h),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 36.w,
                height: 4.h,
                decoration: BoxDecoration(
                  color: const Color(0xFFD0D5DD),
                  borderRadius: BorderRadius.circular(2.r),
                ),
              ),
            ),
            SizedBox(height: 16.h),
            Text(
              'cards.choose_title'.tr(),
              style: TextStyles.font18Bold.copyWith(
                color: const Color(0xFF101828),
              ),
            ),
            SizedBox(height: 12.h),
            for (final card in cards) ...[
              PaymentOptionRow(
                key: Key('saved_card_${card.id}'),
                icon: Icons.credit_card,
                title: card.label,
                subtitle: card.expiryLine,
                onTap: () =>
                    Navigator.of(context).pop(PaymentChoice.saved(card)),
              ),
              SizedBox(height: 8.h),
            ],
            PaymentOptionRow(
              key: const Key('pay_another_way'),
              icon: Icons.add_card_outlined,
              title: 'cards.choose_other'.tr(),
              subtitle: 'cards.choose_other_hint'.tr(),
              onTap: () =>
                  Navigator.of(context).pop(const PaymentChoice.page()),
            ),
            SizedBox(height: 12.h),
            Text(
              'cards.bank_code_note'.tr(),
              style: TextStyles.font13Regular.copyWith(
                color: const Color(0xFF667085),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One way to pay: an icon, a title, a quieter second line, a chevron.
class PaymentOptionRow extends StatelessWidget {
  const PaymentOptionRow({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.onTap,
    this.trailing,
    this.muted = false,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback? onTap;
  final Widget? trailing;

  /// An expired card: shown, but greyed.
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final ink = muted ? const Color(0xFF98A2B3) : const Color(0xFF101828);
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12.r),
        side: const BorderSide(color: ColorsManager.cardBorder),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: 60.h),
          child: Padding(
            padding: EdgeInsetsDirectional.fromSTEB(14.w, 10.h, 8.w, 10.h),
            child: Row(
              children: [
                Icon(
                  icon,
                  size: 24.sp,
                  color: muted ? ink : ColorsManager.mainColor,
                ),
                SizedBox(width: 12.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        title,
                        style: TextStyles.font16Medium.copyWith(color: ink),
                      ),
                      if (subtitle != null && subtitle!.isNotEmpty) ...[
                        SizedBox(height: 2.h),
                        Text(
                          subtitle!,
                          style: TextStyles.font13Regular.copyWith(
                            color: const Color(0xFF667085),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                trailing ??
                    Padding(
                      padding: EdgeInsetsDirectional.only(end: 6.w),
                      child: Icon(
                        Icons.chevron_right,
                        size: 22.sp,
                        color: const Color(0xFF98A2B3),
                      ),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

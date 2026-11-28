import 'package:clicks_user/core/helper/assets_manager.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Sanad RSA mark.
///
/// Headers use the one-line mark. Pass [stacked] for splash
/// and other large hero placements of the two-line mark.
///
/// When the app is in Arabic it shows the Arabic mark instead
/// (سند over "للمساعدة على الطريق"). That mark is two lines in every
/// placement, so in headers it is drawn [arabicHeaderScale] times taller
/// to give سند about the size "Sanad RSA" has in English.
class ClicksLogo extends StatelessWidget {
  final double height;
  final Color? color;
  final bool stacked;

  static const double arabicHeaderScale = 2.0;

  const ClicksLogo({
    super.key,
    this.height = 18,
    this.color,
    this.stacked = false,
  });

  @override
  Widget build(BuildContext context) {
    final tint = color ?? ColorsManager.mainColor;
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    final asset = arabic
        ? AssetsManager.logoArabic
        : (stacked ? AssetsManager.logoImage : AssetsManager.logoHeader);
    final size = arabic && !stacked ? height * arabicHeaderScale : height;
    return Semantics(
      label: arabic ? 'سند' : 'Sanad RSA',
      image: true,
      child: Image.asset(
        asset,
        height: size.h,
        fit: BoxFit.contain,
        alignment: AlignmentDirectional.centerStart,
        color: tint,
        colorBlendMode: BlendMode.srcIn,
      ),
    );
  }
}

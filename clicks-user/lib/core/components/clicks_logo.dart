import 'package:clicks_user/core/helper/assets_manager.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Sanad RSA by Clicks mark.
///
/// Headers use the compact two-line lockup. Pass [stacked] for splash
/// and other large hero placements of the official vertical mark.
class ClicksLogo extends StatelessWidget {
  final double height;
  final Color? color;
  final bool stacked;

  const ClicksLogo({
    super.key,
    this.height = 28,
    this.color,
    this.stacked = false,
  });

  @override
  Widget build(BuildContext context) {
    final tint = color ?? ColorsManager.mainColor;
    return Semantics(
      label: 'Sanad RSA by Clicks',
      image: true,
      child: Image.asset(
        stacked ? AssetsManager.logoImage : AssetsManager.logoHeader,
        height: height.h,
        fit: BoxFit.contain,
        alignment: AlignmentDirectional.centerStart,
        color: tint,
        colorBlendMode: BlendMode.srcIn,
      ),
    );
  }
}

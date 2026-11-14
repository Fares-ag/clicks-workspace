import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:shimmer/shimmer.dart';

import '../theme/colors_manager.dart';
import 'press_scale.dart';
import '../theme/text_styles.dart';

class AppButton extends StatelessWidget {
  const AppButton({
    super.key,
    this.onPressed,
    this.width,
    required this.label,
    this.bgColor,
    this.height,
    this.radius,
    this.isLoading = false,
    this.textColor,
    this.margin,
    this.fontSize,
    this.fontWeight,
    this.borderColor,
    this.elevation,
    this.icon,
  });
  final void Function()? onPressed;
  final double? width;
  final String label;
  final Color? bgColor;
  final double? height;
  final double? radius;
  final double? margin;
  final bool isLoading;
  final Color? textColor;
  final double? fontSize;
  final FontWeight? fontWeight;
  final Color? borderColor;
  final double? elevation;
  final String? icon;

  @override
  Widget build(BuildContext context) {
    // Same boxes as before (a Container with a margin is a Padding around a
    // decorated box); split only so press feedback wraps the button itself
    // and a touch in the margin does nothing.
    final surface = Container(
      decoration: BoxDecoration(
        color: bgColor ?? ColorsManager.whiteColor,
        borderRadius: BorderRadius.circular(radius ?? 14.r),
      ),
      child: MaterialButton(
        elevation: elevation ?? 2,
        onPressed: onPressed,

        minWidth: width,
        color: bgColor ?? ColorsManager.whiteColor,
        height: height ?? 55.h,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radius ?? 14.r),
          side:
              borderColor == null
                  ? BorderSide.none
                  : BorderSide(color: borderColor!),
        ),
        child:
            icon != null
                ? Row(
                  spacing: 16.w,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      label,
                      style: TextStyles.font16RegularBlack.copyWith(
                        color: textColor,
                        fontSize: fontSize,
                        fontWeight: fontWeight,
                      ),
                    ),
                    SvgPicture.asset(icon!),
                  ],
                )
                : Text(
                  label,
                  style: TextStyles.font16RegularBlack.copyWith(
                    color: textColor,
                    fontSize: fontSize,
                    fontWeight: fontWeight,
                  ),
                ),
      ),
    );

    final spacing = EdgeInsets.all(margin ?? 20);

    if (isLoading) {
      // Taps are ignored while loading, so a second tap cannot send the
      // request again. The button keeps its look (a disabled button would
      // turn grey under the shimmer).
      return AbsorbPointer(
        child: Shimmer.fromColors(
          baseColor: ColorsManager.mainColor,
          highlightColor: const Color.fromARGB(255, 190, 62, 62),
          child: Padding(padding: spacing, child: surface),
        ),
      );
    }

    // Answers the finger on the way down; identical at rest.
    return Padding(
      padding: spacing,
      child: PressScale(enabled: onPressed != null, child: surface),
    );
  }
}

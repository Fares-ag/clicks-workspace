import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:shimmer/shimmer.dart';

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
    final button = Container(
      margin: EdgeInsets.all(margin ?? 20),
      decoration: BoxDecoration(
        color: bgColor ?? ColorsManager.whiteColor,
        borderRadius: BorderRadius.circular(radius ?? SanadRadius.button.r),
      ),
      child: MaterialButton(
        // Version 2: flat buttons, no shadow.
        elevation: elevation ?? 0,
        highlightElevation: 0,
        disabledElevation: 0,
        // The shimmer alone leaves the tap target live, which lets a double-tap
        // fire the same request twice — disable while loading.
        onPressed: isLoading ? null : onPressed,

        minWidth: width,
        color: bgColor ?? ColorsManager.whiteColor,
        height: height ?? SanadSizes.buttonHeight.h,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radius ?? SanadRadius.button.r),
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
                        fontSize: fontSize ?? 15.sp,
                        fontWeight: fontWeight ?? FontWeight.w600,
                      ),
                    ),
                    SvgPicture.asset(icon!),
                  ],
                )
                : Text(
                  label,
                  style: TextStyles.font16RegularBlack.copyWith(
                    color: textColor,
                    fontSize: fontSize ?? 15.sp,
                    fontWeight: fontWeight ?? FontWeight.w600,
                  ),
                ),
      ),
    );

    if (isLoading) {
      return Shimmer.fromColors(
        baseColor: ColorsManager.mainColor,
        highlightColor: const Color.fromARGB(255, 190, 62, 62),
        child: button,
      );
    }

    return button;
  }
}

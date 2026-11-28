import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../helper/assets_manager.dart';
import '../../theme/text_styles.dart';

/// Shared login / register marketing hero (photo background).
BoxDecoration authMarketingDecoration() => BoxDecoration(
      image: DecorationImage(
        image: AssetImage(AssetsManager.loginBgImage),
        fit: BoxFit.cover,
      ),
    );

/// Darkens the photo where a screen puts its text, and leaves the rest of
/// the photo as it is.
///
/// The photo carries no tint of its own. Sign-in keeps its text in the lower
/// half ([textAtTop] false): the sky stays bright and the road under the
/// fields goes dark. Sign-up and forgot password start at the top
/// ([textAtTop] true) and can run past the middle on the code step, so they
/// are dark from the top down. Both end near black behind the buttons.
///
/// The strengths were set against the photo so white text keeps at least a
/// 4.5 to 1 contrast, the light grey lines included.
BoxDecoration authScrim({required bool textAtTop}) {
  const dark = Color(0xFF0C0406);
  Color a(double opacity) => dark.withValues(alpha: opacity);
  return BoxDecoration(
    gradient: LinearGradient(
      begin: Alignment.topCenter,
      end: Alignment.bottomCenter,
      stops: textAtTop
          ? const [0.0, 0.50, 0.66, 0.84, 1.0]
          : const [0.0, 0.12, 0.40, 0.56, 0.80, 1.0],
      colors: textAtTop
          ? [a(0.72), a(0.72), a(0.62), a(0.94), a(1.0)]
          // A little at the very top for the clock and battery icons.
          : [a(0.62), a(0.12), a(0.12), a(0.66), a(0.95), a(1.0)],
    ),
  );
}

OutlineInputBorder authFieldBorder() => OutlineInputBorder(
      borderRadius: BorderRadius.circular(12.r),
      borderSide: BorderSide.none,
    );

/// A field's own error line on the photo background. The theme's dark red
/// is made for white pages and could not be read here.
TextStyle authFieldErrorStyle() => TextStyle(
      color: const Color(0xFFFFB4AB),
      fontSize: 13.sp,
      fontWeight: FontWeight.w500,
    );

TextStyle authHeroTitleStyle() => TextStyles.font16RegularBlack.copyWith(
      fontWeight: FontWeight.bold,
      color: Colors.white,
      fontSize: 20.sp,
    );

TextStyle authHeroSubtitleStyle() => TextStyles.font16RegularBlack.copyWith(
      color: Colors.white70,
      fontSize: 15.sp,
    );

TextStyle authHeroBodyStyle() => TextStyles.font16RegularBlack.copyWith(
      color: Colors.white,
      fontSize: 15.sp,
    );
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

OutlineInputBorder authFieldBorder() => OutlineInputBorder(
      borderRadius: BorderRadius.circular(12.r),
      borderSide: BorderSide.none,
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
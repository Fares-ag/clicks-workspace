import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Shows the language the app is in. Every screen is written in English, so
/// English is the only entry; the Arabic and Hindi choices that used to be
/// here saved a preference and changed nothing.
class LanguageScreen extends StatelessWidget {
  const LanguageScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.white,
        title: Text(
          'Language',
          style: TextStyles.font16RegularBlack
              .copyWith(fontWeight: FontWeight.bold),
        ),
      ),
      body: ListView(
        padding: EdgeInsets.symmetric(vertical: 8.h),
        children: [
          ListTile(
            title: Text(
              'English',
              style: TextStyles.font14RegularGrey.copyWith(
                color: Colors.black87,
                fontWeight: FontWeight.w600,
              ),
            ),
            trailing: Icon(Icons.check_circle, color: ColorsManager.mainColor),
          ),
          Divider(height: 1.h, indent: 16.w, endIndent: 16.w),
          Padding(
            padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 12.h),
            child: Text(
              'The app is in English only for now.',
              style: TextStyles.font14RegularGrey,
            ),
          ),
        ],
      ),
    );
  }
}

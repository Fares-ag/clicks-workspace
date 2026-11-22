import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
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
      backgroundColor: SanadColors.ground,
      appBar: const SanadAppBar(title: 'Language'),
      body: ListView(
        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 24.h),
        children: [
          SanadCard(
            padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 14.h),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    'English',
                    style: TextStyle(
                      fontFamily: 'Poppins',
                      fontSize: 15.sp,
                      fontWeight: FontWeight.w700,
                      color: SanadColors.ink,
                    ),
                  ),
                ),
                Icon(Icons.check_circle, size: 22.r, color: SanadColors.red),
              ],
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(2.w, 12.h, 2.w, 0),
            child: Text(
              'The app is in English only for now.',
              style: TextStyle(
                fontFamily: 'Poppins',
                fontSize: 12.sp,
                color: SanadColors.muted,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

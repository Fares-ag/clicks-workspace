import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Chooses the language the app is in: English or Arabic. The choice is
/// kept on the phone; in Arabic the app is laid out right to left.
class LanguageScreen extends StatelessWidget {
  const LanguageScreen({super.key});

  /// Each language is named in itself, whatever the app is showing.
  static const _languages = [
    (code: 'en', name: 'English'),
    (code: 'ar', name: 'العربية'),
  ];

  @override
  Widget build(BuildContext context) {
    // Read without `context.locale`, which needs the app's language holder
    // above it and throws where there is none (a screen opened on its own).
    final holder = EasyLocalization.of(context);
    final current =
        holder?.locale.languageCode ?? (appIsArabic ? 'ar' : 'en');
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Language')),
      body: ListView(
        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 24.h),
        children: [
          for (final language in _languages) ...[
            SanadCard(
              padding: EdgeInsets.zero,
              child: InkWell(
                key: ValueKey('language-${language.code}'),
                borderRadius: BorderRadius.circular(SanadRadius.card.r),
                onTap: language.code == current || holder == null
                    ? null
                    : () async {
                        final navigator = Navigator.of(context);
                        await holder.setLocale(Locale(language.code));
                        // What `t()`, dates and digits read.
                        Intl.defaultLocale = language.code;
                        redrawEveryScreen();
                        // Back to Settings, now in the chosen language.
                        if (navigator.mounted) await navigator.maybePop();
                      },
                child: Padding(
                  padding:
                      EdgeInsets.symmetric(horizontal: 14.w, vertical: 14.h),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          language.name,
                          style: TextStyle(
                            fontFamily: 'Poppins',
                            fontSize: 15.sp,
                            fontWeight: FontWeight.w700,
                            color: SanadColors.ink,
                          ),
                        ),
                      ),
                      if (language.code == current)
                        Icon(Icons.check_circle,
                            size: 22.r, color: SanadColors.red),
                    ],
                  ),
                ),
              ),
            ),
            SizedBox(height: 8.h),
          ],
        ],
      ),
    );
  }
}

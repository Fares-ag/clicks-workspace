import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import 'core/helper/app_context.dart';
import 'core/notifications/notification_lifecycle.dart';
import 'core/routing/router.dart';
import 'core/routing/routes.dart';
import 'core/theme/colors_manager.dart';
import 'core/theme/sanad_theme.dart';
import 'core/theme/text_styles.dart';

/// The app runs in English and in Arabic (owner, 27 Nov 2026). The words
/// are in the code in English and `t()` (lib/core/l10n/tr.dart) gives their
/// Arabic; in Arabic the layout is right to left and digits are Arabic.
/// English was the only entry here while the screens had no Arabic: an
/// Arabic phone then got a right-to-left layout under English text.
const List<Locale> appLocales = [Locale('en'), Locale('ar')];

class AppRoot extends StatelessWidget {
  const AppRoot({super.key});

  @override
  Widget build(BuildContext context) {
    // What `t()`, dates and digits read: the app's language, not the phone's.
    final language = context.locale.languageCode;
    Intl.defaultLocale = language;
    return ScreenUtilInit(
      /// Sets the design size for screens util.
      designSize: const Size(375, 812),
      builder:
          (context, child) => NotificationLifecycleObserver(
            child: MaterialApp(
            // No key that changes with the language: the navigator below
            // has a global key and would be carried over whole, so a new
            // key restarted nothing and only threw away the message bar.
            // The Language page redraws the open screens itself.

            /// Sets the navigator key for the application.
            navigatorKey: AppContext.navigatorKey,

            /// Sets the title of the application.
            title: 'Sanad Technician',
            builder: (context, child) {
              return MediaQuery.withClampedTextScaling(
                minScaleFactor: 1.0,
                maxScaleFactor: 1.0,
                child: child!,
              );
            },

            /// Sets the theme of the application.
            // Version 2 ("Photo-led") on top of the app's own settings.
            theme: SanadTheme.apply(ThemeData(
              scaffoldBackgroundColor: Colors.white,
              appBarTheme: AppBarTheme(
                surfaceTintColor: Colors.white,
                backgroundColor: Colors.white,
                elevation: 0,
                iconTheme: IconThemeData(color: Colors.black),
              ),
              dialogTheme: DialogThemeData(
                backgroundColor: Colors.white,
                surfaceTintColor: Colors.white,
                elevation: 0,
              ),
              datePickerTheme: DatePickerThemeData(
                confirmButtonStyle: ButtonStyle(
                  backgroundColor: WidgetStateProperty.all(
                    ColorsManager.whiteColor,
                  ),
                  overlayColor: WidgetStateProperty.all(
                    ColorsManager.mainColor,
                  ),
                  foregroundColor: WidgetStateProperty.all(
                    ColorsManager.mainColor,
                  ),
                  textStyle: WidgetStatePropertyAll(
                    TextStyles.font14Medium.copyWith(
                      color: ColorsManager.mainColor,
                    ),
                  ),
                  shape: WidgetStateProperty.all(
                    RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                ),
                cancelButtonStyle: ButtonStyle(
                  backgroundColor: WidgetStateProperty.all(
                    ColorsManager.whiteColor,
                  ),
                  overlayColor: WidgetStateProperty.all(
                    ColorsManager.mainColor,
                  ),
                  foregroundColor: WidgetStateProperty.all(
                    ColorsManager.mainColor,
                  ),
                  textStyle: WidgetStatePropertyAll(
                    TextStyles.font14Medium.copyWith(
                      color: ColorsManager.mainColor,
                    ),
                  ),
                  shape: WidgetStateProperty.all(
                    RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                ),
                backgroundColor: Colors.white,
                todayBackgroundColor: WidgetStateProperty.all(
                  ColorsManager.mainColor,
                ),
                rangeSelectionBackgroundColor: ColorsManager.mainColor,
                dayStyle: TextStyles.font14Medium,
                todayBorder: const BorderSide(
                  color: ColorsManager.mainColor,
                  width: 1,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8),
                ),
                dividerColor: ColorsManager.mainColor,
                dayShape: WidgetStatePropertyAll(
                  RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(50),
                  ),
                ),
                dayBackgroundColor: WidgetStateProperty.resolveWith((states) {
                  if (states.contains(WidgetState.selected)) {
                    return ColorsManager.mainColor;
                  }
                  return null;
                }),
                dayForegroundColor: WidgetStateProperty.resolveWith((states) {
                  if (states.contains(WidgetState.selected)) {
                    return Colors.white;
                  }
                  return Colors.black;
                }),
              ),
              primaryColor: Colors.white,
              canvasColor: ColorsManager.mainColor,
              progressIndicatorTheme: ProgressIndicatorThemeData(
                color: ColorsManager.mainColor,
              ),
            )),

            debugShowCheckedModeBanner: false,

            localizationsDelegates: context.localizationDelegates,
            supportedLocales: context.supportedLocales,
            locale: context.locale,

            onGenerateRoute: AppRouter.generateRoute,
            // Do not let Flutter expand '/splash' into ['/', '/splash'].
            onGenerateInitialRoutes: (String initialRoute) {
              return <Route<dynamic>>[
                AppRouter.generateRoute(RouteSettings(name: initialRoute)),
              ];
            },
            initialRoute: Routes.splash,
            ),
          ),
    );
  }
}

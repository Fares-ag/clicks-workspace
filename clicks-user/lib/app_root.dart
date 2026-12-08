import 'package:clicks_user/core/services/sos_live_activity.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import 'core/helper/app_context.dart';
import 'core/routing/router.dart';
import 'core/routing/routes.dart';
import 'core/theme/colors_manager.dart';
import 'core/theme/text_styles.dart';

class AppRoot extends StatelessWidget {
  const AppRoot({super.key});

  @override
  Widget build(BuildContext context) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      minTextAdapt: true,
      splitScreenMode: true,
      builder:
          (context, child) => MultiBlocProvider(
            providers: [
              BlocProvider(create: (context) => SettingsCubit()),
              BlocProvider(create: (context) => MyCarsCubit()),
              // Loaded by the main screen once a customer is in (see
              // MainScreen.initState); nothing to load while signed out.
              BlocProvider(create: (context) => MembershipCubit()),
              BlocProvider(
                create: (context) {
                  final cubit = SosCubit(CustomerSocketService());
                  SosLiveActivity.instance.attach(cubit);
                  return cubit;
                },
              ),
            ],
            child: MaterialApp(
              navigatorKey: AppContext.navigatorKey,
              title: 'Sanad RSA',
              builder: (context, child) {
                // Dates and month names follow the language the app is in.
                // Unset, intl falls back to the phone's language: an Arabic
                // app on an English phone printed "Nov" and "PM".
                Intl.defaultLocale = context.locale.toLanguageTag();
                return MediaQuery.withClampedTextScaling(
                  minScaleFactor: 1.0,
                  maxScaleFactor: 1.0,
                  child: child!,
                );
              },
              theme: ThemeData(
                fontFamily: 'HelveticaNeue',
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
              ),
              debugShowCheckedModeBanner: false,
              localizationsDelegates: context.localizationDelegates,
              supportedLocales: context.supportedLocales,
              locale: context.locale,
              onGenerateRoute: AppRouter.generateRoute,
              initialRoute: Routes.splash,
              // Exactly one splash. Left to itself Flutter builds '/' and then
              // '/splash' for this initial route: two splash screens, each
              // loading the session and each navigating.
              onGenerateInitialRoutes:
                  (_) => [
                    AppRouter.generateRoute(
                      const RouteSettings(name: Routes.splash),
                    ),
                  ],
            ),
          ),
    );
  }
}

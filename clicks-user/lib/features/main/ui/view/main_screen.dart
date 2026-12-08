import 'dart:async';

import 'package:clicks_user/core/components/tab_crossfade_stack.dart';
import 'package:clicks_user/core/components/press_scale.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/assets_manager.dart';
import 'package:clicks_user/core/services/car_bridge.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/activity/activity_screen.dart';
import 'package:clicks_user/features/activity/cubit/activity_cubit.dart';
import 'package:clicks_user/features/activity/models/activity_repos.dart';
import 'package:clicks_user/features/home/home_screen.dart';
import 'package:clicks_user/features/market/market_switch.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/services/services_screen.dart';
import 'package:clicks_user/features/settings/ui/view/settings_screen.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../../settings/ui/cubit/settings_cubit.dart';
import '../cubit/home_cubit.dart';

class MainScreen extends StatefulWidget {
  const MainScreen({super.key});

  @override
  State<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends State<MainScreen> with WidgetsBindingObserver {
  late final ActivityCubit _activityCubit =
      ActivityCubit(ActivityRepository())..loadHistory();

  late final List<Widget> _tabScreens = [
    const HomeScreen(),
    BlocProvider.value(
      value: _activityCubit,
      child: const ActivityScreen(),
    ),
    const ServicesScreen(),
    const SettingsScreen(),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Home is a session screen: a resync from here opens a live job that
    // appeared meanwhile, and asks once about a paid, unrated job (S76).
    ActiveSessionScreen.enterHome(
      this,
      () => mounted && (ModalRoute.of(context)?.isCurrent ?? true),
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<SettingsCubit>().getProfile(
            context,
            showLoading: false,
          );
      // Packages belong to the signed-in account: load them each time the
      // customer arrives here (app start, sign-in, another account), so the
      // Services and Settings tabs show this customer's packages.
      context.read<MembershipCubit>().load();
      SessionSync.instance.promptRatingFromHome();
      // The control, the Action button and the lock-screen widget open the
      // SOS screen here, once a customer is in.
      CarBridge.instance.attachHome(_openSosFromCar);
      // The settings call at launch can fail on a weak signal; try again
      // once the customer is in, so flags and the support number are current.
      if (!PublicConfig.loaded) PublicConfig.load();
      // A new customer allows location on the way in, after the start
      // screen has already looked: look again now that the phone may say
      // where it is. Asks only while Home is the screen in front.
      unawaited(
        checkMarketAtStart(
          context,
          canAsk: () =>
              mounted && (ModalRoute.of(context)?.isCurrent ?? true),
        ),
      );
    });
  }

  void _openSosFromCar(String source) {
    if (!mounted || !(ModalRoute.of(context)?.isCurrent ?? true)) return;
    if (PublicConfig.publicSos == false) return;
    context.read<HomeCubit>().changeBottomNavIndex(0);
    openConfirmVehicleBottomSheet(
      context,
      null,
      isEmergency: true,
      source: source,
      autoStart: true,
    );
  }

  @override
  void dispose() {
    CarBridge.instance.detachHome(_openSosFromCar);
    ActiveSessionScreen.leaveHome(this);
    WidgetsBinding.instance.removeObserver(this);
    _activityCubit.close();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      context.read<SosCubit>().socketService.ensureConnected();
    }
  }

  @override
  Widget build(BuildContext context) {
    final systemNavPadding =
        !kIsWeb && defaultTargetPlatform == TargetPlatform.android
            ? MediaQuery.of(context).viewPadding.bottom
            : 0.0;

    // FAB sits on the bar; stack height = white bar + FAB overhang (no canvas gap).
    final fabSize = 56.r;
    final navBarHeight = 56.h;
    final fabOverhang = fabSize * 0.28;
    final barPanelHeight = navBarHeight + fabOverhang;
    final fabBottom = navBarHeight * 0.30;
    final navStackHeight = barPanelHeight + systemNavPadding;

    // The strip behind the status bar is painted white, like the headers
    // under it. Left unpainted it is black on phones that draw apps edge to
    // edge (Android 15 and later), and the dark clock and icons vanish.
    return ColoredBox(
      color: Colors.white,
      child: SafeArea(
      bottom: false,
      child: Scaffold(
        backgroundColor: ColorsManager.canvas,
        bottomNavigationBar: SizedBox(
          height: navStackHeight,
          child: Stack(
            alignment: Alignment.bottomCenter,
            clipBehavior: Clip.none,
            children: [
              if (systemNavPadding > 0)
                Positioned(
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: systemNavPadding,
                  child: const ColoredBox(color: Colors.white),
                ),
              Positioned(
                bottom: systemNavPadding,
                left: 0,
                right: 0,
                child: BlocBuilder<HomeCubit, HomeState>(
                  builder: (context, state) {
                    int currentIndex = 0;
                    if (state is ChangeBottomNavIndexHomeState) {
                      currentIndex = state.index;
                    }

                    return Container(
                      height: barPanelHeight,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        border: Border(
                          top: BorderSide(color: ColorsManager.cardBorder),
                        ),
                        boxShadow: [
                          BoxShadow(
                            blurRadius: 8,
                            offset: const Offset(0, -2),
                            color: Colors.black.withValues(alpha: 0.06),
                          ),
                        ],
                      ),
                      child: Align(
                        alignment: Alignment.bottomCenter,
                        child: SizedBox(
                          height: navBarHeight,
                          child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceAround,
                        children: [
                          _buildNavItem(
                            AssetsManager.homeSvg,
                            'bottom_nav.home'.tr(),
                            0,
                            currentIndex,
                            context,
                          ),
                          _buildNavItem(
                            AssetsManager.activityNavSvg,
                            'bottom_nav.activity'.tr(),
                            1,
                            currentIndex,
                            context,
                          ),
                          SizedBox(width: fabSize),
                          _buildNavItem(
                            AssetsManager.repairedSvg,
                            'bottom_nav.services'.tr(),
                            2,
                            currentIndex,
                            context,
                          ),
                          _buildNavItem(
                            AssetsManager.settingsSvg,
                            'bottom_nav.settings'.tr(),
                            3,
                            currentIndex,
                            context,
                          ),
                        ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
              Positioned(
                bottom: fabBottom + systemNavPadding,
                child: GestureDetector(
                  onTap: () {
                    context.read<HomeCubit>().changeBottomNavIndex(0);
                  },
                  child: Container(
                    height: fabSize,
                    width: fabSize,
                    padding: EdgeInsets.all(14.r),
                    decoration: BoxDecoration(
                      color: ColorsManager.mainColor,
                      shape: BoxShape.circle,
                      boxShadow: [
                        BoxShadow(
                          color: ColorsManager.mainColor.withValues(alpha: 0.35),
                          blurRadius: 12,
                          offset: const Offset(0, 4),
                        ),
                      ],
                    ),
                    child: SvgPicture.asset(
                      AssetsManager.centerNavSvg,
                      width: 24.r,
                      height: 24.r,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        body: BlocConsumer<HomeCubit, HomeState>(
          // Opening the Activity tab shows the current history, not the list
          // fetched when the app started.
          listenWhen: (prev, curr) =>
              curr is ChangeBottomNavIndexHomeState &&
              curr.index == 1 &&
              !(prev is ChangeBottomNavIndexHomeState && prev.index == 1),
          listener: (context, state) => _activityCubit.refresh(),
          buildWhen: (prev, curr) =>
              prev.runtimeType != curr.runtimeType ||
              (prev is ChangeBottomNavIndexHomeState &&
                  curr is ChangeBottomNavIndexHomeState &&
                  prev.index != curr.index),
          builder: (context, state) {
            final currentIndex =
                state is ChangeBottomNavIndexHomeState ? state.index : 0;
            // Every tab stays mounted (scroll position and state survive);
            // switching is a short crossfade, never a slide.
            return TabCrossfadeStack(
              index: currentIndex,
              children: _tabScreens,
            );
          },
        ),
      ),
      ),
    );
  }

  Widget _buildNavItem(
    String icon,
    String label,
    int index,
    int selectedIndex,
    BuildContext context,
  ) {
    final isSelected = index == selectedIndex;
    final color =
        isSelected ? ColorsManager.mainColor : ColorsManager.greyColor;

    return PressScale(
      child: GestureDetector(
      onTap: () => context.read<HomeCubit>().changeBottomNavIndex(index),
      behavior: HitTestBehavior.opaque,
      child: SizedBox(
        width: 72.w,
        height: 56.h,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SvgPicture.asset(
              icon,
              colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
            ),
            SizedBox(height: 2.h),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyles.font12RegularGrey.copyWith(
                color: color,
                fontWeight: isSelected ? FontWeight.w600 : FontWeight.w400,
              ),
            ),
          ],
        ),
      ),
      ),
    );
  }
}

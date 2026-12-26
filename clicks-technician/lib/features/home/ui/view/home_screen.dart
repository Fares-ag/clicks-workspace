import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/permissions/background_location_disclosure.dart';
import 'package:clicks_technician/core/permissions/permissions_setup_sheet.dart';
import 'package:clicks_technician/core/permissions/technician_permissions.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/add_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/continue_job_card.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/home_hero_image.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/notifications_popup.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/pending_assignments_banner.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/slide_status_toggle.dart';
import 'package:clicks_technician/features/job_papers/ui/papers_cards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

/// Home tab — Figma full-bleed idle + active job map UI.
/// Incoming Job modal is hosted globally in [MainShell].
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<HomeCubit, HomeState>(
      listener: (context, state) {
        if (state is HomeActionError) {
          AppSnackBars.errorSnackBar(state.message);
        }
        if (state is HomeActionSuccess) {
          AppSnackBars.successSnackBar(state.message);
        }
      },
      builder: (context, state) {
        if (state is HomeInitial || state is HomeLoading) {
          return Scaffold(
            backgroundColor: SanadColors.ground,
            body: Center(
              child:
                  CircularProgressIndicator(color: SanadColors.red),
            ),
          );
        }

        final cubit = context.read<HomeCubit>();
        final media = MediaQuery.sizeOf(context);
        final dpr = MediaQuery.devicePixelRatioOf(context);
        final cacheW = (media.width * dpr).round().clamp(1, 1440);
        final cacheH = (media.height * dpr).round().clamp(1, 2560);
        return _IdleHeroHome(
          cubit: cubit,
          cacheWidth: cacheW,
          cacheHeight: cacheH,
        );
      },
    );
  }
}

class _IdleHeroHome extends StatelessWidget {
  const _IdleHeroHome({
    required this.cubit,
    required this.cacheWidth,
    required this.cacheHeight,
  });
  final HomeCubit cubit;
  final int cacheWidth;
  final int cacheHeight;

  String _balanceLabel() {
    final v = cubit.balanceQar;
    if (v == null) return money('—');
    // Western digits and separators whatever the language; [money] then
    // writes the amount the way the app's language does.
    final formatted = NumberFormat('#,##0.00', 'en_US').format(v);
    return money(formatted);
  }

  Future<void> _onSlideComplete(BuildContext context) async {
    if (!cubit.isOnline) {
      if (!await BackgroundLocationDisclosure.ensureAccepted(context)) return;
      final ready = await PermissionsSetupSheet.showIfNeeded(context);
      if (!ready) return;
    }
    await cubit.toggleOnlineStatus();
  }

  Future<void> _onChangeHomeImage(BuildContext context) async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: Text(t('Choose from gallery')),
              onTap: () => Navigator.pop(ctx, ImageSource.gallery),
            ),
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: Text(t('Take photo')),
              onTap: () => Navigator.pop(ctx, ImageSource.camera),
            ),
          ],
        ),
      ),
    );
    if (source == null || !context.mounted) return;

    try {
      final file = await ImagePicker().pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 2048,
        maxHeight: 2048,
        requestFullMetadata: false,
      );
      if (file == null || !context.mounted) return;

      showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => const Center(
          child: CircularProgressIndicator(color: Colors.white),
        ),
      );

      final ok = await cubit.uploadHomeHero(file);
      if (context.mounted) {
        Navigator.of(context, rootNavigator: true).pop();
        if (ok) {
          AppSnackBars.successSnackBar(t('Home image updated'));
        } else {
          AppSnackBars.errorSnackBar(
            cubit.lastActionError ?? t('Upload failed'),
          );
        }
      }
    } catch (_) {
      if (context.mounted) {
        if (Navigator.of(context, rootNavigator: true).canPop()) {
          Navigator.of(context, rootNavigator: true).pop();
        }
        AppSnackBars.errorSnackBar(t('Could not open image picker'));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF320A0A),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 430),
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (cubit.homeHeroUrl != null && cubit.homeHeroUrl!.isNotEmpty)
                HomeHeroImage(
                  url: cubit.homeHeroUrl!,
                  fallbackAsset: AssetsManager.homeHeroTech,
                  fit: BoxFit.cover,
                  cacheWidth: cacheWidth,
                  cacheHeight: cacheHeight,
                )
              else
                Image.asset(
                  AssetsManager.homeHeroTech,
                  fit: BoxFit.cover,
                  cacheWidth: cacheWidth,
                  cacheHeight: cacheHeight,
                  errorBuilder: (_, __, ___) => Container(
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [SanadColors.red, Color(0xFF320A0A)],
                      ),
                    ),
                  ),
                ),
              // Light at the top for the balance, deep red at the bottom so
              // the slider and its lines read on any photo.
              const DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: [0, 0.35, 1],
                    colors: [
                      Color(0x40000000),
                      Color(0x0D000000),
                      Color(0xD1320A0A),
                    ],
                  ),
                ),
              ),
              SafeArea(
                child: Column(
                  children: [
                    Padding(
                      padding: EdgeInsets.symmetric(
                          horizontal: 16.w, vertical: 8.h),
                      child: Row(
                        children: [
                          // Takes all the room the bell leaves, so the whole
                          // amount shows. Beside a Spacer it got half the row
                          // and was cut to "QAR 2,950.…".
                          Expanded(
                            child: Align(
                              alignment: AlignmentDirectional.centerStart,
                              child: _BalancePill(
                                label: _balanceLabel(),
                                online: cubit.isOnline,
                              ),
                            ),
                          ),
                          SizedBox(width: 12.w),
                          _NotificationBell(
                            hasUnread: cubit.unreadNotifications > 0,
                          ),
                        ],
                      ),
                    ),
                    if (cubit.sessionLoadFailed)
                      Padding(
                        padding: EdgeInsets.symmetric(horizontal: 16.w),
                        child: _sessionBanner(cubit),
                      ),
                    if (cubit.locationWarning)
                      Padding(
                        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 0),
                        child: _LocationBanner(
                          text: cubit.locationWarningText,
                          onFix: () async {
                            // Precise location and missing GPS are not steps of
                            // the setup sheet; send the technician straight to
                            // where they are fixed.
                            if (cubit.preciseLocationOff) {
                              await TechnicianPermissions.openAppSettings();
                            } else if (!cubit.weakGps) {
                              await PermissionsSetupSheet.showIfNeeded(context);
                            }
                          },
                        ),
                      ),
                    // Multi-job: assignments that arrived while busy on another
                    // job. When activeJob itself is assigned, MainShell already
                    // shows the incoming banner/modal instead.
                    if (cubit.hasIncomingAssignedJob &&
                        cubit.jobStatus != 'assigned')
                      Padding(
                        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 0),
                        child: PendingAssignmentsBanner(cubit: cubit),
                      ),
                    const Spacer(),
                    // Completed jobs whose papers are still to send.
                    const PapersHomeCard(),
                    // Add job and the camera sit in the column above the job
                    // card and the slider. Pinned over the photo, they were
                    // covered when an extra line pushed the slider up.
                    Padding(
                      padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 14.h),
                      child: Row(
                        children: [
                          if (cubit.canShowAddJob)
                            _AddJobPill(
                              onTap: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (_) => AddJobScreen(cubit: cubit),
                                  ),
                                );
                              },
                            ),
                          const Spacer(),
                          _PhotoIconButton(
                            icon: Icons.photo_camera_outlined,
                            tooltip: t('Change home image'),
                            color: Colors.black.withValues(alpha: 0.45),
                            iconColor: Colors.white,
                            onPressed: () => _onChangeHomeImage(context),
                          ),
                        ],
                      ),
                    ),
                    if (cubit.jobsInProgress.isNotEmpty)
                      Padding(
                        padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 12.h),
                        child: ContinueJobCard(cubit: cubit),
                      ),
                    Padding(
                      padding: EdgeInsets.symmetric(horizontal: 28.w),
                      child: SlideStatusToggle(
                        isOnline: cubit.isOnline,
                        enabled: cubit.canToggleOnlineStatus,
                        loading: cubit.isLoadingStatus,
                        onCompleted: () => _onSlideComplete(context),
                      ),
                    ),
                    if (cubit.offlineToggleBlockedReason != null) ...[
                      SizedBox(height: 8.h),
                      Padding(
                        padding: EdgeInsets.symmetric(horizontal: 16.w),
                        child: Text(
                          cubit.offlineToggleBlockedReason!,
                          textAlign: TextAlign.center,
                          style: _onPhotoSmall(),
                        ),
                      ),
                    ],
                    SizedBox(height: 8.h),
                    Text(
                      cubit.socketConnected
                          ? (cubit.jobsInProgress.isNotEmpty
                              ? t('On a job')
                              : cubit.isOnline
                                  ? t('Online — waiting for jobs')
                                  : t('Offline'))
                          : t('Reconnecting…'),
                      style: _onPhotoSmall(
                        weight: cubit.jobsInProgress.isNotEmpty
                            ? FontWeight.w700
                            : FontWeight.w500,
                      ),
                    ),
                    SizedBox(height: 16.h),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// White 12 px text on the photo: the lines under the slider.
TextStyle _onPhotoSmall({FontWeight weight = FontWeight.w500}) => TextStyle(
      fontFamily: 'Poppins',
      fontSize: 12.sp,
      fontWeight: weight,
      color: Colors.white,
      height: 1.35,
    );

/// The technician's balance, at the top of the photo on the side the
/// language starts from.
class _BalancePill extends StatelessWidget {
  const _BalancePill({required this.label, required this.online});

  final String label;
  final bool online;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 44.r,
      padding: EdgeInsets.symmetric(horizontal: 16.w),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.25),
        borderRadius: BorderRadius.circular(SanadRadius.round),
        border: Border.all(color: Colors.white.withValues(alpha: 0.7)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: online ? SanadColors.online : SanadColors.faint,
            ),
          ),
          SizedBox(width: 10.w),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontFamily: 'Poppins',
                color: Colors.white,
                fontWeight: FontWeight.w600,
                fontSize: 16.sp,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// "+ Add job", at the bottom of the photo on the side the language
/// starts from.
class _AddJobPill extends StatelessWidget {
  const _AddJobPill({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(SanadRadius.round);
    return Material(
      color: Colors.black.withValues(alpha: 0.45),
      borderRadius: radius,
      child: InkWell(
        onTap: onTap,
        borderRadius: radius,
        child: Container(
          height: SanadSizes.buttonHeightSmall.r,
          padding: EdgeInsets.symmetric(horizontal: 14.w),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.add, color: Colors.white, size: 18.r),
              SizedBox(width: 6.w),
              Text(
                t('Add job'),
                style: TextStyle(
                  fontFamily: 'Poppins',
                  color: Colors.white,
                  fontWeight: FontWeight.w600,
                  fontSize: 13.sp,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A round 40 px button on the photo: the camera (dark, see-through) and the
/// bell (white).
class _PhotoIconButton extends StatelessWidget {
  const _PhotoIconButton({
    required this.icon,
    required this.color,
    required this.iconColor,
    required this.onPressed,
    this.tooltip,
    this.badge = false,
  });

  final IconData icon;
  final Color color;
  final Color iconColor;
  final String? tooltip;
  final VoidCallback onPressed;

  /// A small red dot at the top outer corner (unread notifications).
  final bool badge;

  @override
  Widget build(BuildContext context) {
    final size = SanadSizes.iconButton.r;
    Widget button = Material(
      color: color,
      shape: const CircleBorder(),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onPressed,
        child: SizedBox(
          width: size,
          height: size,
          child: Icon(icon, color: iconColor, size: 20.r),
        ),
      ),
    );
    if (badge) {
      button = Stack(
        clipBehavior: Clip.none,
        children: [
          button,
          PositionedDirectional(
            top: 2.r,
            end: 2.r,
            child: Container(
              width: 9.r,
              height: 9.r,
              decoration: BoxDecoration(
                color: SanadColors.red,
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white, width: 1.5),
              ),
            ),
          ),
        ],
      );
    }
    if (tooltip == null) return button;
    return Tooltip(message: tooltip!, child: button);
  }
}

class _NotificationBell extends StatelessWidget {
  const _NotificationBell({required this.hasUnread});
  final bool hasUnread;

  @override
  Widget build(BuildContext context) {
    return _PhotoIconButton(
      icon: Icons.notifications_none_rounded,
      color: Colors.white,
      iconColor: SanadColors.ink,
      badge: hasUnread,
      onPressed: () async {
        await showNotificationsPopup(context);
        if (context.mounted) {
          context.read<HomeCubit>().fetchHomeMeta();
        }
      },
    );
  }
}

Widget _sessionBanner(HomeCubit cubit) {
  return Container(
    margin: EdgeInsets.only(bottom: 12.h),
    padding: EdgeInsets.all(12.w),
    decoration: BoxDecoration(
      color: SanadColors.dangerBg,
      borderRadius: BorderRadius.circular(SanadRadius.button.r),
      border: Border.all(color: SanadColors.redLine),
    ),
    child: Row(
      children: [
        Expanded(
          child: Text(
            t("Couldn’t load session. Pull to refresh or retry."),
            style: TextStyle(
              fontFamily: 'Poppins',
              fontSize: 12.sp,
              color: SanadColors.danger,
            ),
          ),
        ),
        TextButton(
          onPressed: cubit.fetchSession,
          child: Text(t('Retry'), style: TextStyle(color: SanadColors.red)),
        ),
      ],
    ),
  );
}

class _LocationBanner extends StatelessWidget {
  const _LocationBanner({required this.onFix, required this.text});

  final VoidCallback onFix;
  final String text;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(SanadRadius.button.r);
    return Material(
      color: SanadColors.amberBg,
      borderRadius: radius,
      child: InkWell(
        onTap: onFix,
        borderRadius: radius,
        child: Container(
          padding: EdgeInsets.all(12.w),
          decoration: BoxDecoration(
            borderRadius: radius,
            border: Border.all(
              color: SanadColors.amber.withValues(alpha: 0.3),
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  text,
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    fontSize: 12.sp,
                    color: SanadColors.amber,
                  ),
                ),
              ),
              Icon(Icons.chevron_right, color: SanadColors.amber, size: 20.sp),
            ],
          ),
        ),
      ),
    );
  }
}
